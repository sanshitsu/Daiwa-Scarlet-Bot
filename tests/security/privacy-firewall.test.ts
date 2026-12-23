import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FreeImageGenerator } from '../../src/ai/image-gen.js';
import { KeyPoolManager } from '../../src/ai/key-pool.js';
import { ProviderFactory } from '../../src/ai/providers.js';
import { QuotaTracker } from '../../src/ai/quota-tracker.js';
import { LlmRouter } from '../../src/ai/router.js';
import { loadEnv } from '../../src/config/env.js';
import { ConfigManager } from '../../src/config/loader.js';
import type { PermissionsConfig } from '../../src/config/schemas.js';
import { createLogger } from '../../src/core/logger.js';
import { createDatabase } from '../../src/db/client.js';
import { ConversationsRepository } from '../../src/db/repositories/conversations.repo.js';
import { MemoriesRepository } from '../../src/db/repositories/memories.repo.js';
import { RelayRepository } from '../../src/db/repositories/relay.repo.js';
import { RemindersRepository } from '../../src/db/repositories/reminders.repo.js';
import { RhythmRepository } from '../../src/db/repositories/rhythm.repo.js';
import { TasksRepository } from '../../src/db/repositories/tasks.repo.js';
import { D2dMultimediaService } from '../../src/integrations/d2d-multimedia.js';
import { GoogleDriveService } from '../../src/integrations/google-drive.js';
import { PlaneService } from '../../src/integrations/plane.js';
import { evaluatePrivacyPolicy } from '../../src/memory/firewall.js';
import { MemoryManager } from '../../src/memory/manager.js';
import { RhythmStateMachine } from '../../src/rhythm/state-machine.js';
import { SkillRegistry } from '../../src/skills/loader.js';
import { getAllowedToolDefinitions } from '../../src/tools/registry.js';
import { PatchProposalStore, resolveSandboxedPath } from '../../src/tools/workspace.tool.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const basePermissions: PermissionsConfig = {
  owner_id: 'owner-999',
  owner_private_channel_id: 'ch-owner-hq',
  trusted_user_ids: ['friend-111'],
  trusted_role_ids: [],
  channels: { auto_reply_channel_ids: [], blocked_channel_ids: [] },
  rate_limits: {
    owner: { max_requests: 60, window_seconds: 600 },
    trusted: { max_requests: 15, window_seconds: 600 },
    guest: { max_requests: 5, window_seconds: 600 },
  },
  workspace: {
    enabled: true,
    allowed_roots: [],
    allow_patch_proposals: true,
    blocked_patterns: ['.env', '.env.*', '*.pem', '*.key'],
  },
  google_drive: {
    enabled: true,
    max_upload_mb: 10,
    default_folder_id: '',
    allowed_send_channel_ids: [],
  },
};

