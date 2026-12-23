import { AttachmentBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { compileDaiwaSystemPrompt } from '../../persona/compiler.js';
import { evaluateDaiwaMood } from '../../persona/mood.js';
import { chunkMessage, createDaiwaEmbed } from '../formatter.js';
import { resolveUserRole } from '../guard.js';
import type { SlashCommand } from './types.js';

const SUBCOMMAND_TO_SKILL: Record<string, { primary: string; includeHumanizer: boolean }> = {
  announcement: { primary: 'kyou-announcement-copywriting', includeHumanizer: true },
  ads: { primary: 'kyou-ads-copywriting', includeHumanizer: true },
  product: { primary: 'kyou-product-copywriting', includeHumanizer: true },
  humanize: { primary: 'humanizer', includeHumanizer: false },
};

export const copyCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('copy')
    .setDescription(
      'Kyou Copywriting & Humanizer Studio (announcement, Meta Ads, produk PO, humanize).',
    )
    .addSubcommand((sub) =>
      sub
        .setName('announcement')
        .setDescription(
          'Buat/poles caption pengumuman, event, kompetisi, atau sale Kyou (brand-mascot voice).',
        )
        .addStringOption((opt) =>
          opt
            .setName('brief')
            .setDescription('Brief atau draft caption yang ingin dibuat/dipoles')
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName('reference')
            .setDescription(
              'Tempel caption referensi lama agar panjang & gayanya selaras (opsional)',
            ),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('ads')
        .setDescription('Buat/revisi copy Meta Ads Kyou: primary text, headline A/B, voucher line.')
        .addStringOption((opt) =>
          opt
            .setName('brief')
            .setDescription('Produk/IP, promo/voucher, target audiens, atau draft ads')
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('product')
        .setDescription(
          'Buat/revisi caption carousel produk / pre-order figure, nendoroid, merch Kyou.',
        )
        .addStringOption((opt) =>
          opt
            .setName('brief')
            .setDescription('Nama produk, IP, harga/DP/rilis, atau deskripsi resmi')
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt.setName('reference').setDescription('Caption produk referensi (opsional)'),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('humanize')
        .setDescription('Buang ciri tulisan AI agar teks terdengar lebih alami dan manusiawi.')
        .addStringOption((opt) =>
          opt
            .setName('text')
            .setDescription('Teks atau caption yang ingin dipoles')
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('skills')
        .setDescription('Lihat semua skill copywriting/agent yang terpasang di bot.'),
    ),
  requiredRole: 'TRUSTED',
  async execute(interaction, container) {
    const cfg = container.configManager.get();
    const sub = interaction.options.getSubcommand();

    if (sub === 'skills') {
      const skills = container.skillRegistry.list();
      const lines =
        skills.length > 0
          ? skills
              .map(
                (s) =>
                  `• **\`${s.name}\`**${s.references.length > 0 ? ` *(refs: ${s.references.join(', ')})*` : ''}\n  ${s.description.slice(0, 180)}`,
              )
              .join('\n\n')
          : '_Belum ada skill terpasang di folder `skills/`._';
      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle(`📚 Skill Terpasang di Daiwa (${skills.length})`)
        .setDescription(lines.slice(0, 4000));
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    const mapping = SUBCOMMAND_TO_SKILL[sub];
    if (!mapping) return;

    const primarySkill = container.skillRegistry.get(mapping.primary);
    if (!primarySkill) {
      await interaction.reply({
        content: `⚠️ Skill \`${mapping.primary}\` tidak ditemukan di folder \`skills/\`. Jalankan \`/config reload\` jika baru ditambahkan.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply();

    const activeBlocks: string[] = [`## SKILL AKTIF: ${primarySkill.name}\n${primarySkill.body}`];

    // Sertakan examples.md jika tersedia agar panjang & gaya output akurat
    if (primarySkill.references.includes('examples.md')) {
      const examples = container.skillRegistry.readReference(primarySkill.name, 'examples.md');
      if (examples) {
        activeBlocks.push(
          `## REFERENSI CONTOH (${primarySkill.name}/references/examples.md)\n${examples.slice(0, 8000)}`,
        );
      }
    }

    if (mapping.includeHumanizer) {
      const humanizer = container.skillRegistry.get('humanizer');
      if (humanizer) {
        activeBlocks.push(`## SKILL PENDUKUNG: humanizer\n${humanizer.body.slice(0, 6000)}`);
      }
    }

    const userRole = resolveUserRole(interaction.user.id, [], cfg.permissions);
    const mood = evaluateDaiwaMood({
      isOwnerPrivate: userRole === 'OWNER',
      isFocusRunning: container.rhythmState.getActiveFocus() !== null,
      completedTasksToday: 0,
      rhythm: cfg.rhythm,
    });

    const systemPrompt = compileDaiwaSystemPrompt({
      persona: cfg.persona,
      mood,
      mode: 'creative_director',
      speakerName: interaction.user.displayName,
      speakerRole: userRole,
      activeSkillInstructions: activeBlocks,
      currentTimeIso: new Date().toISOString(),
      timezone: cfg.rhythm.timezone,
      workHours: cfg.rhythm.work_hours,
    });

    const mainInput =
      interaction.options.getString('brief') ?? interaction.options.getString('text') ?? '';
    const refCaption = interaction.options.getString('reference');

    const userContent = refCaption
      ? `Permintaan (/copy ${sub}):\n${mainInput}\n\nCaption Referensi (ikuti panjang dan gayanya):\n${refCaption}`
      : `Permintaan (/copy ${sub}):\n${mainInput}`;

    try {
      const result = await container.llmRouter.generate({
        profile: 'creative_studio',
        system: systemPrompt,
        messages: [{ role: 'user', content: userContent }],
        maxSteps: 2,
      });

      const header = `✍️ **Kyou Copywriting Studio** (\`${primarySkill.name}\`${mapping.includeHumanizer ? ' + `humanizer`' : ''})\n\n`;
      const fullText = `${header}${result.text}`;

      if (fullText.length > 1900) {
        const file = new AttachmentBuilder(Buffer.from(result.text, 'utf8'), {
          name: `kyou-${sub}-copy.md`,
        });
        await interaction.editReply({
          content: `${header}Hasil lengkapnya (${result.text.length} karakter) sudah kulampirkan di file \`kyou-${sub}-copy.md\`!`,
          files: [file],
        });
      } else {
        const chunks = chunkMessage(fullText, 1950);
        await interaction.editReply(chunks[0] ?? 'Selesai!');
      }
    } catch (err) {
      container.logger.error({ err, sub }, 'Error saat menjalankan /copy');
      await interaction.editReply(
        '⚠️ Provider AI sedang sibuk saat membuat copy. Coba lagi sebentar ya!',
      );
    }
  },
};
