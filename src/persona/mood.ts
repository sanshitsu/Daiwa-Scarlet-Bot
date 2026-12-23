import type { RhythmConfig } from '../config/schemas.js';

export type DaiwaMood =
  'ENERGETIC' | 'FOCUSED_STRICT' | 'PROUD' | 'CONCERNED_TSUNDERE' | 'SOCIAL_PLAYFUL';

export interface MoodInputs {
  isOwnerPrivate: boolean;
  isFocusRunning: boolean;
  completedTasksToday: number;
  rhythm: RhythmConfig;
  now?: Date;
}

export function getLocalHourMinute(date: Date, timeZone: string): { hour: number; minute: number } {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const hour = Number.parseInt(parts.find((p) => p.type === 'hour')?.value ?? '12', 10);
  const minute = Number.parseInt(parts.find((p) => p.type === 'minute')?.value ?? '0', 10);
  return { hour: Number.isNaN(hour) ? 12 : hour, minute: Number.isNaN(minute) ? 0 : minute };
}

export function parseTimeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  return Number.parseInt(hStr ?? '0', 10) * 60 + Number.parseInt(mStr ?? '0', 10);
}

export function evaluateDaiwaMood(input: MoodInputs): DaiwaMood {
  if (!input.isOwnerPrivate) {
    return 'SOCIAL_PLAYFUL';
  }

  const now = input.now ?? new Date();
  const { hour, minute } = getLocalHourMinute(now, input.rhythm.timezone);
  const nowMinutes = hour * 60 + minute;
  const bedtimeMinutes = parseTimeToMinutes(input.rhythm.schedule.bedtime_hard_stop);

  if (nowMinutes >= bedtimeMinutes || nowMinutes < 5 * 60) {
    return 'CONCERNED_TSUNDERE';
  }

  if (input.isFocusRunning) {
    return 'FOCUSED_STRICT';
  }

  if (input.completedTasksToday >= 3) {
    return 'PROUD';
  }

  return 'ENERGETIC';
}
