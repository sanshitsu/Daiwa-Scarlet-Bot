import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadAppConfig } from '../../src/config/loader.js';
import { createDatabase } from '../../src/db/client.js';
import { RelayRepository } from '../../src/db/repositories/relay.repo.js';
import { RhythmRepository } from '../../src/db/repositories/rhythm.repo.js';
import { TasksRepository } from '../../src/db/repositories/tasks.repo.js';
import { UsersRepository } from '../../src/db/repositories/users.repo.js';
import { compileDaiwaSystemPrompt } from '../../src/persona/compiler.js';
import { evaluateDaiwaMood } from '../../src/persona/mood.js';
import { generateWeeklyAnalytics } from '../../src/rhythm/analytics.js';
import { isWithinQuietHours, RhythmStateMachine } from '../../src/rhythm/state-machine.js';

describe('Work-Rhythm Engine, Restart Recovery & Analytics', () => {
  it('persists focus sessions across restarts and computes weekly analytics', async () => {
    const dbCtx = await createDatabase('file::memory:');
    try {
      const rhythmRepo = new RhythmRepository(dbCtx.db);
      const tasksRepo = new TasksRepository(dbCtx.db);

      const sm1 = new RhythmStateMachine(rhythmRepo);
      await sm1.startFocus({ minutes: 50, label: 'Build Phase 3 Rhythm Engine' });
      expect(sm1.getPhase()).toBe('DEEP_WORK');

      // Simulasi bot restart: instance baru harus memulihkan sesi aktif dari SQLite
      const sm2 = new RhythmStateMachine(rhythmRepo);
      await sm2.restoreFromDb();
      expect(sm2.getActiveFocus()?.label).toBe('Build Phase 3 Rhythm Engine');
      expect(sm2.getPhase()).toBe('DEEP_WORK');

      await sm2.extendFocus(10);
      expect(sm2.getActiveFocus()?.plannedMinutes).toBe(60);

      const finished = await sm2.finishFocus('COMPLETED');
      expect(finished?.label).toBe('Build Phase 3 Rhythm Engine');
      expect(sm2.getPhase()).toBe('IDLE');

      const task = await tasksRepo.create({ title: 'Review PR', isMit: true });
      await tasksRepo.markStatus(task.id, 'DONE');
      await rhythmRepo.logHabit('Minum 2L Air', '2026-12-23');

      const report = await generateWeeklyAnalytics({
        rhythmRepo,
        tasksRepo,
        timezone: 'Asia/Jakarta',
      });
      expect(report.completedSessions).toBe(1);
      expect(report.completionRatePct).toBe(100);
      expect(report.tasksCompleted).toBe(1);
      expect(report.habits[0]?.currentStreak).toBe(1);
    } finally {
      dbCtx.close();
    }
  });

  it('evaluates midnight-crossing quiet hours and Daiwa mood accurately', () => {
    const cfg = loadAppConfig(resolve(process.cwd(), 'config'));
    // 23:45 WIB (16:45 UTC) berada di dalam quiet hours 23:30 - 07:30 WIB
    const lateNightUtc = new Date('2026-12-23T16:45:00.000Z');
    const middayUtc = new Date('2026-12-23T06:00:00.000Z'); // 13:00 WIB

    expect(isWithinQuietHours(cfg.rhythm, lateNightUtc)).toBe(true);
    expect(isWithinQuietHours(cfg.rhythm, middayUtc)).toBe(false);

    expect(
      evaluateDaiwaMood({
        isOwnerPrivate: true,
        isFocusRunning: false,
        completedTasksToday: 0,
        rhythm: cfg.rhythm,
        now: lateNightUtc,
      }),
    ).toBe('CONCERNED_TSUNDERE');

    expect(
      evaluateDaiwaMood({
        isOwnerPrivate: false,
        isFocusRunning: true,
        completedTasksToday: 5,
        rhythm: cfg.rhythm,
        now: middayUtc,
      }),
    ).toBe('SOCIAL_PLAYFUL');

    const prompt = compileDaiwaSystemPrompt({
      persona: cfg.persona,
      mood: 'FOCUSED_STRICT',
      mode: 'coding_architect',
      speakerName: 'Rivaldo',
      speakerRole: 'OWNER',
      currentTimeIso: middayUtc.toISOString(),
      timezone: cfg.rhythm.timezone,
    });
    expect(prompt).toContain('Daiwa Scarlet');
    expect(prompt).toContain('ENGINEERING CO-PILOT');
  });

  it('stores and clears Secretary Relay messages cleanly', async () => {
    const dbCtx = await createDatabase('file::memory:');
    try {
      const usersRepo = new UsersRepository(dbCtx.db);
      const relayRepo = new RelayRepository(dbCtx.db);

      await usersRepo.upsert({ id: 'friend-1', displayName: 'Budi', role: 'TRUSTED' });
      await relayRepo.createMessage({
        fromUserId: 'friend-1',
        sourceChannelId: 'ch-dev',
        summary: 'Minta review desain UI jam 4 sore',
        rawMessage: 'Hei Trainer, nanti jam 4 sore bisa review desain UI ya!',
      });

      const unread = await relayRepo.listUnread();
      expect(unread).toHaveLength(1);
      expect(unread[0]?.fromDisplayName).toBe('Budi');

      const cleared = await relayRepo.markAllRead();
      expect(cleared).toBe(1);
      expect(await relayRepo.listUnread()).toHaveLength(0);
    } finally {
      dbCtx.close();
    }
  });
});
