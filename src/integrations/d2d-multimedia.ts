import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ConfigManager } from '../config/loader.js';
import type { RhythmRepository } from '../db/repositories/rhythm.repo.js';
import { getLocalHourMinute, parseTimeToMinutes } from '../persona/mood.js';

export type D2dTaskStatus = 'Plan' | 'On Progress' | 'Blocker' | 'Done';

export interface D2dTask {
  task_id: string;
  title: string;
  category: string;
  status: D2dTaskStatus;
  deadline?: string | null;
  deadline_time?: string | null;
  notes?: string;
}

export interface D2dMemberSummary {
  name: string;
  attendance: string;
  submitted: boolean;
  submittedAt: string | null;
  tasks: D2dTask[];
}

export interface D2dWorkspaceSnapshot {
  source: 'cloud' | 'local_fallback';
  date: string;
  memberName: string;
  attendance: string;
  submitted: boolean;
  submittedAt: string | null;
  tasks: D2dTask[];
  teamMembers?: D2dMemberSummary[];
}

const STATE_TOKEN_KEY = 'd2d_bearer_token';
const STATE_CHALLENGE_KEY = 'd2d_otp_challenge_id';
const STATE_LAST_REPORTED_DATE_KEY = 'd2d_last_reported_date';
const STATE_SKIPPED_DATE_KEY = 'd2d_skipped_date';

export function getLocalDateKey(date = new Date(), timeZone = 'Asia/Jakarta'): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

export function isWithinD2dReportWindow(
  windowCfg: { start: string; end: string },
  timeZone = 'Asia/Jakarta',
  now = new Date(),
): boolean {
  const { hour, minute } = getLocalHourMinute(now, timeZone);
  const current = hour * 60 + minute;
  const start = parseTimeToMinutes(windowCfg.start);
  const end = parseTimeToMinutes(windowCfg.end);
  return current >= start && current <= end;
}

export class D2dMultimediaService {
  private readonly fetchImpl: typeof fetch;
  private readonly envToken?: string;

  constructor(
    private readonly configManager: ConfigManager,
    private readonly rhythmRepo: RhythmRepository,
    options?: {
      envToken?: string;
      fetchImpl?: typeof fetch;
    },
  ) {
    this.envToken = options?.envToken;
    this.fetchImpl = options?.fetchImpl ?? fetch;
  }

  private getD2dConfig() {
    return this.configManager.get().rhythm.d2d_multimedia;
  }

  private getBaseUrl(): string {
    return this.getD2dConfig().cloud_url.replace(/\/+$/, '');
  }

  public async getBearerToken(): Promise<string | null> {
    if (this.envToken && this.envToken.trim().length > 0) {
      return this.envToken.trim();
    }
    const stored = await this.rhythmRepo.getState(STATE_TOKEN_KEY);
    return stored && stored.trim().length > 0 ? stored.trim() : null;
  }

  public async hasCloudSession(): Promise<boolean> {
    return (await this.getBearerToken()) !== null;
  }

  public async getLastReportedDate(): Promise<string | null> {
    return this.rhythmRepo.getState(STATE_LAST_REPORTED_DATE_KEY);
  }

  public async markReportedToday(dateKey: string): Promise<void> {
    await this.rhythmRepo.setState(STATE_LAST_REPORTED_DATE_KEY, dateKey);
  }

  public async markSkippedToday(dateKey: string): Promise<void> {
    await this.rhythmRepo.setState(STATE_SKIPPED_DATE_KEY, dateKey);
  }

  public async isSkippedToday(dateKey: string): Promise<boolean> {
    return (await this.rhythmRepo.getState(STATE_SKIPPED_DATE_KEY)) === dateKey;
  }

