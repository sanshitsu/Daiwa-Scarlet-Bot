import { EmbedBuilder } from 'discord.js';
import type { PersonaConfig } from '../config/schemas.js';

const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;

export function parseHexColor(hex: string): number {
  return Number.parseInt(hex.replace('#', ''), 16);
}

export function createDaiwaEmbed(persona: PersonaConfig, useAccent = false): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(parseHexColor(useAccent ? persona.accent_color : persona.embed_color))
    .setFooter({ text: `${persona.full_name} • Personal Assistant` })
    .setTimestamp();
}

/**
 * Memecah pesan panjang agar muat di batas Discord (2000 karakter) sambil
 * menjaga integritas blok kode Markdown (menutup & membuka ulang ```) dan
 * tidak memotong pasangan surrogate emoji UTF-16.
 */
export function chunkMessage(text: string, maxLength = 1900): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (normalized.length === 0) return [];
  if (normalized.length <= maxLength) return [normalized];

  const effectiveLimit = Math.max(200, maxLength - 40);
  const rawParts: string[] = [];
  let remaining = normalized;

  while (remaining.length > effectiveLimit) {
    let splitIdx = remaining.lastIndexOf('\n\n', effectiveLimit);
    if (splitIdx < effectiveLimit * 0.4) {
      splitIdx = remaining.lastIndexOf('\n', effectiveLimit);
    }
    if (splitIdx < effectiveLimit * 0.4) {
      splitIdx = remaining.lastIndexOf(' ', effectiveLimit);
    }
    if (splitIdx <= 0) {
      splitIdx = effectiveLimit;
      if (isHighSurrogate(remaining.charCodeAt(splitIdx - 1))) {
        splitIdx -= 1;
      }
    }

    const part = remaining.slice(0, splitIdx).trimEnd();
    if (part.length > 0) rawParts.push(part);
    remaining = remaining.slice(splitIdx).trimStart();
  }

  if (remaining.length > 0) {
    rawParts.push(remaining);
  }

  const preserved: string[] = [];
  let openLang: string | null = null;

  for (const rawPart of rawParts) {
    let part: string = openLang !== null ? `\`\`\`${openLang}\n${rawPart}` : rawPart;
    const fences: RegExpExecArray[] = [...part.matchAll(/```([a-zA-Z0-9_+.-]*)/g)];
    if (fences.length % 2 !== 0) {
      openLang = fences[fences.length - 1]?.[1] ?? '';
      part = `${part}\n\`\`\``;
    } else {
      openLang = null;
    }
    preserved.push(part);
  }

  return preserved;
}

/**
 * Menghapus backtick yang kadang membungkus mention Discord oleh LLM
 * (mis. `<@123456>` -> <@123456>) agar mention benar-benar aktif di Discord.
 */
export function unwrapDiscordMentions(text: string): string {
  return text.replace(/`(<(?:@!?|@&|#)\d+>)`/g, '$1');
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}h`);
  if (hours > 0) parts.push(`${hours}j`);
  if (minutes > 0) parts.push(`${minutes}m`);
  parts.push(`${seconds}d`);
  return parts.join(' ');
}
