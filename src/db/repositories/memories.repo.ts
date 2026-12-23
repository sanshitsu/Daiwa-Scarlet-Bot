import { and, desc, eq, inArray, lte } from 'drizzle-orm';
import type { DaiwaDb } from '../client.js';
import { memories } from '../schema.js';
import type { MemoryScope } from './conversations.repo.js';

export type MemoryCategory = 'fact' | 'preference' | 'project' | 'social' | 'note' | 'lesson';

export interface MemoryRecord {
  id: number;
  ownerUserId: string | null;
  conversationId: string | null;
  scope: MemoryScope;
  category: MemoryCategory;
  content: string;
  importance: number;
  createdAt: number;
  lastAccessedAt: number;
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\u00c0-\u024f\s]/gi, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2),
  );
}

function scoreMemoryMatch(queryTokens: Set<string>, mem: MemoryRecord, nowMs: number): number {
  const contentTokens = tokenize(mem.content);
  if (contentTokens.size === 0) return 0;

  let overlap = 0;
  for (const token of queryTokens) {
    if (contentTokens.has(token)) {
      overlap += 1;
    } else {
      for (const ct of contentTokens) {
        if (ct.includes(token) || token.includes(ct)) {
          overlap += 0.5;
          break;
        }
      }
    }
  }

  const lexicalScore = queryTokens.size > 0 ? overlap / queryTokens.size : 0;
  const importanceBoost = (mem.importance / 5) * 0.25;
  const ageDays = Math.max(0, (nowMs - mem.lastAccessedAt) / 86_400_000);
  const recencyBoost = (1 / (1 + ageDays / 14)) * 0.15;

  return lexicalScore + importanceBoost + recencyBoost;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export class MemoriesRepository {
  constructor(private readonly db: DaiwaDb) {}

  public async save(params: {
    ownerUserId?: string | null;
    conversationId?: string | null;
    scope: MemoryScope;
    category: MemoryCategory;
    content: string;
    importance?: number;
  }): Promise<number> {
    const now = Date.now();
    const inserted = await this.db
      .insert(memories)
      .values({
        ownerUserId: params.ownerUserId ?? null,
        conversationId: params.conversationId ?? null,
        scope: params.scope,
        category: params.category,
        content: params.content.trim(),
        importance: Math.min(5, Math.max(1, params.importance ?? 3)),
        createdAt: now,
        lastAccessedAt: now,
      })
      .returning({ id: memories.id });
    return inserted[0]?.id ?? 0;
  }

  /**
   * Menyimpan memori dengan deduplikasi & reinforcement otomatis:
   * - Jika sudah ada memori yang sangat mirip dalam scope yang sama, perkuat (naikkan importance & update konten bila lebih kaya).
   * - Jika benar-benar baru, simpan sebagai memori baru.
   */
  public async upsertLearnedMemory(params: {
    ownerUserId?: string | null;
    conversationId?: string | null;
    scope: MemoryScope;
    category: MemoryCategory;
    content: string;
    importance: number;
  }): Promise<{ id: number; action: 'created' | 'reinforced' }> {
    const cleaned = params.content.trim();
    const existing = await this.listScoped({
      allowedScopes: [params.scope],
      conversationId: params.conversationId ?? undefined,
      limit: 150,
    });

    const newTokens = tokenize(cleaned);
    let bestMatch: MemoryRecord | null = null;
    let bestSim = 0;

    for (const mem of existing) {
      const sim = jaccardSimilarity(newTokens, tokenize(mem.content));
      if (sim > bestSim) {
        bestSim = sim;
        bestMatch = mem;
      }
    }

    const now = Date.now();
    if (bestMatch && bestSim >= 0.6) {
      const boostedImportance = Math.min(5, Math.max(bestMatch.importance, params.importance) + 1);
      const nextContent = cleaned.length > bestMatch.content.length ? cleaned : bestMatch.content;
      await this.db
        .update(memories)
        .set({
          content: nextContent,
          importance: boostedImportance,
          lastAccessedAt: now,
        })
        .where(eq(memories.id, bestMatch.id));
      return { id: bestMatch.id, action: 'reinforced' };
    }

    const id = await this.save({
      ownerUserId: params.ownerUserId,
      conversationId: params.conversationId,
      scope: params.scope,
      category: params.category,
      content: cleaned,
      importance: params.importance,
    });
    return { id, action: 'created' };
  }

  public async getCoreLearnedMemories(
    allowedScopes: MemoryScope[],
    limit = 8,
  ): Promise<MemoryRecord[]> {
    if (allowedScopes.length === 0) return [];
    const rows = await this.db
      .select()
      .from(memories)
      .where(
        and(
          inArray(memories.scope, allowedScopes),
          inArray(memories.category, ['preference', 'lesson', 'project']),
        ),
      )
      .orderBy(desc(memories.importance), desc(memories.lastAccessedAt))
      .limit(limit);

    return rows.map((r) => ({
      id: r.id,
      ownerUserId: r.ownerUserId,
      conversationId: r.conversationId,
      scope: r.scope as MemoryScope,
      category: r.category as MemoryCategory,
      content: r.content,
      importance: r.importance,
      createdAt: r.createdAt,
      lastAccessedAt: r.lastAccessedAt,
    }));
  }

  public async getStats(): Promise<{
    total: number;
    byCategory: Record<string, number>;
    byScope: Record<string, number>;
  }> {
    const rows = await this.db
      .select({ category: memories.category, scope: memories.scope })
      .from(memories);
    const byCategory: Record<string, number> = {};
    const byScope: Record<string, number> = {};
    for (const r of rows) {
      byCategory[r.category] = (byCategory[r.category] ?? 0) + 1;
      byScope[r.scope] = (byScope[r.scope] ?? 0) + 1;
    }
    return { total: rows.length, byCategory, byScope };
  }

  public async pruneStaleLowImportance(maxAgeDays = 90): Promise<number> {
    const cutoff = Date.now() - maxAgeDays * 86_400_000;
    const deleted = await this.db
      .delete(memories)
      .where(and(lte(memories.importance, 1), lte(memories.lastAccessedAt, cutoff)))
      .returning({ id: memories.id });
    return deleted.length;
  }

  public async listScoped(params: {
    allowedScopes: MemoryScope[];
    category?: MemoryCategory;
    conversationId?: string;
    limit?: number;
  }): Promise<MemoryRecord[]> {
    if (params.allowedScopes.length === 0) return [];

    const conditions = [inArray(memories.scope, params.allowedScopes)];
    if (params.category) {
      conditions.push(eq(memories.category, params.category));
    }

    const rows = await this.db
      .select()
      .from(memories)
      .where(and(...conditions))
      .orderBy(desc(memories.importance), desc(memories.lastAccessedAt))
      .limit(params.limit ?? 50);

    return rows
      .filter((row) => {
        if (row.scope === 'channel_shared' && params.conversationId) {
          return row.conversationId === params.conversationId || row.conversationId === null;
        }
        return true;
      })
      .map((r) => ({
        id: r.id,
        ownerUserId: r.ownerUserId,
        conversationId: r.conversationId,
        scope: r.scope as MemoryScope,
        category: r.category as MemoryCategory,
        content: r.content,
        importance: r.importance,
        createdAt: r.createdAt,
        lastAccessedAt: r.lastAccessedAt,
      }));
  }

  public async searchScoped(params: {
    query: string;
    allowedScopes: MemoryScope[];
    conversationId?: string;
    category?: MemoryCategory;
    limit?: number;
  }): Promise<MemoryRecord[]> {
    const candidates = await this.listScoped({
      allowedScopes: params.allowedScopes,
      conversationId: params.conversationId,
      category: params.category,
      limit: 200,
    });

    if (candidates.length === 0) return [];
    const queryTokens = tokenize(params.query);
    const now = Date.now();

    const ranked = candidates
      .map((mem) => ({ mem, score: scoreMemoryMatch(queryTokens, mem, now) }))
      .filter((item) => (queryTokens.size > 0 ? item.score > 0.25 : true))
      .sort((a, b) => b.score - a.score)
      .slice(0, params.limit ?? 8)
      .map((item) => item.mem);

    if (ranked.length > 0) {
      await this.db
        .update(memories)
        .set({ lastAccessedAt: now })
        .where(
          inArray(
            memories.id,
            ranked.map((r) => r.id),
          ),
        );
    }

    return ranked;
  }

  public async deleteById(id: number): Promise<boolean> {
    const deleted = await this.db
      .delete(memories)
      .where(eq(memories.id, id))
      .returning({ id: memories.id });
    return deleted.length > 0;
  }
}
