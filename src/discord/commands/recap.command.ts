import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { createDaiwaEmbed } from '../formatter.js';
import type { SlashCommand } from './types.js';

export const recapCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('recap')
    .setDescription('Rangkum diskusi terbaru di channel/thread ini menjadi poin ringkas.')
    .addIntegerOption((opt) =>
      opt
        .setName('count')
        .setDescription('Jumlah pesan terakhir yang dirangkum (default 30)')
        .setMinValue(5)
        .setMaxValue(80),
    ),
  requiredRole: 'TRUSTED',
  async execute(interaction, container) {
    const cfg = container.configManager.get();
    const count = interaction.options.getInteger('count') ?? 30;
    const channel = interaction.channel;

    if (!channel || !('messages' in channel)) {
      await interaction.reply({
        content: 'Channel ini tidak mendukung pengambilan riwayat pesan.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply();

    try {
      const fetched = await channel.messages.fetch({ limit: count });
      const ordered = [...fetched.values()].reverse();
      const transcript = ordered
        .filter((m) => m.content.trim().length > 0)
        .map((m) => `${m.author.displayName}: ${m.content.slice(0, 300)}`)
        .join('\n');

      if (transcript.length === 0) {
        await interaction.editReply('Tidak ada pesan teks yang bisa dirangkum di channel ini.');
        return;
      }

      const summary = await container.llmRouter.generate({
        profile: 'fast_classify',
        system:
          'Kamu adalah Daiwa Scarlet. Rangkum diskusi Discord berikut dalam bahasa Indonesia secara terstruktur: (1) Topik Utama, (2) Poin Penting / Keputusan, (3) Action Items (jika ada). Jangan mengarang informasi.',
        messages: [{ role: 'user', content: transcript.slice(0, 14_000) }],
        maxSteps: 1,
      });

      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle(`📝 Rekap Diskusi (${ordered.length} pesan terakhir)`)
        .setDescription(summary.text.slice(0, 4000));
      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      container.logger.error({ err }, 'Gagal membuat recap channel');
      await interaction.editReply('⚠️ Gagal merangkum diskusi saat ini. Coba beberapa saat lagi.');
    }
  },
};
