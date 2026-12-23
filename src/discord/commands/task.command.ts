import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import type { TaskPriority } from '../../db/repositories/tasks.repo.js';
import { createDaiwaEmbed } from '../formatter.js';
import type { SlashCommand } from './types.js';

export const taskCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('task')
    .setDescription('Kelola daftar tugas dan Most Important Tasks (MIT) harian.')
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('Tambah tugas baru.')
        .addStringOption((opt) =>
          opt.setName('title').setDescription('Judul tugas').setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName('priority')
            .setDescription('Prioritas')
            .addChoices(
              { name: 'P1 (Tinggi)', value: 'P1' },
              { name: 'P2 (Normal)', value: 'P2' },
              { name: 'P3 (Rendah)', value: 'P3' },
            ),
        )
        .addBooleanOption((opt) =>
          opt.setName('mit').setDescription('Tandai sebagai Most Important Task hari ini?'),
        ),
    )
    .addSubcommand((sub) => sub.setName('list').setDescription('Lihat semua tugas aktif.'))
    .addSubcommand((sub) =>
      sub
        .setName('done')
        .setDescription('Tandai tugas selesai.')
        .addIntegerOption((opt) => opt.setName('id').setDescription('ID tugas').setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('mit')
        .setDescription('Jadikan tugas tertentu sebagai MIT.')
        .addIntegerOption((opt) => opt.setName('id').setDescription('ID tugas').setRequired(true)),
    )
    .addSubcommand((sub) =>
      sub
        .setName('drop')
        .setDescription('Hapus/batalkan tugas dari daftar aktif.')
        .addIntegerOption((opt) => opt.setName('id').setDescription('ID tugas').setRequired(true)),
    ),
  requiredRole: 'OWNER',
  async execute(interaction, container) {
    const cfg = container.configManager.get();
    const sub = interaction.options.getSubcommand();

    if (sub === 'add') {
      const title = interaction.options.getString('title', true);
      const priority = (interaction.options.getString('priority') ?? 'P2') as TaskPriority;
      const isMit = interaction.options.getBoolean('mit') ?? false;
      const created = await container.tasksRepo.create({ title, priority, isMit });
      await interaction.reply({
        content: `✅ Tugas **[#${created.id}]** (${created.priority}${created.isMit ? ' • MIT 🎯' : ''}) — **${created.title}** dicatat!`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'list') {
      const open = await container.tasksRepo.listOpen(20);
      const lines =
        open.length > 0
          ? open
              .map((t) => `${t.isMit ? '🎯' : '•'} **[#${t.id}]** \`${t.priority}\` ${t.title}`)
              .join('\n')
          : '_Semua tugas bersih! Saatnya menentukan target baru, Trainer._';
      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle(`📋 Daftar Tugas Aktif (${open.length})`)
        .setDescription(lines);
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    const id = interaction.options.getInteger('id', true);
    if (sub === 'done') {
      const updated = await container.tasksRepo.markStatus(id, 'DONE');
      await interaction.reply({
        content: updated
          ? `🏁 Tugas **[#${updated.id}] ${updated.title}** selesai! Yosh, satu langkah lagi menuju nomor satu!`
          : `Tugas #${id} tidak ditemukan.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'mit') {
      const updated = await container.tasksRepo.setMit(id, true);
      await interaction.reply({
        content: updated
          ? `🎯 Tugas **[#${updated.id}] ${updated.title}** dijadikan MIT hari ini!`
          : `Tugas #${id} tidak ditemukan.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'drop') {
      const updated = await container.tasksRepo.markStatus(id, 'DROPPED');
      await interaction.reply({
        content: updated
          ? `🗑️ Tugas **[#${updated.id}] ${updated.title}** di-drop dari daftar aktif.`
          : `Tugas #${id} tidak ditemukan.`,
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
