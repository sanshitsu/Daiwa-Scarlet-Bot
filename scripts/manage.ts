import { type ChildProcess, spawn } from 'node:child_process';
import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { getDaiwaStatus, startDaiwaDetached } from './start.js';
import { stopDaiwaBot } from './stop.js';

let activeDevChild: ChildProcess | null = null;

function runNpmScript(scriptName: string): void {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const child = spawn(npmCmd, ['run', scriptName], {
    cwd: process.cwd(),
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (scriptName === 'dev') {
    activeDevChild = child;
  }
  child.once('exit', (code) => {
    if (activeDevChild === child) activeDevChild = null;
    console.log(`\n[INFO] Proses "${scriptName}" selesai (kode ${code ?? 0}).`);
  });
}

async function main(): Promise<void> {
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    const status = getDaiwaStatus();
    console.log('\n🏁 === Daiwa Scarlet — Control Center ===');
    console.log(
      `Status: ${status.running ? `🟢 AKTIF di background (PID: ${status.pid})` : '⚪ Tidak aktif'}`,
    );
    console.log('1. Aktif  | Jalankan bot di background (aman jika terminal ditutup)');
    console.log('2. Dev    | Jalankan mode watch foreground (auto-reload kode)');
    console.log('3. Stop   | Hentikan bot yang sedang berjalan');
    console.log('4. Status | Cek status aktif / PID bot');
    console.log('5. Deploy | Daftarkan ulang Slash Commands Discord');
    console.log('6. Setup  | Wizard pengisian kredensial .env');
    console.log('7. Exit   | Tutup menu (bot background tetap aktif!)');

    let running = true;
    while (running) {
      const choice = (await rl.question('\nPilih menu [1-7]: ')).trim();
      switch (choice) {
        case '1': {
          const res = await startDaiwaDetached();
          console.log(res.message);
          if (res.ok) {
            console.log('💡 Menu/terminal ini aman ditutup — bot tetap aktif di background.');
          }
          break;
        }
        case '2':
          if (activeDevChild) {
            console.log('⚠️ Mode Dev sudah aktif.');
          } else {
            stopDaiwaBot();
            runNpmScript('dev');
          }
          break;
        case '3':
          activeDevChild?.kill();
          activeDevChild = null;
          stopDaiwaBot();
          break;
        case '4': {
          const st = getDaiwaStatus();
          console.log(
            st.running
              ? `🟢 Daiwa Scarlet AKTIF di background (PID: ${st.pid}).`
              : '⚪ Daiwa Scarlet sedang TIDAK aktif.',
          );
          break;
        }
        case '5':
          runNpmScript('deploy-commands');
          break;
        case '6':
          runNpmScript('setup');
          break;
        case '7':
          // Jangan matikan bot background saat keluar dari menu!
          activeDevChild?.kill();
          running = false;
          break;
        default:
          console.log('Pilihan tidak dikenal, masukkan angka 1 sampai 7.');
      }
    }
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error('❌ Menu gagal:', err);
  process.exit(1);
});
