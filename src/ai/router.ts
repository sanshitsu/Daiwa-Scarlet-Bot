import { generateText, type LanguageModel, type ModelMessage, stepCountIs, type ToolSet } from 'ai';
import type { Logger } from 'pino';
import type { ConfigManager } from '../config/loader.js';
import { DaiwaError } from '../core/errors.js';
import type { ProviderFactory, ProviderId } from './providers.js';
import type { QuotaTracker } from './quota-tracker.js';

export type TaskProfileName =
  'chat_agent' | 'coding_architect' | 'creative_studio' | 'fast_classify' | 'vision_media';

export interface LlmCallInput {
  profile: TaskProfileName;
  system: string;
  messages: ModelMessage[];
  tools?: ToolSet;
  maxSteps?: number;
}

export interface LlmCallResult {
  text: string;
  provider: ProviderId;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  fallbackUsed: boolean;
}

export interface CircuitState {
  failures: number;
  openUntilMs: number;
}

export type TextExecutor = (params: {
  model: LanguageModel;
  provider: ProviderId;
  modelId: string;
  system: string;
  messages: ModelMessage[];
  tools?: ToolSet;
  maxOutputTokens: number;
  maxSteps: number;
  timeoutMs: number;
}) => Promise<{ text: string; inputTokens: number; outputTokens: number }>;

const defaultExecutor: TextExecutor = async (params) => {
  const result = await generateText({
    model: params.model,
    system: params.system,
    messages: params.messages,
    tools: params.tools,
    maxOutputTokens: params.maxOutputTokens,
    stopWhen: stepCountIs(params.maxSteps),
    abortSignal: AbortSignal.timeout(params.timeoutMs),
  });

  const usage = result.usage as
    | {
        inputTokens?: number;
        outputTokens?: number;
        promptTokens?: number;
        completionTokens?: number;
      }
    | undefined;

  return {
    text: result.text,
    inputTokens: usage?.inputTokens ?? usage?.promptTokens ?? 0,
    outputTokens: usage?.outputTokens ?? usage?.completionTokens ?? 0,
  };
};

export class LlmRouter {
  private readonly circuits = new Map<string, CircuitState>();
  private readonly executor: TextExecutor;

  constructor(
    private readonly configManager: ConfigManager,
    private readonly providerFactory: ProviderFactory,
    private readonly quotaTracker: QuotaTracker,
    private readonly logger: Logger,
    executor?: TextExecutor,
  ) {
    this.executor = executor ?? defaultExecutor;
  }

  public isCircuitOpen(provider: string, nowMs = Date.now()): boolean {
    const state = this.circuits.get(provider);
    if (!state || state.openUntilMs === 0) return false;
    if (nowMs >= state.openUntilMs) {
      this.circuits.delete(provider);
      return false;
    }
    return true;
  }

  private recordFailure(provider: string): void {
    const cbCfg = this.configManager.get().models.circuit_breaker;
    const prev = this.circuits.get(provider) ?? { failures: 0, openUntilMs: 0 };
    const nextFailures = prev.failures + 1;
    const openUntilMs =
      nextFailures >= cbCfg.failure_threshold ? Date.now() + cbCfg.cooldown_seconds * 1000 : 0;
    this.circuits.set(provider, { failures: nextFailures, openUntilMs });
  }

  private recordSuccess(provider: string): void {
    this.circuits.delete(provider);
  }

  public getHealthSnapshot(): Array<{
    provider: ProviderId;
    configured: boolean;
    circuitOpen: boolean;
    cooldownRemainingSec: number;
  }> {
    const now = Date.now();
    const providers: ProviderId[] = ['google', 'groq', 'openrouter', 'ollama'];
    return providers.map((provider) => {
      const state = this.circuits.get(provider);
      const circuitOpen = state !== undefined && state.openUntilMs > now;
      return {
        provider,
        configured: this.providerFactory.isConfigured(provider),
        circuitOpen,
        cooldownRemainingSec: circuitOpen
          ? Math.max(1, Math.ceil((state.openUntilMs - now) / 1000))
          : 0,
      };
    });
  }

