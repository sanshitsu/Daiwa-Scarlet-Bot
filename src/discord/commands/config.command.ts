import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GuildMember, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { createDaiwaEmbed } from '../formatter.js';
import { resolveUserRole } from '../guard.js';
import type { SlashCommand } from './types.js';

export function claimOwnerInPermissionsFile(
  permissionsPath: string,
  userId: string,
): { ok: true } | { ok: false; error: string } {
  const raw = readFileSync(permissionsPath, 'utf8');
  const doc = (parseYaml(raw) as Record<string, unknown>) ?? {};
  const existingOwner = typeof doc.owner_id === 'string' ? doc.owner_id.trim() : '';

  if (existingOwner.length > 0) {
    return {
      ok: false,
      error:
        'Owner sudah terdaftar sebelumnya! Demi keamanan, pergantian owner hanya bisa dilakukan secara manual di `config/permissions.yaml`.',
    };
  }

  doc.owner_id = userId;
  writeFileSync(permissionsPath, stringifyYaml(doc), 'utf8');
  return { ok: true };
}

export const configCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('config')
    .setDescription('Kelola konfigurasi YAML Daiwa secara langsung.')
    .addSubcommand((sub) =>
      sub
        .setName('claim-owner')
        .setDescription(
          'Klaim kepemilikan bot sebagai Trainer (hanya 1x saat owner_id masih kosong).',
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('reload')
        .setDescription('Muat ulang seluruh file config/*.yaml tanpa restart (Owner).'),
    )
    .addSubcommand((sub) =>
      sub.setName('show').setDescription('Tampilkan ringkasan konfigurasi aktif saat ini (Owner).'),
    )
    .addSubcommand((sub) =>
      sub
        .setName('shutdown')
        .setDescription('Matikan bot Daiwa dengan aman dari Discord (khusus Owner).'),
    ),
  requiredRole: 'GUEST',
  async execute(interaction, container) {
    const subcommand = interaction.options.getSubcommand();
    const cfgBefore = container.configManager.get();

    if (subcommand === 'claim-owner') {
      const permPath = resolve(process.cwd(), 'config/permissions.yaml');
      const res = claimOwnerInPermissionsFile(permPath, interaction.user.id);
      if (!res.ok) {
        await interaction.reply({ content: `🔒 ${res.error}`, flags: MessageFlags.Ephemeral });
        return;
      }

      container.configManager.reload();
      const cfg = container.configManager.get();
      container.logger.info(
        { ownerId: interaction.user.id, tag: interaction.user.tag },
        'Owner baru berhasil diklaim lewat /config claim-owner',
      );
      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle(`🏁 Pendaftaran ${cfg.persona.owner_nickname} Berhasil!`)
        .setDescription(
          `Yosh! Kamu (**${interaction.user.displayName}** / \`${interaction.user.id}\`) sekarang resmi terdaftar sebagai **${cfg.persona.owner_nickname}** milik **${cfg.persona.full_name}**!\n\nSemua fitur Owner (\`/focus\`, \`/task\`, \`/rhythm\`, \`/dev\`, \`/drive\`, \`/memory\`, \`/config\`) sekarang aktif untukmu, dan perintah \`claim-owner\` sudah terkunci permanen.`,
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    // Semua subcommand lain (/config reload & /config show) WAJIB role OWNER
    const memberRoleIds =
      interaction.member instanceof GuildMember ? [...interaction.member.roles.cache.keys()] : [];
    const role = resolveUserRole(interaction.user.id, memberRoleIds, cfgBefore.permissions);
    if (role !== 'OWNER') {
      const hint =
        cfgBefore.permissions.owner_id.length === 0
          ? ' Ketik `/config claim-owner` dulu untuk mendaftarkan dirimu sebagai Owner!'
          : '';
      await interaction.reply({
        content: `Maaf, perintah \`/config ${subcommand}\` hanya untuk **OWNER**.${hint}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (subcommand === 'reload') {
      const result = container.configManager.reload();
      const cfg = container.configManager.get();

      if (!result.ok) {
        const embed = createDaiwaEmbed(cfg.persona, true)
          .setTitle('⚠️ Gagal Memuat Ulang Konfigurasi')
          .setDescription(
            `Konfigurasi lama tetap dipertahankan agar sistem aman.\n\`\`\`\n${result.error.slice(0, 1500)}\n\`\`\``,
          );
        await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
        return;
      }

      const reloadedSkills = container.skillRegistry.reload();
      container.logger.info(
        { reloadedSkills },
        'Konfigurasi YAML & folder skills berhasil dimuat ulang lewat /config reload',
      );
      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle('✅ Konfigurasi & Skill Berhasil Dimuat Ulang')
        .setDescription(
          `Semua file \`config/*.yaml\` dan **${reloadedSkills} skill** di \`skills/\` sudah aktif kembali, ${cfg.persona.owner_nickname}!`,
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (subcommand === 'shutdown') {
      const cfg = container.configManager.get();
      await interaction.reply({
        content: `🌙 Baik, ${cfg.persona.owner_nickname}! Daiwa menutup koneksi dan menyimpan data dengan rapi... Sampai jumpa di sesi berikutnya!`,
        flags: MessageFlags.Ephemeral,
      });
      setTimeout(() => {
        void container.requestShutdown?.('DISCORD_OWNER_COMMAND');
      }, 600);
      return;
    }

    const cfg = container.configManager.get();
    const chatModels = cfg.models.profiles.chat_agent.chain
      .filter((m) => m.enabled)
      .map((m) => `\`${m.provider}:${m.model}\` (${m.daily_request_budget} RPD)`)
      .join('\n');

    const embed = createDaiwaEmbed(cfg.persona)
      .setTitle('⚙️ Ringkasan Konfigurasi Aktif')
      .addFields(
        {
          name: 'Persona',
          value: `Nama: **${cfg.persona.full_name}**\nSapaan: **${cfg.persona.owner_nickname}**\nTsundere Level: **${cfg.persona.tsundere_level}/5**`,
          inline: true,
        },
        {
          name: 'Ritme Kerja',
          value: `TZ: \`${cfg.rhythm.timezone}\`\nJam Kerja: \`${cfg.rhythm.work_hours.start}–${cfg.rhythm.work_hours.end}\`\nFokus Default: \`${cfg.rhythm.focus_defaults.preset}\``,
          inline: true,
        },
        {
          name: 'Rantai Model Chat',
          value: chatModels || '_Tidak ada model aktif_',
          inline: false,
        },
        {
          name: 'Hak Akses',
          value: `Owner ID: \`${cfg.permissions.owner_id || 'Belum diset'}\`\nTrusted Users: **${cfg.permissions.trusted_user_ids.length}**`,
          inline: false,
        },
      );

    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
