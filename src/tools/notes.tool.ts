import { z } from 'zod';
import type { DaiwaToolDefinition } from './types.js';

export const noteAndMemoryTools: DaiwaToolDefinition[] = [
  {
    name: 'save_note',
    description:
      'Simpan catatan, link, ide, atau fakta jangka panjang ke Second Brain / memori milik Owner.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: true,
    inputSchema: z.object({
      content: z.string().min(1).max(2000),
      category: z.enum(['note', 'fact', 'preference', 'project', 'lesson']).default('note'),
      importance: z.number().int().min(1).max(5).default(3),
    }),
    async execute(raw, ctx) {
      const input = raw as {
        content: string;
        category: 'note' | 'fact' | 'preference' | 'project' | 'lesson';
        importance: number;
      };
      const res = await ctx.memoriesRepo.upsertLearnedMemory({
        ownerUserId: ctx.userId,
        conversationId: null,
        scope: ctx.policy.defaultWriteScope,
        category: input.category,
        content: input.content,
        importance: input.importance,
      });
      return { ok: true, memoryId: res.id, action: res.action };
    },
  },
  {
    name: 'search_notes',
    description: 'Cari catatan dan memori yang tersimpan berdasarkan kata kunci atau topik.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: true,
    inputSchema: z.object({
      query: z.string().min(1).max(300),
      limit: z.number().int().min(1).max(15).default(6),
    }),
    async execute(raw, ctx) {
      const input = raw as { query: string; limit: number };
      const results = await ctx.memoriesRepo.searchScoped({
        query: input.query,
        allowedScopes: ctx.policy.allowedReadScopes,
        conversationId: ctx.conversationId,
        limit: input.limit,
      });
      return {
        ok: true,
        count: results.length,
        results: results.map((r) => ({
          id: r.id,
          category: r.category,
          content: r.content,
        })),
      };
    },
  },
];
