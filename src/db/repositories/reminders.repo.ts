import { and, asc, eq, lte } from 'drizzle-orm';
import type { DaiwaDb } from '../client.js';
import { reminders } from '../schema.js';

export class RemindersRepository {
  constructor(private readonly db: DaiwaDb) {}

  public async create(params: {
    targetChannelId: string;
    message: string;
    nextRunAt: number;
    cronExpr?: string | null;
    isUrgent?: boolean;
  }) {
    const inserted = await this.db
      .insert(reminders)
      .values({
        targetChannelId: params.targetChannelId,
        message: params.message.trim(),
        cronExpr: params.cronExpr ?? null,
        nextRunAt: params.nextRunAt,
        isUrgent: params.isUrgent ? 1 : 0,
        status: 'ACTIVE',
        createdAt: Date.now(),
      })
      .returning();
    if (!inserted[0]) throw new Error('Gagal membuat pengingat');
    return inserted[0];
  }

  public async listActive(limit = 25) {
    return this.db
      .select()
      .from(reminders)
      .where(eq(reminders.status, 'ACTIVE'))
      .orderBy(asc(reminders.nextRunAt))
      .limit(limit);
  }

  public async findDue(nowMs = Date.now()) {
    return this.db
      .select()
      .from(reminders)
      .where(and(eq(reminders.status, 'ACTIVE'), lte(reminders.nextRunAt, nowMs)))
      .orderBy(asc(reminders.nextRunAt));
  }

  public async markFired(id: number, nextRunAt?: number) {
    if (nextRunAt !== undefined) {
      await this.db.update(reminders).set({ nextRunAt }).where(eq(reminders.id, id));
      return;
    }
    await this.db.update(reminders).set({ status: 'FIRED' }).where(eq(reminders.id, id));
  }

  public async cancel(id: number): Promise<boolean> {
    const updated = await this.db
      .update(reminders)
      .set({ status: 'CANCELLED' })
      .where(eq(reminders.id, id))
      .returning({ id: reminders.id });
    return updated.length > 0;
  }
}
