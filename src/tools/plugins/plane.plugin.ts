import { z } from 'zod';
import { formatPlaneUrgencyBadge } from '../../integrations/plane.js';
import type { DaiwaToolDefinition } from '../types.js';

export const planeTools: DaiwaToolDefinition[] = [
  {
    name: 'plane_get_started_and_deadlines',
    description:
      'Ambil daftar tugas Plane milik Owner yang sedang Start (In Progress / In Review) dan yang deadlinenya mepet (Overdue, H-0 hari ini, H-1, H-2). WAJIB dipanggil setiap kali Owner menanyakan "task apa hari ini", tugas aktif, tugas Plane, atau deadline mepet.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: false,
    inputSchema: z.object({
      forceRefresh: z.boolean().default(false),
    }),
    async execute(raw, ctx) {
      const input = raw as { forceRefresh: boolean };
      if (!ctx.plane.isConfigured()) {
        return {
          ok: false,
          error: 'Plane belum dikonfigurasi (cek PLANE_API_KEY di .env dan rhythm.yaml).',
        };
      }
      const summary = await ctx.plane.getSummary({ forceRefresh: input.forceRefresh });
      return {
        ok: true,
        totalOpen: summary.totalOpen,
        started: summary.started.map((t) => ({
          code: t.sequenceId ? `MM-${String(t.sequenceId).padStart(5, '0')}` : t.id.slice(0, 8),
          title: t.title,
          state: t.stateName,
          deadline: formatPlaneUrgencyBadge(t),
          priority: t.priority,
        })),
        urgentDeadlines: summary.urgentDeadlines.map((t) => ({
          code: t.sequenceId ? `MM-${String(t.sequenceId).padStart(5, '0')}` : t.id.slice(0, 8),
          title: t.title,
          state: t.stateName,
          isStarted: t.isStarted,
          deadline: formatPlaneUrgencyBadge(t),
          priority: t.priority,
        })),
      };
    },
  },
  {
    name: 'plane_list_all_my_tasks',
    description: 'Lihat seluruh daftar tugas aktif (belum selesai) milik Owner di Plane.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: false,
    inputSchema: z.object({
      forceRefresh: z.boolean().default(false),
    }),
    async execute(raw, ctx) {
      const input = raw as { forceRefresh: boolean };
      if (!ctx.plane.isConfigured()) {
        return { ok: false, error: 'Plane belum dikonfigurasi di .env.' };
      }
      const summary = await ctx.plane.getSummary({ forceRefresh: input.forceRefresh });
      const all = [...summary.started, ...summary.urgentDeadlines, ...summary.otherOpen];
      const unique = [...new Map(all.map((t) => [t.id, t])).values()];
      return {
        ok: true,
        totalOpen: unique.length,
        tasks: unique.map((t) => ({
          code: t.sequenceId ? `MM-${String(t.sequenceId).padStart(5, '0')}` : t.id.slice(0, 8),
          title: t.title,
          state: t.stateName,
          isStarted: t.isStarted,
          deadline: formatPlaneUrgencyBadge(t),
        })),
      };
    },
  },
];
