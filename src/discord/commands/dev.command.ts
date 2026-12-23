import { AttachmentBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { evaluatePrivacyPolicy } from '../../memory/firewall.js';
import { compileDaiwaSystemPrompt } from '../../persona/compiler.js';
import { evaluateDaiwaMood } from '../../persona/mood.js';
import { buildPatchApprovalMessage } from '../../persona/templates.js';
import { buildScopedToolSet } from '../../tools/registry.js';
import { chunkMessage } from '../formatter.js';
import type { SlashCommand } from './types.js';

const SUBCOMMAND_INSTRUCTIONS: Record<string, string> = {
  plan: 'Buatkan spesifikasi fitur & desain arsitektur sistem secara terstruktur: tujuan, alur komponen, perubahan skema/API, daftar file terdampak, edge case, dan langkah implementasi.',
  code: 'Buatkan kode fitur pengembangan yang bersih, type-safe, modular, dan siap pakai beserta penjelasan singkat cara integrasi dan pengujiannya.',
  review:
    'Lakukan code review mendalam: cari potensi bug, celah keamanan, performa, dan sarankan perbaikan konkret.',
  debug:
    'Analisis akar masalah (root cause) secara sistematis dari error/gejala berikut, lalu berikan perbaikan kode yang tepat beserta langkah verifikasinya.',
};

export const devCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('dev')
    .setDescription(
      'Mode Engineering Co-Pilot Daiwa: arsitektur sistem, pembuatan kode, review, dan debugging.',
    )
    .addSubcommand((sub) =>
      sub
        .setName('plan')
        .setDescription('Rancang arsitektur sistem & spesifikasi fitur baru.')
        .addStringOption((opt) =>
          opt
            .setName('prompt')
            .setDescription('Jelaskan fitur atau sistem yang ingin dirancang')
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('code')
        .setDescription('Generate kode untuk pengembangan fitur atau integrasi baru.')
        .addStringOption((opt) =>
          opt
            .setName('prompt')
            .setDescription('Jelaskan kode/fitur yang ingin dibuat')
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('review')
        .setDescription('Review arsitektur atau potongan kode/file.')
        .addStringOption((opt) =>
          opt
            .setName('prompt')
            .setDescription('Tempel kode atau sebutkan path file di workspace')
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('debug')
        .setDescription('Bantu investigasi error, stacktrace, atau bug.')
        .addStringOption((opt) =>
          opt
            .setName('prompt')
            .setDescription('Jelaskan error/gejala atau tempel stacktrace')
            .setRequired(true),
        ),
    ),
  requiredRole: 'OWNER',
  async execute(interaction, container) {
    const cfg = container.configManager.get();
    const sub = interaction.options.getSubcommand();
    const userPrompt = interaction.options.getString('prompt', true);
    const isDM = interaction.channel?.isDMBased() ?? false;

    await interaction.deferReply({ flags: isDM ? undefined : MessageFlags.Ephemeral });

    const policy = evaluatePrivacyPolicy({
      userId: interaction.user.id,
      userRole: 'OWNER',
      isDM: true, // /dev khusus OWNER & ephemeral jika di guild
      channelId: interaction.channelId,
      permissions: cfg.permissions,
    });

    const mood = evaluateDaiwaMood({
      isOwnerPrivate: true,
      isFocusRunning: container.rhythmState.getActiveFocus() !== null,
      completedTasksToday: 0,
      rhythm: cfg.rhythm,
    });

    const systemPrompt = compileDaiwaSystemPrompt({
      persona: cfg.persona,
      mood,
      mode: 'coding_architect',
      speakerName: interaction.user.displayName,
      speakerRole: 'OWNER',
      currentTimeIso: new Date().toISOString(),
      timezone: cfg.rhythm.timezone,
      workHours: cfg.rhythm.work_hours,
    });

    const proposedPatchIds: string[] = [];
    const tools = buildScopedToolSet({
      userId: interaction.user.id,
      userDisplayName: interaction.user.displayName,
      userRole: 'OWNER',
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
      onPatchProposed: (id) => proposedPatchIds.push(id),
    });

    try {
      const instruction = SUBCOMMAND_INSTRUCTIONS[sub] ?? SUBCOMMAND_INSTRUCTIONS.code;
      const result = await container.llmRouter.generate({
        profile: 'coding_architect',
        system: systemPrompt,
        messages: [
          {
            role: 'user',
            content: `[MODE /dev ${sub}]\n${instruction}\n\nPermintaan:\n${userPrompt}`,
          },
        ],
        tools,
        maxSteps: 8,
      });

      const header = `🛠️ **Daiwa Engineering Co-Pilot** (\`${result.provider}:${result.model}\` • ${result.latencyMs}ms)\n\n`;
      const fullText = `${header}${result.text}`;

      if (fullText.length > 1900) {
        const file = new AttachmentBuilder(Buffer.from(result.text, 'utf8'), {
          name: `daiwa-dev-${sub}.md`,
        });
        await interaction.editReply({
          content: `${header}Hasil lengkapnya panjang (${result.text.length} karakter), sudah kulampirkan rapi sebagai file \`daiwa-dev-${sub}.md\` di bawah ini!`,
          files: [file],
        });
      } else {
        const chunks = chunkMessage(fullText, 1950);
        await interaction.editReply(chunks[0] ?? 'Selesai.');
      }

      for (const patchId of proposedPatchIds) {
        const patch = container.patchStore.get(patchId);
        if (patch) {
          const approval = buildPatchApprovalMessage({
            persona: cfg.persona,
            patchId: patch.id,
            relativePath: patch.relativePath,
            reason: patch.reason,
            preview: patch.preview,
          });
          await interaction.followUp({
            embeds: [approval.embed],
            components: approval.components,
            flags: isDM ? undefined : MessageFlags.Ephemeral,
          });
        }
      }
    } catch (err) {
      container.logger.error({ err, sub }, 'Error saat menjalankan /dev');
      await interaction.editReply(
        '⚠️ Provider AI untuk profil `coding_architect` gagal merespons. Cek API key di `.env` atau `/status`.',
      );
    }
  },
};
