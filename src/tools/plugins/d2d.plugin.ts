import { z } from 'zod';
import type { D2dTaskStatus } from '../../integrations/d2d-multimedia.js';
import type { DaiwaToolDefinition } from '../types.js';

export const d2dTools: DaiwaToolDefinition[] = [
  {
    name: 'd2d_get_my_tasks',
    description:
      'Ambil daftar task D2D Multimedia milik Owner (Valdo) hari ini beserta status submit, kehadiran, dan deadline. WAJIB dipanggil setiap kali Owner menanyakan "task apa hari ini", "cek D2D", atau progres kerja harian.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: false,
    inputSchema: z.object({}),
    async execute(_raw, ctx) {
      const ws = await ctx.d2dMultimedia.getWorkspace();
      if (!ws) {
        return {
          ok: false,
          error:
            'Data D2D Multimedia belum tersedia. Jalankan `/d2d login` untuk menghubungkan D2D Cloud.',
        };
      }
      return {
        ok: true,
        source: ws.source,
        date: ws.date,
        member: ws.memberName,
        attendance: ws.attendance,
        submitted: ws.submitted,
        submittedAt: ws.submittedAt,
        tasks: ws.tasks,
      };
    },
  },
  {
    name: 'd2d_get_team_status',
    description:
      'Lihat ringkasan status submit D2D seluruh anggota Divisi Multimedia hari ini (Owner adalah Co-Leader).',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: false,
    inputSchema: z.object({}),
    async execute(_raw, ctx) {
      const ws = await ctx.d2dMultimedia.getWorkspace();
      if (!ws) {
        return { ok: false, error: 'Data D2D Multimedia belum tersedia.' };
      }
      return {
        ok: true,
        source: ws.source,
        date: ws.date,
        team: (ws.teamMembers ?? []).map((m) => ({
          name: m.name,
          attendance: m.attendance,
          submitted: m.submitted,
          taskCount: m.tasks.length,
          doneCount: m.tasks.filter((t) => t.status === 'Done').length,
          blockerCount: m.tasks.filter((t) => t.status === 'Blocker').length,
        })),
      };
    },
  },
  {
    name: 'd2d_add_task',
    description: 'Tambahkan task baru ke D2D Multimedia Cloud milik Owner.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: false,
    inputSchema: z.object({
      title: z.string().min(2).max(180),
      category: z.string().max(60).default('D2D / Umum'),
      status: z.enum(['Plan', 'On Progress', 'Blocker', 'Done']).default('On Progress'),
      deadline: z.string().optional().describe('Format YYYY-MM-DD opsional'),
      notes: z.string().max(300).optional(),
    }),
    async execute(raw, ctx) {
      const input = raw as {
        title: string;
        category: string;
        status: D2dTaskStatus;
        deadline?: string;
        notes?: string;
      };
      return ctx.d2dMultimedia.addTask(input);
    },
  },
  {
    name: 'd2d_update_task_status',
    description:
      'Ubah status sebuah task di D2D Multimedia milik Owner berdasarkan ID atau potongan judul task.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: false,
    inputSchema: z.object({
      query: z.string().min(2).describe('ID task atau potongan judul task D2D'),
      status: z.enum(['Plan', 'On Progress', 'Blocker', 'Done']),
      notes: z.string().max(300).optional(),
    }),
    async execute(raw, ctx) {
      const input = raw as { query: string; status: D2dTaskStatus; notes?: string };
      return ctx.d2dMultimedia.updateTaskStatus(input.query, input.status, input.notes);
    },
  },
  {
    name: 'd2d_submit_report',
    description:
      'Laporkan / kirim laporan D2D Multimedia milik Owner (Valdo) ke D2D Cloud (menerbitkan embed resmi ke channel D2D).',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: false,
    inputSchema: z.object({}),
    async execute(_raw, ctx) {
      return ctx.d2dMultimedia.submitReport();
    },
  },
];
