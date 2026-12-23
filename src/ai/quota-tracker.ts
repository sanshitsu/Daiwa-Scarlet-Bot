import { gte } from 'drizzle-orm';
import type { DaiwaDb } from '../db/client.js';
import { llmUsageLogs } from '../db/schema.js';

export interface ProviderDailyStats {
  provider: string;
  model: string;
  requestsToday: number;
  failuresToday: number;
  totalTokensToday: number;
}

export class QuotaTracker {
  private readonly inMemoryCounts = new Map<string, { dateKey: string; count: number }>();

  constructor(private readonly db: DaiwaDb) {}

  private getTodayUtcKey(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private getKey(provider: string, model: string): string {
    return `${provider}:${model}`;
  }

  public canUse(provider: string, model: string, dailyBudget: number): boolean {
    const key = this.getKey(provider, model);
    const today = this.getTodayUtcKey();
    const entry = this.inMemoryCounts.get(key);
    if (!entry || entry.dateKey !== today) {
      return true;
    }
    return entry.count < dailyBudget;
  }

  public getUsedToday(provider: string, model: string): number {
    const entry = this.inMemoryCounts.get(this.getKey(provider, model));
    if (!entry || entry.dateKey !== this.getTodayUtcKey()) return 0;
    return entry.count;
  }

  public async recordUsage(params: {
    provider: string;
    model: string;
    taskProfile: string;
    inputTokens: number;
    outputTokens: number;
    latencyMs: number;
    success: boolean;
    errorCode?: string;
  }): Promise<void> {
    const key = this.getKey(params.provider, params.model);
    const today = this.getTodayUtcKey();
    const current = this.inMemoryCounts.get(key);
    if (!current || current.dateKey !== today) {
      this.inMemoryCounts.set(key, { dateKey: today, count: 1 });
    } else {
      current.count += 1;
    }

    await this.db.insert(llmUsageLogs).values({
      provider: params.provider,
      model: params.model,
      taskProfile: params.taskProfile,
      inputTokens: params.inputTokens,
      outputTokens: params.outputTokens,
      latencyMs: params.latencyMs,
      success: params.success ? 1 : 0,
      errorCode: params.errorCode ?? null,
      createdAt: Date.now(),
    });
  }

  public async loadTodayCountsFromDb(): Promise<void> {
    const startOfUtcDay = Date.parse(`${this.getTodayUtcKey()}T00:00:00.000Z`);
    const rows = await this.db
      .select()
      .from(llmUsageLogs)
      .where(gte(llmUsageLogs.createdAt, startOfUtcDay));

    const today = this.getTodayUtcKey();
    this.inMemoryCounts.clear();
    for (const row of rows) {
      const key = this.getKey(row.provider, row.model);
      const entry = this.inMemoryCounts.get(key);
      if (!entry) {
        this.inMemoryCounts.set(key, { dateKey: today, count: 1 });
      } else {
        entry.count += 1;
      }
    }
  }

  public async getDailySummary(): Promise<ProviderDailyStats[]> {
    const startOfUtcDay = Date.parse(`${this.getTodayUtcKey()}T00:00:00.000Z`);
    const rows = await this.db
      .select()
      .from(llmUsageLogs)
      .where(gte(llmUsageLogs.createdAt, startOfUtcDay));

    const map = new Map<string, ProviderDailyStats>();
    for (const row of rows) {
      const key = this.getKey(row.provider, row.model);
      const existing = map.get(key) ?? {
        provider: row.provider,
        model: row.model,
        requestsToday: 0,
        failuresToday: 0,
        totalTokensToday: 0,
      };
      existing.requestsToday += 1;
      if (row.success === 0) existing.failuresToday += 1;
      existing.totalTokensToday += row.inputTokens + row.outputTokens;
      map.set(key, existing);
    }

    return [...map.values()];
  }
}
