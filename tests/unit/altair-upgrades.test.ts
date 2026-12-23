import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  detectAspectRatio,
  FreeImageGenerator,
  validateImagePrompt,
} from '../../src/ai/image-gen.js';
import { KeyPoolManager, maskApiKey } from '../../src/ai/key-pool.js';
import { createLogger } from '../../src/core/logger.js';
import { acquireSingleInstance, releaseSingleInstance } from '../../src/core/single-instance.js';
import { chunkMessage } from '../../src/discord/formatter.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('Altair-Inspired Resilience & Creative Upgrades', () => {
  it('enforces single-instance PID lock and auto-cleans stale PIDs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'daiwa-pid-'));
    tempDirs.push(dir);
    const pidFile = join(dir, 'daiwa.pid');

    // PID basi (tidak hidup) -> harus dibersihkan otomatis
    writeFileSync(pidFile, '99999999', 'utf8');
    expect(acquireSingleInstance({ pidFile, pid: process.pid }).ok).toBe(true);

    // Proses berbeda mencoba lock saat process.pid masih hidup -> ditolak
    const second = acquireSingleInstance({ pidFile, pid: process.pid + 1 });
    expect(second.ok).toBe(false);

    releaseSingleInstance({ pidFile, pid: process.pid });
    expect(acquireSingleInstance({ pidFile, pid: process.pid }).ok).toBe(true);
    releaseSingleInstance({ pidFile, pid: process.pid });
  });

  it('tracks per-model key cooldowns independently from global cooldowns', () => {
    const pool = new KeyPoolManager(['key-alpha-1234', 'key-beta-5678']);
    expect(maskApiKey('key-alpha-1234')).toBe('••••1234');

    // Istirahatkan key-alpha khusus model A -> masih siap untuk model B!
    pool.markCooldown('key-alpha-1234', 60_000, 'gemini-3.5-flash-lite');
    expect(pool.isReady('key-alpha-1234', 'gemini-3.5-flash-lite')).toBe(false);
    expect(pool.isReady('key-alpha-1234', 'gemini-3.1-flash-lite')).toBe(true);

    // Istirahatkan key-beta secara global -> tidak siap di model mana pun
    pool.markCooldown('key-beta-5678', 60_000);
    expect(pool.isReady('key-beta-5678', 'gemini-3.1-flash-lite')).toBe(false);
  });

  it('preserves fenced markdown code blocks cleanly when splitting long messages', () => {
    const codeLines = Array.from(
      { length: 45 },
      (_, i) => `  console.log("baris ke-${i + 1}");`,
    ).join('\n');
    const longMarkdown = `Penjelasan:\n\`\`\`ts\nfunction test() {\n${codeLines}\n}\n\`\`\``;
    const chunks = chunkMessage(longMarkdown, 500);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      const fenceCount = (chunk.match(/```/g) ?? []).length;
      expect(fenceCount % 2).toBe(0);
    }
  });

  it('validates image prompts, detects aspect ratios, and falls back from Gemini Image to Pollinations Flux', async () => {
    expect(detectAspectRatio('buatkan wallpaper PC cyberpunk')).toBe('16:9');
    expect(detectAspectRatio('desain story instagram promo kopi')).toBe('9:16');
    expect(validateImagePrompt('gambar nsfw explicit').ok).toBe(false);

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response('quota exceeded', { status: 429 });
      }
      if (url.includes('pollinations.ai')) {
        return new Response(Buffer.from('FAKEJPGDATA'), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      }
      return new Response('not found', { status: 404 });
    };

    const gen = new FreeImageGenerator(
      new KeyPoolManager(['key-1']),
      createLogger({ level: 'silent', isDev: false }),
      mockFetch,
    );

    const result = await gen.generate({ prompt: 'minimalist coffee poster 3:4' });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.provider).toBe('pollinations');
      expect(result.aspectRatio).toBe('3:4');
      expect(result.filename).toBe('daiwa-image.jpg');
    }
  });
});
