import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createGroq } from '@ai-sdk/groq';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';
import { type EnvConfig, getGoogleApiKeys } from '../config/env.js';
import { KeyPoolManager } from './key-pool.js';

export type ProviderId = 'google' | 'groq' | 'openrouter' | 'ollama' | 'cloudflare' | 'cerebras';

export class ProviderFactory {
  private readonly googlePool: KeyPoolManager;
  private readonly googleClientCache = new Map<
    string,
    ReturnType<typeof createGoogleGenerativeAI>
  >();
  private readonly groq;
  private readonly openrouter;
  private readonly ollama;

  constructor(env: EnvConfig) {
    const googleKeys = getGoogleApiKeys(env);
    this.googlePool = new KeyPoolManager(googleKeys);
    for (const apiKey of googleKeys) {
      this.googleClientCache.set(apiKey, createGoogleGenerativeAI({ apiKey }));
    }

    this.groq = env.GROQ_API_KEY ? createGroq({ apiKey: env.GROQ_API_KEY }) : null;

    this.openrouter = env.OPENROUTER_API_KEY
      ? createOpenAICompatible({
          name: 'openrouter',
          baseURL: 'https://openrouter.ai/api/v1',
          apiKey: env.OPENROUTER_API_KEY,
          headers: {
            'HTTP-Referer': 'https://github.com/daiwa-scarlet-bot',
            'X-Title': 'Daiwa Scarlet Personal Assistant',
          },
        })
      : null;

    this.ollama = env.OLLAMA_BASE_URL
      ? createOpenAICompatible({
          name: 'ollama',
          baseURL: env.OLLAMA_BASE_URL,
          apiKey: 'ollama',
        })
      : null;
  }

  public isConfigured(provider: ProviderId): boolean {
    switch (provider) {
      case 'google':
        return this.googlePool.count() > 0;
      case 'groq':
        return this.groq !== null;
      case 'openrouter':
        return this.openrouter !== null;
      case 'ollama':
        return this.ollama !== null;
      default:
        return false;
    }
  }

  public getKeyCount(provider: ProviderId): number {
    if (provider === 'google') return this.googlePool.count();
    return this.isConfigured(provider) ? 1 : 0;
  }

  public getGoogleKeyPool(): KeyPoolManager {
    return this.googlePool;
  }

  public getModelWithKey(
    provider: ProviderId,
    modelId: string,
  ): { model: LanguageModel; keyUsed?: string; coolingDown?: boolean } | null {
    switch (provider) {
      case 'google': {
        const picked = this.googlePool.getNextKey(modelId);
        if (!picked) return null;
        const client = this.googleClientCache.get(picked.key);
        if (!client) return null;
        return { model: client(modelId), keyUsed: picked.key, coolingDown: picked.coolingDown };
      }
      case 'groq':
        return this.groq ? { model: this.groq(modelId) } : null;
      case 'openrouter':
        return this.openrouter ? { model: this.openrouter.chatModel(modelId) } : null;
      case 'ollama':
        return this.ollama ? { model: this.ollama.chatModel(modelId) } : null;
      default:
        return null;
    }
  }

  public markKeyCooldown(
    provider: ProviderId,
    keyUsed: string | undefined,
    modelId: string,
    isGlobalAuthError: boolean,
    durationMs = 60_000,
  ): void {
    if (provider === 'google' && keyUsed) {
      this.googlePool.markCooldown(keyUsed, durationMs, isGlobalAuthError ? undefined : modelId);
    }
  }
}
