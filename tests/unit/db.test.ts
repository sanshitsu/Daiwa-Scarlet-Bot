import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createDatabase } from '../../src/db/client.js';
import { tasks, users } from '../../src/db/schema.js';

describe('SQLite + Drizzle Database Bootstrap', () => {
  it('creates all tables in memory and supports typed CRUD', async () => {
    const ctx = await createDatabase('file::memory:');
    try {
      const now = Date.now();
      await ctx.db.insert(users).values({
        id: 'owner-1',
        displayName: 'Rivaldo',
        role: 'OWNER',
        createdAt: now,
        lastSeenAt: now,
      });

      const foundUsers = await ctx.db.select().from(users).where(eq(users.id, 'owner-1'));
      expect(foundUsers).toHaveLength(1);
      expect(foundUsers[0]?.role).toBe('OWNER');

      await ctx.db.insert(tasks).values({
        title: 'Selesaikan Phase 0 Daiwa Bot',
        priority: 'P1',
        isMit: 1,
        createdAt: now,
      });

      const foundTasks = await ctx.db.select().from(tasks);
      expect(foundTasks).toHaveLength(1);
      expect(foundTasks[0]?.title).toBe('Selesaikan Phase 0 Daiwa Bot');
    } finally {
      ctx.close();
    }
  });
});
