import type { ModelMessage } from 'ai';
import { AttachmentBuilder, ChannelType, type Message } from 'discord.js';
import { processDiscordAttachments } from '../ai/media.js';
import type { TaskProfileName } from '../ai/router.js';
import type { AppContainer } from '../core/container.js';
import type { ConversationType } from '../db/repositories/conversations.repo.js';
import { evaluatePrivacyPolicy } from '../memory/firewall.js';
import { compileDaiwaSystemPrompt, type InteractionMode } from '../persona/compiler.js';
import { evaluateDaiwaMood } from '../persona/mood.js';
import { buildPatchApprovalMessage } from '../persona/templates.js';
import { buildScopedToolSet } from '../tools/registry.js';
import { deliverDiscordFile } from './delivery.js';
import { chunkMessage, unwrapDiscordMentions } from './formatter.js';
import { resolveUserRole, type SlidingWindowRateLimiter } from './guard.js';

const CODING_HINT_REGEX =
  /\b(kode|code|coding|bug|debug|refactor|arsitektur|architecture|api|endpoint|schema|sql|typescript|python|fungsi|function|komponen|fitur|patch|database|error|stacktrace)\b/i;

const CREATIVE_HINT_REGEX =
  /\b(desain|design|grafis|graphic|poster|banner|carousel|layout|palet|palette|warna|tipografi|typography|font|logo|branding|brand|figma|photoshop|illustrator|canva|moodboard|visual|critique|thumbnail|feed|story|reels|brief|komposisi|kontras|wcag|cmyk|bleed|buatkan\s+gambar|buat\s+gambar|generate\s+gambar|ilustrasi)\b/i;

const MESSAGE_DEDUP_TTL_MS = 5 * 60_000;
const processedMessageIds = new Map<string, number>();
const userQueues = new Map<string, Promise<void>>();

function claimMessageId(messageId: string, now = Date.now()): boolean {
  if (processedMessageIds.size > 1500) {
    for (const [id, ts] of processedMessageIds.entries()) {
      if (now - ts > MESSAGE_DEDUP_TTL_MS) processedMessageIds.delete(id);
    }
  }
  const seen = processedMessageIds.get(messageId);
  if (seen && now - seen <= MESSAGE_DEDUP_TTL_MS) return false;
  processedMessageIds.set(messageId, now);
  return true;
}

function runWithUserLock(userId: string, task: () => Promise<void>): Promise<void> {
  const prev = userQueues.get(userId) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(task);
  const tracked = next.finally(() => {
    if (userQueues.get(userId) === tracked) {
      userQueues.delete(userId);
    }
  });
  userQueues.set(userId, tracked);
  return tracked;
}

