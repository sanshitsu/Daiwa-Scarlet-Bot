# 🏗️ Panduan Struktur Folder & Pengembangan — Daiwa Scarlet Bot

Dokumen ini menjelaskan peta folder proyek dan pola standar untuk menambahkan fitur, skill, command, atau integrasi baru tanpa merusak arsitektur inti.

---

## Peta Folder Proyek

```text
Daiwa Scarlet/
├── config/                    # Setting deklaratif (ubah tanpa sentuh kode; /config reload)
│   ├── persona.yaml           # Karakter Daiwa, sapaan, level tsundere, warna embed
│   ├── rhythm.yaml            # Jam kerja 09:00-19:00 WIB, briefing, quiet hours, preset fokus
│   ├── models.yaml            # Routing & fallback model AI gratis per profil tugas
│   └── permissions.yaml       # Owner ID, Trusted users/roles, rate limit, workspace sandbox
├── docs/
│   └── ARCHITECTURE.md        # Panduan ini
├── skills/                    # Folder SKILL.md (Kyou copywriting, humanizer — auto-load & /config reload)
├── scripts/                   # Skrip CLI operasional (tidak boleh di-import dari src/)
│   ├── setup.ts               # Wizard setup interaktif (.env + YAML)
│   ├── manage.ts              # Control Center interaktif (Aktif/Dev/Stop/Deploy/Setup)
│   ├── stop.ts                # Menghentikan instans bot via PID lock
│   ├── deploy-commands.ts     # Sinkronisasi Slash Commands ke Discord API
│   └── backup-db.ts           # CLI backup manual SQLite
├── src/
│   ├── index.ts               # Entry point tipis (bootstrap, login Discord, graceful shutdown)
│   ├── config/                # Validasi .env & YAML via Zod + hot-reload ConfigManager
│   ├── core/                  # Bootstrap DI container, logger (redaction), custom errors
│   ├── db/                    # Drizzle schema, SQLite client, backup, & repositories/
│   ├── ai/                    # Multi-provider LLM Router, Circuit Breaker, Quota, Vision/STT
│   ├── integrations/          # Klien eksternal (Google Drive API v3, D2D Multimedia, Plane API)
│   ├── persona/               # Mood state evaluator, dynamic system prompt compiler, templates
│   ├── memory/                # Hard Privacy Firewall, 3-Layer Memory Manager, MemoryLearner
│   ├── rhythm/                # State Machine blok fokus, Croner scheduler, Weekly Analytics
│   ├── tools/                 # Agentic tools (tasks, rhythm, notes, design, web, workspace)
│   │   └── plugins/           # Drop-in folder khusus integrasi eksternal baru
│   └── discord/               # Discord client, RBAC guard, chat orchestrator, commands/, interactions/
└── tests/
    ├── unit/                  # Unit test terisolasi (config, router, learner, design, guard)
    ├── integration/           # Integrasi SQLite + Rhythm State Machine + Analytics
    └── security/              # Uji kebocoran Hard Privacy Firewall & Workspace Sandbox
```

---

## Cara Mengembangkan Fitur Baru (Resep Cepat)

### 1. Menambah Skill / Tool Baru untuk AI (Plugin)
1. Buat file baru di `src/tools/plugins/<nama>.plugin.ts`:
   ```ts
   import { z } from 'zod';
   import type { DaiwaToolDefinition } from '../types.js';

   export const myPluginTools: DaiwaToolDefinition[] = [
     {
       name: 'my_custom_tool',
       description: 'Jelaskan kapan Daiwa harus memakai tool ini.',
       requiredRole: 'OWNER', // OWNER | TRUSTED | GUEST
       requiresOwnerPrivate: true, // true jika mengakses data pribadi Owner
       inputSchema: z.object({ query: z.string().min(1) }),
       async execute(raw, ctx) {
         const { query } = raw as { query: string };
         return { ok: true, echo: query, user: ctx.userDisplayName };
       },
     },
   ];
   ```
2. Daftarkan di `src/tools/plugins/index.ts` (array `PLUGIN_TOOLS`).
3. Jalankan `npm run typecheck && npm test`.

### 2. Menambah Slash Command Discord Baru
1. Buat file baru di `src/discord/commands/<nama>.command.ts` mengekspor objek `SlashCommand`.
2. Tambahkan ke array `commands` di `src/discord/commands/index.ts`.
3. Jalankan `npm run deploy-commands` agar muncul di Discord.

### 3. Mengganti / Menambah Model AI Gratis
- Cukup edit `config/models.yaml` (misal update model ID terbaru di Google AI Studio, Groq, atau OpenRouter), lalu ketik `/config reload` di Discord tanpa perlu mengubah kode TypeScript.

### 4. Aturan Arsitektur (Guardrails)
- **Arah Dependensi:** `discord/` -> (`ai/`, `memory/`, `persona/`, `rhythm/`, `tools/`) -> `db/` -> `config/` & `core/`. Folder `src/` tidak boleh meng-import dari `scripts/`.
- **Privasi Wajib:** Setiap query memori atau tool privat harus melewati `evaluatePrivacyPolicy()` (`src/memory/firewall.ts`) dan `requiredRole` + `requiresOwnerPrivate`.
- **Verifikasi Sebelum Deploy:** Selalu pastikan `npm run typecheck`, `npm run lint`, `npm run build`, dan `npm test` semuanya hijau (`0` error & `0` warning).
