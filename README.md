# 🏁 Daiwa Scarlet — Personal AI Assistant, Creative Studio, Engineering Co-Pilot & Work-Rhythm Discord Bot

![Status Sistem & Persona Daiwa Scarlet](./docs/screenshots/01-hero-status.png)

Bot Discord asisten pribadi kelas profesional bergaya **Daiwa Scarlet** (*Umamusume: Pretty Derby*) berbasis **TypeScript strict**, **Multi-Provider AI Gratis** (dengan rotasi multi-key per-model & Circuit Breaker), **Hard Privacy Firewall** untuk interaksi multi-user, **Work-Rhythm Engine (09:00–19:00 WIB)**, **Plane Task & Deadline Reminder**, **D2D Multimedia Auto-Report (09:00–09:29 WIB)**, **Creative & Graphic Design Studio**, **Kyou Copywriting Skills**, **Engineering Co-Pilot**, **Continuous Learning Memory**, dan **Google Drive Integration**.

Lihat dokumentasi lengkap:
- Blueprint arsitektur: [plan.md](./plan.md)
- Peta folder & panduan tambah fitur/plugin: [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- Panduan setup Google Drive: [docs/GOOGLE_DRIVE_SETUP.md](./docs/GOOGLE_DRIVE_SETUP.md)
- Panduan hosting / VPS gratis 24/7: [HOSTING.md](./HOSTING.md)

---

## 🖼️ Galeri Screenshot Fitur

### 1. Work-Rhythm Engine (09:00–19:00 WIB)
*Morning Briefing (08:50 WIB), blok fokus adaptif bertombol interaktif, Midday Lap Split (13:30 WIB), Evening Review (19:00 WIB), Bedtime Hard-Stop (23:00 WIB), & Weekly Race Report.*

![Work-Rhythm Engine](./docs/screenshots/02-work-rhythm.png)

### 2. D2D Multimedia Auto-Report (09:00–09:29 WIB)
*Preview interaktif jam 09:00 WIB + Auto-Submit otomatis jam 09:15 WIB + Final Guard 09:25 WIB sebelum rekap tim 09:30 WIB.*

![D2D Multimedia Auto-Report](./docs/screenshots/03-d2d-multimedia.png)

### 3. Creative & Graphic Design Studio (`/design`)
*Kalkulator kontras WCAG 2.1, cheat-sheet ukuran kanvas digital & print, konsep palet 60-30-10, Vision critique, dan generate gambar gratis (Gemini Image + Pollinations Flux).*

![Creative & Graphic Design Studio](./docs/screenshots/04-creative-design.png)

### 4. Kyou Copywriting & Humanizer Studio (`/copy`)
*Memuat 4 skill resmi (`kyou-announcement-copywriting`, `kyou-ads-copywriting`, `kyou-product-copywriting`, `humanizer`) dengan Voice Guard & hot-reload.*

![Kyou Copywriting Studio](./docs/screenshots/05-kyou-copywriting.png)

### 5. Engineering Co-Pilot (`/dev`), Continuous Learning (`/memory`) & Google Drive (`/drive`)
*Sandboxed workspace dengan Human-in-the-Loop Patch Approval, pembelajaran memori otomatis, serta pengambilan & ekspor file Google Drive langsung ke DM atau channel server.*

![Engineering Co-Pilot & Google Drive](./docs/screenshots/06-dev-memory-drive.png)

---

## ✨ Sorotan Utama

- **Zero-Cost Resilient AI Router:** Mendukung **Google AI Studio** (rotasi multi-key dengan *per-model cooldown pool*), **Groq Free Tier** (LLM cepat + Whisper STT *voice note*), **OpenRouter (`openrouter/free`)**, dan **Ollama lokal**.
- **Persona Daiwa Scarlet & Multi-User Awareness:** *Tsundere Dial* (`1–5`), *Dynamic Mood State*, membaca 12 pesan terakhir channel + pesan yang di-reply, **Secretary Relay** otomatis saat Deep Work, serta **Hard Privacy Firewall** di level kode & query database.
- **Continuous Learning Memory:** Otomatis mengekstrak `preference`, `lesson`, `project`, `fact`, dan `social` di background dengan deduplikasi & *importance reinforcement*, ditambah `/memory teach` & `/memory learn`.
- **Plane Task & Deadline Reminder:** Otomatis memantau proyek Plane untuk tugas yang sedang **In Progress / Start** dan **deadline mepet** (`Overdue`, `H-0`, `H-1`, `H-2`), lengkap dengan ringkasan di Morning Briefing (`08:50 WIB`), pengingat terjadwal (`10:00` & `15:30 WIB`), serta `/plane`.
- **Ketahanan Produksi:** Single-Instance PID Lock, event deduplication 5 menit, antrean per-user, code-block-safe message splitter, auto-backup SQLite harian (`03:00 WIB`), dan **44 automated tests** (unit, integration, & security).

---

## 🚀 Quickstart Paling Mudah (Klik 2× di Windows)

1. Isi kredensial (Discord Token, Google AI Studio Key gratis, dan opsional `PLANE_API_KEY`) di `.env` — bisa lewat **[Daiwa.cmd](./Daiwa.cmd)** (menu `6. Setup` atau `Daiwa.cmd setup`).
2. Jalankan lewat **[Jalankan Daiwa.bat](./Jalankan%20Daiwa.bat)**, `npm start`, `Daiwa.cmd aktif`, atau **[Jalankan Daiwa (Silent).vbs](./Jalankan%20Daiwa%20(Silent).vbs)** — Daiwa otomatis berjalan sebagai **proses background detached** sehingga **aman jika jendela terminal ditutup (X), bot tetap aktif!**
3. Untuk mematikan bot, jalankan **`Daiwa.cmd stop`**, **`npm run stop`**, atau ketik **`/config shutdown`** di Discord.
4. Jika `owner_id` di `config/permissions.yaml` masih kosong, ketik **`/config claim-owner`** sekali saja di Discord.

*(Seluruh kontrol — Aktif, Dev, Stop, Status, Logs, Deploy Command, dan Setup — terpusat rapi di **[Daiwa.cmd](./Daiwa.cmd)**.)*

### Quickstart via Terminal / Docker 24/7
```powershell
npm install
npm run deploy-commands
npm run dev
```
Atau jalankan 24/7 dengan Docker:
```powershell
docker compose up -d --build
```

---

## 📋 Daftar 17 Slash Commands

| Command | Akses | Fungsi |
|---|---|---|
| `/status` | Semua | Dashboard kesehatan bot, status pool key AI gratis, kuota harian, jam kerja, & sesi fokus |
| `/config reload \| show \| claim-owner \| shutdown` | Owner | Hot-reload YAML/skills, lihat config, klaim owner 1×, atau matikan bot dari Discord |
| `/focus start \| stop \| status` | Owner | Mulai, hentikan, atau cek blok fokus Deep Work / Pomodoro |
| `/task add \| list \| done \| mit \| drop` | Owner | Manajemen tugas dan 3 Most Important Tasks (MIT) harian |
| `/remind set \| in \| list \| cancel` | Owner | Pengingat terjadwal persisten (format fleksibel: `30m`, `1j30m`, `21:15` WIB) |
| `/rhythm today \| checkin \| report \| pause \| resume` | Owner | Morning briefing, cek energi, Weekly Race Report, dan mode libur/jeda |
| `/note save \| search \| recent` | Owner | Second Brain — simpan & cari catatan/ide |
| `/inbox view \| clear` | Owner | Baca pesan titipan lawan bicara dari Secretary Relay |
| `/dev plan \| code \| review \| debug` | Owner | Engineering Co-Pilot untuk desain sistem & penulisan kode fitur |
| `/design brief \| concept \| critique \| prompt \| copy \| generate \| specs` | Trusted+ | Creative & Graphic Design Studio (brief, palet Hex, critique Vision, generate gambar gratis, spek kanvas & WCAG) |
| `/copy announcement \| ads \| product \| humanize \| skills` | Trusted+ | Kyou Copywriting & Humanizer Studio berbasis folder `skills/` |
| `/d2d status \| login \| verify \| tasks \| team \| add \| submit` | Owner | Akses D2D Multimedia & pelaporan otomatis jendela **09:00–09:29 WIB** |
| `/plane status \| started \| deadlines \| all` | Owner | Cek & pengingat tugas Plane yang sedang **Start** & **Deadline Mepet** (`10:00` & `15:30 WIB`) |
| `/drive search \| recent \| send \| status` | Owner | Cari file di Google Drive pribadi & kirim ke DM atau channel server Discord |
| `/summarize [text \| url \| file]` | Trusted+ | Ringkas cepat teks panjang, tautan web, gambar (Vision), atau file teks |
| `/recap [count]` | Trusted+ | Rangkum diskusi terbaru di channel/thread |
| `/memory list \| teach \| learn \| stats \| forget \| wipe-channel` | Owner | Lihat, ajari langsung, pelajari riwayat channel/teks, pantau statistik, atau hapus memori |

---

## ⚙️ Konfigurasi Tanpa Sentuh Kode (`config/`)
- `config/persona.yaml` — Nama, sapaan, `tsundere_level` (`1–5`), bahasa, warna embed, catchphrases.
- `config/rhythm.yaml` — Jam kerja (`09:00–19:00 WIB`), jadwal harian/mingguan, jendela D2D (`09:00–09:29 WIB`), jadwal pengingat Plane (`10:00` & `15:30 WIB`), preset blok fokus, quiet hours.
- `config/models.yaml` — Urutan fallback model gratis untuk `chat_agent`, `coding_architect`, `creative_studio`, `fast_classify`, `vision_media`, dan `audio_stt`.
- `config/permissions.yaml` — `owner_id`, `trusted_user_ids` / `trusted_role_ids`, rate limits, `workspace` sandbox, dan `google_drive`.

## 🧪 Perintah Developer
- `npm run typecheck` — Validasi TypeScript strict (`tsc --noEmit`)
- `npm run lint` / `npm run lint:fix` — Cek & format dengan Biome
- `npm run build` — Compile TypeScript ke `dist/`
- `npm test` — Jalankan seluruh 44 unit, integration, & security test (Vitest)
- `npm run db:backup` — Buat snapshot backup SQLite manual ke `data/backups/`
