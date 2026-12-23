import type { ModelMessage } from 'ai';
import { AttachmentBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { processDiscordAttachments } from '../../ai/media.js';
import { evaluatePrivacyPolicy } from '../../memory/firewall.js';
import { compileDaiwaSystemPrompt } from '../../persona/compiler.js';
import { evaluateDaiwaMood } from '../../persona/mood.js';
import { calculateWcagContrast, GRAPHIC_DESIGN_SPECS } from '../../tools/design.tool.js';
import { buildScopedToolSet } from '../../tools/registry.js';
import { deliverDiscordFile } from '../delivery.js';
import { chunkMessage, createDaiwaEmbed } from '../formatter.js';
import { resolveUserRole } from '../guard.js';
import type { SlashCommand } from './types.js';

const DESIGN_PROMPTS: Record<string, string> = {
  brief:
    'Susun Creative Brief desain grafis yang tajam dan siap eksekusi: (1) Objective & Pesan Utama, (2) Target Audience, (3) Tone & Visual Direction, (4) Elemen Wajib & Hierarki Informasi, (5) Deliverables (ukuran kanvas, color mode, format ekspor), (6) Do & Don’t.',
  concept:
    'Berikan 3 arah konsep visual yang berbeda dan kuat. Untuk setiap konsep sertakan: Nama Konsep, Visual Hook/Ide Utama, Palet Warna (kode Hex + rasio 60-30-10), Pairing Tipografi (Display + Body), Komposisi/Grid Layout, serta Referensi Gaya/Moodboard.',
  critique:
    'Lakukan kritik desain (Visual Design Critique) secara jujur, konstruktif, dan tajam layaknya Creative Director: nilai (1) Visual Hierarchy & Focal Point, (2) Kontras Warna & Keterbacaan, (3) Tipografi, (4) Alignment, Grid & Whitespace, (5) Konsistensi Gaya/Brand, lalu berikan daftar 3–5 langkah perbaikan konkret yang paling berdampak.',
  prompt:
    'Buat 3 variasi prompt AI Image Generator (siap pakai untuk Midjourney / Flux / Ideogram / Nano Banana) dalam bahasa Inggris yang detail: subject, visual style, lighting, lens/camera angle, color palette, composition/negative space (untuk area teks jika desain poster/banner), aspect ratio, dan negative prompt.',
  copy: 'Buat microcopy & hierarki teks siap layout untuk desain grafis: 3 opsi Headline (hook kuat & singkat), Subheadline, Body/Bullet pendek, CTA, dan rekomendasi penempatan di layout (atas/tengah/bawah atau slide-by-slide bila carousel).',
};

export const designCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('design')
    .setDescription(
      'Creative & Graphic Design Studio bersama Daiwa (brief, konsep, critique gambar, prompt, spek).',
    )
    .addSubcommand((sub) =>
      sub
        .setName('brief')
        .setDescription('Susun Creative Brief terstruktur dari ide proyek desain.')
        .addStringOption((opt) =>
          opt
            .setName('project')
            .setDescription('Jelaskan produk, kampanye, atau tujuan desain')
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('concept')
        .setDescription('Brainstorm 3 arah konsep visual, palet Hex 60-30-10, tipografi & layout.')
        .addStringOption((opt) =>
          opt
            .setName('topic')
            .setDescription('Tema/produk/brand yang ingin dirancang')
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('critique')
        .setDescription(
          'Review & kritik visual desainmu (lampirkan gambar untuk dianalisis via Vision).',
        )
        .addAttachmentOption((opt) =>
          opt
            .setName('image')
            .setDescription('Upload gambar/poster/banner/UI desainmu')
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName('context')
            .setDescription('Tujuan desain atau bagian yang ingin difokuskan (opsional)'),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('prompt')
        .setDescription(
          'Generate prompt AI Image (Midjourney/Flux/Ideogram/Nano Banana) siap pakai.',
        )
        .addStringOption((opt) =>
          opt
            .setName('idea')
            .setDescription('Visual atau aset ilustrasi/foto yang ingin dibuat')
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('copy')
        .setDescription('Buat headline, subheadline, CTA, dan struktur teks slide carousel desain.')
        .addStringOption((opt) =>
          opt
            .setName('topic')
            .setDescription('Topik poster/banner/carousel & target audiens')
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('generate')
        .setDescription(
          'Buat (generate) gambar/ilustrasi visual gratis langsung jadi file PNG/JPG.',
        )
        .addStringOption((opt) =>
          opt
            .setName('idea')
            .setDescription(
              'Deskripsi gambar yang ingin dibuat (boleh bahasa Indonesia atau Inggris)',
            )
            .setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName('ratio')
            .setDescription('Rasio aspek gambar (opsional, default deteksi otomatis)')
            .addChoices(
              { name: '1:1 (Square)', value: '1:1' },
              { name: '3:4 (Poster / Feed Portrait)', value: '3:4' },
              { name: '9:16 (Story / Reels)', value: '9:16' },
              { name: '16:9 (Banner / Thumbnail)', value: '16:9' },
              { name: '4:3 (Presentasi)', value: '4:3' },
            ),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('specs')
        .setDescription(
          'Cek cepat ukuran kanvas, safe zone, atau kontras warna WCAG (tanpa kuota AI).',
        )
        .addStringOption((opt) =>
          opt
            .setName('format')
            .setDescription('Format kanvas (opsional)')
            .addChoices(
              { name: 'IG Feed / Carousel (4:5)', value: 'ig_feed' },
              { name: 'IG Story / Reels / TikTok (9:16)', value: 'ig_story' },
              { name: 'Meta Ads (1:1 & 4:5)', value: 'meta_ads' },
              { name: 'YouTube Thumbnail (16:9)', value: 'youtube_thumb' },
              { name: 'Print A4 (300 DPI CMYK)', value: 'print_a4' },
              { name: 'X-Banner / Roll-Up Banner', value: 'print_banner' },
              { name: 'Web Hero Banner', value: 'web_hero' },
            ),
        )
        .addStringOption((opt) =>
          opt.setName('fg').setDescription('Cek kontras WCAG: Hex warna teks (mis. #FFFFFF)'),
        )
        .addStringOption((opt) =>
          opt.setName('bg').setDescription('Cek kontras WCAG: Hex warna background (mis. #DC2626)'),
        ),
    ),
  requiredRole: 'TRUSTED',
  async execute(interaction, container) {
    const cfg = container.configManager.get();
    const sub = interaction.options.getSubcommand();

    // Subcommand /design specs berjalan instan & 0 kuota AI
    if (sub === 'specs') {
      const fg = interaction.options.getString('fg');
      const bg = interaction.options.getString('bg');
      const format = interaction.options.getString('format');

      if (fg && bg) {
        const res = calculateWcagContrast(fg, bg);
        if (!res.ok) {
          await interaction.reply({ content: `⚠️ ${res.error}`, flags: MessageFlags.Ephemeral });
          return;
        }
        const embed = createDaiwaEmbed(cfg.persona)
          .setTitle(`🎨 Cek Kontras WCAG 2.1 — \`${fg}\` di atas \`${bg}\``)
          .setDescription(`**Rasio Kontras:** **${res.ratio}:1**\n${res.verdict}`)
          .addFields(
            {
              name: 'AA Normal (≥4.5)',
              value: res.aaNormal ? '✅ Lulus' : '❌ Gagal',
              inline: true,
            },
            { name: 'AA Besar (≥3.0)', value: res.aaLarge ? '✅ Lulus' : '❌ Gagal', inline: true },
            {
              name: 'AAA Normal (≥7.0)',
              value: res.aaaNormal ? '✅ Lulus' : '❌ Gagal',
              inline: true,
            },
          );
        await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
        return;
      }

      const selected = format
        ? GRAPHIC_DESIGN_SPECS.filter((s) => s.key === format)
        : GRAPHIC_DESIGN_SPECS;

      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle('📐 Cheat-Sheet Ukuran Kanvas & Safe Zone')
        .addFields(
          selected.map((s) => ({
            name: `${s.label} (${s.aspectRatio})`,
            value: `**Ukuran:** ${s.dimensions} • **Warna:** ${s.colorMode}\n**Safe Zone:** ${s.safeZone}\n**Ekspor:** ${s.exportFormat}`,
            inline: false,
          })),
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    await interaction.deferReply();

    // Subcommand /design generate — generate gambar gratis langsung via Gemini Image / Pollinations Flux
    if (sub === 'generate') {
      const idea = interaction.options.getString('idea', true);
      const ratio = interaction.options.getString('ratio') ?? undefined;

      // Perhalus prompt bahasa Indonesia -> Inggris tajam memakai fast_classify bila memungkinkan
      let refinedPrompt = idea;
      try {
        const refined = await container.llmRouter.generate({
          profile: 'fast_classify',
          system:
            'Ubah deskripsi gambar berikut menjadi 1 prompt bahasa Inggris yang konkret, tajam, dan setia pada semua detail user (maksimal 350 karakter). Balas HANYA teks prompt bahasa Inggris tanpa penjelasan tambahan.',
          messages: [{ role: 'user', content: idea }],
          maxSteps: 1,
        });
        if (refined.text.length >= 10) refinedPrompt = refined.text;
      } catch {
        // fallback pakai prompt asli user
      }

      const generated = await container.imageGenerator.generate({
        prompt: refinedPrompt,
        aspectRatio: ratio,
      });

      if (!generated.ok) {
        await interaction.editReply(`⚠️ ${generated.error}`);
        return;
      }

      const file = new AttachmentBuilder(generated.buffer, { name: generated.filename });
      await interaction.editReply({
        content: `🎨 Gambar selesai dibuat! (\`${generated.provider}:${generated.model}\` • **${generated.aspectRatio}**)\n> *Prompt:* ${refinedPrompt.slice(0, 260)}`,
        files: [file],
      });
      return;
    }

    const userRole = resolveUserRole(interaction.user.id, [], cfg.permissions);
    const isDM = interaction.channel?.isDMBased() ?? false;
    const policy = evaluatePrivacyPolicy({
      userId: interaction.user.id,
      userRole,
      isDM,
      channelId: interaction.channelId,
      permissions: cfg.permissions,
    });

    const coreLearned = policy.isOwnerPrivateContext
      ? (await container.memoriesRepo.getCoreLearnedMemories(policy.allowedReadScopes, 6)).map(
          (m) => `[${m.category}] ${m.content}`,
        )
      : [];

    const mood = evaluateDaiwaMood({
      isOwnerPrivate: policy.isOwnerPrivateContext,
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
      coreLearnedMemories: coreLearned,
      currentTimeIso: new Date().toISOString(),
      timezone: cfg.rhythm.timezone,
      workHours: cfg.rhythm.work_hours,
    });

    const tools = buildScopedToolSet({
      userId: interaction.user.id,
      userDisplayName: interaction.user.displayName,
      userRole,
      channelId: interaction.channelId,
      conversationId: interaction.channelId,
      policy,
      configManager: container.configManager,
      tasksRepo: container.tasksRepo,
      remindersRepo: container.remindersRepo,
      rhythmRepo: container.rhythmRepo,
      memoriesRepo: container.memoriesRepo,
      relayRepo: container.relayRepo,
      rhythmState: container.rhythmState,
      patchStore: container.patchStore,
      googleDrive: container.googleDrive,
      d2dMultimedia: container.d2dMultimedia,
      plane: container.plane,
      skillRegistry: container.skillRegistry,
      imageGenerator: container.imageGenerator,
      deliverFileToDiscord: (params) =>
        deliverDiscordFile({
          client: interaction.client,
          configManager: container.configManager,
          currentChannelId: interaction.channelId,
          ...params,
        }),
    });

    const instruction = DESIGN_PROMPTS[sub] ?? DESIGN_PROMPTS.concept;
    let userMessage: ModelMessage;
    let profile: 'creative_studio' | 'vision_media' = 'creative_studio';

    if (sub === 'critique') {
      const attachment = interaction.options.getAttachment('image', true);
      const extraContext =
        interaction.options.getString('context') ?? 'Berikan critique menyeluruh untuk desain ini.';

      const processed = await processDiscordAttachments({
        attachments: [attachment],
        groqApiKey: container.env.GROQ_API_KEY,
        whisperModel: cfg.models.profiles.audio_stt.model,
        whisperEnabled: false,
        logger: container.logger,
      });

      const img = processed.find((p) => p.kind === 'image' && p.imageBytes);
      if (!img?.imageBytes) {
        await interaction.editReply(
          '⚠️ Lampiran harus berupa file gambar valid (PNG/JPG/WebP, maks 10 MB).',
        );
        return;
      }

      profile = 'vision_media';
      userMessage = {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `[MODE /design critique]\n${instruction}\n\nKonteks: ${extraContext}`,
          },
          { type: 'image', image: img.imageBytes, mediaType: img.mimeType },
        ],
      };
    } else {
      const inputText =
        interaction.options.getString('project') ??
        interaction.options.getString('topic') ??
        interaction.options.getString('idea') ??
        '';
      userMessage = {
        role: 'user',
        content: `[MODE /design ${sub}]\n${instruction}\n\nBrief/Permintaan:\n${inputText}`,
      };
    }

    try {
      const result = await container.llmRouter.generate({
        profile,
        system: systemPrompt,
        messages: [userMessage],
        tools: Object.keys(tools).length > 0 ? tools : undefined,
        maxSteps: 4,
      });

      const header = `🎨 **Daiwa Creative Studio** (\`${result.provider}:${result.model}\`)\n\n`;
      const fullText = `${header}${result.text}`;

      if (fullText.length > 1900) {
        const file = new AttachmentBuilder(Buffer.from(result.text, 'utf8'), {
          name: `daiwa-design-${sub}.md`,
        });
        await interaction.editReply({
          content: `${header}Hasil lengkapnya cukup detail (${result.text.length} karakter), jadi kulampirkan sebagai file \`daiwa-design-${sub}.md\` agar enak dibaca!`,
          files: [file],
        });
      } else {
        const chunks = chunkMessage(fullText, 1950);
        await interaction.editReply(chunks[0] ?? 'Selesai!');
      }
    } catch (err) {
      container.logger.error({ err, sub }, 'Error saat menjalankan /design');
      await interaction.editReply(
        '⚠️ Provider AI untuk Creative Studio sedang sibuk atau API key belum diisi. Cek `/status` ya!',
      );
    }
  },
};
