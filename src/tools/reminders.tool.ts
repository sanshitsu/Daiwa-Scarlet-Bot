import { z } from 'zod';
import type { DaiwaToolDefinition } from './types.js';

export const reminderTools: DaiwaToolDefinition[] = [
  {
    name: 'set_reminder',
    description:
      'Buat pengingat terjadwal (sekali jalan atau berulang via cron). Gunakan delayMinutes untuk "dalam X menit", atau runAtIso untuk jam spesifik.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: true,
    inputSchema: z.object({
      message: z.string().min(1).max(500),
      delayMinutes: z.number().positive().optional(),
      runAtIso: z.string().optional().describe('Waktu spesifik ISO-8601'),
      cronExpr: z.string().optional().describe('Ekspresi cron 5-field jika berulang'),
      isUrgent: z.boolean().default(false),
    }),
    async execute(raw, ctx) {
      const input = raw as {
        message: string;
        delayMinutes?: number;
        runAtIso?: string;
        cronExpr?: string;
        isUrgent: boolean;
      };

      let nextRunAt = Date.now() + 30 * 60_000;
      if (input.delayMinutes !== undefined) {
        nextRunAt = Date.now() + Math.round(input.delayMinutes * 60_000);
      } else if (input.runAtIso) {
        const parsed = Date.parse(input.runAtIso);
        if (Number.isNaN(parsed)) return { ok: false, error: 'Format runAtIso tidak valid.' };
        nextRunAt = parsed;
      }

      const created = await ctx.remindersRepo.create({
        targetChannelId: 'OWNER_DM',
        message: input.message,
        nextRunAt,
        cronExpr: input.cronExpr ?? null,
        isUrgent: input.isUrgent,
      });

      return {
        ok: true,
        reminder: {
          id: created.id,
          message: created.message,
          scheduledAtIso: new Date(created.nextRunAt).toISOString(),
          cronExpr: created.cronExpr,
        },
      };
    },
  },
  {
    name: 'list_reminders',
    description: 'Tampilkan daftar pengingat aktif milik Owner.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: true,
    inputSchema: z.object({}),
    async execute(_raw, ctx) {
      const list = await ctx.remindersRepo.listActive(20);
      return {
        ok: true,
        reminders: list.map((r) => ({
          id: r.id,
          message: r.message,
          nextRunIso: new Date(r.nextRunAt).toISOString(),
          cronExpr: r.cronExpr,
        })),
      };
    },
  },
  {
    name: 'cancel_reminder',
    description: 'Batalkan pengingat berdasarkan ID.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: true,
    inputSchema: z.object({
      reminderId: z.number().int().positive(),
    }),
    async execute(raw, ctx) {
      const input = raw as { reminderId: number };
      const cancelled = await ctx.remindersRepo.cancel(input.reminderId);
      return { ok: cancelled, reminderId: input.reminderId };
    },
  },
];
