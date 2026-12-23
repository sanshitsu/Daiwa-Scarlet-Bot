import { eq } from 'drizzle-orm';
import type { DaiwaDb } from '../client.js';
import { users } from '../schema.js';

export type DbUserRole = 'OWNER' | 'TRUSTED' | 'GUEST';

export class UsersRepository {
  constructor(private readonly db: DaiwaDb) {}

  public async upsert(params: {
    id: string;
    displayName: string;
    role: DbUserRole;
    timezone?: string;
  }): Promise<void> {
    const now = Date.now();
    const existing = await this.db.select().from(users).where(eq(users.id, params.id));
    if (existing.length > 0) {
      await this.db
        .update(users)
        .set({
          displayName: params.displayName,
          role: params.role,
          lastSeenAt: now,
        })
        .where(eq(users.id, params.id));
      return;
    }

    await this.db.insert(users).values({
      id: params.id,
      displayName: params.displayName,
      role: params.role,
      timezone: params.timezone ?? 'Asia/Jakarta',
      createdAt: now,
      lastSeenAt: now,
    });
  }

  public async findById(id: string) {
    const rows = await this.db.select().from(users).where(eq(users.id, id));
    return rows[0] ?? null;
  }

  public async updatePersonaNote(id: string, note: string): Promise<void> {
    await this.db.update(users).set({ personaNote: note }).where(eq(users.id, id));
  }
}
