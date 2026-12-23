import type { Logger } from 'pino';
import { z } from 'zod';
import type { LlmRouter } from '../ai/router.js';
import type { MemoriesRepository, MemoryCategory } from '../db/repositories/memories.repo.js';
import type { UsersRepository } from '../db/repositories/users.repo.js';
import type { PrivacyPolicy } from './firewall.js';

const extractedItemSchema = z.object({
  category: z.enum(['fact', 'preference', 'project', 'social', 'lesson']),
  content: z.string().min(6).max(300),
  importance: z.number().int().min(1).max(5),
});

const extractionPayloadSchema = z.object({
  memories: z.array(extractedItemSchema).max(4).default([]),
  speakerNote: z.string().max(180).optional(),
});

const TRIVIAL_MESSAGE_REGEX =
  /^(ok|oke|okay|sip|siap|gas|thanks|makasih|terima kasih|thx|ya|iya|tidak|gak|nggak|haha+|wkwk+|lol|nice|mantap|halo|hai|hi|hello|pagi|malam|siang|sore|noted|done|👍|👌|🙏)+[.!?]*$/i;

// Hemat token: jalankan ekstraksi memori background hanya bila ada sinyal fakta/preferensi/koreksi tahan lama
const DURABLE_SIGNAL_REGEX =
  /\b(ingat|catat|jangan|selalu|biasanya|suka|hobi|prefer|panggil|nama|kerja|jam kerja|jadwal|proyek|project|stack|aturan|lain kali|koreksi|pakai|gunakan|favorit|target)\b/i;

export interface LearningTurnInput {
  userId: string;
  speakerName: string;
  conversationId: string;
  userMessage: string;
  assistantReply: string;
  policy: PrivacyPolicy;
}

export interface LearningResult {
  skipped: boolean;
  created: number;
  reinforced: number;
}

function extractJsonBlock(raw: string): unknown {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? raw).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    return null;
  }
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

export class MemoryLearner {
  constructor(
    private readonly llmRouter: LlmRouter,
    private readonly memoriesRepo: MemoriesRepository,
    private readonly usersRepo: UsersRepository,
    private readonly logger: Logger,
  ) {}

  public shouldAnalyzeTurn(userMessage: string): boolean {
    const trimmed = userMessage.trim();
    if (trimmed.length < 24) return false;
    if (TRIVIAL_MESSAGE_REGEX.test(trimmed)) return false;
    // Skip obrolan/pertanyaan biasa tanpa sinyal preferensi/koreksi/fakta agar hemat kuota token AI gratis
    if (!DURABLE_SIGNAL_REGEX.test(trimmed) && trimmed.length < 180) return false;
    return true;
  }

