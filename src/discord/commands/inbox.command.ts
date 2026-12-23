import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { createDaiwaEmbed } from '../formatter.js';
import type { SlashCommand } from './types.js';

export const inboxCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('inbox')
    .setDescription('Lihat atau bersihkan pesan titipan dari lawan bicara (Secretary Relay).')
    .addSubcommand((sub) => sub.setName('view').setDescription('Lihat pesan titipan belum dibaca.'))
    .addSubcommand((sub) =>
      sub.setName('clear').setDescription('Tandai semua pesan titipan sudah dibaca.'),
    ),
  requiredRole: 'OWNER',
  async execute(interaction, container) {
    const cfg = container.configManager.get();
    const sub = interaction.options.getSubcommand();

    if (sub === 'clear') {
      const count = await container.relayRepo.markAllRead();
      await interaction.reply({
        content: `📬 **${count}** pesan titipan ditandai sudah dibaca.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const items = await container.relayRepo.listUnread(15);
    const lines =
      items.length > 0
        ? items
            .map(
              (m) =>
                `• **${m.fromDisplayName ?? m.fromUserId}** (<t:${Math.floor(m.createdAt / 1000)}:R> di <#${m.sourceChannelId}>):\n  ${m.summary}`,
            )
            .join('\n\n')
        : '_Inbox bersih! Belum ada pesan titipan baru._';

    const embed = createDaiwaEmbed(cfg.persona)
      .setTitle(`📬 Secretary Relay Inbox (${items.length} belum dibaca)`)
      .setDescription(lines);
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
