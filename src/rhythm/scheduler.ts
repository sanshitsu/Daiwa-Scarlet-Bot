import { Cron } from 'croner';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Client,
  type EmbedBuilder,
} from 'discord.js';
import type { Logger } from 'pino';
import type { ConfigManager } from '../config/loader.js';
import { backupSqliteDatabase } from '../db/backup.js';
import type { DatabaseContext } from '../db/client.js';
import type { MemoriesRepository } from '../db/repositories/memories.repo.js';
import type { RelayRepository } from '../db/repositories/relay.repo.js';
import type { RemindersRepository } from '../db/repositories/reminders.repo.js';
import type { RhythmRepository } from '../db/repositories/rhythm.repo.js';
import type { TasksRepository } from '../db/repositories/tasks.repo.js';
import { formatD2dTaskList } from '../discord/commands/d2d.command.js';
import { formatPlaneTaskLines } from '../discord/commands/plane.command.js';
import { createDaiwaEmbed } from '../discord/formatter.js';
import {
  type D2dMultimediaService,
  getLocalDateKey,
  isWithinD2dReportWindow,
} from '../integrations/d2d-multimedia.js';
import type { PlaneService } from '../integrations/plane.js';
import {
  buildFocusCompletedMessage,
  buildMiddayCheckMessage,
  buildMorningBriefingMessage,
} from '../persona/templates.js';
import { generateWeeklyAnalytics } from './analytics.js';
import { isWithinQuietHours, parseFocusPreset, type RhythmStateMachine } from './state-machine.js';

const WEEKDAY_TO_CRON: Record<string, string> = {
  SUN: '0',
  MON: '1',
  TUE: '2',
  WED: '3',
  THU: '4',
  FRI: '5',
  SAT: '6',
};

function hhmmToCron(hhmm: string, workDays?: string[]): string {
  const [h, m] = hhmm.split(':');
  const days =
    workDays && workDays.length > 0
      ? workDays.map((d) => WEEKDAY_TO_CRON[d] ?? '*').join(',')
      : '*';
  return `${Number.parseInt(m ?? '0', 10)} ${Number.parseInt(h ?? '8', 10)} * * ${days}`;
}

function weeklySpecToCron(spec: string): string {
  const [day, hhmm] = spec.split(/\s+/);
  const [h, m] = (hhmm ?? '19:00').split(':');
  const cronDay = WEEKDAY_TO_CRON[day ?? 'SUN'] ?? '0';
  return `${Number.parseInt(m ?? '0', 10)} ${Number.parseInt(h ?? '19', 10)} * * ${cronDay}`;
}

