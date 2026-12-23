import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { parseReminderTime } from '../../rhythm/time-parser.js';
import { createDaiwaEmbed } from '../formatter.js';
import type { SlashCommand } from './types.js';

export const remindCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('remind')
    .setDescription('Kelola pengingat terjadwal milik Owner.')
    .addSubcommand((sub) =>
      sub
        .setName('set')
        .setDescription('Buat pengingat cepat (format: 30m, 1j30m, 2h, atau jam WIB 21:15).')
        .addStringOption((opt) =>
          opt
            .setName('when')
            .setDescription('Kapan? Contoh: 30m, 1j30m, 2h, 21:15')
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt.setName('message').setDescription('Isi pengingat').setRequired(true),
        )
        .addBooleanOption((opt) =>
          opt.setName('urgent').setDescription('Tetap kirim walau sedang quiet hours?'),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('in')
        .setDescription('Buat pengingat dalam sekian menit dari sekarang.')
        .addIntegerOption((opt) =>
          opt
            .setName('minutes')
            .setDescription('Dalam berapa menit?')
            .setRequired(true)
            .setMinValue(1),
        )
        .addStringOption((opt) =>
          opt.setName('message').setDescription('Isi pengingat').setRequired(true),
        )
        .addBooleanOption((opt) =>
          opt.setName('urgent').setDescription('Tetap kirim walau sedang quiet hours?'),
        ),
    )
    .addSubcommand((sub) => sub.setName('list').setDescription('Lihat semua pengingat aktif.'))
    .addSubcommand((sub) =>
      sub
        .setName('cancel')
        .setDescription('Batalkan pengingat berdasarkan ID.')
        .addIntegerOption((opt) =>
          opt.setName('id').setDescription('ID pengingat').setRequired(true),
        ),
    ),
  requiredRole: 'OWNER',
  async execute(interaction, container) {
    const cfg = container.configManager.get();
    const sub = interaction.options.getSubcommand();

    if (sub === 'set') {
      const whenSpec = interaction.options.getString('when', true);
      const message = interaction.options.getString('message', true);
      const isUrgent = interaction.options.getBoolean('urgent') ?? false;
      const nextRunAt = parseReminderTime(whenSpec, cfg.rhythm.timezone);

      if (!nextRunAt) {
        await interaction.reply({
          content:
            '⚠️ Format waktu tidak dikenali. Gunakan contoh seperti `30m`, `1j30m`, `2h`, atau jam WIB `21:15`.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const created = await container.remindersRepo.create({
        targetChannelId: 'OWNER_DM',
        message,
        nextRunAt,
        isUrgent,
      });

      const tsSec = Math.floor(created.nextRunAt / 1000);
      await interaction.reply({
        content: `⏰ Pengingat **[#${created.id}]** diset untuk <t:${tsSec}:f> (<t:${tsSec}:R>): **${created.message}**`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'in') {
      const minutes = interaction.options.getInteger('minutes', true);
      const message = interaction.options.getString('message', true);
      const isUrgent = interaction.options.getBoolean('urgent') ?? false;
      const nextRunAt = Date.now() + minutes * 60_000;

      const created = await container.remindersRepo.create({
        targetChannelId: 'OWNER_DM',
        message,
        nextRunAt,
        isUrgent,
      });

      const tsSec = Math.floor(created.nextRunAt / 1000);
      await interaction.reply({
        content: `⏰ Pengingat **[#${created.id}]** diset untuk <t:${tsSec}:t> (<t:${tsSec}:R>): **${created.message}**`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'list') {
      const list = await container.remindersRepo.listActive(15);
      const lines =
        list.length > 0
          ? list
              .map(
                (r) =>
                  `• **[#${r.id}]** <t:${Math.floor(r.nextRunAt / 1000)}:R> — ${r.message}${r.cronExpr ? ` (\`${r.cronExpr}\`)` : ''}`,
              )
              .join('\n')
          : '_Belum ada pengingat aktif._';
      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle(`⏰ Pengingat Aktif (${list.length})`)
        .setDescription(lines);
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    const id = interaction.options.getInteger('id', true);
    const ok = await container.remindersRepo.cancel(id);
    await interaction.reply({
      content: ok ? `🗑️ Pengingat #${id} dibatalkan.` : `Pengingat #${id} tidak ditemukan.`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
