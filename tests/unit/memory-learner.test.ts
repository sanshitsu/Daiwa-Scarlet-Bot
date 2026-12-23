import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ProviderFactory } from '../../src/ai/providers.js';
import { QuotaTracker } from '../../src/ai/quota-tracker.js';
import { LlmRouter, type TextExecutor } from '../../src/ai/router.js';
import { loadEnv } from '../../src/config/env.js';
import { ConfigManager } from '../../src/config/loader.js';
import { createLogger } from '../../src/core/logger.js';
import { createDatabase } from '../../src/db/client.js';
import { ConversationsRepository } from '../../src/db/repositories/conversations.repo.js';
import { MemoriesRepository } from '../../src/db/repositories/memories.repo.js';
import { UsersRepository } from '../../src/db/repositories/users.repo.js';
import { evaluatePrivacyPolicy } from '../../src/memory/firewall.js';
import { MemoryLearner } from '../../src/memory/learner.js';

describe('Continuous Learning Memory Engine (MemoryLearner)', () => {
  it('skips trivial chatter without calling LLM to save free API quota', async () => {
    const dbCtx = await createDatabase('file::memory:');
    try {
      const env = loadEnv(
        { GROQ_API_KEY: 'test-key', NODE_ENV: 'test', LOG_LEVEL: 'silent' },
        { loadFile: false },
      );
      const configManager = new ConfigManager(resolve(process.cwd(), 'config'));
      const logger = createLogger({ level: 'silent', isDev: false });

      let llmCalls = 0;
      const mockExec: TextExecutor = async () => {
        llmCalls += 1;
        return { text: '{"memories":[]}', inputTokens: 1, outputTokens: 1 };
      };

      const router = new LlmRouter(
        configManager,
        new ProviderFactory(env),
        new QuotaTracker(dbCtx.db),
        logger,
        mockExec,
      );
      const learner = new MemoryLearner(
        router,
        new MemoriesRepository(dbCtx.db),
        new UsersRepository(dbCtx.db),
        logger,
      );

      const perms = configManager.get().permissions;
      const policy = evaluatePrivacyPolicy({
        userId: 'owner-1',
        userRole: 'OWNER',
        isDM: true,
        channelId: 'dm-1',
        permissions: { ...perms, owner_id: 'owner-1' },
      });

      const res = await learner.learnFromTurn({
        userId: 'owner-1',
        speakerName: 'Rivaldo',
        conversationId: 'dm-1',
        userMessage: 'oke makasih!',
        assistantReply: 'Sama-sama, Trainer!',
        policy,
      });

      expect(res.skipped).toBe(true);
      expect(llmCalls).toBe(0);

      // Pertanyaan rutin tanpa sinyal preferensi/koreksi juga harus di-skip agar hemat token
      const routineRes = await learner.learnFromTurn({
        userId: 'owner-1',
        speakerName: 'Valdo',
        conversationId: 'dm-1',
        userMessage: 'coba cek aku ada task apa untuk hari ini',
        assistantReply: 'Ini daftar task hari ini, Valdo!',
        policy,
      });
      expect(routineRes.skipped).toBe(true);
      expect(llmCalls).toBe(0);
    } finally {
      dbCtx.close();
    }
  });

  it('extracts Owner lessons/preferences and reinforces similar memories instead of duplicating', async () => {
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

      await usersRepo.upsert({ id: 'owner-1', displayName: 'Rivaldo', role: 'OWNER' });

      const mockExec: TextExecutor = async () => ({
        text: JSON.stringify({
          memories: [
            {
              category: 'preference',
              content:
                'Owner selalu memilih TypeScript strict dan validasi Zod untuk semua proyek baru',
              importance: 4,
            },
          ],
        }),
        inputTokens: 30,
        outputTokens: 20,
      });

      const router = new LlmRouter(
        configManager,
        new ProviderFactory(env),
        new QuotaTracker(dbCtx.db),
        logger,
        mockExec,
      );
      const learner = new MemoryLearner(router, memoriesRepo, usersRepo, logger);

      const perms = { ...configManager.get().permissions, owner_id: 'owner-1' };
      const policy = evaluatePrivacyPolicy({
        userId: 'owner-1',
        userRole: 'OWNER',
        isDM: true,
        channelId: 'dm-1',
        permissions: perms,
      });

      // Turn 1: menciptakan memori baru
      const first = await learner.learnFromTurn({
        userId: 'owner-1',
        speakerName: 'Rivaldo',
        conversationId: 'dm-1',
        userMessage: 'Ingat ya Daiwa, aku selalu pakai TypeScript strict dan Zod di proyek baru.',
        assistantReply: 'Siap Trainer, sudah kucatat!',
        policy,
      });
      expect(first.created).toBe(1);
      expect(first.reinforced).toBe(0);

      // Turn 2: informasi serupa -> harus reinforce (bukan duplikat) dan naikkan importance ke 5
      const second = await learner.learnFromTurn({
        userId: 'owner-1',
        speakerName: 'Rivaldo',
        conversationId: 'dm-1',
        userMessage: 'Pokoknya selalu pakai TypeScript strict dan Zod untuk proyek baru kita.',
        assistantReply: 'Paham, Trainer!',
        policy,
      });
      expect(second.created).toBe(0);
      expect(second.reinforced).toBe(1);

      const core = await memoriesRepo.getCoreLearnedMemories(['owner_private']);
      expect(core).toHaveLength(1);
      expect(core[0]?.importance).toBe(5);
    } finally {
      dbCtx.close();
    }
  });

  it('strictly isolates learned social memories from GUEST into channel_shared and updates speaker note', async () => {
    const dbCtx = await createDatabase('file::memory:');
    try {
      const env = loadEnv(
        { GROQ_API_KEY: 'test-key', NODE_ENV: 'test', LOG_LEVEL: 'silent' },
        { loadFile: false },
      );
      const configManager = new ConfigManager(resolve(process.cwd(), 'config'));
      const logger = createLogger({ level: 'silent', isDev: false });
      const usersRepo = new UsersRepository(dbCtx.db);
      const convRepo = new ConversationsRepository(dbCtx.db);
      const memoriesRepo = new MemoriesRepository(dbCtx.db);

      await usersRepo.upsert({ id: 'guest-5', displayName: 'Andi', role: 'GUEST' });
      await convRepo.ensureConversation({
        id: 'ch-lounge',
        type: 'GUILD_CHANNEL',
        scope: 'channel_shared',
      });

      const mockExec: TextExecutor = async () => ({
        text: JSON.stringify({
          memories: [
            {
              category: 'preference', // Meski LLM mengembalikan preference, learner WAJIB memaksa kategori 'social' & scope non-private
              content: 'Suka desain karakter anime dan main gitar',
              importance: 5,
            },
          ],
          speakerNote: 'Andi adalah illustrator hobi main gitar',
        }),
        inputTokens: 25,
        outputTokens: 20,
      });

      const router = new LlmRouter(
        configManager,
        new ProviderFactory(env),
        new QuotaTracker(dbCtx.db),
        logger,
        mockExec,
      );
      const learner = new MemoryLearner(router, memoriesRepo, usersRepo, logger);

      const perms = { ...configManager.get().permissions, owner_id: 'owner-1' };
      const guestPolicy = evaluatePrivacyPolicy({
        userId: 'guest-5',
        userRole: 'GUEST',
        isDM: false,
        channelId: 'ch-lounge',
        permissions: perms,
      });

      await learner.learnFromTurn({
        userId: 'guest-5',
        speakerName: 'Andi',
        conversationId: 'ch-lounge',
        userMessage:
          'Halo Daiwa, aku suka gambar karakter anime dan sering main gitar di akhir pekan.',
        assistantReply: 'Keren banget, Andi!',
        policy: guestPolicy,
      });

      const ownerPrivateOnly = await memoriesRepo.listScoped({ allowedScopes: ['owner_private'] });
      expect(ownerPrivateOnly).toHaveLength(0);

      const shared = await memoriesRepo.listScoped({
        allowedScopes: ['channel_shared'],
        conversationId: 'ch-lounge',
      });
      expect(shared).toHaveLength(1);
      expect(shared[0]?.category).toBe('social');
      expect(shared[0]?.importance).toBeLessThanOrEqual(3);

      const andi = await usersRepo.findById('guest-5');
      expect(andi?.personaNote).toContain('illustrator');
    } finally {
      dbCtx.close();
    }
  });
});
