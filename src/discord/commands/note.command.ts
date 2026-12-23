import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { createDaiwaEmbed } from '../formatter.js';
import type { SlashCommand } from './types.js';

export const noteCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('note')
    .setDescription('Second Brain — simpan dan cari catatan, ide, atau referensi pribadi.')
    .addSubcommand((sub) =>
      sub
        .setName('save')
        .setDescription('Simpan catatan baru.')
        .addStringOption((opt) =>
          opt.setName('content').setDescription('Isi catatan atau link').setRequired(true),
        )
        .addIntegerOption((opt) =>
          opt
            .setName('importance')
            .setDescription('Tingkat kepentingan (1–5)')
            .setMinValue(1)
            .setMaxValue(5),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('search')
        .setDescription('Cari catatan tersimpan.')
        .addStringOption((opt) =>
          opt.setName('query').setDescription('Kata kunci / topik').setRequired(true),
        ),
    )
    .addSubcommand((sub) => sub.setName('recent').setDescription('Lihat catatan terbaru.')),
  requiredRole: 'OWNER',
  async execute(interaction, container) {
    const cfg = container.configManager.get();
    const sub = interaction.options.getSubcommand();

    if (sub === 'save') {
      const content = interaction.options.getString('content', true);
      const importance = interaction.options.getInteger('importance') ?? 3;
      const id = await container.memoriesRepo.save({
        ownerUserId: null,
        conversationId: null,
        scope: 'owner_private',
        category: 'note',
        content,
        importance,
      });
      await interaction.reply({
        content: `📝 Catatan **[#${id}]** tersimpan di Second Brain!`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'search') {
      const query = interaction.options.getString('query', true);
      const results = await container.memoriesRepo.searchScoped({
        query,
        allowedScopes: ['owner_private', 'channel_shared', 'user_public'],
        category: 'note',
        limit: 8,
      });
      const lines =
        results.length > 0
          ? results.map((r) => `• **[#${r.id}]** ${r.content.slice(0, 180)}`).join('\n')
          : `_Tidak ditemukan catatan untuk "${query}"._`;
      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle(`🔎 Hasil Pencarian Catatan: "${query}"`)
        .setDescription(lines);
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    const recent = await container.memoriesRepo.listScoped({
      allowedScopes: ['owner_private'],
      category: 'note',
      limit: 10,
    });
    const lines =
      recent.length > 0
        ? recent.map((r) => `• **[#${r.id}]** ${r.content.slice(0, 180)}`).join('\n')
        : '_Belum ada catatan tersimpan._';
    const embed = createDaiwaEmbed(cfg.persona)
      .setTitle(`📚 Catatan Terbaru (${recent.length})`)
      .setDescription(lines);
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