export class RhythmScheduler {
  private jobs: Cron[] = [];
  private tickTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly client: Client,
    private readonly configManager: ConfigManager,
    private readonly database: DatabaseContext,
    private readonly stateMachine: RhythmStateMachine,
    private readonly tasksRepo: TasksRepository,
    private readonly remindersRepo: RemindersRepository,
    private readonly rhythmRepo: RhythmRepository,
    private readonly relayRepo: RelayRepository,
    private readonly memoriesRepo: MemoriesRepository,
    private readonly d2dMultimedia: D2dMultimediaService,
    private readonly plane: PlaneService,
    private readonly logger: Logger,
  ) {}

  public start(): void {
    this.stop();
    const cfg = this.configManager.get();
    const tz = cfg.rhythm.timezone;

    this.jobs.push(
      new Cron(
        hhmmToCron(cfg.rhythm.schedule.morning_briefing, cfg.rhythm.work_days),
        { timezone: tz },
        () => void this.dispatchMorningBriefing(),
      ),
      new Cron(
        hhmmToCron(cfg.rhythm.schedule.midday_lap_split, cfg.rhythm.work_days),
        { timezone: tz },
        () => void this.dispatchMiddayCheck(),
      ),
      new Cron(
        hhmmToCron(cfg.rhythm.schedule.evening_review, cfg.rhythm.work_days),
        { timezone: tz },
        () => void this.dispatchEveningReview(),
      ),
      new Cron(
        hhmmToCron(cfg.rhythm.schedule.bedtime_hard_stop),
        { timezone: tz },
        () => void this.dispatchBedtimeWarning(),
      ),
      new Cron(weeklySpecToCron(cfg.rhythm.schedule.weekly_report), { timezone: tz }, () => {
        void this.dispatchWeeklyReport();
      }),
      new Cron('0 3 * * *', { timezone: tz }, () => void this.runDailyBackup()),
    );

    // Jadwal khusus pelaporan D2D Multimedia (jendela 09:00 - 09:29 WIB, sebelum rekap 09:30)
    if (cfg.rhythm.d2d_multimedia.enabled) {
      const win = cfg.rhythm.d2d_multimedia.report_window;
      this.jobs.push(
        new Cron(hhmmToCron(win.preview_time, cfg.rhythm.work_days), { timezone: tz }, () => {
          void this.dispatchD2dMorningPreview();
        }),
        new Cron(hhmmToCron(win.auto_submit_time, cfg.rhythm.work_days), { timezone: tz }, () => {
          void this.dispatchD2dAutoReport(false);
        }),
        new Cron(hhmmToCron(win.final_guard_time, cfg.rhythm.work_days), { timezone: tz }, () => {
          void this.dispatchD2dAutoReport(true);
        }),
      );
    }

    // Jadwal pengingat tugas Plane (Sedang Start & Deadline Mepet)
    if (cfg.rhythm.plane.enabled && this.plane.isConfigured()) {
      for (const hhmm of cfg.rhythm.plane.reminder_times) {
        this.jobs.push(
          new Cron(hhmmToCron(hhmm, cfg.rhythm.work_days), { timezone: tz }, () => {
            void this.dispatchPlaneDeadlineReminder();
          }),
        );
      }
    }

    this.tickTimer = setInterval(() => void this.tick(), 30_000);
    this.logger.info({ timezone: tz, jobCount: this.jobs.length }, 'RhythmScheduler aktif');
  }

  public stop(): void {
    for (const job of this.jobs) {
      job.stop();
    }
    this.jobs = [];
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private async sendToOwner(payload: {
    content?: string;
    embeds?: EmbedBuilder[];
    components?: ActionRowBuilder<ButtonBuilder>[];
    targetChannelId?: string;
  }): Promise<void> {
    const cfg = this.configManager.get();
    try {
      const channelId =
        payload.targetChannelId ??
        (cfg.rhythm.delivery_target !== 'OWNER_DM' ? cfg.rhythm.delivery_target : null);

      if (channelId) {
        const ch = await this.client.channels.fetch(channelId);
        if (ch?.isTextBased() && 'send' in ch) {
          await ch.send({
            content: payload.content,
            embeds: payload.embeds,
            components: payload.components,
          });
          return;
        }
      }

      if (!cfg.permissions.owner_id) return;
      const owner = await this.client.users.fetch(cfg.permissions.owner_id);
      await owner.send({
        content: payload.content,
        embeds: payload.embeds,
        components: payload.components,
      });
    } catch (err) {
      this.logger.warn({ err }, 'Gagal mengirim pesan proaktif ke Owner');
    }
  }

  public async dispatchMorningBriefing(): Promise<void> {
    const cfg = this.configManager.get();
    if (this.stateMachine.isPaused() || isWithinQuietHours(cfg.rhythm)) return;

    const [mits, openTasks, unread] = await Promise.all([
      this.tasksRepo.listMits(),
      this.tasksRepo.listOpen(10),
      this.relayRepo.listUnread(10),
    ]);
    const otherTasks = openTasks.filter((t) => t.isMit === 0);

    const msg = buildMorningBriefingMessage({
      persona: cfg.persona,
      mits,
      otherTasks,
      unreadRelayCount: unread.length,
      preset: cfg.rhythm.focus_defaults.preset,
    });

    if (cfg.rhythm.plane.enabled && this.plane.isConfigured()) {
      try {
        const planeSummary = await this.plane.getSummary({ forceRefresh: true });
        if (planeSummary.started.length > 0 || planeSummary.urgentDeadlines.length > 0) {
          const lines: string[] = [];
          if (planeSummary.urgentDeadlines.length > 0) {
            lines.push(
              `**Deadline Mepet (${planeSummary.urgentDeadlines.length}):**\n${formatPlaneTaskLines(planeSummary.urgentDeadlines, 3)}`,
            );
          }
          if (planeSummary.started.length > 0) {
            lines.push(
              `**Sedang Start (${planeSummary.started.length}):**\n${formatPlaneTaskLines(planeSummary.started, 3)}`,
            );
          }
          msg.embed.addFields({
            name: '📌 Ringkasan Plane Pagi Ini',
            value: lines.join('\n').slice(0, 1020),
            inline: false,
          });
        }
      } catch (err) {
        this.logger.warn({ err }, 'Plane summary gagal dimuat saat Morning Briefing');
      }
    }

    await this.sendToOwner({ embeds: [msg.embed], components: msg.components });
  }

  public async dispatchMiddayCheck(): Promise<void> {
    const cfg = this.configManager.get();
    if (this.stateMachine.isPaused() || isWithinQuietHours(cfg.rhythm)) return;
    const msg = buildMiddayCheckMessage(cfg.persona);
    await this.sendToOwner({ embeds: [msg.embed], components: msg.components });
  }

  public async dispatchEveningReview(): Promise<void> {
    const cfg = this.configManager.get();
    if (this.stateMachine.isPaused() || isWithinQuietHours(cfg.rhythm)) return;

    const startOfDay = Date.now() - 16 * 3_600_000;
    const [sessions, completedToday, remaining] = await Promise.all([
      this.rhythmRepo.listSessionsSince(startOfDay),
      this.tasksRepo.countCompletedSince(startOfDay),
      this.tasksRepo.listOpen(10),
    ]);
    const focusMins = sessions
      .filter((s) => s.mode !== 'SHORT_BREAK')
      .reduce((acc, s) => acc + (s.actualMinutes ?? 0), 0);

    const embed = createDaiwaEmbed(cfg.persona)
      .setTitle('🌇 Cool-Down — Evening Retrospective')
      .setDescription(
        `Kerja keras hari ini patut diapresiasi, **${cfg.persona.owner_nickname}**! Yuk tutup hari dengan rapi:`,
      )
      .addFields(
        { name: '⏱️ Total Fokus Hari Ini', value: `**${focusMins} menit**`, inline: true },
        { name: '✅ Tugas Selesai', value: `**${completedToday} tugas**`, inline: true },
        { name: '📌 Sisa Tugas (Rollover)', value: `**${remaining.length} tugas**`, inline: true },
      );

    await this.sendToOwner({ embeds: [embed] });
  }

  public async dispatchBedtimeWarning(): Promise<void> {
    const cfg = this.configManager.get();
    if (this.stateMachine.isPaused()) return;
    const warning =
      cfg.persona.catchphrases.bedtime_warning[0] ??
      `Sudah waktunya istirahat, ${cfg.persona.owner_nickname}!`;

    const embed = createDaiwaEmbed(cfg.persona, true)
      .setTitle('🌙 Bedtime Hard-Stop')
      .setDescription(warning);
    await this.sendToOwner({ embeds: [embed] });
  }

  public async dispatchWeeklyReport(): Promise<void> {
    const cfg = this.configManager.get();
    const report = await generateWeeklyAnalytics({
      rhythmRepo: this.rhythmRepo,
      tasksRepo: this.tasksRepo,
      timezone: cfg.rhythm.timezone,
    });

    const habitLines =
      report.habits.length > 0
        ? report.habits
            .map((h) => `• **${h.name}**: 🔥 ${h.currentStreak} hari (Rekor: ${h.bestStreak})`)
            .join('\n')
        : '_Belum ada habit yang dicatat minggu ini._';

    const embed = createDaiwaEmbed(cfg.persona)
      .setTitle('🏆 Weekly Race Report — 7 Hari Terakhir')
      .setDescription(
        `Berikut laporan ritme kerjamu minggu ini, **${cfg.persona.owner_nickname}**!`,
      )
      .addFields(
        {
          name: '⏱️ Total Jam Fokus',
          value: `**${(report.totalFocusMinutes / 60).toFixed(1)} jam** (${report.totalFocusMinutes}m)`,
          inline: true,
        },
        {
          name: '🎯 Completion Rate',
          value: `**${report.completionRatePct}%** (${report.completedSessions}/${report.totalSessions} sesi)`,
          inline: true,
        },
        { name: '✅ Tugas Selesai', value: `**${report.tasksCompleted}**`, inline: true },
        { name: '⚡ Jam Paling Produktif', value: report.peakFocusHourLabel, inline: false },
        { name: '🔥 Habit Streaks', value: habitLines, inline: false },
      );

    await this.sendToOwner({ embeds: [embed] });
  }

  public async dispatchD2dMorningPreview(): Promise<void> {
    const cfg = this.configManager.get();
    const d2dCfg = cfg.rhythm.d2d_multimedia;
    if (!d2dCfg.enabled || this.stateMachine.isPaused()) return;
    if (!isWithinD2dReportWindow(d2dCfg.report_window, cfg.rhythm.timezone)) return;

    const today = getLocalDateKey(new Date(), cfg.rhythm.timezone);
    if (
      (await this.d2dMultimedia.isSkippedToday(today)) ||
      (await this.d2dMultimedia.getLastReportedDate()) === today
    ) {
      return;
    }

    const ws = await this.d2dMultimedia.getWorkspace();
    if (!ws || ws.submitted) return;

    const embed = createDaiwaEmbed(cfg.persona)
      .setTitle(
        `📋 Preview D2D Multimedia (${d2dCfg.report_window.start}–${d2dCfg.report_window.end} WIB)`,
      )
      .setDescription(
        `Pagi, **${cfg.persona.owner_nickname}**! Ini daftar D2D **${ws.memberName}** (${ws.date}) sebelum rekap 09:30 WIB:\n\n${formatD2dTaskList(ws.tasks).slice(0, 3200)}\n\n${
          d2dCfg.auto_submit
            ? `⏱️ *Jika tidak di-skip, aku akan otomatis melaporkannya pada pukul **${d2dCfg.report_window.auto_submit_time} WIB**!*`
            : 'Klik tombol di bawah kalau sudah siap dilaporkan!'
        }`,
      );

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId('d2d:submit_now')
        .setLabel('Kirim Laporan D2D Sekarang')
        .setEmoji('📤')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId('d2d:skip_today')
        .setLabel('Skip Hari Ini')
        .setEmoji('⏸️')
        .setStyle(ButtonStyle.Secondary),
    );

    await this.sendToOwner({ embeds: [embed], components: [row] });
  }

  public async dispatchD2dAutoReport(isFinalGuard: boolean): Promise<void> {
    const cfg = this.configManager.get();
    const d2dCfg = cfg.rhythm.d2d_multimedia;
    if (!d2dCfg.enabled || !d2dCfg.auto_submit || this.stateMachine.isPaused()) return;
    if (!isWithinD2dReportWindow(d2dCfg.report_window, cfg.rhythm.timezone)) return;

    const today = getLocalDateKey(new Date(), cfg.rhythm.timezone);
    if (
      (await this.d2dMultimedia.isSkippedToday(today)) ||
      (await this.d2dMultimedia.getLastReportedDate()) === today
    ) {
      return;
    }

    const ws = await this.d2dMultimedia.getWorkspace();
    if (ws?.submitted) {
      await this.d2dMultimedia.markReportedToday(today);
      return;
    }

    const res = await this.d2dMultimedia.submitReport();
    if (res.ok) {
      const embed = createDaiwaEmbed(cfg.persona)
        .setTitle('🏁 Laporan D2D Multimedia Terkirim Otomatis!')
        .setDescription(
          `Beres, **${cfg.persona.owner_nickname}**! D2D **${res.memberName}** (${res.date}) dengan **${res.taskCount} task** sudah kulaporkan tepat waktu sebelum rekap 09:30 WIB!\n\n${formatD2dTaskList(res.tasks).slice(0, 3000)}`,
        );
      await this.sendToOwner({ embeds: [embed] });
      return;
    }

    // Jika gagal (mis. belum /d2d login atau Cloud error), beritahu Owner segera sebelum 09:30 WIB
    if (isFinalGuard || res.fallbackSnapshot) {
      const fallbackText = res.fallbackSnapshot
        ? `\n\n**Ringkasan D2D Lokal (${res.fallbackSnapshot.date}):**\n${formatD2dTaskList(res.fallbackSnapshot.tasks).slice(0, 2200)}`
        : '';
      const embed = createDaiwaEmbed(cfg.persona, true)
        .setTitle(
          isFinalGuard
            ? '🚨 Peringatan D2D (5 Menit Sebelum 09:30 WIB!)'
            : '⚠️ Auto-Lapor D2D Butuh Perhatian',
        )
        .setDescription(
          `Aku belum bisa mengirim D2D otomatis ke Cloud: ${res.error}\nJalankan \`/d2d login\` sekali saja supaya besok bisa auto-submit lancar!${fallbackText}`,
        );
      await this.sendToOwner({ embeds: [embed] });
    }
  }

  public async dispatchPlaneDeadlineReminder(): Promise<void> {
    const cfg = this.configManager.get();
    if (!cfg.rhythm.plane.enabled || !this.plane.isConfigured() || this.stateMachine.isPaused()) {
      return;
    }
    if (isWithinQuietHours(cfg.rhythm)) return;

    try {
      const summary = await this.plane.getSummary({ forceRefresh: true });
      if (summary.started.length === 0 && summary.urgentDeadlines.length === 0) return;

      const embed = createDaiwaEmbed(cfg.persona, summary.urgentDeadlines.length > 0)
        .setTitle('📌 Pengingat Plane — Tugas Sedang Start & Deadline Mepet')
        .setDescription(
          `Hei **${cfg.persona.owner_nickname}**! Jangan sampai ada yang terlewat di Plane — ini update tugasmu yang sedang berjalan & deadlinenya mepet:`,
        )
        .addFields(
          {
            name: `🚀 Sedang Start (${summary.started.length})`,
            value: formatPlaneTaskLines(summary.started, 6).slice(0, 1000),
            inline: false,
          },
          {
            name: `🔥 Deadline Mepet / Overdue (${summary.urgentDeadlines.length})`,
            value: formatPlaneTaskLines(summary.urgentDeadlines, 6).slice(0, 1000),
            inline: false,
          },
        );
      await this.sendToOwner({ embeds: [embed] });
    } catch (err) {
      this.logger.warn({ err }, 'Gagal mengambil pengingat tugas Plane terjadwal');
    }
  }

  private async runDailyBackup(): Promise<void> {
    try {
      const pruned = await this.memoriesRepo.pruneStaleLowImportance(90);
      if (pruned > 0) {
        this.logger.info({ pruned }, 'Konsolidasi memori harian: memori usang dibersihkan');
      }
      const path = await backupSqliteDatabase({
        client: this.database.client,
        databaseUrl: this.database.url,
      });
      if (path) {
        this.logger.info({ backupPath: path }, 'Auto-backup SQLite harian berhasil');
      }
    } catch (err) {
      this.logger.error({ err }, 'Auto-backup SQLite harian gagal');
    }
  }

  private async tick(): Promise<void> {
    const now = Date.now();
    const cfg = this.configManager.get();

    // 1. Cek apakah active focus block sudah selesai
    const active = this.stateMachine.getActiveFocus();
    if (active && now >= active.endsAt) {
      const finished = await this.stateMachine.finishFocus('COMPLETED');
      if (finished) {
        if (finished.mode === 'SHORT_BREAK') {
          const embed = createDaiwaEmbed(cfg.persona)
            .setTitle('🔔 Waktu Break Selesai!')
            .setDescription(
              `Istirahat cukup, **${cfg.persona.owner_nickname}**! Siap kembali ke lintasan untuk blok fokus berikutnya?`,
            );
          await this.sendToOwner({ embeds: [embed] });
        } else {
          const { breakMinutes } = parseFocusPreset(cfg.rhythm.focus_defaults.preset);
          const msg = buildFocusCompletedMessage({
            persona: cfg.persona,
            actualMinutes: finished.actualMinutes,
            hydrationTip: cfg.rhythm.focus_defaults.hydration_reminder_between_blocks,
            breakMinutes,
          });
          await this.sendToOwner({ embeds: [msg.embed], components: msg.components });
        }
      }
    }

    // 2. Cek due reminders
    const dueReminders = await this.remindersRepo.findDue(now);
    const quiet = isWithinQuietHours(cfg.rhythm);
    for (const rem of dueReminders) {
      if (quiet && rem.isUrgent === 0) continue;

      const embed = createDaiwaEmbed(cfg.persona, rem.isUrgent === 1)
        .setTitle(rem.isUrgent === 1 ? '🚨 Pengingat Mendesak!' : '⏰ Pengingat dari Daiwa')
        .setDescription(rem.message);

      await this.sendToOwner({
        embeds: [embed],
        targetChannelId: rem.targetChannelId === 'OWNER_DM' ? undefined : rem.targetChannelId,
      });

      if (rem.cronExpr) {
        try {
          const next = new Cron(rem.cronExpr, { timezone: cfg.rhythm.timezone }).nextRun();
          await this.remindersRepo.markFired(rem.id, next ? next.getTime() : undefined);
        } catch {
          await this.remindersRepo.markFired(rem.id);
        }
      } else {
        await this.remindersRepo.markFired(rem.id);
      }
    }
  }
}