  public async requestOtp(discordUserId: string): Promise<
    | {
        ok: true;
        challengeId: string;
        message: string;
      }
    | { ok: false; error: string }
  > {
    const res = await this.fetchImpl(`${this.getBaseUrl()}/api/auth/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        discordId: discordUserId,
        deviceName: 'Daiwa Scarlet Bot',
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      challengeId?: string;
      error?: string;
      message?: string;
    };

    if (!res.ok || !data.ok || !data.challengeId) {
      return {
        ok: false,
        error: data.error ?? `Gagal meminta OTP D2D Cloud (HTTP ${res.status}).`,
      };
    }

    await this.rhythmRepo.setState(STATE_CHALLENGE_KEY, data.challengeId);
    return {
      ok: true,
      challengeId: data.challengeId,
      message:
        data.message ??
        'Kode OTP 6 digit sudah dikirim ke DM Discord kamu oleh D2D Multimedia. Masukkan lewat `/d2d verify code:<6_digit>`.',
    };
  }

  public async verifyOtp(code: string): Promise<
    | {
        ok: true;
        memberName: string;
      }
    | { ok: false; error: string }
  > {
    const challengeId = await this.rhythmRepo.getState(STATE_CHALLENGE_KEY);
    if (!challengeId) {
      return {
        ok: false,
        error: 'Belum ada permintaan OTP aktif. Jalankan `/d2d login` terlebih dahulu.',
      };
    }

    const res = await this.fetchImpl(`${this.getBaseUrl()}/api/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challengeId,
        code: code.trim(),
        deviceName: 'Daiwa Scarlet Bot',
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      token?: string;
      user?: { name?: string };
      error?: string;
    };

    if (!res.ok || !data.ok || !data.token) {
      return {
        ok: false,
        error: data.error ?? `Verifikasi OTP gagal (HTTP ${res.status}).`,
      };
    }

    await this.rhythmRepo.setState(STATE_TOKEN_KEY, data.token);
    await this.rhythmRepo.setState(STATE_CHALLENGE_KEY, '');
    return {
      ok: true,
      memberName: data.user?.name ?? this.getD2dConfig().member_name,
    };
  }