  /**
   * Mengekstrak fakta, preferensi, pelajaran/koreksi, dan konteks proyek dari percakapan
   * secara otomatis di background, lalu menyimpannya dengan deduplikasi + reinforcement.
   */
  public async learnFromTurn(input: LearningTurnInput): Promise<LearningResult> {
    if (!this.shouldAnalyzeTurn(input.userMessage)) {
      return { skipped: true, created: 0, reinforced: 0 };
    }

    const isOwnerPrivate = input.policy.isOwnerPrivateContext;
    const systemPrompt = isOwnerPrivate
      ? [
          'Kamu adalah modul ekstraksi memori jangka panjang untuk asisten pribadi Daiwa.',
          'Tugasmu: analisis percakapan Owner di bawah ini dan ekstrak HANYA informasi tahan lama yang berguna untuk dipelajari di masa depan.',
          'Kategori yang valid:',
          '- "preference": kebiasaan, gaya kerja, preferensi bahasa/coding, gaya komunikasi yang disukai.',
          '- "lesson": koreksi dari Owner ("jangan lakukan X", "lain kali pakai Y"), pelajaran dari debugging/kesalahan, aturan baru yang harus diingat.',
          '- "project": proyek aktif, tech stack, keputusan arsitektur, target besar.',
          '- "fact": fakta pribadi/pekerjaan/jadwal rutin yang bertahan lama.',
          'JANGAN ekstrak basa-basi, pertanyaan sesaat, atau hal yang sudah sementara.',
          'Balas HANYA JSON valid: {"memories":[{"category":"preference|lesson|project|fact","content":"kalimat ringkas faktual","importance":1-5}]}',
          'Jika tidak ada yang layak dipelajari, balas: {"memories":[]}',
        ].join('\n')
      : [
          'Kamu adalah modul ekstraksi memori sosial publik untuk bot Discord Daiwa.',
          `Speaker saat ini adalah lawan bicara publik bernama "${input.speakerName}" (BUKAN Owner).`,
          'Ekstrak HANYA info publik yang aman untuk diingat secara sosial (minat, keahlian, topik diskusi grup) dengan kategori "social".',
          'JANGAN pernah menyimpan password, token, info sensitif, atau spekulasi tentang Owner.',
          'Balas HANYA JSON valid: {"memories":[{"category":"social","content":"...","importance":1-3}],"speakerNote":"catatan 1 kalimat singkat tentang lawan bicara (opsional)"}',
          'Jika tidak ada yang layak disimpan, balas: {"memories":[]}',
        ].join('\n');

    try {
      const response = await this.llmRouter.generate({
        profile: 'fast_classify',
        system: systemPrompt,
        messages: [
          {
            role: 'user',
            content: `Pesan ${input.speakerName}:\n${input.userMessage.slice(0, 1500)}\n\nBalasan Daiwa:\n${input.assistantReply.slice(0, 1000)}`,
          },
        ],
        maxSteps: 1,
      });

      const rawJson = extractJsonBlock(response.text);
      if (!rawJson) return { skipped: false, created: 0, reinforced: 0 };

      const parsed = extractionPayloadSchema.safeParse(rawJson);
      if (!parsed.success) return { skipped: false, created: 0, reinforced: 0 };

      let created = 0;
      let reinforced = 0;

      for (const item of parsed.data.memories) {
        const category: MemoryCategory = isOwnerPrivate ? item.category : 'social';
        const importance = isOwnerPrivate ? item.importance : Math.min(3, item.importance);

        const res = await this.memoriesRepo.upsertLearnedMemory({
          ownerUserId: input.userId,
          conversationId: isOwnerPrivate ? null : input.conversationId,
          scope: input.policy.defaultWriteScope,
          category,
          content: isOwnerPrivate ? item.content : `[${input.speakerName}] ${item.content}`,
          importance,
        });

        if (res.action === 'created') created += 1;
        else reinforced += 1;
      }

      if (!isOwnerPrivate && parsed.data.speakerNote) {
        await this.usersRepo.updatePersonaNote(input.userId, parsed.data.speakerNote);
      }

      if (created > 0 || reinforced > 0) {
        this.logger.info(
          { userId: input.userId, scope: input.policy.defaultWriteScope, created, reinforced },
          'Daiwa mempelajari memori baru dari percakapan',
        );
      }

      return { skipped: false, created, reinforced };
    } catch (err) {
      this.logger.debug({ err }, 'Skip background memory learning untuk turn ini');
      return { skipped: false, created: 0, reinforced: 0 };
    }
  }

  /**
   * Mempelajari teks panjang, dokumen, atau transkrip riwayat channel sekaligus (terinspirasi /pelajari Yukinoshita).
   */
  public async learnFromBulkText(params: {
    userId: string;
    sourceLabel: string;
    text: string;
    scope: 'owner_private' | 'channel_shared';
    conversationId?: string | null;
  }): Promise<{ created: number; reinforced: number; items: string[] }> {
    const response = await this.llmRouter.generate({
      profile: 'fast_classify',
      system: [
        'Kamu adalah modul pembelajaran jangka panjang untuk asisten pribadi Daiwa Scarlet.',
        'Ekstrak 1 sampai 6 fakta, preferensi, aturan kerja, proyek, atau pelajaran paling penting dari teks/riwayat di bawah ini.',
        'Tulis setiap poin secara padat, faktual, dan siap diingat untuk jangka panjang.',
        'Balas HANYA JSON valid: {"memories":[{"category":"preference|lesson|project|fact|social","content":"...","importance":3-5}]}',
      ].join('\n'),
      messages: [
        {
          role: 'user',
          content: `Sumber: ${params.sourceLabel}\n\n${params.text.slice(0, 12_000)}`,
        },
      ],
      maxSteps: 1,
    });

    const rawJson = extractJsonBlock(response.text);
    const bulkSchema = z.object({
      memories: z.array(extractedItemSchema).max(8).default([]),
    });
    const parsed = bulkSchema.safeParse(rawJson);
    if (!parsed.success) return { created: 0, reinforced: 0, items: [] };

    let created = 0;
    let reinforced = 0;
    const items: string[] = [];

    for (const item of parsed.data.memories) {
      const res = await this.memoriesRepo.upsertLearnedMemory({
        ownerUserId: params.userId,
        conversationId: params.scope === 'owner_private' ? null : (params.conversationId ?? null),
        scope: params.scope,
        category: params.scope === 'owner_private' ? item.category : 'social',
        content: item.content,
        importance: item.importance,
      });
      if (res.action === 'created') created += 1;
      else reinforced += 1;
      items.push(`[${item.category}] ${item.content}`);
    }

    return { created, reinforced, items };
  }
}