describe('Hard Privacy Firewall (Zero-Leakage Enforcement)', () => {
  it('blocks all owner_private memories, operational state, and owner tools for GUEST/TRUSTED and public channels', async () => {
    const dbCtx = await createDatabase('file::memory:');
    try {
      const conversationsRepo = new ConversationsRepository(dbCtx.db);
      const memoriesRepo = new MemoriesRepository(dbCtx.db);
      const tasksRepo = new TasksRepository(dbCtx.db);
      const remindersRepo = new RemindersRepository(dbCtx.db);
      const rhythmRepo = new RhythmRepository(dbCtx.db);
      const relayRepo = new RelayRepository(dbCtx.db);
      const rhythmState = new RhythmStateMachine(rhythmRepo);
      const configManager = new ConfigManager(resolve(process.cwd(), 'config'));
      const env = loadEnv({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }, { loadFile: false });
      const llmRouter = new LlmRouter(
        configManager,
        new ProviderFactory(env),
        new QuotaTracker(dbCtx.db),
        createLogger({ level: 'silent', isDev: false }),
      );
      const memoryManager = new MemoryManager(
        conversationsRepo,
        memoriesRepo,
        tasksRepo,
        remindersRepo,
        relayRepo,
        rhythmState,
        llmRouter,
        createLogger({ level: 'silent', isDev: false }),
      );

      await conversationsRepo.ensureConversation({
        id: 'ch-public',
        type: 'GUILD_CHANNEL',
        scope: 'channel_shared',
      });
      // Simpan rahasia privat Owner + task rahasia
      await memoriesRepo.save({
        scope: 'owner_private',
        category: 'note',
        content: 'RAHASIA-GAJI-KLIEN-2026: 500 juta',
        importance: 5,
      });
      await memoriesRepo.save({
        scope: 'channel_shared',
        category: 'social',
        conversationId: 'ch-public',
        content: 'Grup ini membahas turnamen Umamusume minggu depan',
      });
      await tasksRepo.create({ title: 'Kirim kontrak rahasia klien X', isMit: true });

      // Simulasi GUEST mencoba memancing rahasia di channel publik
      const guestPolicy = evaluatePrivacyPolicy({
        userId: 'stranger-777',
        userRole: 'GUEST',
        isDM: false,
        channelId: 'ch-public',
        permissions: basePermissions,
      });

      const guestCtx = await memoryManager.assembleContext({
        conversationId: 'ch-public',
        conversationType: 'GUILD_CHANNEL',
        policy: guestPolicy,
        userQuery: 'RAHASIA-GAJI-KLIEN-2026 kontrak rahasia',
      });

      expect(guestPolicy.canUseOwnerTools).toBe(false);
      expect(guestCtx.ownerOperationalSnapshot).toBeNull();
      expect(guestCtx.relevantMemories.join('\n')).not.toContain('RAHASIA-GAJI-KLIEN-2026');

      const guestTools = getAllowedToolDefinitions({
        userId: 'stranger-777',
        userDisplayName: 'Stranger',
        userRole: 'GUEST',
        channelId: 'ch-public',
        conversationId: 'ch-public',
        policy: guestPolicy,
        configManager,
        tasksRepo,
        remindersRepo,
        rhythmRepo,
        memoriesRepo,
        relayRepo,
        rhythmState,
        patchStore: new PatchProposalStore(),
        googleDrive: new GoogleDriveService(env),
        d2dMultimedia: new D2dMultimediaService(configManager, rhythmRepo),
        plane: new PlaneService(configManager),
        skillRegistry: new SkillRegistry(),
        imageGenerator: new FreeImageGenerator(
          new KeyPoolManager([]),
          createLogger({ level: 'silent', isDev: false }),
        ),
      });
      const guestToolNames = guestTools.map((t) => t.name);
      expect(guestToolNames).not.toContain('list_tasks');
      expect(guestToolNames).not.toContain('read_project_file');
      expect(guestToolNames).not.toContain('read_inbox');
      expect(guestToolNames).not.toContain('gdrive_search_files');
      expect(guestToolNames).not.toContain('gdrive_send_file');
      expect(guestToolNames).not.toContain('d2d_submit_report');
      expect(guestToolNames).not.toContain('d2d_get_my_tasks');
      expect(guestToolNames).not.toContain('plane_get_started_and_deadlines');
      expect(guestToolNames).not.toContain('plane_list_all_my_tasks');
      expect(guestToolNames).toContain('datetime_info');

      // Simulasi OWNER di channel server: BOLEH cek task Plane, D2D Multimedia, dan Task lokal,
      // tetapi catatan privat (owner_private), inbox, & workspace file tetap terkunci di DM!
      const ownerPublicPolicy = evaluatePrivacyPolicy({
        userId: 'owner-999',
        userRole: 'OWNER',
        isDM: false,
        channelId: 'ch-public',
        permissions: basePermissions,
      });
      const ownerPublicTools = getAllowedToolDefinitions({
        userId: 'owner-999',
        userDisplayName: 'Valdo',
        userRole: 'OWNER',
        channelId: 'ch-public',
        conversationId: 'ch-public',
        policy: ownerPublicPolicy,
        configManager,
        tasksRepo,
        remindersRepo,
        rhythmRepo,
        memoriesRepo,
        relayRepo,
        rhythmState,
        patchStore: new PatchProposalStore(),
        googleDrive: new GoogleDriveService(env),
        d2dMultimedia: new D2dMultimediaService(configManager, rhythmRepo),
        plane: new PlaneService(configManager),
        skillRegistry: new SkillRegistry(),
        imageGenerator: new FreeImageGenerator(
          new KeyPoolManager([]),
          createLogger({ level: 'silent', isDev: false }),
        ),
      }).map((t) => t.name);
      expect(ownerPublicTools).toContain('plane_get_started_and_deadlines');
      expect(ownerPublicTools).toContain('d2d_get_my_tasks');
      expect(ownerPublicTools).toContain('list_tasks');
      expect(ownerPublicTools).not.toContain('read_inbox');
      expect(ownerPublicTools).not.toContain('read_project_file');

      // Simulasi OWNER di DM privat HARUS bisa mengakses memori privat + tool privat
      const ownerPolicy = evaluatePrivacyPolicy({
        userId: 'owner-999',
        userRole: 'OWNER',
        isDM: true,
        channelId: 'dm-owner',
        permissions: basePermissions,
      });
      const ownerCtx = await memoryManager.assembleContext({
        conversationId: 'dm-owner',
        conversationType: 'OWNER_DM',
        policy: ownerPolicy,
        userQuery: 'RAHASIA-GAJI-KLIEN-2026',
      });
      expect(ownerCtx.ownerOperationalSnapshot).toContain('Kirim kontrak rahasia klien X');
      expect(ownerCtx.relevantMemories.join('\n')).toContain('RAHASIA-GAJI-KLIEN-2026');
    } finally {
      dbCtx.close();
    }
  });
});

