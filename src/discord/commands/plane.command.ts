import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { formatPlaneUrgencyBadge, type PlaneTaskItem } from '../../integrations/plane.js';
import { createDaiwaEmbed } from '../formatter.js';
import type { SlashCommand } from './types.js';

export function formatPlaneTaskLines(tasks: PlaneTaskItem[], limit = 12): string {
  if (tasks.length === 0) return '_Tidak ada tugas di kategori ini._';
  return tasks
    .slice(0, limit)
    .map((t) => {
      const code = t.sequenceId ? `\`MM-${String(t.sequenceId).padStart(5, '0')}\` ` : '';
      return `• ${code}**${t.title}**\n  Status: \`${t.stateName}\` · ${formatPlaneUrgencyBadge(t)}`;
    })
    .join('\n');
}

export const planeCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('plane')
    .setDescription(
      'Pantau tugas Plane milikmu yang sedang Start dan deadlinenya mepet (khusus Owner).',
    )
    .addSubcommand((sub) =>
      sub
        .setName('status')
        .setDescription('Ringkasan tugas sedang Start + deadline mepet di Plane.'),
    )
    .addSubcommand((sub) =>
      sub.setName('started').setDescription('Daftar tugas Plane yang sedang Start (In Progress).'),
    )
    .addSubcommand((sub) =>
      sub
        .setName('deadlines')
        .setDescription('Daftar tugas Plane yang Overdue atau deadlinenya mepet.'),
    )
    .addSubcommand((sub) =>
      sub
        .setName('all')
        .setDescription('Semua tugas aktif milikmu di Plane (diurutkan dari deadline terdekat).'),
    ),
  requiredRole: 'OWNER',
  async execute(interaction, container) {
    const cfg = container.configManager.get();
    const planeCfg = cfg.rhythm.plane;
    const sub = interaction.options.getSubcommand();

    if (!container.plane.isConfigured()) {
      await interaction.reply({
        content:
          '⚠️ Integrasi Plane belum aktif. Pastikan `PLANE_API_KEY` ada di `.env` dan `plane.user_id` terisi di `config/rhythm.yaml`.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const summary = await container.plane.getSummary({ forceRefresh: true });

      if (sub === 'started') {
        const embed = createDaiwaEmbed(cfg.persona)
          .setTitle(`🚀 Tugas Plane Sedang Start (${summary.started.length})`)
          .setDescription(formatPlaneTaskLines(summary.started, 15).slice(0, 4000));
        await interaction.editReply({ embeds: [embed] });
        return;
      }

      if (sub === 'deadlines') {
        const embed = createDaiwaEmbed(cfg.persona, true)
          .setTitle(
            `🔥 Tugas Plane Deadline Mepet ≤ H-${planeCfg.urgent_days_threshold} (${summary.urgentDeadlines.length})`,
          )
          .setDescription(formatPlaneTaskLines(summary.urgentDeadlines, 15).slice(0, 4000));
        await interaction.editReply({ embeds: [embed] });
        return;
      }

      if (sub === 'all') {
        const merged = [
          ...new Map(
            [...summary.started, ...summary.urgentDeadlines, ...summary.otherOpen].map((t) => [
              t.id,
              t,
            ]),
          ).values(),
        ];
        const embed = createDaiwaEmbed(cfg.persona)
          .setTitle(`📌 Semua Tugas Aktif Plane (${merged.length})`)
          .setDescription(formatPlaneTaskLines(merged, 18).slice(0, 4000));
        await interaction.editReply({ embeds: [embed] });
        return;
      }

      // sub === 'status'
      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle(`📊 Ringkasan Plane — Workspace \`${planeCfg.workspace_slug}\``)
        .setDescription(
          `Total tugas aktif milikmu: **${summary.totalOpen}** • Sedang Start: **${summary.started.length}** • Deadline Mepet: **${summary.urgentDeadlines.length}**`,
        )
        .addFields(
          {
            name: `🚀 Sedang Start (${summary.started.length})`,
            value: formatPlaneTaskLines(summary.started, 6).slice(0, 1000),
            inline: false,
          },
          {
            name: `🔥 Deadline Mepet / Overdue (${summary.urgentDeadlines.length})`,
            value: formatPlaneTaskLines(summary.urgentDeadlines, 6).slice(0, 1000),
            inline: false,
          },
          {
            name: '⏰ Pengingat Otomatis',
            value: `Aktif pukul \`${planeCfg.reminder_times.join(' & ')} WIB\` (hari kerja)`,
            inline: false,
          },
        );
      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      container.logger.error({ err, sub }, 'Error saat mengakses Plane API');
      await interaction.editReply(
        `⚠️ Gagal mengambil data Plane: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`,
      );
    }
  },
};
