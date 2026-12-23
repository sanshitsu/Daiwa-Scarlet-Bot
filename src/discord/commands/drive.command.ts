import { ChannelType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { formatBytes } from '../../integrations/google-drive.js';
import { deliverDiscordFile } from '../delivery.js';
import { createDaiwaEmbed } from '../formatter.js';
import type { SlashCommand } from './types.js';

export const driveCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('drive')
    .setDescription(
      'Akses Google Drive milik Owner: cari, lihat file terbaru, dan kirim file ke DM/server.',
    )
    .addSubcommand((sub) =>
      sub
        .setName('search')
        .setDescription('Cari file di Google Drive berdasarkan nama atau kata kunci.')
        .addStringOption((opt) =>
          opt.setName('query').setDescription('Nama atau kata kunci file').setRequired(true),
        )
        .addIntegerOption((opt) =>
          opt
            .setName('limit')
            .setDescription('Maksimal hasil (default 8)')
            .setMinValue(1)
            .setMaxValue(15),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('recent')
        .setDescription('Lihat file terbaru yang diubah di Google Drive.')
        .addIntegerOption((opt) =>
          opt
            .setName('limit')
            .setDescription('Jumlah file (default 10)')
            .setMinValue(1)
            .setMaxValue(15),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('send')
        .setDescription(
          'Ambil file dari Google Drive dan kirim ke DM kamu atau channel Discord pilihan.',
        )
        .addStringOption((opt) =>
          opt
            .setName('file_id')
            .setDescription('ID file Google Drive (ambil dari /drive search atau recent)')
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName('destination')
            .setDescription('Tujuan pengiriman (default: DM kamu)')
            .addChoices(
              { name: 'DM Saya (Owner DM)', value: 'OWNER_DM' },
              { name: 'Channel Saat Ini', value: 'CURRENT_CHANNEL' },
              { name: 'Channel Server Tertentu', value: 'CHANNEL_ID' },
            ),
        )
        .addChannelOption((opt) =>
          opt
            .setName('channel')
            .setDescription(
              'Pilih channel server tujuan (wajib jika destination = Channel Server Tertentu)',
            )
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.PublicThread,
              ChannelType.PrivateThread,
            ),
        )
        .addStringOption((opt) =>
          opt.setName('caption').setDescription('Pesan pengantar saat mengirim file (opsional)'),
        ),
    )
    .addSubcommand((sub) =>
      sub.setName('status').setDescription('Cek status koneksi Google Drive dan batas upload.'),
    ),
  requiredRole: 'OWNER',
  async execute(interaction, container) {
    const cfg = container.configManager.get();
    const driveCfg = cfg.permissions.google_drive;
    const sub = interaction.options.getSubcommand();

    if (sub === 'status') {
      const configured = container.googleDrive.isConfigured();
      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle('☁️ Status Integrasi Google Drive')
        .addFields(
          {
            name: 'Koneksi',
            value: configured
              ? `🟢 Terkonfigurasi (\`${container.googleDrive.getAuthMode()}\`)`
              : '⚪ Belum dikonfigurasi (isi kredensial di `.env`, lihat `docs/GOOGLE_DRIVE_SETUP.md`)',
            inline: false,
          },
          {
            name: 'Pengaturan',
            value: `Aktif: \`${driveCfg.enabled ? 'YA' : 'TIDAK'}\` • Batas Upload: **${driveCfg.max_upload_mb} MB** • Folder Default: \`${driveCfg.default_folder_id || 'Semua yang dibagikan'}\``,
            inline: false,
          },
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (!driveCfg.enabled || !container.googleDrive.isConfigured()) {
      await interaction.reply({
        content:
          '⚠️ Google Drive belum dikonfigurasi atau dinonaktifkan. Lihat panduan singkat di `docs/GOOGLE_DRIVE_SETUP.md` lalu isi kredensial di `.env`.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      if (sub === 'search' || sub === 'recent') {
        const limit = interaction.options.getInteger('limit') ?? (sub === 'search' ? 8 : 10);
        const query = sub === 'search' ? interaction.options.getString('query', true) : '';
        const files =
          sub === 'search'
            ? await container.googleDrive.searchFiles({
                query,
                folderId: driveCfg.default_folder_id || undefined,
                limit,
              })
            : await container.googleDrive.listRecentFiles({
                folderId: driveCfg.default_folder_id || undefined,
                limit,
              });

        const lines =
          files.length > 0
            ? files
                .map(
                  (f) =>
                    `• **${f.name}** (${formatBytes(f.sizeBytes)})\n  ID: \`${f.id}\`${f.webViewLink ? ` • [Buka di Drive](${f.webViewLink})` : ''}`,
                )
                .join('\n\n')
            : '_Tidak ditemukan file yang cocok (pastikan folder sudah dibagikan ke Service Account atau cek kata kunci)._';

        const embed = createDaiwaEmbed(cfg.persona)
          .setTitle(
            sub === 'search'
              ? `🔎 Google Drive: "${query}" (${files.length})`
              : `🕒 File Terbaru Google Drive (${files.length})`,
          )
          .setDescription(lines.slice(0, 4000));
        await interaction.editReply({ embeds: [embed] });
        return;
      }

      if (sub === 'send') {
        const fileId = interaction.options.getString('file_id', true).trim();
        const dest = (interaction.options.getString('destination') ?? 'OWNER_DM') as
          | 'OWNER_DM'
          | 'CURRENT_CHANNEL'
          | 'CHANNEL_ID';
        const selectedChannel = interaction.options.getChannel('channel');
        const customCaption = interaction.options.getString('caption') ?? undefined;

        if (dest === 'CHANNEL_ID' && !selectedChannel) {
          await interaction.editReply(
            '⚠️ Pilih opsi `channel` jika kamu memilih tujuan **Channel Server Tertentu**.',
          );
          return;
        }

        const targetChannelId = selectedChannel?.id;
        if (targetChannelId) {
          if (cfg.permissions.channels.blocked_channel_ids.includes(targetChannelId)) {
            await interaction.editReply(
              '⚠️ Channel tersebut termasuk dalam daftar `blocked_channel_ids`.',
            );
            return;
          }
          if (
            driveCfg.allowed_send_channel_ids.length > 0 &&
            !driveCfg.allowed_send_channel_ids.includes(targetChannelId)
          ) {
            await interaction.editReply(
              '⚠️ Channel tersebut belum terdaftar di `google_drive.allowed_send_channel_ids`.',
            );
            return;
          }
        }

        const maxBytes = driveCfg.max_upload_mb * 1024 * 1024;
        const downloaded = await container.googleDrive.downloadFile(fileId, maxBytes);

        if (!downloaded.ok) {
          const linkText = downloaded.metadata?.webViewLink
            ? `\n🔗 Buka langsung di Google Drive: ${downloaded.metadata.webViewLink}`
            : '';
          await interaction.editReply(`⚠️ ${downloaded.error}${linkText}`);
          return;
        }

        const delivered = await deliverDiscordFile({
          client: interaction.client,
          configManager: container.configManager,
          currentChannelId: interaction.channelId,
          destination: dest,
          targetChannelId,
          filename: downloaded.filename,
          buffer: downloaded.buffer,
          caption:
            customCaption ??
            `📁 File dari Google Drive: **${downloaded.filename}** (${formatBytes(downloaded.buffer.byteLength)})`,
        });

        if (!delivered.ok) {
          await interaction.editReply(`⚠️ ${delivered.error}`);
          return;
        }

        await interaction.editReply(
          `✅ File **${downloaded.filename}** (${formatBytes(downloaded.buffer.byteLength)}) berhasil dikirim ke ${delivered.targetLabel}!`,
        );
      }
    } catch (err) {
      container.logger.error({ err, sub }, 'Error saat menjalankan /drive');
      await interaction.editReply(
        `⚠️ Gagal mengakses Google Drive: ${err instanceof Error ? err.message.slice(0, 220) : String(err)}`,
      );
    }
  },
};
