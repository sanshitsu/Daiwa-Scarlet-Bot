import type { ConfigManager } from '../config/loader.js';
import { getLocalDateKey } from './d2d-multimedia.js';

export type PlaneUrgency = 'overdue' | 'today' | 'soon' | 'normal' | 'none';

export interface PlaneTaskItem {
  id: string;
  sequenceId: number | null;
  title: string;
  stateName: string;
  stateGroup: string; // started | unstarted | backlog | completed | cancelled
  isStarted: boolean;
  priority: string;
  targetDate: string | null; // YYYY-MM-DD
  daysUntilDeadline: number | null;
  urgency: PlaneUrgency;
  labels: string[];
}

export interface PlaneTaskSummary {
  totalOpen: number;
  started: PlaneTaskItem[];
  urgentDeadlines: PlaneTaskItem[];
  otherOpen: PlaneTaskItem[];
  fetchedAt: number;
}

const COMPLETED_STATE_RE = /\b(done|selesai|completed?|finished?|closed|shipped|approved)\b/i;
const CANCELLED_STATE_RE = /\b(cancel(?:led|ed)?|batal|archived?|duplicate)\b/i;
const STARTED_STATE_RE = /\b(in\s*progress|started|on\s*progress|doing|active|working|review)\b/i;

function extractResults(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload as Record<string, unknown>[];
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.results)) return obj.results as Record<string, unknown>[];
    if (Array.isArray(obj.data)) return obj.data as Record<string, unknown>[];
    if (Array.isArray(obj.items)) return obj.items as Record<string, unknown>[];
  }
  return [];
}

function diffIsoDays(targetDate: string, todayDate: string): number {
  const t = Date.parse(`${targetDate}T00:00:00Z`);
  const n = Date.parse(`${todayDate}T00:00:00Z`);
  return Math.round((t - n) / 86_400_000);
}

export function classifyPlaneDeadline(
  targetDate: string | null,
  todayDate: string,
  urgentDaysThreshold = 2,
): { daysUntilDeadline: number | null; urgency: PlaneUrgency } {
  if (!targetDate || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
    return { daysUntilDeadline: null, urgency: 'none' };
  }
  const diff = diffIsoDays(targetDate, todayDate);
  if (diff < 0) return { daysUntilDeadline: diff, urgency: 'overdue' };
  if (diff === 0) return { daysUntilDeadline: 0, urgency: 'today' };
  if (diff <= urgentDaysThreshold) return { daysUntilDeadline: diff, urgency: 'soon' };
  return { daysUntilDeadline: diff, urgency: 'normal' };
}

function extractAssigneeIds(issue: Record<string, unknown>): string[] {
  const raw = issue.assignees ?? issue.assignee_ids;
  if (!Array.isArray(raw)) return [];
  const ids: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      ids.push(item.trim());
    } else if (
      item &&
      typeof item === 'object' &&
      typeof (item as { id?: unknown }).id === 'string'
    ) {
      ids.push(String((item as { id: string }).id).trim());
    }
  }
  return ids;
}

export function formatPlaneUrgencyBadge(task: PlaneTaskItem): string {
  if (task.urgency === 'overdue' && task.daysUntilDeadline !== null) {
    return `🚨 OVERDUE ${Math.abs(task.daysUntilDeadline)} hari (${task.targetDate})`;
  }
  if (task.urgency === 'today') {
    return `🔥 DEADLINE HARI INI (${task.targetDate})`;
  }
  if (task.urgency === 'soon' && task.daysUntilDeadline !== null) {
    return `⚠️ H-${task.daysUntilDeadline} (${task.targetDate})`;
  }
  if (task.targetDate) {
    return `📅 DL: ${task.targetDate}`;
  }
  return 'Tanpa deadline';
}

export class PlaneService {
  private readonly fetchImpl: typeof fetch;
  private cachedSummary: PlaneTaskSummary | null = null;

  constructor(
    private readonly configManager: ConfigManager,
    private readonly apiKey?: string,
    fetchImpl?: typeof fetch,
  ) {
    this.fetchImpl = fetchImpl ?? fetch;
  }

  public isConfigured(): boolean {
    const cfg = this.configManager.get().rhythm.plane;
    return Boolean(
      cfg.enabled &&
        this.apiKey &&
        this.apiKey.trim().length > 0 &&
        cfg.workspace_slug &&
        cfg.project_id &&
        cfg.user_id,
    );
  }

