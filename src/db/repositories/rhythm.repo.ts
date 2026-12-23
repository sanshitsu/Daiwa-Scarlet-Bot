import { desc, eq, gte } from 'drizzle-orm';
import type { DaiwaDb } from '../client.js';
import { botState, habitLogs, habits, rhythmSessions } from '../schema.js';

export type EnergyRating = 'ON_FIRE' | 'STABLE' | 'LOW' | 'STUCK';

export class RhythmRepository {
  constructor(private readonly db: DaiwaDb) {}

  public async startSession(params: {
    mode: 'DEEP_WORK' | 'SHORT_BREAK' | 'POMODORO';
    plannedMinutes: number;
    taskId?: number | null;
  }) {
    const inserted = await this.db
      .insert(rhythmSessions)
      .values({
        taskId: params.taskId ?? null,
        mode: params.mode,
        plannedMinutes: params.plannedMinutes,
        status: 'RUNNING',
        startedAt: Date.now(),
      })
      .returning();
    if (!inserted[0]) throw new Error('Gagal memulai sesi fokus');
    return inserted[0];
  }

  public async getRunningSession() {
    const rows = await this.db
      .select()
      .from(rhythmSessions)
      .where(eq(rhythmSessions.status, 'RUNNING'))
      .orderBy(desc(rhythmSessions.startedAt))
      .limit(1);
    return rows[0] ?? null;
  }

  public async finishSession(
    id: number,
    status: 'COMPLETED' | 'INTERRUPTED' | 'ABANDONED',
    blockerNote?: string,
  ) {
    const rows = await this.db.select().from(rhythmSessions).where(eq(rhythmSessions.id, id));
    const current = rows[0];
    if (!current) return null;

    const now = Date.now();
    const actualMinutes = Math.max(1, Math.round((now - current.startedAt) / 60_000));
    const updated = await this.db
      .update(rhythmSessions)
      .set({
        status,
        actualMinutes,
        blockerNote: blockerNote ?? current.blockerNote,
        endedAt: now,
      })
      .where(eq(rhythmSessions.id, id))
      .returning();
    return updated[0] ?? null;
  }

  public async extendSession(id: number, extraMinutes: number) {
    const rows = await this.db.select().from(rhythmSessions).where(eq(rhythmSessions.id, id));
    const current = rows[0];
    if (!current) return null;

    const updated = await this.db
      .update(rhythmSessions)
      .set({ plannedMinutes: current.plannedMinutes + extraMinutes })
      .where(eq(rhythmSessions.id, id))
      .returning();
    return updated[0] ?? null;
  }

  public async logEnergyRating(rating: EnergyRating): Promise<void> {
    const latest = await this.db
      .select()
      .from(rhythmSessions)
      .orderBy(desc(rhythmSessions.startedAt))
      .limit(1);
    if (latest[0]) {
      await this.db
        .update(rhythmSessions)
        .set({ energyRating: rating })
        .where(eq(rhythmSessions.id, latest[0].id));
    }
    await this.setState('last_energy_rating', rating);
  }

  public async listSessionsSince(sinceMs: number) {
    return this.db
      .select()
      .from(rhythmSessions)
      .where(gte(rhythmSessions.startedAt, sinceMs))
      .orderBy(desc(rhythmSessions.startedAt));
  }

  public async logHabit(name: string, dateKey: string) {
    const existing = await this.db.select().from(habits).where(eq(habits.name, name.trim()));
    let habit = existing[0];
    if (!habit) {
      const inserted = await this.db
        .insert(habits)
        .values({
          name: name.trim(),
          scheduleCron: '0 9 * * *',
          currentStreak: 0,
          bestStreak: 0,
          active: 1,
          createdAt: Date.now(),
        })
        .returning();
      if (!inserted[0]) throw new Error('Gagal membuat habit');
      habit = inserted[0];
    }

    const nextStreak = habit.currentStreak + 1;
    const bestStreak = Math.max(habit.bestStreak, nextStreak);
    await this.db
      .update(habits)
      .set({ currentStreak: nextStreak, bestStreak })
      .where(eq(habits.id, habit.id));

    await this.db.insert(habitLogs).values({
      habitId: habit.id,
      dateKey,
      status: 'DONE',
      createdAt: Date.now(),
    });

    return { name: habit.name, currentStreak: nextStreak, bestStreak };
  }

  public async listActiveHabits() {
    return this.db.select().from(habits).where(eq(habits.active, 1));
  }

  public async setState(key: string, value: string): Promise<void> {
    const now = Date.now();
    const existing = await this.db.select().from(botState).where(eq(botState.key, key));
    if (existing.length > 0) {
      await this.db.update(botState).set({ value, updatedAt: now }).where(eq(botState.key, key));
      return;
    }
    await this.db.insert(botState).values({ key, value, updatedAt: now });
  }

  public async getState(key: string): Promise<string | null> {
    const rows = await this.db.select().from(botState).where(eq(botState.key, key));
    return rows[0]?.value ?? null;
  }
}
