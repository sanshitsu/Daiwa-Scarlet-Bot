import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ProviderFactory } from '../../src/ai/providers.js';
import { QuotaTracker } from '../../src/ai/quota-tracker.js';
import { LlmRouter, type TextExecutor } from '../../src/ai/router.js';
import { loadEnv } from '../../src/config/env.js';
import { ConfigManager } from '../../src/config/loader.js';
import { createLogger } from '../../src/core/logger.js';
import { createDatabase } from '../../src/db/client.js';
import { MemoriesRepository, UsersRepository } from '../../src/db/repositories/index.js';
import { unwrapDiscordMentions } from '../../src/discord/formatter.js';
import { MemoryLearner } from '../../src/memory/learner.js';
import { parseReminderTime } from '../../src/rhythm/time-parser.js';

describe('Yukinoshita-Inspired Assistant Upgrades', () => {
  it('parses relative (30m, 1j30m) and WIB clock times with next-day rollover', () => {
    // 2026-12-23 10:00:00 WIB = 2026-12-23T03:00:00.000Z
    const base = new Date('2026-12-23T03:00:00.000Z');

    expect(parseReminderTime('30m', 'Asia/Jakarta', base)).toBe(base.getTime() + 30 * 60_000);
    expect(parseReminderTime('1j30m', 'Asia/Jakarta', base)).toBe(base.getTime() + 90 * 60_000);
    expect(parseReminderTime('2h', 'Asia/Jakarta', base)).toBe(base.getTime() + 120 * 60_000);

    // 21:15 WIB di hari yang sama (+11j 15m dari 10:00 WIB)
    expect(parseReminderTime('21:15', 'Asia/Jakarta', base)).toBe(
      base.getTime() + (11 * 60 + 15) * 60_000,
    );

    // 08:00 WIB sudah lewat (sekarang 10:00 WIB) -> otomatis besok (+22 jam)
    expect(parseReminderTime('08:00', 'Asia/Jakarta', base)).toBe(base.getTime() + 22 * 3_600_000);

    expect(parseReminderTime('besok pagi', 'Asia/Jakarta', base)).toBeNull();
  });

  it('unwraps backticks around Discord user, role, and channel mentions', () => {
    expect(unwrapDiscordMentions('Halo `<@463834579799638056>` cek `<#123456>` ya!')).toBe(
      'Halo <@463834579799638056> cek <#123456> ya!',
    );
    expect(unwrapDiscordMentions('Jangan sentuh `const x = 1` biasa')).toBe(
      'Jangan sentuh `const x = 1` biasa',
    );
  });

  it('learns multiple durable memories from bulk text/channel transcripts', async () => {
    const dbCtx = await createDatabase('file::memory:');
    try {
      const env = loadEnv(
        { GROQ_API_KEY: 'test-key', NODE_ENV: 'test', LOG_LEVEL: 'silent' },
        { loadFile: false },
      );
      const configManager = new ConfigManager(resolve(process.cwd(), 'config'));
      const logger = createLogger({ level: 'silent', isDev: false });
      const usersRepo = new UsersRepository(dbCtx.db);
      const memoriesRepo = new MemoriesRepository(dbCtx.db);
      await usersRepo.upsert({ id: 'owner-1', displayName: 'Trainer', role: 'OWNER' });

      const mockExec: TextExecutor = async () => ({
        text: JSON.stringify({
          memories: [
            {
              category: 'preference',
              content: 'Brand palette utama memakai crimson #DC2626 dan emas #F59E0B',
              importance: 5,
            },
            {
              category: 'project',
              content: 'Kampanye Grand Sale berjalan setiap akhir tahun',
              importance: 4,
            },
          ],
        }),
        inputTokens: 40,
        outputTokens: 30,
      });

      const router = new LlmRouter(
        configManager,
        new ProviderFactory(env),
        new QuotaTracker(dbCtx.db),
        logger,
        mockExec,
      );
      const learner = new MemoryLearner(router, memoriesRepo, usersRepo, logger);

      const res = await learner.learnFromBulkText({
        userId: 'owner-1',
        sourceLabel: 'Brand Guideline',
        text: 'Warna utama kita crimson #DC2626 dan emas #F59E0B. Kampanye Grand Sale akhir tahun.',
        scope: 'owner_private',
      });

      expect(res.created).toBe(2);
      expect(res.items).toHaveLength(2);
      const stored = await memoriesRepo.listScoped({ allowedScopes: ['owner_private'] });
      expect(stored).toHaveLength(2);
    } finally {
      dbCtx.close();
    }
  });
});