  private async fetchJson(url: string): Promise<unknown> {
    if (!this.apiKey) throw new Error('PLANE_API_KEY belum diisi di .env');
    const res = await this.fetchImpl(url, {
      method: 'GET',
      headers: {
        'X-API-Key': this.apiKey,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      throw new Error(`Plane API HTTP ${res.status}`);
    }
    return res.json();
  }

  private async fetchPaginated(
    endpoint: string,
    maxPages = 10,
  ): Promise<Record<string, unknown>[]> {
    const all: Record<string, unknown>[] = [];
    let cursor: string | null = null;

    for (let page = 0; page < maxPages; page += 1) {
      const url = new URL(endpoint);
      if (cursor) url.searchParams.set('cursor', cursor);
      const payload = (await this.fetchJson(url.toString())) as Record<string, unknown>;
      const batch = extractResults(payload);
      all.push(...batch);
      if (!payload?.next_page_results || !payload?.next_cursor || batch.length === 0) {
        break;
      }
      cursor = String(payload.next_cursor);
    }

    return all;
  }

  public async getSummary(
    options: { forceRefresh?: boolean; now?: Date } = {},
  ): Promise<PlaneTaskSummary> {
    if (
      !options.forceRefresh &&
      this.cachedSummary &&
      Date.now() - this.cachedSummary.fetchedAt < 60_000
    ) {
      return this.cachedSummary;
    }

    const rhythmCfg = this.configManager.get().rhythm;
    const planeCfg = rhythmCfg.plane;
    if (!this.isConfigured()) {
      throw new Error('Integrasi Plane belum aktif atau PLANE_API_KEY belum diisi di .env.');
    }

    const baseUrl = planeCfg.base_url.replace(/\/+$/, '');
    const projectBase = `${baseUrl}/api/v1/workspaces/${encodeURIComponent(planeCfg.workspace_slug)}/projects/${encodeURIComponent(planeCfg.project_id)}`;

    const [statesPayload, labelsPayload, rawItems] = await Promise.all([
      this.fetchJson(`${projectBase}/states/`).catch(() => null),
      this.fetchJson(`${projectBase}/labels/`).catch(() => null),
      this.fetchPaginated(
        `${projectBase}/work-items/?expand=assignees,state,labels&per_page=100`,
      ).catch(async (err) => {
        if (err instanceof Error && err.message.includes('HTTP 404')) {
          return this.fetchPaginated(
            `${projectBase}/issues/?expand=assignees,state,labels&per_page=100`,
          );
        }
        throw err;
      }),
    ]);

    const stateById = new Map<string, { name: string; group: string }>();
    for (const st of extractResults(statesPayload)) {
      if (typeof st.id === 'string') {
        stateById.set(st.id, {
          name: String(st.name ?? ''),
          group: String(st.group ?? '').toLowerCase(),
        });
      }
    }

    const labelById = new Map<string, string>();
    for (const lb of extractResults(labelsPayload)) {
      if (typeof lb.id === 'string' && typeof lb.name === 'string') {
        labelById.set(lb.id, lb.name);
      }
    }

    const today = getLocalDateKey(options.now ?? new Date(), rhythmCfg.timezone);
    const targetUserId = planeCfg.user_id.trim().toLowerCase();
    const openTasks: PlaneTaskItem[] = [];

    for (const item of rawItems) {
      const assignees = extractAssigneeIds(item).map((id) => id.toLowerCase());
      if (!assignees.includes(targetUserId)) continue;

      let stateName = '';
      let stateGroup = '';
      if (item.state && typeof item.state === 'object') {
        const stObj = item.state as { id?: string; name?: string; group?: string };
        stateName = String(stObj.name ?? '');
        stateGroup = String(stObj.group ?? '').toLowerCase();
      } else if (typeof item.state === 'string') {
        const resolved = stateById.get(item.state);
        stateName = resolved?.name ?? '';
        stateGroup = resolved?.group ?? '';
      }

      if (
        stateGroup === 'completed' ||
        stateGroup === 'cancelled' ||
        COMPLETED_STATE_RE.test(stateName) ||
        CANCELLED_STATE_RE.test(stateName)
      ) {
        continue;
      }

      const isStarted = stateGroup === 'started' || STARTED_STATE_RE.test(stateName);
      const rawTarget = typeof item.target_date === 'string' ? item.target_date.slice(0, 10) : null;
      const targetDate = rawTarget && /^\d{4}-\d{2}-\d{2}$/.test(rawTarget) ? rawTarget : null;
      const { daysUntilDeadline, urgency } = classifyPlaneDeadline(
        targetDate,
        today,
        planeCfg.urgent_days_threshold,
      );

      const rawLabels = Array.isArray(item.labels) ? item.labels : [];
      const labels = rawLabels
        .map((l) => {
          if (typeof l === 'string') return labelById.get(l) ?? '';
          if (l && typeof l === 'object' && typeof (l as { name?: unknown }).name === 'string') {
            return String((l as { name: string }).name);
          }
          return '';
        })
        .filter(Boolean);

      openTasks.push({
        id: String(item.id ?? ''),
        sequenceId: typeof item.sequence_id === 'number' ? item.sequence_id : null,
        title: String(item.name ?? 'Untitled'),
        stateName: stateName || stateGroup || 'Open',
        stateGroup: stateGroup || (isStarted ? 'started' : 'unstarted'),
        isStarted,
        priority: String(item.priority ?? 'none'),
        targetDate,
        daysUntilDeadline,
        urgency,
        labels,
      });
    }

    // Urutkan berdasarkan deadline terdekat dulu
    openTasks.sort((a, b) => {
      const da = a.daysUntilDeadline ?? 9999;
      const db = b.daysUntilDeadline ?? 9999;
      if (da !== db) return da - db;
      return Number(b.isStarted) - Number(a.isStarted);
    });

    const started = openTasks.filter((t) => t.isStarted);
    const urgentDeadlines = openTasks.filter(
      (t) => t.urgency === 'overdue' || t.urgency === 'today' || t.urgency === 'soon',
    );
    const otherOpen = openTasks.filter(
      (t) =>
        !t.isStarted && t.urgency !== 'overdue' && t.urgency !== 'today' && t.urgency !== 'soon',
    );

    this.cachedSummary = {
      totalOpen: openTasks.length,
      started,
      urgentDeadlines,
      otherOpen,
      fetchedAt: Date.now(),
    };
    return this.cachedSummary;
  }
}
