import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import type { MemoryCategory } from '../../db/repositories/memories.repo.js';
import { createDaiwaEmbed } from '../formatter.js';
import type { SlashCommand } from './types.js';

export const memoryCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('memory')
    .setDescription('Lihat, ajari, dan kelola memori pembelajaran jangka panjang Daiwa.')
    .addSubcommand((sub) =>
      sub
        .setName('list')
        .setDescription('Lihat daftar memori yang sudah dipelajari Daiwa.')
        .addStringOption((opt) =>
          opt
            .setName('category')
            .setDescription('Filter kategori memori (opsional)')
            .addChoices(
              { name: 'Preference (Kebiasaan/Gaya)', value: 'preference' },
              { name: 'Lesson (Koreksi/Pelajaran)', value: 'lesson' },
              { name: 'Project (Proyek/Stack)', value: 'project' },
              { name: 'Fact (Fakta)', value: 'fact' },
              { name: 'Social (Lawan Bicara)', value: 'social' },
              { name: 'Note (Catatan)', value: 'note' },
            ),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('teach')
        .setDescription('Ajari Daiwa preferensi, aturan, atau pelajaran baru secara langsung.')
        .addStringOption((opt) =>
          opt
            .setName('content')
            .setDescription('Hal yang ingin kamu ajarkan agar diingat Daiwa')
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName('category')
            .setDescription('Kategori pembelajaran (default: lesson)')
            .addChoices(
              { name: 'Lesson (Aturan/Koreksi)', value: 'lesson' },
              { name: 'Preference (Preferensi)', value: 'preference' },
              { name: 'Project (Proyek)', value: 'project' },
              { name: 'Fact (Fakta)', value: 'fact' },
            ),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('learn')
        .setDescription(
          'Pelajari teks panduan atau riwayat channel ini untuk disimpan ke memori jangka panjang.',
        )
        .addStringOption((opt) =>
          opt
            .setName('text')
            .setDescription(
              'Tempel teks/panduan yang ingin dipelajari (kosongkan untuk belajar dari riwayat channel)',
            ),
        )
        .addIntegerOption((opt) =>
          opt
            .setName('messages')
            .setDescription(
              'Jumlah pesan terakhir channel yang dipelajari (default 25, jika text kosong)',
            )
            .setMinValue(5)
            .setMaxValue(60),
        ),
    )
    .addSubcommand((sub) =>
      sub.setName('stats').setDescription('Lihat statistik memori yang sudah dipelajari Daiwa.'),
    )
    .addSubcommand((sub) =>
      sub
        .setName('forget')
        .setDescription('Hapus satu memori berdasarkan ID.')
        .addIntegerOption((opt) => opt.setName('id').setDescription('ID memori').setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('wipe-channel')
        .setDescription('Hapus riwayat working memory pada channel/DM ini.'),
    ),
  requiredRole: 'OWNER',
  async execute(interaction, container) {
    const cfg = container.configManager.get();
    const sub = interaction.options.getSubcommand();

    if (sub === 'teach') {
      const content = interaction.options.getString('content', true);
      const category = (interaction.options.getString('category') ?? 'lesson') as MemoryCategory;
      const res = await container.memoriesRepo.upsertLearnedMemory({
        ownerUserId: null,
        conversationId: null,
        scope: 'owner_private',
        category,
        content,
        importance: 5,
      });
      await interaction.reply({
        content:
          res.action === 'reinforced'
            ? `🧠 Memori **[#${res.id}]** diperkuat (★5)! Aku pasti makin ingat ini, ${cfg.persona.owner_nickname}!`
            : `🧠 Siap! Pelajaran baru **[#${res.id}]** (\`${category}\` • ★5) sudah kusimpan ke ingatanku, ${cfg.persona.owner_nickname}!`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'learn') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const rawText = interaction.options.getString('text')?.trim();
      const msgCount = interaction.options.getInteger('messages') ?? 25;
      const isDM = interaction.channel?.isDMBased() ?? false;
      const scope = isDM ? 'owner_private' : 'channel_shared';

      let sourceText = rawText ?? '';
      let sourceLabel = 'Teks langsung dari Owner';

      if (!sourceText) {
        const ch = interaction.channel;
        if (!ch || !('messages' in ch)) {
          await interaction.editReply('⚠️ Channel ini tidak mendukung pembacaan riwayat pesan.');
          return;
        }
        const fetched = await ch.messages.fetch({ limit: msgCount });
        sourceText = [...fetched.values()]
          .reverse()
          .filter((m) => m.content.trim().length > 0)
          .map((m) => `${m.author.displayName}: ${m.content.slice(0, 300)}`)
          .join('\n');
        sourceLabel = `Riwayat ${msgCount} pesan terakhir`;
      }

      if (sourceText.trim().length < 20) {
        await interaction.editReply('⚠️ Tidak ada cukup teks bermakna untuk dipelajari.');
        return;
      }

      try {
        const learned = await container.memoryLearner.learnFromBulkText({
          userId: interaction.user.id,
          sourceLabel,
          text: sourceText,
          scope,
          conversationId: interaction.channelId,
        });

        const summaryLines =
          learned.items.length > 0
            ? learned.items.map((it) => `• ${it}`).join('\n')
            : '_Tidak ditemukan poin jangka panjang baru dari sumber ini._';

        const embed = createDaiwaEmbed(cfg.persona)
          .setTitle(`🧠 Selesai Belajar (${learned.created} baru, ${learned.reinforced} diperkuat)`)
          .setDescription(summaryLines.slice(0, 3800));
        await interaction.editReply({ embeds: [embed] });
      } catch (err) {
        container.logger.error({ err }, 'Gagal menjalankan /memory learn');
        await interaction.editReply(
          '⚠️ Gagal memproses pembelajaran saat ini. Coba lagi sebentar ya!',
        );
      }
      return;
    }

    if (sub === 'stats') {
      const stats = await container.memoriesRepo.getStats();
      const catLines =
        Object.entries(stats.byCategory)
          .map(([k, v]) => `• \`${k}\`: **${v}**`)
          .join('\n') || '_Belum ada data_';
      const scopeLines =
        Object.entries(stats.byScope)
          .map(([k, v]) => `• \`${k}\`: **${v}**`)
          .join('\n') || '_Belum ada data_';

      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle(`🧠 Statistik Pembelajaran Daiwa (Total: ${stats.total})`)
        .addFields(
          { name: 'Per Kategori', value: catLines, inline: true },
          { name: 'Per Scope Privasi', value: scopeLines, inline: true },
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === 'list') {
      const category = (interaction.options.getString('category') ?? undefined) as
        | MemoryCategory
        | undefined;
      const rows = await container.memoriesRepo.listScoped({
        allowedScopes: ['owner_private', 'channel_shared', 'user_public'],
        category,
        limit: 20,
      });
      const lines =
        rows.length > 0
          ? rows
              .map(
                (m) =>
                  `• **[#${m.id}]** \`${m.scope}/${m.category}\` ★${m.importance} — ${m.content.slice(0, 140)}`,
              )
              .join('\n')
          : '_Belum ada memori tersimpan untuk filter ini._';
      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle(`🧠 Memori Tersimpan (${rows.length})`)
        .setDescription(lines);
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === 'forget') {
      const id = interaction.options.getInteger('id', true);
      const deleted = await container.memoriesRepo.deleteById(id);
      await interaction.reply({
        content: deleted ? `🗑️ Memori #${id} sudah dihapus.` : `Memori #${id} tidak ditemukan.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await container.conversationsRepo.wipeConversationMessages(interaction.channelId);
    await interaction.reply({
      content: '🧹 Riwayat working memory untuk channel/DM ini sudah dibersihkan!',
      flags: MessageFlags.Ephemeral,
    });
  },
};
