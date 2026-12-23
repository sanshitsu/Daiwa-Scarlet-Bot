import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { getConfiguredProviders } from '../../config/env.js';
import { createDaiwaEmbed, formatDuration } from '../formatter.js';
import type { SlashCommand } from './types.js';

export const statusCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('status')
    .setDescription(
      'Lihat status sistem, kesehatan provider AI gratis, kuota harian, dan ritme Daiwa.',
    ),
  requiredRole: 'GUEST',
  async execute(interaction, container) {
    const cfg = container.configManager.get();
    const uptimeMs = Date.now() - container.startedAt.getTime();
    const memMb = (process.memoryUsage().rss / 1024 / 1024).toFixed(1);
    const dbBytes = container.database.getFileSizeBytes();
    const dbSizeText =
      dbBytes !== null ? `${(dbBytes / 1024).toFixed(1)} KB` : 'In-Memory / Remote';

    const providers = getConfiguredProviders(container.env);
    const health = container.llmRouter.getHealthSnapshot();
    const dailyStats = await container.quotaTracker.getDailySummary();
    const googlePoolStatus = container.providerFactory.getGoogleKeyPool().getStatus();
    const isOwner =
      cfg.permissions.owner_id.length > 0 && interaction.user.id === cfg.permissions.owner_id;

    const healthLines = health.map((h) => {
      const icon = !h.configured ? '⚪' : h.circuitOpen ? '🟠' : '🟢';
      const detail = !h.configured
        ? 'belum diisi'
        : h.circuitOpen
          ? `cooldown ${h.cooldownRemainingSec}d`
          : h.provider === 'google'
            ? `siap (${googlePoolStatus.readyKeys}/${googlePoolStatus.totalKeys} key)`
            : 'siap';
      return `${icon} \`${h.provider}\`: ${detail}`;
    });

    if (isOwner && googlePoolStatus.totalKeys > 0) {
      const keySummary = googlePoolStatus.details
        .map((k) => `#${k.index} \`${k.snippet}\` (${k.status})`)
        .join(' · ');
      healthLines.push(`🔑 Pool Key: ${keySummary}`);
    }

    const usageLines =
      dailyStats.length > 0
        ? dailyStats
            .slice(0, 5)
            .map(
              (s) =>
                `• \`${s.provider}:${s.model}\` — **${s.requestsToday}** req (${s.failuresToday} err)`,
            )
            .join('\n')
        : '_Belum ada request AI hari ini._';

    const activeFocus = container.rhythmState.getActiveFocus();
    const focusText = activeFocus
      ? `🔥 **${activeFocus.label}** (sisa ~${Math.max(0, Math.ceil((activeFocus.endsAt - Date.now()) / 60_000))}m)`
      : `Phase: \`${container.rhythmState.getPhase()}\``;

    const embed = createDaiwaEmbed(cfg.persona)
      .setTitle(`🏁 Status Sistem — ${cfg.persona.full_name}`)
      .setDescription(
        `Semuanya terpantau rapi, ${cfg.persona.owner_nickname}! Provider terkonfigurasi: ${
          providers.length > 0 ? providers.map((p) => `\`${p}\``).join(', ') : '_kosong_'
        }.`,
      )
      .addFields(
        { name: '⏱️ Uptime', value: formatDuration(uptimeMs), inline: true },
        { name: '💾 RAM / DB', value: `${memMb} MB / ${dbSizeText}`, inline: true },
        {
          name: '🎭 Persona',
          value: `Tsundere Lv.${cfg.persona.tsundere_level} (${cfg.persona.language})`,
          inline: true,
        },
        { name: '🤖 Kesehatan Provider AI', value: healthLines.join('\n'), inline: false },
        { name: '📊 Pemakaian AI Hari Ini', value: usageLines, inline: false },
        {
          name: '⚡ Ritme, Integrasi & Sandbox',
          value: `${focusText} • Jam Kerja: \`${cfg.rhythm.work_hours.start}–${cfg.rhythm.work_hours.end} WIB\` • Skills: **${container.skillRegistry.list().length}** • Plane: \`${container.plane.isConfigured() ? 'AKTIF' : 'belum diset'}\` • Google Drive: \`${container.googleDrive.isConfigured() ? container.googleDrive.getAuthMode() : 'belum diset'}\` • Sandbox: \`${cfg.permissions.workspace.enabled ? 'AKTIF' : 'NONAKTIF'}\``,
          inline: false,
        },
      );

    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