  public async generate(input: LlmCallInput): Promise<LlmCallResult> {
    const modelsCfg = this.configManager.get().models;
    const profileCfg = modelsCfg.profiles[input.profile];
    const candidates = profileCfg.chain.filter((c) => c.enabled);

    const errors: string[] = [];
    let attemptIndex = 0;

    for (const candidate of candidates) {
      const provider = candidate.provider as ProviderId;

      if (!this.providerFactory.isConfigured(provider)) {
        errors.push(`${provider}:${candidate.model} (API key belum diisi)`);
        continue;
      }

      if (this.isCircuitOpen(provider)) {
        errors.push(`${provider}:${candidate.model} (circuit breaker cooldown)`);
        continue;
      }

      if (!this.quotaTracker.canUse(provider, candidate.model, candidate.daily_request_budget)) {
        errors.push(`${provider}:${candidate.model} (melewati budget harian)`);
        continue;
      }

      const keyAttempts = Math.max(1, this.providerFactory.getKeyCount(provider));
      let succeeded = false;
      let resultPayload: LlmCallResult | null = null;
      const triedKeys = new Set<string>();

      for (let k = 0; k < keyAttempts; k += 1) {
        const picked = this.providerFactory.getModelWithKey(provider, candidate.model);
        if (!picked) break;
        if (picked.keyUsed && triedKeys.has(picked.keyUsed)) break;
        if (picked.keyUsed) triedKeys.add(picked.keyUsed);

        const started = Date.now();
        try {
          const res = await this.executor({
            model: picked.model,
            provider,
            modelId: candidate.model,
            system: input.system,
            messages: input.messages,
            tools: input.tools,
            maxOutputTokens: profileCfg.max_output_tokens,
            maxSteps: input.maxSteps ?? 5,
            timeoutMs: profileCfg.timeout_ms,
          });

          const latencyMs = Date.now() - started;
          this.recordSuccess(provider);
          await this.quotaTracker.recordUsage({
            provider,
            model: candidate.model,
            taskProfile: input.profile,
            inputTokens: res.inputTokens,
            outputTokens: res.outputTokens,
            latencyMs,
            success: true,
          });

          succeeded = true;
          resultPayload = {
            text: res.text.trim(),
            provider,
            model: candidate.model,
            inputTokens: res.inputTokens,
            outputTokens: res.outputTokens,
            latencyMs,
            fallbackUsed: attemptIndex > 0,
          };
          break;
        } catch (err) {
          const latencyMs = Date.now() - started;
          const errMsg = err instanceof Error ? err.message : String(err);
          await this.quotaTracker.recordUsage({
            provider,
            model: candidate.model,
            taskProfile: input.profile,
            inputTokens: 0,
            outputTokens: 0,
            latencyMs,
            success: false,
            errorCode: errMsg.slice(0, 120),
          });

          const isAuthError = /\b(401|403|api key not valid|invalid api key)\b/i.test(errMsg);
          const cooldownMs = isAuthError
            ? 5 * 60_000
            : modelsCfg.circuit_breaker.cooldown_seconds * 1000;
          this.providerFactory.markKeyCooldown(
            provider,
            picked.keyUsed,
            candidate.model,
            isAuthError,
            cooldownMs,
          );

          if (k + 1 < keyAttempts) {
            this.logger.warn(
              { provider, model: candidate.model, keyAttempt: k + 1, totalKeys: keyAttempts },
              'API key diistirahatkan per-model, mencoba key berikutnya di pool',
            );
            continue;
          }

          this.recordFailure(provider);
          this.logger.warn(
            { provider, model: candidate.model, profile: input.profile, err: errMsg },
            'Provider AI gagal, mencoba fallback berikutnya',
          );
          errors.push(`${provider}:${candidate.model} (${errMsg.slice(0, 80)})`);
          attemptIndex += 1;
        }
      }

      if (succeeded && resultPayload) {
        return resultPayload;
      }
    }

    throw new DaiwaError(
      `Semua provider AI gratis untuk profil "${input.profile}" sedang tidak tersedia:\n- ${errors.join('\n- ')}`,
      'ALL_PROVIDERS_FAILED',
    );
  }
}
