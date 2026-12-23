import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';

export const DEFAULT_PID_FILE = resolve(process.cwd(), 'data/daiwa.pid');

export function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return code === 'EPERM';
  }
}

export function readPidFile(pidFile = DEFAULT_PID_FILE): number | null {
  try {
    const raw = readFileSync(pidFile, 'utf8').trim();
    const pid = Number.parseInt(raw, 10);
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

export function acquireSingleInstance(
  options: { pidFile?: string; pid?: number } = {},
): { ok: true } | { ok: false; existingPid?: number; error: string } {
  const pidFile = options.pidFile ?? DEFAULT_PID_FILE;
  const pid = options.pid ?? process.pid;

  try {
    mkdirSync(dirname(pidFile), { recursive: true });

    const existing = readPidFile(pidFile);
    if (existing !== null && existing !== pid) {
      if (isPidAlive(existing)) {
        return {
          ok: false,
          existingPid: existing,
          error: `Daiwa Scarlet sudah berjalan (PID: ${existing}). Jalankan \`npm run stop\` untuk menghentikan instans sebelumnya.`,
        };
      }
      // PID basi dari crash sebelumnya -> bersihkan
      try {
        unlinkSync(pidFile);
      } catch {
        // abaikan jika sudah dihapus proses lain
      }
    } else if (existing === pid) {
      return { ok: true };
    }

    let fd: number | undefined;
    try {
      fd = openSync(pidFile, 'wx');
      writeFileSync(fd, String(pid), 'utf8');
      fsyncSync(fd);
      return { ok: true };
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'EEXIST') {
        const raced = readPidFile(pidFile);
        return {
          ok: false,
          existingPid: raced ?? undefined,
          error: `Daiwa Scarlet sedang dijalankan proses lain${raced ? ` (PID: ${raced})` : ''}.`,
        };
      }
      return {
        ok: false,
        error: `Gagal membuat lock PID: ${err instanceof Error ? err.message : String(err)}`,
      };
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  } catch (err) {
    return {
      ok: false,
      error: `Gagal memeriksa single-instance lock: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export function releaseSingleInstance(options: { pidFile?: string; pid?: number } = {}): void {
  const pidFile = options.pidFile ?? DEFAULT_PID_FILE;
  const pid = options.pid ?? process.pid;
  try {
    if (existsSync(pidFile) && readPidFile(pidFile) === pid) {
      unlinkSync(pidFile);
    }
  } catch {
    // abaikan
  }
}