function startTypingIndicator(channel: Message['channel']): () => void {
  if (!('sendTyping' in channel)) return () => undefined;
  let stopped = false;
  const ping = () => {
    if (!stopped) void channel.sendTyping().catch(() => undefined);
  };
  ping();
  const timer = setInterval(ping, 8000);
  timer.unref?.();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

export function stripBotMentions(
  content: string,
  botUserId: string | undefined,
  botRoleIds: string[],
): string {
  let cleaned = content;
  if (botUserId) {
    cleaned = cleaned.replace(new RegExp(`<@!?${botUserId}>`, 'g'), '');
  }
  for (const roleId of botRoleIds) {
    cleaned = cleaned.replace(new RegExp(`<@&${roleId}>`, 'g'), '');
  }
  return cleaned.trim();
}

export function isBotNameCalled(content: string, botName: string): boolean {
  const escaped = botName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b(${escaped}|scarlet)\\b`, 'i').test(content);
}

function resolveConversationType(message: Message): ConversationType {
  if (message.channel.type === ChannelType.DM) return 'OWNER_DM';
  if (message.channel.isThread()) return 'THREAD';
  return 'GUILD_CHANNEL';
}

async function fetchLiveChannelContext(message: Message): Promise<string | null> {
  if (message.channel.type === ChannelType.DM) return null;
  if (!('messages' in message.channel)) return null;

  try {
    const fetched = await message.channel.messages.fetch({
      limit: 6,
      before: message.id,
    });
    const ordered = [...fetched.values()].reverse();
    const lines = ordered
      .filter((m) => m.content.trim().length > 0)
      .map((m) => {
        const authorLabel =
          m.author.id === message.client.user?.id
            ? 'Daiwa (kamu)'
            : (m.member?.displayName ?? m.author.displayName ?? m.author.username);
        return `[${authorLabel}]: ${m.content.replace(/\s+/g, ' ').slice(0, 160)}`;
      });

    return lines.length > 0 ? lines.join('\n') : null;
  } catch {
    return null;
  }
}

export async function handleIncomingMessage(
  message: Message,
  container: AppContainer,
  rateLimiter: SlidingWindowRateLimiter,
): Promise<void> {
  if (message.partial) {
    try {
      await message.fetch();
    } catch {
      return;
    }
  }

  if (message.author.bot || message.system) return;
  if (!claimMessageId(message.id)) return;

  await runWithUserLock(message.author.id, () =>
    processIncomingMessage(message, container, rateLimiter),
  );
}

async function processIncomingMessage(
  message: Message,
  container: AppContainer,
  rateLimiter: SlidingWindowRateLimiter,
): Promise<void> {
  const cfg = container.configManager.get();
  if (cfg.permissions.channels.blocked_channel_ids.includes(message.channelId)) {
    return;
  }

  const isDM = message.channel.type === ChannelType.DM;
  const botUser = message.client.user;
  const botId = botUser?.id;
  const botGuildMember = message.guild?.members.me ?? null;
  const botRoleIds = botGuildMember ? [...botGuildMember.roles.cache.keys()] : [];

  const isUserMentioned = botId ? message.mentions.users.has(botId) : false;
  const isRoleMentioned =
    botRoleIds.length > 0 && message.mentions.roles.some((r) => botRoleIds.includes(r.id));
  const isMentioned =
    isUserMentioned || isRoleMentioned || (botUser ? message.mentions.has(botUser) : false);
  const isAutoReplyChannel = cfg.permissions.channels.auto_reply_channel_ids.includes(
    message.channelId,
  );
  const isNameCalled = !isDM && isBotNameCalled(message.content, cfg.persona.name);

  let isReplyToBot = false;
  let repliedContextLine: string | null = null;
  let referencedMessage: Message | null = null;
  if (message.reference?.messageId) {
    try {
      const refMsg = await message.fetchReference();
      referencedMessage = refMsg;
      isReplyToBot = Boolean(botId && refMsg.author.id === botId);
      if (!isReplyToBot && refMsg.content.trim().length > 0) {
        const refAuthor =
          refMsg.member?.displayName ?? refMsg.author.displayName ?? refMsg.author.username;
        repliedContextLine = `[Membalas pesan dari ${refAuthor}]: "${refMsg.content.slice(0, 400)}"`;
      }
    } catch {
      isReplyToBot = false;
    }
  }

  const memberRoleIds = message.member ? [...message.member.roles.cache.keys()] : [];
  const userRole = resolveUserRole(message.author.id, memberRoleIds, cfg.permissions);
  const speakerName =
    message.member?.displayName ?? message.author.displayName ?? message.author.username;

  // Upsert profil speaker agar multi-user tracking selalu akurat
  await container.usersRepo.upsert({
    id: message.author.id,
    displayName: speakerName,
    role: userRole,
    timezone: cfg.rhythm.timezone,
  });

  // Cek apakah lawan bicara me-mention Owner saat Owner sedang Deep Work (Secretary Relay otomatis!)
  const ownerId = cfg.permissions.owner_id;
  if (
    !isDM &&
    ownerId &&
    message.author.id !== ownerId &&
    message.mentions.users.has(ownerId) &&
    !isMentioned &&
    !isReplyToBot &&
    !isNameCalled &&
    container.rhythmState.isSecretaryRelayActive(cfg.rhythm)
  ) {
    const active = container.rhythmState.getActiveFocus();
    const remainMin = active ? Math.max(1, Math.ceil((active.endsAt - Date.now()) / 60_000)) : 15;
    await container.relayRepo.createMessage({
      fromUserId: message.author.id,
      sourceChannelId: message.channelId,
      summary: message.content.slice(0, 220) || '(pesan dengan lampiran)',
      rawMessage: message.content || '(lampiran)',
    });
    await message.reply(
      `Hei ${speakerName}! **${cfg.persona.owner_nickname}** lagi sesi Deep Work (sekitar **${remainMin} menit** lagi). Pesanmu sudah kucatat rapi ke inbox-nya, nanti langsung kusampaikan begitu selesai ya! 🏁`,
    );
    return;
  }

  // Merespons jika DM, mention user/role @Daiwa, reply ke Daiwa, dipanggil namanya ("Daiwa"), atau channel auto-reply
  if (!isDM && !isMentioned && !isReplyToBot && !isNameCalled && !isAutoReplyChannel) {
    return;
  }

  container.logger.info(
    {
      channelId: message.channelId,
      userId: message.author.id,
      role: userRole,
      trigger: { isDM, isMentioned, isReplyToBot, isNameCalled, isAutoReplyChannel },
    },
    'Daiwa menerima pesan untuk direspons',
  );

  // Rate limit per user role
  const limitRule =
    userRole === 'OWNER'
      ? cfg.permissions.rate_limits.owner
      : userRole === 'TRUSTED'
        ? cfg.permissions.rate_limits.trusted
        : cfg.permissions.rate_limits.guest;

  const rateCheck = rateLimiter.check(
    `chat:${message.author.id}`,
    limitRule.max_requests,
    limitRule.window_seconds,
  );
  if (!rateCheck.allowed) {
    await message.reply(
      `Sebentar ya! Kamu terlalu cepat mengirim pesan — coba lagi dalam **${rateCheck.retryAfterSeconds} detik**.`,
    );
    return;
  }

  const cleanText = stripBotMentions(message.content, botId, botRoleIds);

  // Kumpulkan lampiran dari pesan utama + pesan yang di-reply (tanpa duplikat)
  const combinedAttachments = [...message.attachments.values()];
  if (referencedMessage) {
    for (const att of referencedMessage.attachments.values()) {
      if (!combinedAttachments.some((a) => a.id === att.id)) {
        combinedAttachments.push(att);
      }
    }
  }

  const stopTyping = startTypingIndicator(message.channel);
  try {
    // Proses attachment (gambar Vision, voice note Groq Whisper, atau file kode/teks)
    const attachments = await processDiscordAttachments({
      attachments: combinedAttachments,
      groqApiKey: container.env.GROQ_API_KEY,
      whisperModel: cfg.models.profiles.audio_stt.model,
      whisperEnabled: cfg.models.profiles.audio_stt.enabled,
      logger: container.logger,
    });

    // Ambil konteks obrolan channel terbaru secara live agar Daiwa nyambung dengan percakapan sekitar
    const liveChannelContext = await fetchLiveChannelContext(message);

    // Evaluasi Hard Privacy Firewall
    const policy = evaluatePrivacyPolicy({
      userId: message.author.id,
      userRole,
      isDM,
      channelId: message.channelId,
      permissions: cfg.permissions,
    });

    const conversationType = resolveConversationType(message);

    // Susun teks gabungan termasuk pesan yang dibalas, transkripsi voice note & isi file teks
    const extraParts: string[] = [];
    if (repliedContextLine) {
      extraParts.push(repliedContextLine);
    }
    const imageAttachments = attachments.filter((a) => a.kind === 'image' && a.imageBytes);
    for (const att of attachments) {
      if (att.kind === 'audio_transcript' && att.textContent) {
        extraParts.push(`[Transkripsi Voice Note "${att.filename}"]: ${att.textContent}`);
      } else if (att.kind === 'text_file' && att.textContent) {
        extraParts.push(`[Lampiran File "${att.filename}"]:\n\`\`\`\n${att.textContent}\n\`\`\``);
      }
    }

    let combinedText = [cleanText, ...extraParts].filter(Boolean).join('\n\n');
    if (combinedText.length === 0 && imageAttachments.length === 0) {
      // Jika user hanya men-tag @Daiwa tanpa teks (atau Message Content Intent belum menyala)
      combinedText = liveChannelContext
        ? `${speakerName} baru saja memanggil/men-tag kamu di tengah obrolan channel. Tanggapi konteks pembicaraan terakhir di channel atau tanyakan ada yang bisa kamu bantu dengan gaya khas Daiwa Scarlet!`
        : `${speakerName} baru saja memanggil/men-tag kamu tanpa teks tambahan. Sapa balik dengan sigap, percaya diri, dan khas Daiwa Scarlet menanyakan ada perlu apa!`;
    }

    const wrappedUserText = policy.isOwnerPrivateContext
      ? combinedText
      : `<speaker name="${speakerName}" role="${userRole}">${combinedText}</speaker>`;

    const assembled = await container.memoryManager.assembleContext({
      conversationId: message.channelId,
      conversationType,
      policy,
      userQuery: combinedText,
    });

    const startOfDay = Date.now() - 16 * 3_600_000;
    const completedToday = policy.canAccessOwnerOperationalState
      ? await container.tasksRepo.countCompletedSince(startOfDay)
      : 0;

    const mood = evaluateDaiwaMood({
      isOwnerPrivate: policy.isOwnerPrivateContext,
      isFocusRunning: container.rhythmState.getActiveFocus() !== null,
      completedTasksToday: completedToday,
      rhythm: cfg.rhythm,
    });

    const matchedSkills = container.skillRegistry.matchAutoSkills(combinedText);
    const activeSkillInstructions = matchedSkills.map((s) => {
      const refEx = s.references.includes('examples.md')
        ? container.skillRegistry.readReference(s.name, 'examples.md')
        : null;
      return [
        `## SKILL: ${s.name}\n${s.body.slice(0, 5_500)}`,
        refEx ? `### CONTOH (${s.name}/references/examples.md)\n${refEx.slice(0, 2_000)}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
    });

    const isCodingPrompt = policy.isOwnerPrivateContext && CODING_HINT_REGEX.test(combinedText);
    const isCreativePrompt =
      matchedSkills.length > 0 ||
      CREATIVE_HINT_REGEX.test(combinedText) ||
      (imageAttachments.length > 0 && policy.isOwnerPrivateContext);

    const interactionMode: InteractionMode = !policy.isOwnerPrivateContext
      ? isCreativePrompt
        ? 'creative_director'
        : 'social_multi_user'
      : isCodingPrompt
        ? 'coding_architect'
        : isCreativePrompt
          ? 'creative_director'
          : 'owner_assistant';

    const profile: TaskProfileName =
      imageAttachments.length > 0
        ? 'vision_media'
        : interactionMode === 'coding_architect'
          ? 'coding_architect'
          : interactionMode === 'creative_director'
            ? 'creative_studio'
            : 'chat_agent';

    const systemPrompt = compileDaiwaSystemPrompt({
      persona: cfg.persona,
      mood,
      mode: interactionMode,
      speakerName,
      speakerRole: userRole,
      rollingSummary: assembled.rollingSummary,
      liveChannelContext,
      coreLearnedMemories: assembled.coreLearnedMemories,
      relevantMemories: assembled.relevantMemories,
      ownerOperationalSnapshot: assembled.ownerOperationalSnapshot,
      currentTimeIso: new Date().toISOString(),
      timezone: cfg.rhythm.timezone,
      workHours: cfg.rhythm.work_hours,
      availableSkills: container.skillRegistry
        .list()
        .map((s) => ({ name: s.name, description: s.description })),
      activeSkillInstructions,
    });

    const proposedPatchIds: string[] = [];
    const tools = buildScopedToolSet({
      userId: message.author.id,
      userDisplayName: speakerName,
      userRole,
      channelId: message.channelId,
      conversationId: message.channelId,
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
      onPatchProposed: (patchId) => {
        proposedPatchIds.push(patchId);
      },
      deliverFileToDiscord: (params) =>
        deliverDiscordFile({
          client: message.client,
          configManager: container.configManager,
          currentChannelId: message.channelId,
          ...params,
        }),
    });

    const currentUserMessage: ModelMessage =
      imageAttachments.length > 0
        ? {
            role: 'user',
            content: [
              { type: 'text', text: wrappedUserText || 'Tolong analisis gambar ini.' },
              ...imageAttachments.map((img) => ({
                type: 'image' as const,
                image: img.imageBytes as Uint8Array,
                mediaType: img.mimeType,
              })),
            ],
          }
        : { role: 'user', content: wrappedUserText };

    const llmResult = await container.llmRouter.generate({
      profile,
      system: systemPrompt,
      messages: [...assembled.historyMessages, currentUserMessage],
      tools: Object.keys(tools).length > 0 ? tools : undefined,
      maxSteps: interactionMode === 'coding_architect' ? 4 : 3,
    });

    const replyText = unwrapDiscordMentions(
      llmResult.text ||
        `Maaf ${policy.isOwnerPrivateContext ? cfg.persona.owner_nickname : speakerName}, aku tidak mendapat output teks dari model AI. Coba ulangi sekali lagi ya!`,
    );

    // Simpan ke working memory
    await container.conversationsRepo.appendMessage({
      conversationId: message.channelId,
      userId: message.author.id,
      role: 'user',
      content: wrappedUserText,
    });
    await container.conversationsRepo.appendMessage({
      conversationId: message.channelId,
      userId: null,
      role: 'assistant',
      content: replyText,
    });

    // Jika respons coding sangat panjang (>3500 karakter), kirim juga sebagai file attachment agar rapi
    if (interactionMode === 'coding_architect' && replyText.length > 3500) {
      const file = new AttachmentBuilder(Buffer.from(replyText, 'utf8'), {
        name: 'daiwa-code-response.md',
      });
      await message.reply({
        content: `Respons teknis cukup panjang (${replyText.length} karakter), jadi kulampirkan sebagai file lengkap di bawah ini ya, **${cfg.persona.owner_nickname}**!`,
        files: [file],
      });
    } else {
      const chunks = chunkMessage(replyText, 1950);
      for (const [i, chunk] of chunks.entries()) {
        if (i === 0) {
          try {
            await message.reply(chunk);
          } catch {
            if ('send' in message.channel) {
              await message.channel.send(chunk);
            }
          }
        } else if ('send' in message.channel) {
          await message.channel.send(chunk);
        }
      }
    }

    // Jika ada usulan patch kode, kirim kartu persetujuan interaktif ke Owner
    for (const patchId of proposedPatchIds) {
      const patch = container.patchStore.get(patchId);
      if (patch && 'send' in message.channel) {
        const approval = buildPatchApprovalMessage({
          persona: cfg.persona,
          patchId: patch.id,
          relativePath: patch.relativePath,
          reason: patch.reason,
          preview: patch.preview,
        });
        await message.channel.send({
          embeds: [approval.embed],
          components: approval.components,
        });
      }
    }

    // Background rolling summary compression + continuous memory learning (zero latency impact)
    void container.memoryManager.maybeCompressConversation(message.channelId);
    if (cleanText.length > 0) {
      void container.memoryLearner.learnFromTurn({
        userId: message.author.id,
        speakerName,
        conversationId: message.channelId,
        userMessage: combinedText,
        assistantReply: replyText,
        policy,
      });
    }
  } catch (err) {
    container.logger.error({ err, channelId: message.channelId }, 'Gagal memproses pesan chat AI');
    try {
      await message.reply(
        'Ugh, semua provider AI gratis sedang padat atau belum merespons! Cek `/status` atau coba beberapa saat lagi ya.',
      );
    } catch (replyErr) {
      container.logger.error({ replyErr }, 'Gagal mengirim balasan error ke Discord');
    }
  } finally {
    stopTyping();
  }
}
