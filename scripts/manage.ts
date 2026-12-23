import { type ChildProcess, spawn } from 'node:child_process';
import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { stopDaiwaBot } from './stop.js';

let activeChild: ChildProcess | null = null;

function runNpmScript(scriptName: string): void {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const child = spawn(npmCmd, ['run', scriptName], {
    cwd: process.cwd(),
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  activeChild = child;
  child.once('exit', (code) => {
    if (activeChild === child) activeChild = null;
    console.log(`\n[INFO] Proses "${scriptName}" selesai (kode ${code ?? 0}).`);
  });
}

async function main(): Promise<void> {
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    console.log('\n🏁 === Daiwa Scarlet — Control Center ===');
    console.log('1. Aktif  | Jalankan bot normal');
    console.log('2. Dev    | Jalankan mode watch (auto-reload kode)');
    console.log('3. Stop   | Hentikan instans bot yang berjalan');
    console.log('4. Deploy | Daftarkan ulang Slash Commands Discord');
    console.log('5. Setup  | Wizard pengisian kredensial .env');
    console.log('6. Exit   | Tutup menu');

    let running = true;
    while (running) {
      const choice = (await rl.question('\nPilih menu [1-6]: ')).trim();
      switch (choice) {
        case '1':
          if (activeChild) {
            console.log('⚠️ Bot sudah dijalankan dari menu ini.');
          } else {
            runNpmScript('start');
          }
          break;
        case '2':
          if (activeChild) {
            console.log('⚠️ Hentikan dulu proses yang aktif sebelum mode Dev.');
          } else {
            runNpmScript('dev');
          }
          break;
        case '3':
          activeChild?.kill();
          activeChild = null;
          stopDaiwaBot();
          break;
        case '4':
          runNpmScript('deploy-commands');
          break;
        case '5':
          runNpmScript('setup');
          break;
        case '6':
          activeChild?.kill();
          running = false;
          break;
        default:
          console.log('Pilihan tidak dikenal, masukkan angka 1 sampai 6.');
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
