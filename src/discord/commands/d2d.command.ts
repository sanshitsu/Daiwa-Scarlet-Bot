import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import type { D2dTask, D2dTaskStatus } from '../../integrations/d2d-multimedia.js';
import { createDaiwaEmbed } from '../formatter.js';
import type { SlashCommand } from './types.js';

export function formatD2dTaskList(tasks: D2dTask[]): string {
  if (tasks.length === 0) return '_Belum ada task D2D hari ini._';
  const statusIcon: Record<string, string> = {
    Done: '✅',
    'On Progress': '🔄',
    Plan: '📝',
    Blocker: '🚧',
  };
  return tasks
    .slice(0, 20)
    .map((t) => {
      const icon = statusIcon[t.status] ?? '•';
      const dl = t.deadline ? ` *(DL: ${t.deadline})*` : '';
      const note = t.notes ? `\n  ↳ ${t.notes.slice(0, 120)}` : '';
      return `${icon} **[${t.category}]** ${t.title} — \`${t.status}\`${dl}${note}`;
    })
    .join('\n');
}

export const d2dCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('d2d')
    .setDescription('Akses D2D Multimedia & pelaporan otomatis (09:00–09:29 WIB, khusus Owner).')
    .addSubcommand((sub) =>
      sub
        .setName('status')
        .setDescription('Cek status koneksi D2D Multimedia & jadwal lapor 09:00–09:29 WIB.'),
    )
    .addSubcommand((sub) =>
      sub
        .setName('login')
        .setDescription(
          'Minta kode OTP 6 digit ke DM Discord untuk login ke D2D Multimedia Cloud.',
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('verify')
        .setDescription('Verifikasi kode OTP 6 digit dari D2D Multimedia Cloud.')
        .addStringOption((opt) =>
          opt.setName('code').setDescription('Kode OTP 6 digit dari DM Discord').setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub.setName('tasks').setDescription('Lihat semua task D2D Multimedia kamu hari ini.'),
    )
    .addSubcommand((sub) =>
      sub.setName('team').setDescription('Lihat status submit D2D seluruh tim Multimedia.'),
    )
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('Tambah task baru langsung ke D2D Multimedia Cloud.')
        .addStringOption((opt) =>
          opt.setName('title').setDescription('Judul task').setRequired(true),
        )
        .addStringOption((opt) =>
          opt.setName('category').setDescription('Kategori desain (opsional)'),
        )
        .addStringOption((opt) =>
          opt
            .setName('status')
            .setDescription('Status awal task')
            .addChoices(
              { name: 'On Progress', value: 'On Progress' },
              { name: 'Plan', value: 'Plan' },
              { name: 'Done', value: 'Done' },
              { name: 'Blocker', value: 'Blocker' },
            ),
        )
        .addStringOption((opt) =>
          opt.setName('notes').setDescription('Catatan singkat (opsional)'),
        ),
    )
    .addSubcommand((sub) =>
      sub.setName('submit').setDescription('Laporkan / kirim D2D Multimedia kamu sekarang juga.'),
    ),
  requiredRole: 'OWNER',
  async execute(interaction, container) {
    const cfg = container.configManager.get();
    const d2dCfg = cfg.rhythm.d2d_multimedia;
    const sub = interaction.options.getSubcommand();

    if (sub === 'status') {
      const hasSession = await container.d2dMultimedia.hasCloudSession();
      const lastDate = await container.d2dMultimedia.getLastReportedDate();
      const ws = await container.d2dMultimedia.getWorkspace();

      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle('📋 Status D2D Multimedia')
        .addFields(
          {
            name: 'Koneksi Cloud',
            value: hasSession
              ? `🟢 Terhubung ke \`${d2dCfg.cloud_url}\``
              : '🟡 Belum login Cloud (pakai fallback lokal bila tersedia; jalankan `/d2d login` untuk auto-submit Cloud penuh)',
            inline: false,
          },
          {
            name: 'Jadwal Lapor Otomatis',
            value: `Jendela: **${d2dCfg.report_window.start}–${d2dCfg.report_window.end} WIB** (Preview \`${d2dCfg.report_window.preview_time}\` · Auto-Submit \`${d2dCfg.report_window.auto_submit_time}\` · Guard \`${d2dCfg.report_window.final_guard_time}\`) • Auto-Submit: \`${d2dCfg.auto_submit ? 'AKTIF' : 'MANUAL'}\``,
            inline: false,
          },
          {
            name: 'Status Terakhir',
            value: `Member: **${ws?.memberName ?? d2dCfg.member_name}** • Sumber: \`${ws?.source ?? 'belum ada'}\` • Task: **${ws?.tasks.length ?? 0}** • Terakhir Lapor: \`${lastDate ?? 'belum tercatat'}\``,
            inline: false,
          },
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (sub === 'login') {
      const res = await container.d2dMultimedia.requestOtp(interaction.user.id);
      await interaction.editReply(res.ok ? `🔐 ${res.message}` : `⚠️ ${res.error}`);
      return;
    }

    if (sub === 'verify') {
      const code = interaction.options.getString('code', true);
      const res = await container.d2dMultimedia.verifyOtp(code);
      await interaction.editReply(
        res.ok
          ? `✅ Login D2D Multimedia berhasil sebagai **${res.memberName}**! Sekarang Daiwa bisa membaca, menambah task, dan melaporkan D2D kamu otomatis antara **${d2dCfg.report_window.start}–${d2dCfg.report_window.end} WIB**!`
          : `⚠️ ${res.error}`,
      );
      return;
    }

    if (sub === 'tasks') {
      const ws = await container.d2dMultimedia.getWorkspace();
      if (!ws) {
        await interaction.editReply(
          '⚠️ Data D2D belum bisa dibaca. Jalankan `/d2d login` untuk menghubungkan D2D Multimedia Cloud.',
        );
        return;
      }
      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle(
          `📋 D2D ${ws.memberName} — ${ws.date} (${ws.submitted ? '✅ Sudah Lapor' : '⏳ Belum Lapor'})`,
        )
        .setDescription(formatD2dTaskList(ws.tasks).slice(0, 4000))
        .addFields({
          name: 'Sumber & Kehadiran',
          value: `Sumber: \`${ws.source}\` • Kehadiran: **${ws.attendance}** • Total Task: **${ws.tasks.length}**`,
          inline: false,
        });
      await interaction.editReply({ embeds: [embed] });
      return;
    }

    if (sub === 'team') {
      const ws = await container.d2dMultimedia.getWorkspace();
      if (!ws?.teamMembers || ws.teamMembers.length === 0) {
        await interaction.editReply('⚠️ Data tim Multimedia belum tersedia.');
        return;
      }
      const lines = ws.teamMembers
        .map((m) => {
          const done = m.tasks.filter((t) => t.status === 'Done').length;
          const blocker = m.tasks.filter((t) => t.status === 'Blocker').length;
          return `${m.submitted ? '✅' : '⏳'} **${m.name}** (${m.attendance}) — ${m.tasks.length} task (${done} done${blocker > 0 ? `, 🚧 ${blocker} blocker` : ''})`;
        })
        .join('\n');
      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle(`👥 Status Tim D2D Multimedia — ${ws.date}`)
        .setDescription(lines);
      await interaction.editReply({ embeds: [embed] });
      return;
    }

    if (sub === 'add') {
      const title = interaction.options.getString('title', true);
      const category = interaction.options.getString('category') ?? undefined;
      const status = (interaction.options.getString('status') ?? 'On Progress') as D2dTaskStatus;
      const notes = interaction.options.getString('notes') ?? undefined;

      const res = await container.d2dMultimedia.addTask({ title, category, status, notes });
      await interaction.editReply(
        res.ok
          ? `✅ Task D2D ditambahkan: **[${res.task.category}] ${res.task.title}** (\`${res.task.status}\`) — total ${res.totalTasks} task hari ini.`
          : `⚠️ ${res.error}`,
      );
      return;
    }

    // sub === 'submit'
    const res = await container.d2dMultimedia.submitReport();
    if (!res.ok) {
      await interaction.editReply(`⚠️ ${res.error}`);
      return;
    }
    await interaction.editReply(
      `🏁 Laporan D2D **${res.memberName}** (${res.date}) dengan **${res.taskCount} task** berhasil dikirim ke D2D Multimedia! Yosh, tepat waktu dan rapi!`,
    );
  },
};