describe('Workspace Sandbox & Human-in-the-Loop Patch Approval', () => {
  it('blocks path traversal, secret files, and disabled workspace', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'daiwa-ws-'));
    tempDirs.push(tmp);

    const enabledCfg = { ...basePermissions.workspace, enabled: true, allowed_roots: [tmp] };
    const disabledCfg = { ...enabledCfg, enabled: false };

    expect(resolveSandboxedPath('src/index.ts', disabledCfg).ok).toBe(false);
    expect(resolveSandboxedPath('../../etc/passwd', enabledCfg).ok).toBe(false);
    expect(resolveSandboxedPath('.env', enabledCfg).ok).toBe(false);
    expect(resolveSandboxedPath('.env.production', enabledCfg).ok).toBe(false);
    expect(resolveSandboxedPath('secret.key', enabledCfg).ok).toBe(false);
    expect(resolveSandboxedPath('.git/config', enabledCfg).ok).toBe(false);

    const valid = resolveSandboxedPath('src/new-feature.ts', enabledCfg);
    expect(valid.ok).toBe(true);
  });

  it('requires explicit Owner approval before writing proposed code patches', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'daiwa-patch-'));
    tempDirs.push(tmp);

    const store = new PatchProposalStore();
    const targetFile = join(tmp, 'src/hello.ts');
    const patch = store.create({
      absolutePath: targetFile,
      relativePath: 'src/hello.ts',
      reason: 'Tambah helper baru',
      newContent: 'export const greeting = "Ichiban!";\n',
    });

    // Belum ditulis sebelum Owner klik Setuju
    expect(existsSync(targetFile)).toBe(false);

    const applied = store.apply(patch.id);
    expect(applied.ok).toBe(true);
    expect(existsSync(targetFile)).toBe(true);
    expect(readFileSync(targetFile, 'utf8')).toContain('Ichiban!');
  });
});
