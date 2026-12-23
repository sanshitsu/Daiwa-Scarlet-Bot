import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  DEFAULT_PID_FILE,
  isPidAlive,
  readPidFile,
  releaseSingleInstance,
} from '../src/core/single-instance.js';

export function stopDaiwaBot(pidFile = DEFAULT_PID_FILE): boolean {
  const pid = readPidFile(pidFile);
  if (!pid) {
    console.log('ℹ️ Daiwa Scarlet tidak sedang berjalan (PID tidak ditemukan).');
    return false;
  }

  if (!isPidAlive(pid)) {
    releaseSingleInstance({ pidFile, pid });
    console.log(`🧹 PID basi (${pid}) sudah dibersihkan.`);
    return false;
  }

  try {
    process.kill(pid, 'SIGTERM');
    // Di Windows, TerminateProcess tidak menjalankan handler SIGTERM di proses anak,
    // jadi bersihkan PID lock secara eksplisit agar startup berikutnya langsung mulus.
    releaseSingleInstance({ pidFile, pid });
    console.log(`🛑 Daiwa Scarlet (PID: ${pid}) berhasil dihentikan.`);
    return true;
  } catch (err) {
    console.error(
      `❌ Gagal menghentikan PID ${pid}:`,
      err instanceof Error ? err.message : String(err),
    );
    return false;
  }
}

const entryArg = process.argv[1];
const isDirectRun =
  entryArg !== undefined && import.meta.url === pathToFileURL(resolve(entryArg)).href;

if (isDirectRun) {
  stopDaiwaBot();
}
