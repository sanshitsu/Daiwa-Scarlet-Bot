import { z } from 'zod';
import type { DaiwaToolDefinition } from './types.js';

export const taskTools: DaiwaToolDefinition[] = [
  {
    name: 'create_task',
    description:
      'Buat tugas baru untuk Owner. Gunakan ketika Owner meminta mencatat pekerjaan, to-do, atau target harian (MIT).',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: false,
    inputSchema: z.object({
      title: z.string().min(1).max(200),
      description: z.string().max(1000).optional(),
      priority: z.enum(['P1', 'P2', 'P3']).default('P2'),
      isMit: z.boolean().default(false),
      dueIso: z.string().optional().describe('ISO-8601 deadline jika disebutkan'),
    }),
    async execute(raw, ctx) {
      const input = raw as {
        title: string;
        description?: string;
        priority: 'P1' | 'P2' | 'P3';
        isMit: boolean;
        dueIso?: string;
      };
      const dueAt = input.dueIso ? Date.parse(input.dueIso) : null;
      const created = await ctx.tasksRepo.create({
        title: input.title,
        description: input.description,
        priority: input.priority,
        isMit: input.isMit,
        dueAt: dueAt && !Number.isNaN(dueAt) ? dueAt : null,
      });
      return { ok: true, task: created };
    },
  },
  {
    name: 'list_tasks',
    description: 'Lihat daftar tugas lokal Owner yang masih terbuka (TODO / IN_PROGRESS).',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: false,
    inputSchema: z.object({
      limit: z.number().int().min(1).max(30).default(15),
    }),
    async execute(raw, ctx) {
      const input = raw as { limit: number };
      const items = await ctx.tasksRepo.listOpen(input.limit);
      return { ok: true, count: items.length, tasks: items };
    },
  },
  {
    name: 'complete_task',
    description: 'Tandai tugas Owner sebagai selesai (DONE) berdasarkan ID tugas.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: false,
    inputSchema: z.object({
      taskId: z.number().int().positive(),
    }),
    async execute(raw, ctx) {
      const input = raw as { taskId: number };
      const updated = await ctx.tasksRepo.markStatus(input.taskId, 'DONE');
      if (!updated) return { ok: false, error: `Tugas #${input.taskId} tidak ditemukan.` };
      return { ok: true, task: updated };
    },
  },
  {
    name: 'reschedule_task',
    description: 'Ubah deadline tugas Owner berdasarkan ID tugas.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: false,
    inputSchema: z.object({
      taskId: z.number().int().positive(),
      dueIso: z.string().describe('Waktu deadline baru dalam ISO-8601'),
    }),
    async execute(raw, ctx) {
      const input = raw as { taskId: number; dueIso: string };
      const dueAt = Date.parse(input.dueIso);
      if (Number.isNaN(dueAt)) return { ok: false, error: 'Format tanggal tidak valid.' };
      const updated = await ctx.tasksRepo.reschedule(input.taskId, dueAt);
      if (!updated) return { ok: false, error: `Tugas #${input.taskId} tidak ditemukan.` };
      return { ok: true, task: updated };
    },
  },
];
