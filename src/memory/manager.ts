import type { ModelMessage } from 'ai';
import type { Logger } from 'pino';
import type { LlmRouter } from '../ai/router.js';
import type {
  ConversationsRepository,
  ConversationType,
} from '../db/repositories/conversations.repo.js';
import type { MemoriesRepository } from '../db/repositories/memories.repo.js';
import type { RelayRepository } from '../db/repositories/relay.repo.js';
import type { RemindersRepository } from '../db/repositories/reminders.repo.js';
import type { TasksRepository } from '../db/repositories/tasks.repo.js';
import type { RhythmStateMachine } from '../rhythm/state-machine.js';
import type { PrivacyPolicy } from './firewall.js';

export interface AssembledMemoryContext {
  historyMessages: ModelMessage[];
  rollingSummary: string | null;
  coreLearnedMemories: string[];
  relevantMemories: string[];
  ownerOperationalSnapshot: string | null;
}

export class MemoryManager {
  constructor(
    private readonly conversationsRepo: ConversationsRepository,
    private readonly memoriesRepo: MemoriesRepository,
    private readonly tasksRepo: TasksRepository,
    private readonly remindersRepo: RemindersRepository,
    private readonly relayRepo: RelayRepository,
    private readonly rhythmState: RhythmStateMachine,
    private readonly llmRouter: LlmRouter,
    private readonly logger: Logger,
  ) {}

  public async assembleContext(params: {
    conversationId: string;
    conversationType: ConversationType;
    policy: PrivacyPolicy;
    userQuery: string;
    windowSize?: number;
  }): Promise<AssembledMemoryContext> {
    const conv = await this.conversationsRepo.ensureConversation({
      id: params.conversationId,
      type: params.conversationType,
      scope: params.policy.defaultWriteScope,
    });

    const recent = await this.conversationsRepo.getRecentMessages(
      params.conversationId,
      params.windowSize ?? 6,
    );

    const historyMessages: ModelMessage[] = recent
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content.length > 450 ? `${m.content.slice(0, 450)}…` : m.content,
      }));

    // HARD PRIVACY FIREWALL: hanya membaca scope yang diizinkan policy
    const [coreMemories, matchedMemories] = await Promise.all([
      params.policy.isOwnerPrivateContext
        ? this.memoriesRepo.getCoreLearnedMemories(params.policy.allowedReadScopes, 5)
        : Promise.resolve([]),
      this.memoriesRepo.searchScoped({
        query: params.userQuery,
        allowedScopes: params.policy.allowedReadScopes,
        conversationId: params.conversationId,
        limit: 3,
      }),
    ]);

    const coreIds = new Set(coreMemories.map((m) => m.id));
    const coreLearnedMemories = coreMemories.map(
      (m) => `[#${m.id} | ${m.category} | ★${m.importance}] ${m.content}`,
    );
    const relevantMemories = matchedMemories
      .filter((m) => !coreIds.has(m.id))
      .map((m) => `[#${m.id} | ${m.category}] ${m.content}`);

    let ownerOperationalSnapshot: string | null = null;
    if (params.policy.canAccessOwnerOperationalState) {
      const [mits, openTasks, activeReminders, unreadRelay] = await Promise.all([
        this.tasksRepo.listMits(),
        this.tasksRepo.listOpen(6),
        this.remindersRepo.listActive(5),
        this.relayRepo.listUnread(5),
      ]);

      const activeFocus = this.rhythmState.getActiveFocus();
      const lines: string[] = [
        `- Phase Ritme: ${this.rhythmState.getPhase()}${
          activeFocus
            ? ` (Fokus: "${activeFocus.label}", sisa ~${Math.max(0, Math.ceil((activeFocus.endsAt - Date.now()) / 60_000))} menit)`
            : ''
        }`,
        `- MIT Aktif (${mits.length}): ${
          mits.length > 0 ? mits.map((t) => `[#${t.id}] ${t.title}`).join('; ') : 'Belum ada'
        }`,
        `- Total Tugas Terbuka: ${openTasks.length} | Reminder Aktif: ${activeReminders.length} | Inbox Titipan Belum Dibaca: ${unreadRelay.length}`,
      ];
      ownerOperationalSnapshot = lines.join('\n');
    }

    return {
      historyMessages,
      rollingSummary: conv.rollingSummary ?? null,
      coreLearnedMemories,
      relevantMemories,
      ownerOperationalSnapshot,
    };
  }

  public async maybeCompressConversation(conversationId: string): Promise<void> {
    try {
      const count = await this.conversationsRepo.countMessages(conversationId);
      if (count < 20 || count % 20 !== 0) return;

      const recent = await this.conversationsRepo.getRecentMessages(conversationId, 10);
      const transcript = recent.map((m) => `${m.role}: ${m.content.slice(0, 180)}`).join('\n');

      const summaryRes = await this.llmRouter.generate({
        profile: 'fast_classify',
        system:
          'Ringkas percakapan berikut menjadi 1 paragraf padat (maksimal 120 kata) dalam bahasa Indonesia. Simpan topik utama, keputusan, dan konteks penting saja.',
        messages: [{ role: 'user', content: transcript }],
        maxSteps: 1,
      });

      if (summaryRes.text.length > 0) {
        await this.conversationsRepo.updateSummary(conversationId, summaryRes.text);
      }
    } catch (err) {
      this.logger.debug({ err, conversationId }, 'Skip rolling summary background job');
    }
  }
}
