import { z } from 'zod';
import { formatBytes } from '../../integrations/google-drive.js';
import type { DaiwaToolDefinition } from '../types.js';

export const googleDriveTools: DaiwaToolDefinition[] = [
  {
    name: 'gdrive_search_files',
    description:
      'Cari file di Google Drive pribadi Owner berdasarkan nama atau isi teks. Mengembalikan ID file, nama, ukuran, tipe, dan link.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: true,
    inputSchema: z.object({
      query: z.string().min(1).max(200),
      limit: z.number().int().min(1).max(15).default(8),
    }),
    async execute(raw, ctx) {
      const input = raw as { query: string; limit: number };
      const driveCfg = ctx.configManager.get().permissions.google_drive;
      if (!driveCfg.enabled) {
        return {
          ok: false,
          error: 'Integrasi Google Drive sedang dinonaktifkan di permissions.yaml.',
        };
      }
      if (!ctx.googleDrive.isConfigured()) {
        return {
          ok: false,
          error: 'Google Drive belum dikonfigurasi di .env (lihat docs/GOOGLE_DRIVE_SETUP.md).',
        };
      }

      const files = await ctx.googleDrive.searchFiles({
        query: input.query,
        folderId: driveCfg.default_folder_id || undefined,
        limit: input.limit,
      });

      return {
        ok: true,
        count: files.length,
        files: files.map((f) => ({
          id: f.id,
          name: f.name,
          mimeType: f.mimeType,
          size: formatBytes(f.sizeBytes),
          webViewLink: f.webViewLink,
        })),
      };
    },
  },
  {
    name: 'gdrive_list_recent',
    description: 'Lihat daftar file terbaru yang dimodifikasi di Google Drive milik Owner.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: true,
    inputSchema: z.object({
      limit: z.number().int().min(1).max(15).default(10),
    }),
    async execute(raw, ctx) {
      const input = raw as { limit: number };
      const driveCfg = ctx.configManager.get().permissions.google_drive;
      if (!driveCfg.enabled || !ctx.googleDrive.isConfigured()) {
        return {
          ok: false,
          error: 'Google Drive belum aktif atau kredensial belum diisi di .env.',
        };
      }

      const files = await ctx.googleDrive.listRecentFiles({
        folderId: driveCfg.default_folder_id || undefined,
        limit: input.limit,
      });

      return {
        ok: true,
        count: files.length,
        files: files.map((f) => ({
          id: f.id,
          name: f.name,
          size: formatBytes(f.sizeBytes),
          modifiedTime: f.modifiedTime,
          webViewLink: f.webViewLink,
        })),
      };
    },
  },
  {
    name: 'gdrive_send_file',
    description:
      'Unduh file dari Google Drive milik Owner berdasarkan fileId (otomatis mengekspor Google Docs/Sheets/Slides) lalu kirimkan ke DM Owner atau ke channel server Discord tertentu.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: true,
    inputSchema: z.object({
      fileId: z.string().min(5).describe('ID file Google Drive hasil dari gdrive_search_files'),
      destination: z
        .enum(['OWNER_DM', 'CURRENT_CHANNEL', 'CHANNEL_ID'])
        .default('OWNER_DM')
        .describe('Tujuan pengiriman: OWNER_DM, CURRENT_CHANNEL, atau CHANNEL_ID'),
      targetChannelId: z
        .string()
        .optional()
        .describe('Wajib diisi jika destination adalah CHANNEL_ID'),
      caption: z.string().max(500).optional().describe('Pesan pengantar bersama file'),
    }),
    async execute(raw, ctx) {
      const input = raw as {
        fileId: string;
        destination: 'OWNER_DM' | 'CURRENT_CHANNEL' | 'CHANNEL_ID';
        targetChannelId?: string;
        caption?: string;
      };

      const perms = ctx.configManager.get().permissions;
      if (!perms.google_drive.enabled || !ctx.googleDrive.isConfigured()) {
        return { ok: false, error: 'Google Drive belum dikonfigurasi di .env.' };
      }
      if (!ctx.deliverFileToDiscord) {
        return {
          ok: false,
          error: 'Layanan pengiriman file Discord tidak tersedia di konteks ini.',
        };
      }

      if (input.destination === 'CHANNEL_ID') {
        if (!input.targetChannelId) {
          return { ok: false, error: 'targetChannelId wajib diisi saat destination = CHANNEL_ID.' };
        }
        if (perms.channels.blocked_channel_ids.includes(input.targetChannelId)) {
          return { ok: false, error: 'Channel tujuan termasuk dalam daftar blocked_channel_ids.' };
        }
        if (
          perms.google_drive.allowed_send_channel_ids.length > 0 &&
          !perms.google_drive.allowed_send_channel_ids.includes(input.targetChannelId)
        ) {
          return {
            ok: false,
            error: 'Channel tujuan tidak terdaftar di google_drive.allowed_send_channel_ids.',
          };
        }
      }

      const maxBytes = perms.google_drive.max_upload_mb * 1024 * 1024;
      const downloaded = await ctx.googleDrive.downloadFile(input.fileId, maxBytes);

      if (!downloaded.ok) {
        return {
          ok: false,
          tooLarge: downloaded.tooLarge ?? false,
          error: downloaded.error,
          webViewLink: downloaded.metadata?.webViewLink ?? null,
        };
      }

      const delivered = await ctx.deliverFileToDiscord({
        destination: input.destination,
        targetChannelId: input.targetChannelId,
        filename: downloaded.filename,
        buffer: downloaded.buffer,
        caption:
          input.caption ??
          `📁 File dari Google Drive: **${downloaded.filename}** (${formatBytes(downloaded.buffer.byteLength)})`,
      });

      if (!delivered.ok) {
        return { ok: false, error: delivered.error };
      }

      return {
        ok: true,
        filename: downloaded.filename,
        size: formatBytes(downloaded.buffer.byteLength),
        sentTo: delivered.targetLabel,
        webViewLink: downloaded.metadata.webViewLink,
      };
    },
  },
];
