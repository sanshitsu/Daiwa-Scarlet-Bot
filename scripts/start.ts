import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  DEFAULT_PID_FILE,
  isPidAlive,
  readPidFile,
  releaseSingleInstance,
} from '../src/core/single-instance.js';

export const DEFAULT_LOG_FILE = resolve(process.cwd(), 'data/daiwa.log');
const DIST_ENTRY = resolve(process.cwd(), 'dist/src/index.js');

function ensureBuildReady(): boolean {
  if (existsSync(DIST_ENTRY)) return true;
  console.log('🔨 File build dist/src/index.js belum ada — menjalankan npm run build...');
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const res = spawnSync(npmCmd, ['run', 'build'], {
    cwd: process.cwd(),
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  return res.status === 0 && existsSync(DIST_ENTRY);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export interface DetachedStartResult {
  ok: boolean;
  alreadyRunning: boolean;
  pid: number | null;
  logFile: string;
  message: string;
}

/**
 * Menyalakan Daiwa Scarlet sebagai proses background detached sejati.
 * Aman bila terminal ditutup (X) atau Ctrl+C ditekan — bot tetap aktif 100%!
 */
export async function startDaiwaDetached(
  options: { pidFile?: string; logFile?: string } = {},
): Promise<DetachedStartResult> {
  const pidFile = options.pidFile ?? DEFAULT_PID_FILE;
  const logFile = options.logFile ?? DEFAULT_LOG_FILE;

  const existingPid = readPidFile(pidFile);
  if (existingPid !== null) {
    if (isPidAlive(existingPid)) {
      return {
        ok: true,
        alreadyRunning: true,
        pid: existingPid,
        logFile,
        message: `✅ Daiwa Scarlet sudah aktif di background (PID: ${existingPid}).`,
      };
    }
    releaseSingleInstance({ pidFile, pid: existingPid });
  }

  if (!ensureBuildReady()) {
    return {
      ok: false,
      alreadyRunning: false,
      pid: null,
      logFile,
      message: '❌ Gagal membangun dist/src/index.js. Cek error TypeScript di atas.',
    };
  }

  mkdirSync(dirname(logFile), { recursive: true });
  const logFd = openSync(logFile, 'a');

  let childPid: number | null = null;
  try {
    const child = spawn(process.execPath, [DIST_ENTRY], {
      cwd: process.cwd(),
      detached: true,
      windowsHide: true,
      stdio: ['ignore', logFd, logFd],
      env: {
        ...process.env,
        NODE_ENV: process.env.NODE_ENV ?? 'production',
      },
    });
    childPid = child.pid ?? null;
    child.unref();
  } finally {
    closeSync(logFd);
  }

  if (!childPid) {
    return {
      ok: false,
      alreadyRunning: false,
      pid: null,
      logFile,
      message: '❌ Gagal meluncurkan proses background Node.js.',
    };
  }

  // Tunggu hingga lock PID terbentuk atau maksimal 4 detik untuk memastikan proses tidak crash saat boot
  for (let i = 0; i < 20; i += 1) {
    await sleep(200);
    if (!isPidAlive(childPid)) {
      return {
        ok: false,
        alreadyRunning: false,
        pid: null,
        logFile,
        message: `❌ Daiwa Scarlet berhenti tak terduga saat startup. Cek log di ${logFile}.`,
      };
    }
    const lockPid = readPidFile(pidFile);
    if (lockPid === childPid) {
      break;
    }
  }

  return {
    ok: true,
    alreadyRunning: false,
    pid: childPid,
    logFile,
    message: `🚀 Daiwa Scarlet aktif di background! (PID: ${childPid})`,
  };
}

export function getDaiwaStatus(pidFile = DEFAULT_PID_FILE): {
  running: boolean;
  pid: number | null;
} {
  const pid = readPidFile(pidFile);
  if (pid && isPidAlive(pid)) {
    return { running: true, pid };
  }
  return { running: false, pid: null };
}

/**
 * Menampilkan log terbaru secara live tanpa mengikat proses bot ke terminal.
 * Menutup terminal (X) atau Ctrl+C hanya menutup penampil log — bot tetap aktif!
 */
export function tailDaiwaLog(logFile = DEFAULT_LOG_FILE): void {
  if (!existsSync(logFile)) {
    console.log(`ℹ️ File log belum ada di ${logFile}.`);
    return;
  }

  const initial = readFileSync(logFile, 'utf8');
  const tailLines = initial.split(/\r?\n/).slice(-25).join('\n');
  if (tailLines.trim().length > 0) {
    console.log(tailLines);
  }

  let offset = statSync(logFile).size;
  const timer = setInterval(() => {
    try {
      const size = statSync(logFile).size;
      if (size < offset) {
        offset = 0;
      }
      if (size > offset) {
        const chunk = readFileSync(logFile).subarray(offset, size).toString('utf8');
        if (chunk) process.stdout.write(chunk);
        offset = size;
      }
    } catch {
      // abaikan sementara jika file sedang ditulis
    }
  }, 600);

  const exitViewer = (): void => {
    clearInterval(timer);
    console.log('\nℹ️ Penampil log ditutup. Daiwa Scarlet TETAP AKTIF di background!');
    console.log(
      '🛑 Untuk mematikan bot: jalankan `Daiwa.cmd stop`, `npm run stop`, atau `/config shutdown` di Discord.',
    );
    process.exit(0);
  };

  process.once('SIGINT', exitViewer);
  process.once('SIGTERM', exitViewer);
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  if (args.has('--status')) {
    const st = getDaiwaStatus();
    if (st.running) {
      console.log(`🟢 Daiwa Scarlet AKTIF di background (PID: ${st.pid}).`);
    } else {
      console.log('⚪ Daiwa Scarlet sedang TIDAK aktif.');
    }
    return;
  }

  if (args.has('--tail-only')) {
    const st = getDaiwaStatus();
    console.log(
      st.running
        ? `🟢 Memantau log Daiwa Scarlet (PID: ${st.pid}) — aman ditutup (Ctrl+C / X), bot tetap aktif!`
        : '⚪ Daiwa Scarlet tidak sedang berjalan. Menampilkan log terakhir:',
    );
    tailDaiwaLog();
    return;
  }

  const res = await startDaiwaDetached();
  console.log(res.message);
  if (!res.ok) {
    process.exit(1);
  }

  console.log(`📄 Log file: ${res.logFile}`);
  console.log(
    '💡 Terminal ini AMAN ditutup (klik X atau Ctrl+C) — Daiwa Scarlet akan TETAP AKTIF di background!',
  );
  console.log(
    '🛑 Untuk mematikan bot: jalankan `Daiwa.cmd stop`, `npm run stop`, atau `/config shutdown` di Discord.',
  );

  if (args.has('--tail')) {
    console.log('\n--- Live Log (tutup jendela kapan saja, bot tetap jalan) ---');
    tailDaiwaLog(res.logFile);
  }
}

const entryArg = process.argv[1];
const isDirectRun =
  entryArg !== undefined && import.meta.url === pathToFileURL(resolve(entryArg)).href;

if (isDirectRun) {
  main().catch((err) => {
    console.error('❌ Gagal menjalankan Daiwa Scarlet:', err);
    process.exit(1);
  });
}
