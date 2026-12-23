import type { RhythmConfig } from '../config/schemas.js';
import type { RhythmRepository } from '../db/repositories/rhythm.repo.js';
import { getLocalHourMinute, parseTimeToMinutes } from '../persona/mood.js';

export type RhythmPhase =
  | 'IDLE'
  | 'WARMUP'
  | 'DEEP_WORK'
  | 'SHORT_BREAK'
  | 'MIDDAY_CHECK'
  | 'COOLDOWN'
  | 'REST_GUARD'
  | 'PAUSED';

export interface ActiveFocusState {
  sessionId: number;
  label: string;
  mode: 'DEEP_WORK' | 'SHORT_BREAK' | 'POMODORO';
  startedAt: number;
  endsAt: number;
  plannedMinutes: number;
}

export function isWithinQuietHours(rhythm: RhythmConfig, now = new Date()): boolean {
  if (!rhythm.quiet_hours.enabled) return false;
  const { hour, minute } = getLocalHourMinute(now, rhythm.timezone);
  const current = hour * 60 + minute;
  const start = parseTimeToMinutes(rhythm.quiet_hours.start);
  const end = parseTimeToMinutes(rhythm.quiet_hours.end);

  if (start > end) {
    // Melewati tengah malam (mis. 23:30 - 07:30)
    return current >= start || current < end;
  }
  return current >= start && current < end;
}

export function parseFocusPreset(preset: RhythmConfig['focus_defaults']['preset']): {
  focusMinutes: number;
  breakMinutes: number;
} {
  const [f, b] = preset.split('-').map((n) => Number.parseInt(n, 10));
  return {
    focusMinutes: f && !Number.isNaN(f) ? f : 50,
    breakMinutes: b && !Number.isNaN(b) ? b : 10,
  };
}

export class RhythmStateMachine {
  private phase: RhythmPhase = 'IDLE';
  private pausedUntilMs: number | null = null;
  private activeFocus: ActiveFocusState | null = null;

  constructor(private readonly rhythmRepo: RhythmRepository) {}

  public async restoreFromDb(): Promise<void> {
    const pausedRaw = await this.rhythmRepo.getState('rhythm_paused_until');
    if (pausedRaw) {
      const ts = Number.parseInt(pausedRaw, 10);
      if (!Number.isNaN(ts) && ts > Date.now()) {
        this.pausedUntilMs = ts;
        this.phase = 'PAUSED';
      }
    }

    const running = await this.rhythmRepo.getRunningSession();
    if (running) {
      const label = (await this.rhythmRepo.getState('active_focus_label')) ?? 'Sesi Fokus';
      this.activeFocus = {
        sessionId: running.id,
        label,
        mode: running.mode as ActiveFocusState['mode'],
        startedAt: running.startedAt,
        plannedMinutes: running.plannedMinutes,
        endsAt: running.startedAt + running.plannedMinutes * 60_000,
      };
      this.phase = running.mode === 'SHORT_BREAK' ? 'SHORT_BREAK' : 'DEEP_WORK';
    }
  }

  public getPhase(): RhythmPhase {
    if (this.pausedUntilMs && Date.now() >= this.pausedUntilMs) {
      this.pausedUntilMs = null;
      this.phase = this.activeFocus ? 'DEEP_WORK' : 'IDLE';
    }
    return this.phase;
  }

  public isPaused(nowMs = Date.now()): boolean {
    if (!this.pausedUntilMs) return false;
    if (nowMs >= this.pausedUntilMs) {
      this.pausedUntilMs = null;
      if (this.phase === 'PAUSED') this.phase = 'IDLE';
      return false;
    }
    return true;
  }

  public getPausedUntil(): number | null {
    return this.isPaused() ? this.pausedUntilMs : null;
  }

  public getActiveFocus(): ActiveFocusState | null {
    return this.activeFocus;
  }

  public isSecretaryRelayActive(rhythm: RhythmConfig): boolean {
    if (!rhythm.focus_defaults.auto_enable_secretary_relay) return false;
    return this.activeFocus !== null && this.activeFocus.mode !== 'SHORT_BREAK';
  }

  public async startFocus(params: {
    minutes: number;
    label: string;
    mode?: 'DEEP_WORK' | 'SHORT_BREAK' | 'POMODORO';
    taskId?: number | null;
  }): Promise<ActiveFocusState> {
    if (this.activeFocus) {
      await this.rhythmRepo.finishSession(this.activeFocus.sessionId, 'INTERRUPTED');
    }

    const mode = params.mode ?? (params.minutes <= 25 ? 'POMODORO' : 'DEEP_WORK');
    const session = await this.rhythmRepo.startSession({
      mode,
      plannedMinutes: params.minutes,
      taskId: params.taskId ?? null,
    });

    await this.rhythmRepo.setState('active_focus_label', params.label);

    this.activeFocus = {
      sessionId: session.id,
      label: params.label,
      mode,
      startedAt: session.startedAt,
      plannedMinutes: params.minutes,
      endsAt: session.startedAt + params.minutes * 60_000,
    };
    this.phase = mode === 'SHORT_BREAK' ? 'SHORT_BREAK' : 'DEEP_WORK';
    return this.activeFocus;
  }

  public async extendFocus(extraMinutes: number): Promise<ActiveFocusState | null> {
    if (!this.activeFocus) return null;
    await this.rhythmRepo.extendSession(this.activeFocus.sessionId, extraMinutes);
    this.activeFocus.plannedMinutes += extraMinutes;
    this.activeFocus.endsAt += extraMinutes * 60_000;
    return this.activeFocus;
  }

  public async finishFocus(
    status: 'COMPLETED' | 'INTERRUPTED' | 'ABANDONED' = 'COMPLETED',
    blockerNote?: string,
  ): Promise<{ actualMinutes: number; label: string; mode: ActiveFocusState['mode'] } | null> {
    if (!this.activeFocus) return null;
    const prev = this.activeFocus;
    const finished = await this.rhythmRepo.finishSession(prev.sessionId, status, blockerNote);
    this.activeFocus = null;
    this.phase = 'IDLE';
    return {
      actualMinutes: finished?.actualMinutes ?? prev.plannedMinutes,
      label: prev.label,
      mode: prev.mode,
    };
  }

  public async pause(durationHours: number): Promise<number> {
    const until = Date.now() + durationHours * 3_600_000;
    this.pausedUntilMs = until;
    this.phase = 'PAUSED';
    await this.rhythmRepo.setState('rhythm_paused_until', String(until));
    return until;
  }

  public async resume(): Promise<void> {
    this.pausedUntilMs = null;
    this.phase = this.activeFocus ? 'DEEP_WORK' : 'IDLE';
    await this.rhythmRepo.setState('rhythm_paused_until', '0');
  }
}
