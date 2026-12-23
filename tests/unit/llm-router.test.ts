import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ProviderFactory } from '../../src/ai/providers.js';
import { QuotaTracker } from '../../src/ai/quota-tracker.js';
import { LlmRouter, type TextExecutor } from '../../src/ai/router.js';
import { loadEnv } from '../../src/config/env.js';
import { ConfigManager } from '../../src/config/loader.js';
import { createLogger } from '../../src/core/logger.js';
import { createDatabase } from '../../src/db/client.js';

describe('Zero-Cost Multi-Provider LLM Router', () => {
  it('fails over seamlessly from Google (429) to Groq and logs usage to SQLite', async () => {
    const dbCtx = await createDatabase('file::memory:');
    try {
      const env = loadEnv(
        {
          GOOGLE_GENERATIVE_AI_API_KEY: 'test-google-key',
          GROQ_API_KEY: 'test-groq-key',
          NODE_ENV: 'test',
          LOG_LEVEL: 'silent',
        },
        { loadFile: false },
      );
      const configManager = new ConfigManager(resolve(process.cwd(), 'config'));
      const providerFactory = new ProviderFactory(env);
      const quotaTracker = new QuotaTracker(dbCtx.db);
      const logger = createLogger({ level: 'silent', isDev: false });

      const calls: string[] = [];
      const mockExecutor: TextExecutor = async (params) => {
        calls.push(params.provider);
        if (params.provider === 'google') {
          throw new Error('429 Resource Exhausted');
        }
        return {
          text: 'Yosh! Berhasil fallback ke Groq, Trainer!',
          inputTokens: 40,
          outputTokens: 20,
        };
      };

      const router = new LlmRouter(
        configManager,
        providerFactory,
        quotaTracker,
        logger,
        mockExecutor,
      );

      const res = await router.generate({
        profile: 'chat_agent',
        system: 'System',
        messages: [{ role: 'user', content: 'Halo Daiwa!' }],
      });

      expect(calls[0]).toBe('google');
      expect(calls.at(-1)).toBe('groq');
      expect(res.provider).toBe('groq');
      expect(res.fallbackUsed).toBe(true);
      expect(res.text).toContain('Groq');

      const summary = await quotaTracker.getDailySummary();
      expect(summary.some((s) => s.provider === 'google' && s.failuresToday === 1)).toBe(true);
      expect(summary.some((s) => s.provider === 'groq' && s.requestsToday === 1)).toBe(true);
    } finally {
      dbCtx.close();
    }
  });

  it('opens circuit breaker after repeated failures and skips unhealthy provider', async () => {
    const dbCtx = await createDatabase('file::memory:');
    try {
      const env = loadEnv(
        {
          GOOGLE_GENERATIVE_AI_API_KEY: 'test-google-key',
          GROQ_API_KEY: 'test-groq-key',
          NODE_ENV: 'test',
          LOG_LEVEL: 'silent',
        },
        { loadFile: false },
      );
      const configManager = new ConfigManager(resolve(process.cwd(), 'config'));
      const providerFactory = new ProviderFactory(env);
      const quotaTracker = new QuotaTracker(dbCtx.db);
      const logger = createLogger({ level: 'silent', isDev: false });

      let googleAttempts = 0;
      const mockExecutor: TextExecutor = async (params) => {
        if (params.provider === 'google') {
          googleAttempts += 1;
          throw new Error('503 Service Unavailable');
        }
        return { text: 'OK dari Groq', inputTokens: 10, outputTokens: 10 };
      };

      const router = new LlmRouter(
        configManager,
        providerFactory,
        quotaTracker,
        logger,
        mockExecutor,
      );

      // 2 kali gagal -> memicu circuit breaker (failure_threshold = 2)
      await router.generate({
        profile: 'chat_agent',
        system: 'S',
        messages: [{ role: 'user', content: '1' }],
      });
      await router.generate({
        profile: 'chat_agent',
        system: 'S',
        messages: [{ role: 'user', content: '2' }],
      });
      expect(router.isCircuitOpen('google')).toBe(true);

      // Panggilan ke-3 harus langsung melewati Google tanpa mencoba memanggilnya
      await router.generate({
        profile: 'chat_agent',
        system: 'S',
        messages: [{ role: 'user', content: '3' }],
      });
      expect(googleAttempts).toBe(2);
    } finally {
      dbCtx.close();
    }
  });

  it('rotates across multiple Google API keys before falling back to secondary provider', async () => {
    const dbCtx = await createDatabase('file::memory:');
    try {
      const env = loadEnv(
        {
          GOOGLE_GENERATIVE_AI_API_KEYS: 'key-1,key-2,key-3',
          NODE_ENV: 'test',
          LOG_LEVEL: 'silent',
        },
        { loadFile: false },
      );
      const configManager = new ConfigManager(resolve(process.cwd(), 'config'));
      const providerFactory = new ProviderFactory(env);
      const quotaTracker = new QuotaTracker(dbCtx.db);
      const logger = createLogger({ level: 'silent', isDev: false });

      expect(providerFactory.getKeyCount('google')).toBe(3);

      let attempts = 0;
      const mockExecutor: TextExecutor = async () => {
        attempts += 1;
        if (attempts < 3) {
          throw new Error('429 Rate limit on key');
        }
        return { text: 'Berhasil di key ke-3!', inputTokens: 15, outputTokens: 10 };
      };

      const router = new LlmRouter(
        configManager,
        providerFactory,
        quotaTracker,
        logger,
        mockExecutor,
      );

      const res = await router.generate({
        profile: 'chat_agent',
        system: 'S',
        messages: [{ role: 'user', content: 'Tes rotasi key' }],
      });

      expect(attempts).toBe(3);
      expect(res.provider).toBe('google');
      expect(res.text).toBe('Berhasil di key ke-3!');
    } finally {
      dbCtx.close();
    }
  });
});
