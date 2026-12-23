import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { buildMiddayCheckMessage, buildMorningBriefingMessage } from '../../persona/templates.js';
import { generateWeeklyAnalytics } from '../../rhythm/analytics.js';
import { createDaiwaEmbed } from '../formatter.js';
import type { SlashCommand } from './types.js';

export const rhythmCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('rhythm')
    .setDescription('Atur ritme kerja harian, laporan mingguan, dan mode libur/jeda.')
    .addSubcommand((sub) =>
      sub.setName('today').setDescription('Tampilkan Morning Briefing / agenda hari ini.'),
    )
    .addSubcommand((sub) =>
      sub.setName('checkin').setDescription('Lakukan cek energi & pace sekarang.'),
    )
    .addSubcommand((sub) =>
      sub.setName('report').setDescription('Lihat Weekly Race Report (7 hari terakhir).'),
    )
    .addSubcommand((sub) =>
      sub
        .setName('pause')
        .setDescription('Jeda semua pengingat ritme (libur/sakit).')
        .addIntegerOption((opt) =>
          opt
            .setName('hours')
            .setDescription('Durasi jeda dalam jam (default 24)')
            .setMinValue(1)
            .setMaxValue(336),
        ),
    )
    .addSubcommand((sub) =>
      sub.setName('resume').setDescription('Aktifkan kembali jadwal ritme kerja.'),
    ),
  requiredRole: 'OWNER',
  async execute(interaction, container) {
    const cfg = container.configManager.get();
    const sub = interaction.options.getSubcommand();

    if (sub === 'today') {
      const [mits, open, unread] = await Promise.all([
        container.tasksRepo.listMits(),
        container.tasksRepo.listOpen(10),
        container.relayRepo.listUnread(10),
      ]);
      const msg = buildMorningBriefingMessage({
        persona: cfg.persona,
        mits,
        otherTasks: open.filter((t) => t.isMit === 0),
        unreadRelayCount: unread.length,
        preset: cfg.rhythm.focus_defaults.preset,
      });
      await interaction.reply({ embeds: [msg.embed], components: msg.components });
      return;
    }

    if (sub === 'checkin') {
      const msg = buildMiddayCheckMessage(cfg.persona);
      await interaction.reply({ embeds: [msg.embed], components: msg.components });
      return;
    }

    if (sub === 'report') {
      const report = await generateWeeklyAnalytics({
        rhythmRepo: container.rhythmRepo,
        tasksRepo: container.tasksRepo,
        timezone: cfg.rhythm.timezone,
      });
      const habitText =
        report.habits.length > 0
          ? report.habits
              .map((h) => `• **${h.name}**: 🔥 ${h.currentStreak} hari (Rekor: ${h.bestStreak})`)
              .join('\n')
          : '_Belum ada habit tercatat._';
      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle('🏆 Weekly Race Report — 7 Hari Terakhir')
        .addFields(
          {
            name: '⏱️ Total Fokus',
            value: `**${(report.totalFocusMinutes / 60).toFixed(1)} jam** (${report.totalFocusMinutes}m)`,
            inline: true,
          },
          {
            name: '🎯 Completion Rate',
            value: `**${report.completionRatePct}%** (${report.completedSessions}/${report.totalSessions})`,
            inline: true,
          },
          { name: '✅ Tugas Selesai', value: `**${report.tasksCompleted}**`, inline: true },
          { name: '⚡ Jam Paling Produktif', value: report.peakFocusHourLabel, inline: false },
          { name: '🔥 Habit Streaks', value: habitText, inline: false },
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === 'pause') {
      const hours = interaction.options.getInteger('hours') ?? 24;
      const until = await container.rhythmState.pause(hours);
      await interaction.reply({
        content: `🌴 Mode jeda ritme aktif selama **${hours} jam** (sampai <t:${Math.floor(until / 1000)}:f>). Istirahat yang baik, ${cfg.persona.owner_nickname}!`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await container.rhythmState.resume();
    await interaction.reply({
      content: `🏁 Ritme kerja aktif kembali! Ayo kembali ke lintasan, ${cfg.persona.owner_nickname}!`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
