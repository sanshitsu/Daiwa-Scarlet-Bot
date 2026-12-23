import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type EmbedBuilder } from 'discord.js';
import type { PersonaConfig } from '../config/schemas.js';
import { createDaiwaEmbed } from '../discord/formatter.js';

export function buildMorningBriefingMessage(params: {
  persona: PersonaConfig;
  mits: Array<{ id: number; title: string; priority: string }>;
  otherTasks: Array<{ id: number; title: string; priority: string }>;
  unreadRelayCount: number;
  preset: string;
}): { embed: EmbedBuilder; components: ActionRowBuilder<ButtonBuilder>[] } {
  const mitLines =
    params.mits.length > 0
      ? params.mits.map((t) => `🎯 **[#${t.id}]** (${t.priority}) ${t.title}`).join('\n')
      : '_Belum ada MIT hari ini — tambahkan 1–3 target utama dulu ya!_';

  const otherLines =
    params.otherTasks.length > 0
      ? params.otherTasks
          .slice(0, 5)
          .map((t) => `• **[#${t.id}]** (${t.priority}) ${t.title}`)
          .join('\n')
      : '_Tidak ada tugas tambahan._';

  const embed = createDaiwaEmbed(params.persona)
    .setTitle(`🌅 Paddock Check — Morning Briefing`)
    .setDescription(
      `Selamat pagi, **${params.persona.owner_nickname}**! Ayo kita atur start hari ini dengan rapi supaya jadi nomor satu!`,
    )
    .addFields(
      { name: '🏆 Most Important Tasks (MIT)', value: mitLines, inline: false },
      { name: '📋 Tugas Lainnya', value: otherLines, inline: false },
      {
        name: '📬 Pesan Titipan (Inbox)',
        value:
          params.unreadRelayCount > 0
            ? `Ada **${params.unreadRelayCount}** pesan belum dibaca. Ketik \`/inbox view\`.`
            : 'Bersih, belum ada pesan titipan.',
        inline: false,
      },
    );

  const focusMinutes = Number.parseInt(params.preset.split('-')[0] ?? '50', 10);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`focus:start:${focusMinutes}`)
      .setLabel(`Mulai Fokus (${focusMinutes}m)`)
      .setEmoji('🏁')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId('focus:start:25')
      .setLabel('Pomodoro (25m)')
      .setEmoji('🍅')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('rhythm:add_mit')
      .setLabel('Tambah MIT')
      .setEmoji('📝')
      .setStyle(ButtonStyle.Primary),
  );

  return { embed, components: [row] };
}

export function buildFocusStartedMessage(params: {
  persona: PersonaConfig;
  minutes: number;
  label: string;
  relayEnabled: boolean;
}): { embed: EmbedBuilder; components: ActionRowBuilder<ButtonBuilder>[] } {
  const embed = createDaiwaEmbed(params.persona)
    .setTitle(`🔥 Sesi Deep Work Dimulai (${params.minutes} menit)`)
    .setDescription(
      `Fokus penuh ya, **${params.persona.owner_nickname}**!\nTarget: **${params.label}**\n${
        params.relayEnabled
          ? '🛡️ *Secretary Relay aktif:* kalau ada yang mencarimu di server, biar aku yang catat pesannya.'
          : ''
      }`,
    );

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('focus:complete')
      .setLabel('Selesai Lebih Awal')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('focus:extend:15')
      .setLabel('+15 Menit')
      .setEmoji('⏱️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('focus:abort')
      .setLabel('Hentikan')
      .setEmoji('🛑')
      .setStyle(ButtonStyle.Danger),
  );

  return { embed, components: [row] };
}

export function buildFocusCompletedMessage(params: {
  persona: PersonaConfig;
  actualMinutes: number;
  hydrationTip: boolean;
  breakMinutes: number;
}): { embed: EmbedBuilder; components: ActionRowBuilder<ButtonBuilder>[] } {
  const hydrationLine = params.hydrationTip
    ? '\n💧 *Jangan lupa minum air, regangkan bahu, dan istirahatkan mata sejenak ya!*'
    : '';

  const embed = createDaiwaEmbed(params.persona)
    .setTitle(`🏁 Blok Fokus Tuntas! (${params.actualMinutes} menit)`)
    .setDescription(
      `Kerja bagus, **${params.persona.owner_nickname}**! Ritme yang solid — memang sudah seharusnya kita jadi nomor satu!${hydrationLine}`,
    );

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`focus:break:${params.breakMinutes}`)
      .setLabel(`Mulai Break (${params.breakMinutes}m)`)
      .setEmoji('☕')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('focus:start:25')
      .setLabel('Lanjut 25m')
      .setEmoji('🔥')
      .setStyle(ButtonStyle.Danger),
  );

  return { embed, components: [row] };
}

export function buildMiddayCheckMessage(persona: PersonaConfig): {
  embed: EmbedBuilder;
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const embed = createDaiwaEmbed(persona, true)
    .setTitle('⚡ Lap Split — Cek Ritme & Energi Tengah Hari')
    .setDescription(
      `Bagaimana kondisimu sejauh ini, **${persona.owner_nickname}**? Pilih level energimu supaya aku bisa bantu menyesuaikan pace sore ini:`,
    );

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('energy:ON_FIRE')
      .setLabel('On Fire')
      .setEmoji('🔥')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId('energy:STABLE')
      .setLabel('Stabil')
      .setEmoji('⚡')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('energy:LOW')
      .setLabel('Mulai Low')
      .setEmoji('🔋')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('energy:STUCK')
      .setLabel('Stuck')
      .setEmoji('😵')
      .setStyle(ButtonStyle.Primary),
  );

  return { embed, components: [row] };
}

export function buildPatchApprovalMessage(params: {
  persona: PersonaConfig;
  patchId: string;
  relativePath: string;
  reason: string;
  preview: string;
}): { embed: EmbedBuilder; components: ActionRowBuilder<ButtonBuilder>[] } {
  const embed = createDaiwaEmbed(params.persona, true)
    .setTitle(`🛠️ Usulan Perubahan Kode — ${params.relativePath}`)
    .setDescription(
      `**Alasan:** ${params.reason}\n\n\`\`\`diff\n${params.preview.slice(0, 1500)}\n\`\`\``,
    )
    .addFields({ name: 'Patch ID', value: `\`${params.patchId}\``, inline: true });

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`patch:apply:${params.patchId}`)
      .setLabel('Terapkan Perubahan')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`patch:reject:${params.patchId}`)
      .setLabel('Tolak')
      .setEmoji('❌')
      .setStyle(ButtonStyle.Danger),
  );

  return { embed, components: [row] };
}
