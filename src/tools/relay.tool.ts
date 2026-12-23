import { z } from 'zod';
import type { DaiwaToolDefinition } from './types.js';

export const relayTools: DaiwaToolDefinition[] = [
  {
    name: 'leave_message_for_owner',
    description:
      'Titipkan pesan dari lawan bicara untuk Owner ke Relay Inbox agar dibaca setelah sesi fokus/AFK selesai.',
    requiredRole: 'TRUSTED',
    requiresOwnerPrivate: false,
    inputSchema: z.object({
      summary: z.string().min(1).max(300).describe('Ringkasan singkat isi pesan titipan'),
      rawMessage: z.string().min(1).max(1500).describe('Isi pesan asli dari pengirim'),
    }),
    async execute(raw, ctx) {
      const input = raw as { summary: string; rawMessage: string };
      const saved = await ctx.relayRepo.createMessage({
        fromUserId: ctx.userId,
        sourceChannelId: ctx.channelId,
        summary: input.summary,
        rawMessage: input.rawMessage,
      });
      const ownerName = ctx.configManager.get().persona.owner_nickname;
      return {
        ok: true,
        relayId: saved.id,
        note: `Pesan sudah dicatat rapi ke inbox ${ownerName}.`,
      };
    },
  },
  {
    name: 'read_inbox',
    description: 'Baca pesan titipan yang belum dibaca di Relay Inbox milik Owner.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: true,
    inputSchema: z.object({
      markAsRead: z.boolean().default(false),
    }),
    async execute(raw, ctx) {
      const input = raw as { markAsRead: boolean };
      const items = await ctx.relayRepo.listUnread(20);
      if (input.markAsRead && items.length > 0) {
        await ctx.relayRepo.markAllRead();
      }
      return {
        ok: true,
        count: items.length,
        messages: items.map((m) => ({
          id: m.id,
          from: m.fromDisplayName ?? m.fromUserId,
          summary: m.summary,
          rawMessage: m.rawMessage,
          atIso: new Date(m.createdAt).toISOString(),
        })),
      };
    },
  },
];