  private async cloudFetch(
    pathname: string,
    init: RequestInit = {},
  ): Promise<
    { ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string }
  > {
    const token = await this.getBearerToken();
    if (!token) {
      return {
        ok: false,
        status: 401,
        error: 'Belum login ke D2D Multimedia Cloud. Jalankan `/d2d login` di Discord.',
      };
    }

    const res = await this.fetchImpl(`${this.getBaseUrl()}${pathname}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(20_000),
    });

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: typeof data.error === 'string' ? data.error : `D2D Cloud HTTP ${res.status}`,
      };
    }

    return { ok: true, data };
  }

  private readLocalFallbackSnapshot(): D2dWorkspaceSnapshot | null {
    const d2dCfg = this.getD2dConfig();
    const fallbackPath = d2dCfg.local_fallback_path;
    if (!fallbackPath) return null;

    const abs = resolve(fallbackPath);
    if (!existsSync(abs)) return null;

    try {
      const raw = JSON.parse(readFileSync(abs, 'utf8')) as {
        records?: Record<
          string,
          {
            date?: string;
            name?: string;
            discordUserId?: string;
            tasks?: D2dTask[];
            submitted?: boolean;
            updatedAt?: string;
          }
        >;
      };

      const ownerId = this.configManager.get().permissions.owner_id;
      const records = Object.values(raw.records ?? {});
      const target =
        records.find(
          (r) =>
            (ownerId && r.discordUserId === ownerId) ||
            r.name?.toLowerCase() === d2dCfg.member_name.toLowerCase(),
        ) ?? null;

      if (!target) return null;

      const teamMembers: D2dMemberSummary[] = records.map((r) => ({
        name: r.name ?? 'Member',
        attendance: 'Masuk',
        submitted: Boolean(r.submitted),
        submittedAt: r.updatedAt ?? null,
        tasks: Array.isArray(r.tasks) ? r.tasks : [],
      }));

      return {
        source: 'local_fallback',
        date: target.date ?? getLocalDateKey(new Date(), this.configManager.get().rhythm.timezone),
        memberName: target.name ?? d2dCfg.member_name,
        attendance: 'Masuk',
        submitted: Boolean(target.submitted),
        submittedAt: target.updatedAt ?? null,
        tasks: Array.isArray(target.tasks) ? target.tasks : [],
        teamMembers,
      };
    } catch {
      return null;
    }
  }

  public async getWorkspace(): Promise<D2dWorkspaceSnapshot | null> {
    const cloud = await this.cloudFetch('/api/bootstrap', { method: 'GET' });
    if (cloud.ok && cloud.data.authenticated) {
      const sentForMember = cloud.data.sentForMember as
        | { sentAt?: string; tasks?: D2dTask[] }
        | null
        | undefined;
      const teamState = cloud.data.teamState as
        | { members?: Array<Record<string, unknown>> }
        | null
        | undefined;

      const teamMembers: D2dMemberSummary[] = (teamState?.members ?? []).map((m) => ({
        name: String(m.name ?? 'Member'),
        attendance: String(m.attendance ?? 'Masuk'),
        submitted: Boolean(m.submitted),
        submittedAt: typeof m.submittedAt === 'string' ? m.submittedAt : null,
        tasks: Array.isArray(m.tasks) ? (m.tasks as D2dTask[]) : [],
      }));

      return {
        source: 'cloud',
        date: String(
          cloud.data.today ?? getLocalDateKey(new Date(), this.configManager.get().rhythm.timezone),
        ),
        memberName: String(cloud.data.selectedMember ?? this.getD2dConfig().member_name),
        attendance: String(cloud.data.attendance ?? 'Masuk'),
        submitted: Boolean(sentForMember),
        submittedAt: sentForMember?.sentAt ?? null,
        tasks: Array.isArray(cloud.data.tasks) ? (cloud.data.tasks as D2dTask[]) : [],
        teamMembers,
      };
    }

    return this.readLocalFallbackSnapshot();
  }

  public async addTask(params: {
    title: string;
    category?: string;
    status?: D2dTaskStatus;
    deadline?: string | null;
    notes?: string;
  }): Promise<{ ok: true; task: D2dTask; totalTasks: number } | { ok: false; error: string }> {
    const ws = await this.getWorkspace();
    if (ws?.source !== 'cloud') {
      return {
        ok: false,
        error:
          'Login D2D Multimedia Cloud dulu lewat `/d2d login` agar bisa menambah task langsung.',
      };
    }

    const newTask: D2dTask = {
      task_id: `t_${randomUUID().replace(/-/g, '').slice(0, 10)}`,
      title: params.title.trim(),
      category: params.category?.trim() || 'D2D / Umum',
      status: params.status ?? 'On Progress',
      deadline: params.deadline ?? null,
      deadline_time: '18:00',
      notes: params.notes?.trim() ?? '',
    };

    const nextTasks = [...ws.tasks, newTask];
    const saved = await this.cloudFetch('/api/team/tasks', {
      method: 'PUT',
      body: JSON.stringify({
        member: ws.memberName,
        date: ws.date,
        tasks: nextTasks,
      }),
    });

    if (!saved.ok) return { ok: false, error: saved.error };
    return { ok: true, task: newTask, totalTasks: nextTasks.length };
  }

  public async updateTaskStatus(
    queryOrId: string,
    status: D2dTaskStatus,
    notes?: string,
  ): Promise<{ ok: true; task: D2dTask } | { ok: false; error: string }> {
    const ws = await this.getWorkspace();
    if (ws?.source !== 'cloud') {
      return {
        ok: false,
        error: 'Login D2D Multimedia Cloud dulu lewat `/d2d login` agar bisa memperbarui task.',
      };
    }

    const q = queryOrId.trim().toLowerCase();
    const idx = ws.tasks.findIndex(
      (t) => t.task_id.toLowerCase() === q || t.title.toLowerCase().includes(q),
    );
    if (idx === -1) {
      return { ok: false, error: `Task "${queryOrId}" tidak ditemukan di D2D hari ini.` };
    }

    const existingTask = ws.tasks[idx];
    if (!existingTask) {
      return { ok: false, error: `Task "${queryOrId}" tidak ditemukan di D2D hari ini.` };
    }

    const updatedTask: D2dTask = {
      ...existingTask,
      status,
      ...(notes !== undefined ? { notes } : {}),
    };
    const nextTasks = ws.tasks.map((t, i) => (i === idx ? updatedTask : t));

    const saved = await this.cloudFetch('/api/team/tasks', {
      method: 'PUT',
      body: JSON.stringify({
        member: ws.memberName,
        date: ws.date,
        tasks: nextTasks,
      }),
    });

    if (!saved.ok) return { ok: false, error: saved.error };
    return { ok: true, task: updatedTask };
  }

  public async submitReport(): Promise<
    | {
        ok: true;
        source: 'cloud';
        date: string;
        memberName: string;
        taskCount: number;
        messageId: string | null;
        tasks: D2dTask[];
      }
    | { ok: false; error: string; fallbackSnapshot?: D2dWorkspaceSnapshot | null }
  > {
    const ws = await this.getWorkspace();
    if (!ws) {
      return {
        ok: false,
        error: 'Data D2D tidak ditemukan (Cloud belum login dan file lokal tidak tersedia).',
      };
    }

    if (ws.source !== 'cloud') {
      return {
        ok: false,
        error:
          'Belum login ke D2D Multimedia Cloud (`/d2d login`), sehingga laporan tidak bisa dikirim via Webhook Cloud otomatis.',
        fallbackSnapshot: ws,
      };
    }

    const res = await this.cloudFetch('/api/d2d/submit', {
      method: 'POST',
      body: JSON.stringify({
        member: ws.memberName,
        tasks: ws.tasks,
      }),
    });

    if (!res.ok) {
      return { ok: false, error: res.error, fallbackSnapshot: ws };
    }

    await this.markReportedToday(ws.date);
    return {
      ok: true,
      source: 'cloud',
      date: ws.date,
      memberName: ws.memberName,
      taskCount: ws.tasks.length,
      messageId: typeof res.data.messageId === 'string' ? res.data.messageId : null,
      tasks: ws.tasks,
    };
  }
}
