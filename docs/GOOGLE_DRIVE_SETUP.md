# ☁️ Panduan Setup Google Drive — Daiwa Scarlet Bot

Daiwa mengakses Google Drive dalam mode **read-only (`drive.readonly`)** khusus **Owner** saja (tidak bisa diakses member lain), mendukung pencarian file, ekspor otomatis **Google Docs -> PDF**, **Google Sheets -> XLSX**, **Google Slides -> PPTX**, dan pengiriman langsung ke **DM kamu** atau **channel server Discord**.

---

## Opsi 1 (Direkomendasikan): Service Account (5 Menit, Aman & Tidak Pernah Expired)

Kelebihan metode ini: **Daiwa hanya bisa melihat folder yang secara eksplisit kamu bagikan (*Share*)** kepadanya — jadi file pribadi lain di luar folder itu tetap 100% terisolasi.

1. Buka [Google Cloud Console](https://console.cloud.google.com/) -> buat atau pilih Project gratis.
2. Buka **APIs & Services -> Library** -> cari **Google Drive API** -> klik **Enable**.
3. Buka **IAM & Admin -> Service Accounts** -> klik **Create Service Account**:
   - Nama: `daiwa-drive-reader` -> klik **Done**.
4. Klik Service Account yang baru dibuat -> tab **Keys** -> **Add Key -> Create new key -> JSON** -> file `.json` akan terunduh.
5. Simpan file JSON tersebut di folder lokal yang aman (misal `D:\Daiwa Scarlet\data\gdrive-service-account.json` — folder `data/` sudah masuk `.gitignore` dan `.dockerignore`!).
6. Buka file JSON itu, salin alamat `client_email` (contoh: `daiwa-drive-reader@project-id.iam.gserviceaccount.com`).
7. Buka **Google Drive** kamu -> klik kanan folder kerja/aset yang ingin bisa diakses Daiwa -> **Share** -> tempel email Service Account tadi dengan akses **Viewer**.
8. Isi di `.env`:
   ```env
   GOOGLE_DRIVE_SERVICE_ACCOUNT_PATH=./data/gdrive-service-account.json
   ```
9. Restart bot, lalu tes di Discord dengan `/drive status` dan `/drive recent`.

---

## Opsi 2: OAuth2 Personal Account (Akses Seluruh Drive Pribadi)

Jika ingin Daiwa bisa mencari di seluruh Google Drive pribadimu tanpa perlu share per folder:
1. Di Google Cloud Console -> **APIs & Services -> Credentials -> Create Credentials -> OAuth Client ID** (Desktop App).
2. Dapatkan `refresh_token` dengan scope `https://www.googleapis.com/auth/drive.readonly` (misal lewat [Google OAuth 2.0 Playground](https://developers.google.com/oauthplayground/) memakai Client ID & Secret milikmu).
3. Isi 3 variabel di `.env`:
   ```env
   GOOGLE_DRIVE_CLIENT_ID=...
   GOOGLE_DRIVE_CLIENT_SECRET=...
   GOOGLE_DRIVE_REFRESH_TOKEN=...
   ```

---

## Cara Pakai di Discord
- **Via Slash Command:**
  - `/drive search query:Poster Promo` — cari file & lihat ID-nya
  - `/drive recent` — lihat file terakhir yang kamu edit
  - `/drive send file_id:<ID> destination:DM Saya` — kirim ke DM kamu
  - `/drive send file_id:<ID> destination:Channel Server Tertentu channel:#design` — kirim langsung ke channel server!
- **Via Chat Natural di DM:**
  > *"Daiwa, cariin file Brief Nataru di Google Drive terus kirim ke DM aku ya"*
  > *"Daiwa, ambil file Logo Kyou Final.png dari Drive dan kirim ke channel #assets"*

> **Catatan Ukuran File:** Jika file di Drive lebih besar dari `max_upload_mb` di `config/permissions.yaml` (default `10 MB` standar Discord), Daiwa otomatis mengirimkan **link langsung Google Drive** agar tidak gagal upload.
