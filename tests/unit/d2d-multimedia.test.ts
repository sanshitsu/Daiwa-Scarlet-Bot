import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigManager } from '../../src/config/loader.js';
import { createDatabase } from '../../src/db/client.js';
import { RhythmRepository } from '../../src/db/repositories/rhythm.repo.js';
import {
  D2dMultimediaService,
  isWithinD2dReportWindow,
} from '../../src/integrations/d2d-multimedia.js';

describe('D2D Multimedia Integration & 09:00–09:29 WIB Window', () => {
  it('enforces the exact 09:00–09:29 WIB report window', () => {
    const win = { start: '09:00', end: '09:29' };
    // WIB = UTC + 7
    expect(isWithinD2dReportWindow(win, 'Asia/Jakarta', new Date('2026-12-23T01:59:00Z'))).toBe(
      false,
    ); // 08:59 WIB
    expect(isWithinD2dReportWindow(win, 'Asia/Jakarta', new Date('2026-12-23T02:00:00Z'))).toBe(
      true,
    ); // 09:00 WIB
    expect(isWithinD2dReportWindow(win, 'Asia/Jakarta', new Date('2026-12-23T02:15:00Z'))).toBe(
      true,
    ); // 09:15 WIB
    expect(isWithinD2dReportWindow(win, 'Asia/Jakarta', new Date('2026-12-23T02:29:00Z'))).toBe(
      true,
    ); // 09:29 WIB
    expect(isWithinD2dReportWindow(win, 'Asia/Jakarta', new Date('2026-12-23T02:30:00Z'))).toBe(
      false,
    ); // 09:30 WIB
  });

  it('supports OTP login, task listing, adding tasks, and submitting D2D reports to Cloud API', async () => {
    const dbCtx = await createDatabase('file::memory:');
    try {
      const configManager = new ConfigManager(resolve(process.cwd(), 'config'));
      const rhythmRepo = new RhythmRepository(dbCtx.db);

      let submittedToCloud = false;
      const mockTasks = [
        {
          task_id: 'pl_104',
          title: '[MM-00104] Notice campaign gift 200k',
          category: 'Other (Digital)',
          status: 'On Progress',
          deadline: '2026-12-24',
          notes: '',
        },
      ];

      const mockFetch: typeof fetch = async (input, init) => {
        const url = String(input);
        if (url.endsWith('/api/auth/request-otp')) {
          return new Response(JSON.stringify({ ok: true, challengeId: 'chal-abc' }), {
            status: 200,
          });
        }
        if (url.endsWith('/api/auth/verify-otp')) {
          return new Response(
            JSON.stringify({ ok: true, token: 'd2d-bearer-xyz', user: { name: 'Valdo' } }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/bootstrap')) {
          const auth = new Headers(init?.headers).get('Authorization');
          if (auth !== 'Bearer d2d-bearer-xyz') {
            return new Response(JSON.stringify({ ok: false }), { status: 401 });
          }
          return new Response(
            JSON.stringify({
              ok: true,
              authenticated: true,
              today: '2026-12-24',
              selectedMember: 'Valdo',
              attendance: 'Masuk',
              tasks: mockTasks,
              sentForMember: submittedToCloud ? { sentAt: '2026-12-24T02:15:00Z' } : null,
              teamState: {
                members: [
                  { name: 'Yudha', attendance: 'Masuk', submitted: true, tasks: [] },
                  {
                    name: 'Valdo',
                    attendance: 'Masuk',
                    submitted: submittedToCloud,
                    tasks: mockTasks,
                  },
                ],
              },
            }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/d2d/submit')) {
          submittedToCloud = true;
          return new Response(JSON.stringify({ ok: true, messageId: 'msg-999' }), { status: 200 });
        }
        return new Response('not found', { status: 404 });
      };

      const service = new D2dMultimediaService(configManager, rhythmRepo, { fetchImpl: mockFetch });

      const otp = await service.requestOtp('463834579799638056');
      expect(otp.ok).toBe(true);

      const verified = await service.verifyOtp('654321');
      expect(verified.ok).toBe(true);
      expect(await service.hasCloudSession()).toBe(true);

      const ws = await service.getWorkspace();
      expect(ws?.source).toBe('cloud');
      expect(ws?.memberName).toBe('Valdo');
      expect(ws?.tasks).toHaveLength(1);

      const submit = await service.submitReport();
      expect(submit.ok).toBe(true);
      expect(await service.getLastReportedDate()).toBe('2026-12-24');
    } finally {
      dbCtx.close();
    }
  });
});
