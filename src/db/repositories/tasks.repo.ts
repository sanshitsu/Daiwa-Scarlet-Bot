import { and, desc, eq, inArray } from 'drizzle-orm';
import type { DaiwaDb } from '../client.js';
import { tasks } from '../schema.js';

export type TaskPriority = 'P1' | 'P2' | 'P3';
export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'DONE' | 'DROPPED';

export class TasksRepository {
  constructor(private readonly db: DaiwaDb) {}

  public async create(params: {
    title: string;
    description?: string;
    priority?: TaskPriority;
    isMit?: boolean;
    dueAt?: number | null;
  }) {
    const inserted = await this.db
      .insert(tasks)
      .values({
        title: params.title.trim(),
        description: params.description?.trim() ?? null,
        priority: params.priority ?? 'P2',
        status: 'TODO',
        isMit: params.isMit ? 1 : 0,
        dueAt: params.dueAt ?? null,
        createdAt: Date.now(),
      })
      .returning();
    if (!inserted[0]) throw new Error('Gagal membuat tugas');
    return inserted[0];
  }

  public async listOpen(limit = 30) {
    return this.db
      .select()
      .from(tasks)
      .where(inArray(tasks.status, ['TODO', 'IN_PROGRESS']))
      .orderBy(desc(tasks.isMit), tasks.priority, desc(tasks.createdAt))
      .limit(limit);
  }

  public async listMits() {
    return this.db
      .select()
      .from(tasks)
      .where(and(eq(tasks.isMit, 1), inArray(tasks.status, ['TODO', 'IN_PROGRESS'])))
      .orderBy(tasks.priority, desc(tasks.createdAt));
  }

  public async findById(id: number) {
    const rows = await this.db.select().from(tasks).where(eq(tasks.id, id));
    return rows[0] ?? null;
  }

  public async markStatus(id: number, status: TaskStatus) {
    const completedAt = status === 'DONE' ? Date.now() : null;
    const updated = await this.db
      .update(tasks)
      .set({ status, completedAt })
      .where(eq(tasks.id, id))
      .returning();
    return updated[0] ?? null;
  }

  public async setMit(id: number, isMit: boolean) {
    const updated = await this.db
      .update(tasks)
      .set({ isMit: isMit ? 1 : 0 })
      .where(eq(tasks.id, id))
      .returning();
    return updated[0] ?? null;
  }

  public async reschedule(id: number, dueAt: number | null) {
    const updated = await this.db.update(tasks).set({ dueAt }).where(eq(tasks.id, id)).returning();
    return updated[0] ?? null;
  }

  public async countCompletedSince(sinceMs: number): Promise<number> {
    const rows = await this.db
      .select({ id: tasks.id, completedAt: tasks.completedAt })
      .from(tasks)
      .where(eq(tasks.status, 'DONE'));
    return rows.filter((r) => (r.completedAt ?? 0) >= sinceMs).length;
  }
}
