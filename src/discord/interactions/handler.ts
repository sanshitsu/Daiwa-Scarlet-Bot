import {
  ActionRowBuilder,
  type ButtonInteraction,
  MessageFlags,
  ModalBuilder,
  type ModalSubmitInteraction,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import type { AppContainer } from '../../core/container.js';
import type { EnergyRating } from '../../db/repositories/rhythm.repo.js';
import { getLocalDateKey } from '../../integrations/d2d-multimedia.js';
import { buildFocusCompletedMessage, buildFocusStartedMessage } from '../../persona/templates.js';
import { parseFocusPreset } from '../../rhythm/state-machine.js';
import { createDaiwaEmbed } from '../formatter.js';
import { resolveUserRole } from '../guard.js';

const ENERGY_ADVICE: Record<EnergyRating, string> = {
  ON_FIRE:
    '🔥 Mantap, Trainer! Momentum sedang puncak — langsung gas selesaikan MIT terberat mumpung fokus sedang tajam!',
  STABLE:
    '⚡ Pace sangat stabil! Pertahankan ritme blok fokus + break singkat supaya konsisten sampai garis finis.',
  LOW: '🔋 Energi mulai turun ya? Bukan berarti aku khawatir berlebihan, tapi coba minum air, istirahat 10 menit, lalu pilih 1 tugas kecil 10 menit supaya ritme tidak mati.',
  STUCK:
    '😵 Lagi mentok? Jangan dipaksakan diam sendirian! Ceritakan hambatanmu ke aku (atau pakai `/dev debug` / `/dev plan`) biar kita pecah jadi langkah kecil.',
};

export async function handleButtonInteraction(
  interaction: ButtonInteraction,
  container: AppContainer,
): Promise<void> {
  const cfg = container.configManager.get();
  const role = resolveUserRole(interaction.user.id, [], cfg.permissions);

  // Semua tombol ritme & patch khusus OWNER
  if (role !== 'OWNER') {
    await interaction.reply({
      content: 'Tombol kontrol ini khusus untuk Owner (Trainer) ya!',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const parts = interaction.customId.split(':');
  const [namespace, action, arg] = parts;

  if (namespace === 'focus') {
    if (action === 'start') {
      const minutes = Number.parseInt(arg ?? '50', 10) || 50;
      const started = await container.rhythmState.startFocus({
        minutes,
        label: 'Sesi Fokus Terjadwal',
      });
      const msg = buildFocusStartedMessage({
        persona: cfg.persona,
        minutes: started.plannedMinutes,
        label: started.label,
        relayEnabled: container.rhythmState.isSecretaryRelayActive(cfg.rhythm),
      });
      await interaction.reply({ embeds: [msg.embed], components: msg.components });
      return;
    }

    if (action === 'break') {
      const minutes = Number.parseInt(arg ?? '10', 10) || 10;
      await container.rhythmState.startFocus({
        minutes,
        label: 'Istirahat Singkat',
        mode: 'SHORT_BREAK',
      });
      await interaction.reply({
        content: `☕ Break **${minutes} menit** dimulai! Minum air, regangkan badan, nanti kupanggil lagi begitu waktunya habis.`,
      });
      return;
    }

    if (action === 'extend') {
      const extra = Number.parseInt(arg ?? '15', 10) || 15;
      const extended = await container.rhythmState.extendFocus(extra);
      await interaction.reply({
        content: extended
          ? `⏱️ Fokus diperpanjang **+${extra} menit** (total ${extended.plannedMinutes}m). Lanjutkan!`
          : 'Tidak ada sesi fokus aktif saat ini.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (action === 'complete' || action === 'abort') {
      const finished = await container.rhythmState.finishFocus(
        action === 'complete' ? 'COMPLETED' : 'INTERRUPTED',
      );
      if (!finished) {
        await interaction.reply({
          content: 'Tidak ada sesi fokus yang sedang berjalan.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      if (action === 'complete') {
        const { breakMinutes } = parseFocusPreset(cfg.rhythm.focus_defaults.preset);
        const msg = buildFocusCompletedMessage({
          persona: cfg.persona,
          actualMinutes: finished.actualMinutes,
          hydrationTip: cfg.rhythm.focus_defaults.hydration_reminder_between_blocks,
          breakMinutes,
        });
        await interaction.reply({ embeds: [msg.embed], components: msg.components });
      } else {
        await interaction.reply({
          content: `🛑 Sesi fokus **"${finished.label}"** dihentikan (${finished.actualMinutes} menit tercatat). Tarik napas dulu, kita atur ulang saat kamu siap.`,
        });
      }
      return;
    }
  }

  if (namespace === 'energy' && action) {
    const rating = action as EnergyRating;
    await container.rhythmRepo.logEnergyRating(rating);
    const embed = createDaiwaEmbed(cfg.persona)
      .setTitle(`📊 Energi Tercatat: ${rating}`)
      .setDescription(ENERGY_ADVICE[rating] ?? 'Energi tercatat!');
    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (namespace === 'rhythm' && action === 'add_mit') {
    const modal = new ModalBuilder()
      .setCustomId('modal:add_mit')
      .setTitle('Tambah Most Important Task (MIT)');
    const titleInput = new TextInputBuilder()
      .setCustomId('mit_title')
      .setLabel('Target utama hari ini')
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMaxLength(180);
    const descInput = new TextInputBuilder()
      .setCustomId('mit_desc')
      .setLabel('Catatan singkat / kriteria selesai (opsional)')
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(false)
      .setMaxLength(600);

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(titleInput),
      new ActionRowBuilder<TextInputBuilder>().addComponents(descInput),
    );
    await interaction.showModal(modal);
    return;
  }

  if (namespace === 'd2d') {
    if (action === 'submit_now') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await container.d2dMultimedia.submitReport();
      await interaction.editReply(
        res.ok
          ? `🏁 Laporan D2D **${res.memberName}** (${res.date}, ${res.taskCount} task) berhasil dikirim ke D2D Multimedia!`
          : `⚠️ ${res.error}`,
      );
      return;
    }
    if (action === 'skip_today') {
      const today = getLocalDateKey(new Date(), cfg.rhythm.timezone);
      await container.d2dMultimedia.markSkippedToday(today);
      await interaction.reply({
        content: `⏸️ Oke ${cfg.persona.owner_nickname}, auto-lapor D2D untuk hari ini (${today}) dilewati.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
  }

  if (namespace === 'patch' && arg) {
    if (action === 'apply') {
      const res = container.patchStore.apply(arg);
      await interaction.reply({
        content: res.ok
          ? `✅ Perubahan pada \`${res.relativePath}\` berhasil diterapkan! Jangan lupa jalankan test untuk verifikasi ya.`
          : `⚠️ Gagal menerapkan patch: ${res.error}`,
      });
      return;
    }
    if (action === 'reject') {
      const rejected = container.patchStore.reject(arg);
      await interaction.reply({
        content: rejected
          ? `❌ Usulan patch \`${arg}\` dibatalkan. Tidak ada file yang diubah.`
          : 'Patch sudah tidak aktif atau sebelumnya telah diproses.',
      });
      return;
    }
  }
}

export async function handleModalSubmit(
  interaction: ModalSubmitInteraction,
  container: AppContainer,
): Promise<void> {
  if (interaction.customId === 'modal:add_mit') {
    const title = interaction.fields.getTextInputValue('mit_title').trim();
    const description = interaction.fields.getTextInputValue('mit_desc').trim() || undefined;
    const created = await container.tasksRepo.create({
      title,
      description,
      priority: 'P1',
      isMit: true,
    });
    await interaction.reply({
      content: `🎯 MIT **[#${created.id}] ${created.title}** ditambahkan! Ayo tuntaskan hari ini!`,
      flags: MessageFlags.Ephemeral,
    });
  }
}
