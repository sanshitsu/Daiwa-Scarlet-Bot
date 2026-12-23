import type { RhythmRepository } from '../db/repositories/rhythm.repo.js';
import type { TasksRepository } from '../db/repositories/tasks.repo.js';
import { getLocalHourMinute } from '../persona/mood.js';

export interface WeeklyReportSummary {
  totalFocusMinutes: number;
  completedSessions: number;
  totalSessions: number;
  completionRatePct: number;
  tasksCompleted: number;
  peakFocusHourLabel: string;
  habits: Array<{ name: string; currentStreak: number; bestStreak: number }>;
}

export async function generateWeeklyAnalytics(params: {
  rhythmRepo: RhythmRepository;
  tasksRepo: TasksRepository;
  timezone: string;
  days?: number;
}): Promise<WeeklyReportSummary> {
  const days = params.days ?? 7;
  const sinceMs = Date.now() - days * 86_400_000;

  const [sessions, tasksCompleted, habits] = await Promise.all([
    params.rhythmRepo.listSessionsSince(sinceMs),
    params.tasksRepo.countCompletedSince(sinceMs),
    params.rhythmRepo.listActiveHabits(),
  ]);

  const workSessions = sessions.filter((s) => s.mode !== 'SHORT_BREAK');
  const completed = workSessions.filter((s) => s.status === 'COMPLETED');
  const totalFocusMinutes = workSessions.reduce(
    (sum, s) => sum + (s.actualMinutes ?? (s.status === 'COMPLETED' ? s.plannedMinutes : 0)),
    0,
  );

  const hourBuckets = new Map<number, number>();
  for (const s of workSessions) {
    const { hour } = getLocalHourMinute(new Date(s.startedAt), params.timezone);
    hourBuckets.set(hour, (hourBuckets.get(hour) ?? 0) + (s.actualMinutes ?? s.plannedMinutes));
  }

  let peakHour: number | null = null;
  let peakMinutes = 0;
  for (const [hour, mins] of hourBuckets.entries()) {
    if (mins > peakMinutes) {
      peakMinutes = mins;
      peakHour = hour;
    }
  }

  const peakFocusHourLabel =
    peakHour !== null
      ? `${String(peakHour).padStart(2, '0')}:00–${String((peakHour + 1) % 24).padStart(2, '0')}:00`
      : 'Belum cukup data';

  const completionRatePct =
    workSessions.length > 0 ? Math.round((completed.length / workSessions.length) * 100) : 0;

  return {
    totalFocusMinutes,
    completedSessions: completed.length,
    totalSessions: workSessions.length,
    completionRatePct,
    tasksCompleted,
    peakFocusHourLabel,
    habits: habits.map((h) => ({
      name: h.name,
      currentStreak: h.currentStreak,
      bestStreak: h.bestStreak,
    })),
  };
}
