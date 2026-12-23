export function maskApiKey(key: string): string {
  if (!key) return 'kosong';
  if (key.length <= 8) return '••••';
  return `••••${key.slice(-4)}`;
}

export interface KeySelection {
  key: string;
  index: number;
  total: number;
  coolingDown: boolean;
}

/**
 * Pengelola API Key Pool (Round-Robin & Cooldown Per-Model + Global).
 * Diadaptasi dari pola terbaik Altair: kuota gratis Gemini dihitung per model,
 * sehingga key yang kena 429 di model A tetap siap dipakai di model B;
 * sedangkan error autentikasi (401/403) mengistirahatkan key secara global.
 */
export class KeyPoolManager {
  private keys: string[];
  private cursor = 0;
  private readonly globalCooldowns = new Map<string, number>();
  private readonly scopedCooldowns = new Map<string, number>();

  constructor(keys: string[] = []) {
    this.keys = keys.filter((k) => k.trim().length > 0);
  }

  public count(): number {
    return this.keys.length;
  }

  public getAllKeys(): string[] {
    return [...this.keys];
  }

  private scopedId(key: string, scope: string): string {
    return `${key}\u0000${scope}`;
  }

  private cooldownUntil(key: string, scope?: string): number {
    const g = this.globalCooldowns.get(key) ?? 0;
    const s = scope ? (this.scopedCooldowns.get(this.scopedId(key, scope)) ?? 0) : 0;
    return Math.max(g, s);
  }

  public isReady(key: string, scope?: string, now = Date.now()): boolean {
    return now >= this.cooldownUntil(key, scope);
  }

  public getNextKey(scope?: string, now = Date.now()): KeySelection | null {
    if (this.keys.length === 0) return null;

    for (let i = 0; i < this.keys.length; i += 1) {
      const idx = (this.cursor + i) % this.keys.length;
      const key = this.keys[idx];
      if (key && this.isReady(key, scope, now)) {
        this.cursor = (idx + 1) % this.keys.length;
        return { key, index: idx, total: this.keys.length, coolingDown: false };
      }
    }

    let earliestIdx = 0;
    let earliestUntil = Number.POSITIVE_INFINITY;
    for (let i = 0; i < this.keys.length; i += 1) {
      const key = this.keys[i];
      if (!key) continue;
      const until = this.cooldownUntil(key, scope);
      if (until < earliestUntil) {
        earliestUntil = until;
        earliestIdx = i;
      }
    }
    const fallbackKey = this.keys[earliestIdx];
    if (!fallbackKey) return null;
    return {
      key: fallbackKey,
      index: earliestIdx,
      total: this.keys.length,
      coolingDown: true,
    };
  }

  public markCooldown(key: string, durationMs = 60_000, scope?: string, now = Date.now()): void {
    if (!key) return;
    const until = now + durationMs;
    if (scope) {
      this.scopedCooldowns.set(this.scopedId(key, scope), until);
    } else {
      this.globalCooldowns.set(key, until);
    }
  }

  public getStatus(
    scope?: string,
    now = Date.now(),
  ): {
    totalKeys: number;
    readyKeys: number;
    details: Array<{ index: number; snippet: string; status: string }>;
  } {
    let readyKeys = 0;
    const details = this.keys.map((key, i) => {
      const until = this.cooldownUntil(key, scope);
      const ready = now >= until;
      if (ready) readyKeys += 1;
      return {
        index: i + 1,
        snippet: maskApiKey(key),
        status: ready ? 'Siap' : `Cooldown ${Math.ceil((until - now) / 1000)}d`,
      };
    });
    return { totalKeys: this.keys.length, readyKeys, details };
  }
}
