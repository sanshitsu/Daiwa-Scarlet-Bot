# ☁️ Panduan Hosting / VPS Gratis 24/7 — Daiwa Scarlet Bot

Bot Discord membutuhkan koneksi **WebSocket persistent 24/7** dan menyimpan database lokal SQLite (`data/daiwa.db`). Karena itu, **Linux VPS gratis** jauh lebih cocok dibanding platform *serverless* yang sering menidurkan container (*sleep on idle*).

---

## 1. Perbandingan Opsi Hosting / VPS Gratis Terbaik

| Opsi | Uptime 24/7? | Spesifikasi Gratis | Tingkat Kemudahan | Catatan Penting |
|---|---|---|---|---|
| **Oracle Cloud Always Free (Pilihan #1)** | ✅ Ya (stabil penuh) | Hingga **4 OCPU ARM + 24 GB RAM** (atau AMD Micro 1 GB RAM) + 200 GB storage | Sedang (Linux SSH + Docker) | Registrasi butuh kartu debit/kredit untuk verifikasi (tidak ditarik biaya). Region populer kadang penuh (*Out of capacity*); coba region Asia lain atau buat VM AMD Micro dulu. |
| **Google Cloud Platform (`e2-micro` Always Free)** | ✅ Ya (stabil penuh) | 2 vCPU shared + **1 GB RAM** + 30 GB HDD | Sedang (Linux SSH) | Wajib pilih region US gratis (`us-west1`, `us-central1`, atau `us-east1`) dan standar HDD agar tetap $0. Sangat cukup karena Daiwa cuma butuh ~80–150 MB RAM. |
| **PC / Mini-PC / Raspberry Pi Lokal** | ✅ Ya (selama menyala) | Sesuai perangkatmu | Mudah | 100% gratis tanpa kartu, bebas jalankan **Ollama lokal**, zero limit jaringan. |
| **PaaS Gratis (Koyeb / Render / Hugging Face)** | ⚠️ Rentan *sleep* | ~512 MB RAM | Mudah (GitHub push) | Tidak disarankan untuk SQLite lokal (disk sering *ephemeral* / hilang saat restart) dan container bisa tidur jika tidak ada trafik HTTP. Jika terpaksa pakai, aktifkan `HEALTH_PORT=8080` di `.env`. |
| **Alternatif Murah Khusus Bot ($0.5–$1/bln)** | ✅ Ya | 512 MB – 1 GB RAM | Sangat Mudah (Panel Web) | Contoh: *Bot-Hosting.net*, *Sparked Host*, *Space-Node*. Cocok jika tidak ingin repot setup Linux VPS atau tidak punya kartu verifikasi Cloud. |

---

## 2. Rekomendasi Jalur Deploy di VPS Gratis (Ubuntu 24.04)

### Cara A — Menggunakan Docker Compose (Paling Rapi & Aman)
1. Login SSH ke VPS Ubuntu (Oracle Cloud / GCP `e2-micro`), lalu instal Docker:
   ```bash
   curl -fsSL https://get.docker.com | sh
   sudo usermod -aG docker $USER
   ```
2. Upload folder `Daiwa Scarlet` ke VPS (lewat `scp`, SFTP, atau Git private repo).
3. Isi `.env` dan `config/*.yaml` di VPS (pastikan `HEALTH_PORT=8080` opsional jika perlu monitoring).
4. Jalankan 24/7 dengan auto-restart:
   ```bash
   docker compose up -d --build
   docker compose logs -f
   ```
5. Daftarkan slash commands (cukup sekali atau setiap ada command baru):
   ```bash
   docker compose exec daiwa-bot npx tsx scripts/deploy-commands.ts
   ```

### Cara B — Langsung dengan Node.js 22 + PM2 (Hemat RAM untuk GCP 1 GB)
```bash
# Instal Node.js 22 LTS & PM2
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
sudo npm install -g pm2

# Di dalam folder proyek
npm ci
npm run build
npm run deploy-commands
pm2 start dist/src/index.js --name daiwa-scarlet
pm2 save
pm2 startup
```

### Tips Penting di VPS Gratis 1 GB RAM (GCP `e2-micro` / Oracle AMD Micro)
- Tambahkan **2 GB Swap File** agar sistem tidak kehabisan memori saat `npm install` atau `npm run build`:
  ```bash
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
  ```
- Karena Daiwa memakai **SQLite + auto-backup harian jam 03:00 WIB** (`data/backups/`), sesekali unduh folder `data/backups/` ke PC lokal sebagai cadangan eksternal.
