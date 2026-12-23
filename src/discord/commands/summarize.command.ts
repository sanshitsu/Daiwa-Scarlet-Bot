import type { ModelMessage } from 'ai';
import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { processDiscordAttachments } from '../../ai/media.js';
import { utilityTools } from '../../tools/web.tool.js';
import { createDaiwaEmbed } from '../formatter.js';
import type { SlashCommand } from './types.js';

export const summarizeCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('summarize')
    .setDescription(
      'Ringkas cepat teks panjang, tautan web, gambar, atau file teks (terinspirasi /ringkas).',
    )
    .addStringOption((opt) =>
      opt.setName('text').setDescription('Teks panjang yang ingin diringkas (opsional)'),
    )
    .addStringOption((opt) =>
      opt
        .setName('url')
        .setDescription('Tautan web publik HTTP/HTTPS yang ingin diringkas (opsional)'),
    )
    .addAttachmentOption((opt) =>
      opt.setName('file').setDescription('Lampiran gambar atau file teks/markdown/kode (opsional)'),
    ),
  requiredRole: 'TRUSTED',
  async execute(interaction, container) {
    const cfg = container.configManager.get();
    const rawText = interaction.options.getString('text')?.trim();
    const rawUrl = interaction.options.getString('url')?.trim();
    const fileAtt = interaction.options.getAttachment('file');

    if (!rawText && !rawUrl && !fileAtt) {
      await interaction.reply({
        content: '⚠️ Masukkan minimal salah satu: `text`, `url`, atau lampiran `file`.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply();

    const parts: string[] = [];
    if (rawText) parts.push(`Teks:\n${rawText}`);

    if (rawUrl) {
      const fetchTool = utilityTools.find((t) => t.name === 'web_fetch_summary');
      if (fetchTool) {
        const res = await fetchTool.execute(
          { url: rawUrl },
          {} as Parameters<typeof fetchTool.execute>[1],
        );
        if (res.ok && typeof res.excerpt === 'string') {
          parts.push(`Isi halaman (${rawUrl}):\n${res.excerpt}`);
        } else {
          await interaction.editReply(
            `⚠️ Gagal membaca URL: ${typeof res.error === 'string' ? res.error : 'tidak dapat diakses.'}`,
          );
          return;
        }
      }
    }

    let imageBytes: Uint8Array | null = null;
    let imageMime = 'image/png';
    if (fileAtt) {
      const processed = await processDiscordAttachments({
        attachments: [fileAtt],
        groqApiKey: container.env.GROQ_API_KEY,
        whisperModel: cfg.models.profiles.audio_stt.model,
        whisperEnabled: true,
        logger: container.logger,
      });
      for (const p of processed) {
        if (p.kind === 'image' && p.imageBytes) {
          imageBytes = p.imageBytes;
          imageMime = p.mimeType;
        } else if (p.textContent) {
          parts.push(`Lampiran (${p.filename}):\n${p.textContent}`);
        }
      }
    }

    const combinedText = parts.join('\n\n').slice(0, 14_000);
    const userMessage: ModelMessage = imageBytes
      ? {
          role: 'user',
          content: [
            {
              type: 'text',
              text:
                combinedText || 'Ringkas seluruh informasi penting yang terlihat pada gambar ini.',
            },
            { type: 'image', image: imageBytes, mediaType: imageMime },
          ],
        }
      : { role: 'user', content: combinedText };

    try {
      const res = await container.llmRouter.generate({
        profile: imageBytes ? 'vision_media' : 'fast_classify',
        system:
          'Kamu adalah Daiwa Scarlet. Buat ringkasan padat, tajam, dan mudah dipindai dalam bahasa Indonesia: (1) Inti Utama (1–2 kalimat), (2) Poin-Poin Kunci (bullet), (3) Action Items / Kesimpulan (jika ada). Jangan mengarang informasi.',
        messages: [userMessage],
        maxSteps: 1,
      });

      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle('📄 Ringkasan Cepat — Daiwa')
        .setDescription(res.text.slice(0, 4000));
      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      container.logger.error({ err }, 'Error saat menjalankan /summarize');
      await interaction.editReply('⚠️ Gagal membuat ringkasan saat ini. Coba lagi sebentar ya!');
    }
  },
};
