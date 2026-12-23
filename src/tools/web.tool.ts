import { z } from 'zod';
import type { DaiwaToolDefinition } from './types.js';

function isBlockedPrivateHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  // Blokir range IP privat RFC1918 & link-local (169.254.x.x metadata cloud)
  if (
    /^10\./.test(lower) ||
    /^192\.168\./.test(lower) ||
    /^169\.254\./.test(lower) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(lower)
  ) {
    return true;
  }
  return false;
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const utilityTools: DaiwaToolDefinition[] = [
  {
    name: 'datetime_info',
    description: 'Dapatkan waktu & tanggal akurat saat ini dalam zona waktu tertentu.',
    requiredRole: 'GUEST',
    requiresOwnerPrivate: false,
    inputSchema: z.object({
      timezone: z.string().default('Asia/Jakarta'),
    }),
    async execute(raw) {
      const input = raw as { timezone: string };
      const now = new Date();
      try {
        const formatted = new Intl.DateTimeFormat('id-ID', {
          timeZone: input.timezone,
          dateStyle: 'full',
          timeStyle: 'long',
        }).format(now);
        return { ok: true, timezone: input.timezone, formatted, iso: now.toISOString() };
      } catch {
        return { ok: false, error: `Timezone tidak dikenali: ${input.timezone}` };
      }
    },
  },
  {
    name: 'web_fetch_summary',
    description:
      'Ambil teks bersih dari halaman web publik (HTTP/HTTPS) untuk dirangkum atau dianalisis.',
    requiredRole: 'TRUSTED',
    requiresOwnerPrivate: false,
    inputSchema: z.object({
      url: z.string().url(),
    }),
    async execute(raw) {
      const input = raw as { url: string };
      const parsed = new URL(input.url);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { ok: false, error: 'Hanya protokol HTTP/HTTPS yang didukung.' };
      }
      if (isBlockedPrivateHost(parsed.hostname)) {
        return {
          ok: false,
          error: 'Akses ke alamat lokal/jaringan privat diblokir demi keamanan.',
        };
      }

      const response = await fetch(parsed.toString(), {
        headers: { 'User-Agent': 'DaiwaScarletAssistant/1.0' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        return { ok: false, error: `HTTP ${response.status} saat mengambil URL.` };
      }

      const contentType = response.headers.get('content-type') ?? '';
      const rawBody = await response.text();
      const text = contentType.includes('html') ? stripHtmlToText(rawBody) : rawBody;
      return {
        ok: true,
        url: parsed.toString(),
        excerpt: text.slice(0, 8000),
      };
    },
  },
];
