import { getLocalHourMinute } from '../persona/mood.js';

/**
 * Parsing waktu pengingat fleksibel (terinspirasi Yukinoshita):
 * - Relatif: "30m", "2j", "2h", "1j30m", "1h15m", "90" (menit)
 * - Jam WIB/lokal: "21:15", "08:00" (jika sudah lewat hari ini, otomatis pindah ke besok)
 */
export function parseReminderTime(
  spec: string,
  timezone = 'Asia/Jakarta',
  now = new Date(),
): number | null {
  const input = spec.trim().toLowerCase();
  if (!input) return null;

  // 1. Format relatif: "1j30m", "2h", "45m", "1h 15m"
  const relMatch = input.match(/^(?:(\d+)\s*[jh])?\s*(?:(\d+)\s*m(?:nt|enit|in)?)?$/);
  if (relMatch && (relMatch[1] || relMatch[2])) {
    const hours = Number.parseInt(relMatch[1] ?? '0', 10);
    const minutes = Number.parseInt(relMatch[2] ?? '0', 10);
    const totalMinutes = hours * 60 + minutes;
    if (totalMinutes > 0 && totalMinutes <= 60 * 24 * 30) {
      return now.getTime() + totalMinutes * 60_000;
    }
  }

  // 2. Angka polos dianggap menit (mis. "25")
  if (/^\d+$/.test(input)) {
    const mins = Number.parseInt(input, 10);
    if (mins > 0 && mins <= 60 * 24 * 30) {
      return now.getTime() + mins * 60_000;
    }
  }

  // 3. Format jam HH:MM atau HH.MM (mis. "21:15" / "08.30")
  const clockMatch = input.match(/^([01]?\d|2[0-3])[:.]([0-5]\d)$/);
  if (clockMatch) {
    const targetH = Number.parseInt(clockMatch[1] ?? '0', 10);
    const targetM = Number.parseInt(clockMatch[2] ?? '0', 10);
    const { hour: curH, minute: curM } = getLocalHourMinute(now, timezone);

    const targetTotalMin = targetH * 60 + targetM;
    const curTotalMin = curH * 60 + curM;
    let deltaMinutes = targetTotalMin - curTotalMin;
    if (deltaMinutes <= 0) {
      deltaMinutes += 24 * 60; // Sudah lewat hari ini -> besok pada jam yang sama
    }

    // Kurangi detik berjalan agar presisi ke menit target
    const currentSeconds = now.getSeconds();
    return now.getTime() + deltaMinutes * 60_000 - currentSeconds * 1000;
  }

  return null;
}
