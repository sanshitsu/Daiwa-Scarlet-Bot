import { desc, eq } from 'drizzle-orm';
import type { DaiwaDb } from '../client.js';
import { relayInbox, users } from '../schema.js';

export class RelayRepository {
  constructor(private readonly db: DaiwaDb) {}

  public async createMessage(params: {
    fromUserId: string;
    sourceChannelId: string;
    summary: string;
    rawMessage: string;
  }) {
    const inserted = await this.db
      .insert(relayInbox)
      .values({
        fromUserId: params.fromUserId,
        sourceChannelId: params.sourceChannelId,
        summary: params.summary.trim(),
        rawMessage: params.rawMessage.trim(),
        isRead: 0,
        createdAt: Date.now(),
      })
      .returning();
    if (!inserted[0]) throw new Error('Gagal menyimpan pesan relay');
    return inserted[0];
  }

  public async listUnread(limit = 20) {
    const rows = await this.db
      .select({
        id: relayInbox.id,
        fromUserId: relayInbox.fromUserId,
        fromDisplayName: users.displayName,
        sourceChannelId: relayInbox.sourceChannelId,
        summary: relayInbox.summary,
        rawMessage: relayInbox.rawMessage,
        createdAt: relayInbox.createdAt,
      })
      .from(relayInbox)
      .leftJoin(users, eq(relayInbox.fromUserId, users.id))
      .where(eq(relayInbox.isRead, 0))
      .orderBy(desc(relayInbox.createdAt))
      .limit(limit);
    return rows;
  }

  public async markAllRead(): Promise<number> {
    const updated = await this.db
      .update(relayInbox)
      .set({ isRead: 1 })
      .where(eq(relayInbox.isRead, 0))
      .returning({ id: relayInbox.id });
    return updated.length;
  }
}
