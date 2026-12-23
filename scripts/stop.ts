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
    console.log(`🛑 Sinyal berhenti dikirim ke Daiwa Scarlet (PID: ${pid}).`);
    return true;
  } catch (err) {
    console.error(
      `❌ Gagal menghentikan PID ${pid}:`,
      err instanceof Error ? err.message : String(err),
    );
    return false;
  }
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}`) {
  stopDaiwaBot();
}
