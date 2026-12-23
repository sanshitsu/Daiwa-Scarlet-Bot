import { desc, eq } from 'drizzle-orm';
import type { DaiwaDb } from '../client.js';
import { conversations, messages } from '../schema.js';

export type ConversationType = 'OWNER_DM' | 'GUILD_CHANNEL' | 'THREAD';
export type MemoryScope = 'owner_private' | 'channel_shared' | 'user_public';

export class ConversationsRepository {
  constructor(private readonly db: DaiwaDb) {}

  public async ensureConversation(params: {
    id: string;
    type: ConversationType;
    scope: MemoryScope;
  }) {
    const existing = await this.db
      .select()
      .from(conversations)
      .where(eq(conversations.id, params.id));
    if (existing[0]) {
      return existing[0];
    }

    await this.db.insert(conversations).values({
      id: params.id,
      type: params.type,
      scope: params.scope,
    });

    const created = await this.db
      .select()
      .from(conversations)
      .where(eq(conversations.id, params.id));
    if (!created[0]) throw new Error(`Gagal membuat percakapan ${params.id}`);
    return created[0];
  }

  public async appendMessage(params: {
    conversationId: string;
    userId: string | null;
    role: 'user' | 'assistant' | 'system' | 'tool';
    content: string;
  }): Promise<number> {
    const tokenEstimate = Math.max(1, Math.ceil(params.content.length / 4));
    const inserted = await this.db
      .insert(messages)
      .values({
        conversationId: params.conversationId,
        userId: params.userId,
        role: params.role,
        content: params.content,
        tokenEstimate,
        createdAt: Date.now(),
      })
      .returning({ id: messages.id });
    return inserted[0]?.id ?? 0;
  }

  public async getRecentMessages(conversationId: string, limit = 12) {
    const rows = await this.db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(desc(messages.id))
      .limit(limit);
    return rows.reverse();
  }

  public async countMessages(conversationId: string): Promise<number> {
    const rows = await this.db
      .select({ id: messages.id })
      .from(messages)
      .where(eq(messages.conversationId, conversationId));
    return rows.length;
  }

  public async updateSummary(conversationId: string, summary: string): Promise<void> {
    await this.db
      .update(conversations)
      .set({
        rollingSummary: summary,
        summaryUpdatedAt: Date.now(),
      })
      .where(eq(conversations.id, conversationId));
  }

  public async wipeConversationMessages(conversationId: string): Promise<void> {
    await this.db.delete(messages).where(eq(messages.conversationId, conversationId));
    await this.db
      .update(conversations)
      .set({ rollingSummary: null, summaryUpdatedAt: null })
      .where(eq(conversations.id, conversationId));
  }
}
