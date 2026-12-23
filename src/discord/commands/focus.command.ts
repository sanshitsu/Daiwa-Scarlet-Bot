import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { buildFocusCompletedMessage, buildFocusStartedMessage } from '../../persona/templates.js';
import { parseFocusPreset } from '../../rhythm/state-machine.js';
import { createDaiwaEmbed } from '../formatter.js';
import type { SlashCommand } from './types.js';

export const focusCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('focus')
    .setDescription('Kelola blok fokus kerja (Deep Work / Pomodoro) bersama Daiwa.')
    .addSubcommand((sub) =>
      sub
        .setName('start')
        .setDescription('Mulai sesi fokus kerja baru.')
        .addIntegerOption((opt) =>
          opt
            .setName('minutes')
            .setDescription('Durasi fokus dalam menit (default mengikuti preset rhythm.yaml)')
            .setMinValue(5)
            .setMaxValue(180),
        )
        .addStringOption((opt) =>
          opt.setName('label').setDescription('Apa target yang dikerjakan pada blok ini?'),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('stop')
        .setDescription('Akhiri sesi fokus saat ini.')
        .addStringOption((opt) =>
          opt.setName('blocker').setDescription('Catatan hambatan jika terhenti (opsional)'),
        ),
    )
    .addSubcommand((sub) =>
      sub.setName('status').setDescription('Cek sisa waktu sesi fokus aktif.'),
    ),
  requiredRole: 'OWNER',
  async execute(interaction, container) {
    const cfg = container.configManager.get();
    const sub = interaction.options.getSubcommand();

    if (sub === 'start') {
      const preset = parseFocusPreset(cfg.rhythm.focus_defaults.preset);
      const minutes = interaction.options.getInteger('minutes') ?? preset.focusMinutes;
      const label = interaction.options.getString('label') ?? 'Deep Work Session';

      const started = await container.rhythmState.startFocus({ minutes, label });
      const msg = buildFocusStartedMessage({
        persona: cfg.persona,
        minutes: started.plannedMinutes,
        label: started.label,
        relayEnabled: container.rhythmState.isSecretaryRelayActive(cfg.rhythm),
      });
      await interaction.reply({ embeds: [msg.embed], components: msg.components });
      return;
    }

    if (sub === 'stop') {
      const blocker = interaction.options.getString('blocker') ?? undefined;
      const finished = await container.rhythmState.finishFocus(
        blocker ? 'INTERRUPTED' : 'COMPLETED',
        blocker,
      );
      if (!finished) {
        await interaction.reply({
          content: 'Tidak ada sesi fokus yang sedang berjalan saat ini.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const { breakMinutes } = parseFocusPreset(cfg.rhythm.focus_defaults.preset);
      const msg = buildFocusCompletedMessage({
        persona: cfg.persona,
        actualMinutes: finished.actualMinutes,
        hydrationTip: cfg.rhythm.focus_defaults.hydration_reminder_between_blocks,
        breakMinutes,
      });
      await interaction.reply({ embeds: [msg.embed], components: msg.components });
      return;
    }

    const active = container.rhythmState.getActiveFocus();
    if (!active) {
      await interaction.reply({
        content: `Belum ada sesi fokus aktif (Phase saat ini: \`${container.rhythmState.getPhase()}\`). Jalankan \`/focus start\` untuk mulai!`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const remainMin = Math.max(0, Math.ceil((active.endsAt - Date.now()) / 60_000));
    const embed = createDaiwaEmbed(cfg.persona)
      .setTitle('🔥 Sesi Fokus Sedang Berjalan')
      .setDescription(
        `**Target:** ${active.label}\n**Sisa Waktu:** ~**${remainMin} menit** (${active.mode})`,
      );
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
