import type { Attachment } from 'discord.js';
import type { Logger } from 'pino';

export interface ProcessedAttachment {
  kind: 'image' | 'audio_transcript' | 'text_file';
  filename: string;
  mimeType: string;
  imageBytes?: Uint8Array;
  textContent?: string;
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB safety cap
const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.yaml',
  '.yml',
  '.md',
  '.txt',
  '.py',
  '.go',
  '.rs',
  '.sql',
  '.css',
  '.html',
  '.toml',
  '.sh',
  '.ps1',
  '.diff',
  '.patch',
  '.log',
]);

function hasTextExtension(filename: string): boolean {
  const lower = filename.toLowerCase();
  for (const ext of TEXT_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

export async function transcribeAudioWithGroq(params: {
  audioBytes: Uint8Array;
  filename: string;
  mimeType: string;
  apiKey: string;
  model: string;
}): Promise<string> {
  const form = new FormData();
  const blob = new Blob([Buffer.from(params.audioBytes)], {
    type: params.mimeType || 'audio/ogg',
  });
  form.append('file', blob, params.filename || 'voice.ogg');
  form.append('model', params.model);
  form.append('response_format', 'json');

  const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
    },
    body: form,
    signal: AbortSignal.timeout(30_000),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Groq Whisper HTTP ${response.status}: ${body.slice(0, 200)}`);
  }

  const data = (await response.json()) as { text?: string };
  return (data.text ?? '').trim();
}

export async function processDiscordAttachments(params: {
  attachments: Attachment[];
  groqApiKey?: string;
  whisperModel: string;
  whisperEnabled: boolean;
  logger: Logger;
}): Promise<ProcessedAttachment[]> {
  const results: ProcessedAttachment[] = [];

  for (const att of params.attachments.slice(0, 3)) {
    if (att.size > MAX_ATTACHMENT_BYTES) {
      params.logger.warn({ filename: att.name, size: att.size }, 'Attachment melewati batas 10 MB');
      continue;
    }

    const mime = (att.contentType ?? '').toLowerCase();
    const isImage = mime.startsWith('image/');
    const isAudio = mime.startsWith('audio/') || att.name.toLowerCase().endsWith('.ogg');
    const isText = mime.startsWith('text/') || hasTextExtension(att.name);

    if (!isImage && !isAudio && !isText) continue;

    try {
      const res = await fetch(att.url, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) continue;
      const bytes = new Uint8Array(await res.arrayBuffer());

      if (isImage) {
        results.push({
          kind: 'image',
          filename: att.name,
          mimeType: mime || 'image/png',
          imageBytes: bytes,
        });
      } else if (isAudio && params.whisperEnabled && params.groqApiKey) {
        const transcript = await transcribeAudioWithGroq({
          audioBytes: bytes,
          filename: att.name,
          mimeType: mime || 'audio/ogg',
          apiKey: params.groqApiKey,
          model: params.whisperModel,
        });
        if (transcript.length > 0) {
          results.push({
            kind: 'audio_transcript',
            filename: att.name,
            mimeType: mime || 'audio/ogg',
            textContent: transcript,
          });
        }
      } else if (isText) {
        const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes).slice(0, 20_000);
        results.push({
          kind: 'text_file',
          filename: att.name,
          mimeType: mime || 'text/plain',
          textContent: text,
        });
      }
    } catch (err) {
      params.logger.warn({ err, filename: att.name }, 'Gagal memproses attachment Discord');
    }
  }

  return results;
}
