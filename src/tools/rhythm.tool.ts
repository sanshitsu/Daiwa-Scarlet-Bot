import { z } from 'zod';
import type { DaiwaToolDefinition } from './types.js';

export const rhythmTools: DaiwaToolDefinition[] = [
  {
    name: 'start_focus_block',
    description: 'Mulai blok fokus kerja (Deep Work / Pomodoro) untuk Owner.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: true,
    inputSchema: z.object({
      minutes: z.number().int().min(5).max(180).default(50),
      label: z.string().min(1).max(150).default('Deep Work'),
      taskId: z.number().int().positive().optional(),
    }),
    async execute(raw, ctx) {
      const input = raw as { minutes: number; label: string; taskId?: number };
      const started = await ctx.rhythmState.startFocus({
        minutes: input.minutes,
        label: input.label,
        taskId: input.taskId ?? null,
      });
      return {
        ok: true,
        session: {
          id: started.sessionId,
          label: started.label,
          minutes: started.plannedMinutes,
          endsAtIso: new Date(started.endsAt).toISOString(),
        },
      };
    },
  },
  {
    name: 'stop_focus_block',
    description: 'Akhiri blok fokus kerja yang sedang berjalan.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: true,
    inputSchema: z.object({
      completed: z.boolean().default(true),
      blockerNote: z.string().max(400).optional(),
    }),
    async execute(raw, ctx) {
      const input = raw as { completed: boolean; blockerNote?: string };
      const finished = await ctx.rhythmState.finishFocus(
        input.completed ? 'COMPLETED' : 'INTERRUPTED',
        input.blockerNote,
      );
      if (!finished) return { ok: false, error: 'Tidak ada sesi fokus yang sedang berjalan.' };
      return { ok: true, finished };
    },
  },
  {
    name: 'log_energy',
    description: 'Catat level energi kerja Owner saat ini (ON_FIRE, STABLE, LOW, STUCK).',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: true,
    inputSchema: z.object({
      rating: z.enum(['ON_FIRE', 'STABLE', 'LOW', 'STUCK']),
    }),
    async execute(raw, ctx) {
      const input = raw as { rating: 'ON_FIRE' | 'STABLE' | 'LOW' | 'STUCK' };
      await ctx.rhythmRepo.logEnergyRating(input.rating);
      return { ok: true, rating: input.rating };
    },
  },
  {
    name: 'log_habit',
    description:
      'Catat kebiasaan harian (habit) yang sudah dilakukan Owner hari ini untuk menambah streak.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: true,
    inputSchema: z.object({
      name: z.string().min(1).max(100),
    }),
    async execute(raw, ctx) {
      const input = raw as { name: string };
      const dateKey = new Date().toISOString().slice(0, 10);
      const result = await ctx.rhythmRepo.logHabit(input.name, dateKey);
      return { ok: true, habit: result };
    },
  },
];
