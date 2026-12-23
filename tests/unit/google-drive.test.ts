import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FreeImageGenerator } from '../../src/ai/image-gen.js';
import { KeyPoolManager } from '../../src/ai/key-pool.js';
import { loadEnv } from '../../src/config/env.js';
import { ConfigManager } from '../../src/config/loader.js';
import { createLogger } from '../../src/core/logger.js';
import { createDatabase } from '../../src/db/client.js';
import {
  MemoriesRepository,
  RelayRepository,
  RemindersRepository,
  RhythmRepository,
  TasksRepository,
} from '../../src/db/repositories/index.js';
import { D2dMultimediaService } from '../../src/integrations/d2d-multimedia.js';
import { escapeDriveQueryValue, GoogleDriveService } from '../../src/integrations/google-drive.js';
import { PlaneService } from '../../src/integrations/plane.js';
import { evaluatePrivacyPolicy } from '../../src/memory/firewall.js';
import { RhythmStateMachine } from '../../src/rhythm/state-machine.js';
import { SkillRegistry } from '../../src/skills/loader.js';
import { googleDriveTools } from '../../src/tools/plugins/google-drive.plugin.js';
import { PatchProposalStore } from '../../src/tools/workspace.tool.js';

describe('Google Drive Integration & Plugin Tools', () => {
  it('escapes Drive query quotes and searches/exports Google Docs cleanly', async () => {
    const env = loadEnv({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }, { loadFile: false });
    expect(escapeDriveQueryValue("Poster 'Kyou' 2026")).toBe("Poster \\'Kyou\\' 2026");

    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      requestedUrls.push(url);

      if (url.includes('/files?')) {
        return new Response(
          JSON.stringify({
            files: [
              {
                id: 'doc-123',
                name: 'Brief Kampanye Nataru',
                mimeType: 'application/vnd.google-apps.document',
                modifiedTime: '2026-12-23T10:00:00Z',
                webViewLink: 'https://docs.google.com/document/d/doc-123',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.includes('/files/doc-123/export')) {
        return new Response(Buffer.from('%PDF-1.7 mock pdf content'), {
          status: 200,
          headers: { 'content-type': 'application/pdf' },
        });
      }

      if (url.includes('/files/doc-123?')) {
        return new Response(
          JSON.stringify({
            id: 'doc-123',
            name: 'Brief Kampanye Nataru',
            mimeType: 'application/vnd.google-apps.document',
            webViewLink: 'https://docs.google.com/document/d/doc-123',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      return new Response('Not found', { status: 404 });
    };

    const drive = new GoogleDriveService(env, {
      tokenProvider: async () => 'mock-access-token',
      fetchImpl: mockFetch,
    });

    const results = await drive.searchFiles({ query: 'Nataru', folderId: 'folder-abc' });
    expect(results).toHaveLength(1);
    expect(results[0]?.id).toBe('doc-123');
    expect(requestedUrls[0]).toContain('folder-abc');

    const downloaded = await drive.downloadFile('doc-123', 10 * 1024 * 1024);
    expect(downloaded.ok).toBe(true);
    if (downloaded.ok) {
      expect(downloaded.filename).toBe('Brief Kampanye Nataru.pdf');
      expect(downloaded.exportedFromGoogleApp).toBe(true);
      expect(downloaded.buffer.toString('utf8')).toContain('%PDF-1.7');
    }
  });

  it('guards against oversized files (>maxBytes) and returns webViewLink fallback', async () => {
    const env = loadEnv({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }, { loadFile: false });
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          id: 'psd-999',
          name: 'Master Banner.psd',
          mimeType: 'image/vnd.adobe.photoshop',
          size: String(45 * 1024 * 1024), // 45 MB
          webViewLink: 'https://drive.google.com/file/d/psd-999/view',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );

    const drive = new GoogleDriveService(env, {
      tokenProvider: async () => 'mock-token',
      fetchImpl: mockFetch,
    });

    const res = await drive.downloadFile('psd-999', 10 * 1024 * 1024);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.tooLarge).toBe(true);
      expect(res.metadata?.webViewLink).toBe('https://drive.google.com/file/d/psd-999/view');
    }
  });

  it('delivers Drive files via gdrive_send_file tool to Owner DM', async () => {
    const dbCtx = await createDatabase('file::memory:');
    try {
      const env = loadEnv({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }, { loadFile: false });
      const configManager = new ConfigManager(resolve(process.cwd(), 'config'));
      const mockFetch: typeof fetch = async (input) => {
        const url = String(input);
        if (url.includes('alt=media')) {
          return new Response(Buffer.from('PNGDATA'), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            id: 'img-1',
            name: 'Logo Final.png',
            mimeType: 'image/png',
            size: '7',
            webViewLink: 'https://drive.google.com/file/d/img-1/view',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      };

      const drive = new GoogleDriveService(env, {
        tokenProvider: async () => 'mock-token',
        fetchImpl: mockFetch,
      });

      const sendTool = googleDriveTools.find((t) => t.name === 'gdrive_send_file');
      expect(sendTool).toBeDefined();

      let deliveredFile = '';
      const perms = { ...configManager.get().permissions, owner_id: 'owner-1' };
      const policy = evaluatePrivacyPolicy({
        userId: 'owner-1',
        userRole: 'OWNER',
        isDM: true,
        channelId: 'dm-1',
        permissions: perms,
      });

      const res = await sendTool?.execute(
        { fileId: 'img-1', destination: 'OWNER_DM' },
        {
          userId: 'owner-1',
          userDisplayName: 'Rivaldo',
          userRole: 'OWNER',
          channelId: 'dm-1',
          conversationId: 'dm-1',
          policy,
          configManager,
          tasksRepo: new TasksRepository(dbCtx.db),
          remindersRepo: new RemindersRepository(dbCtx.db),
          rhythmRepo: new RhythmRepository(dbCtx.db),
          memoriesRepo: new MemoriesRepository(dbCtx.db),
          relayRepo: new RelayRepository(dbCtx.db),
          rhythmState: new RhythmStateMachine(new RhythmRepository(dbCtx.db)),
          patchStore: new PatchProposalStore(),
          googleDrive: drive,
          d2dMultimedia: new D2dMultimediaService(configManager, new RhythmRepository(dbCtx.db)),
          plane: new PlaneService(configManager),
          skillRegistry: new SkillRegistry(),
          imageGenerator: new FreeImageGenerator(
            new KeyPoolManager([]),
            createLogger({ level: 'silent', isDev: false }),
          ),
          deliverFileToDiscord: async (p) => {
            deliveredFile = p.filename;
            return { ok: true, targetLabel: 'DM Trainer' };
          },
        },
      );

      expect(res?.ok).toBe(true);
      expect(deliveredFile).toBe('Logo Final.png');
    } finally {
      dbCtx.close();
    }
  });
});
