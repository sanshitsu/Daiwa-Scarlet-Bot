import type { Logger } from 'pino';
import type { KeyPoolManager } from './key-pool.js';

export type AspectRatioKey = '1:1' | '16:9' | '9:16' | '4:3' | '3:4';

const ASPECT_DIMENSIONS: Record<AspectRatioKey, { width: number; height: number }> = {
  '1:1': { width: 1024, height: 1024 },
  '16:9': { width: 1280, height: 720 },
  '9:16': { width: 720, height: 1280 },
  '4:3': { width: 1152, height: 896 },
  '3:4': { width: 896, height: 1152 },
};

const GEMINI_IMAGE_MODELS = [
  'gemini-3.1-flash-lite-image',
  'gemini-3.1-flash-image',
  'gemini-2.5-flash-image',
  'gemini-nano-banana-3',
];

const PROHIBITED_REGEX =
  /\b(porn(?:ographic)?|porno(?:grafi)?|explicit\s+sex|nude|nudes|telanjang|bugil|hentai|nsfw|csam|gore|darah\s+sadis|mayat|graphic\s+violence)\b/i;

export interface ImageGenResult {
  ok: true;
  buffer: Buffer;
  mimeType: string;
  filename: string;
  provider: 'google' | 'pollinations';
  model: string;
  aspectRatio: AspectRatioKey;
}

export interface ImageGenError {
  ok: false;
  error: string;
}

export function detectAspectRatio(prompt: string, explicit?: string): AspectRatioKey {
  if (explicit && explicit in ASPECT_DIMENSIONS) {
    return explicit as AspectRatioKey;
  }
  const match = prompt.match(/\b(16:9|9:16|4:3|3:4|1:1)\b/);
  if (match?.[1] && match[1] in ASPECT_DIMENSIONS) {
    return match[1] as AspectRatioKey;
  }
  if (/\b(story|reels|tiktok|wallpaper\s+hp|portrait\s+tinggi)\b/i.test(prompt)) return '9:16';
  if (/\b(youtube|thumbnail|banner\s+web|hero\s+banner|wallpaper\s+pc|landscape)\b/i.test(prompt))
    return '16:9';
  if (/\b(poster|feed|carousel|4:5|flyer)\b/i.test(prompt)) return '3:4';
  return '1:1';
}

export function validateImagePrompt(prompt: string): { ok: true; cleaned: string } | ImageGenError {
  const cleaned = prompt.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 3) {
    return { ok: false, error: 'Deskripsi gambar terlalu singkat.' };
  }
  if (cleaned.length > 900) {
    return { ok: false, error: 'Deskripsi gambar terlalu panjang (maksimal 900 karakter).' };
  }
  if (PROHIBITED_REGEX.test(cleaned)) {
    return {
      ok: false,
      error:
        'Maaf, aku tidak bisa membuat gambar yang mengandung konten NSFW/seksual eksplisit atau gore.',
    };
  }
  return { ok: true, cleaned };
}

function extFromMime(mime: string): string {
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  if (mime.includes('webp')) return 'webp';
  return 'png';
}

export class FreeImageGenerator {
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly googlePool: KeyPoolManager,
    private readonly logger: Logger,
    fetchImpl?: typeof fetch,
  ) {
    this.fetchImpl = fetchImpl ?? fetch;
  }

  private async tryGeminiImage(
    prompt: string,
    aspectRatio: AspectRatioKey,
    timeoutMs: number,
  ): Promise<ImageGenResult | null> {
    if (this.googlePool.count() === 0) return null;

    for (const model of GEMINI_IMAGE_MODELS) {
      const picked = this.googlePool.getNextKey(`img:${model}`);
      if (!picked || picked.coolingDown) continue;

      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(picked.key)}`;
        const res = await this.fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: `Generate a high quality image (${aspectRatio} aspect ratio): ${prompt}`,
                  },
                ],
              },
            ],
            generationConfig: {
              responseModalities: ['IMAGE', 'TEXT'],
            },
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });

        if (!res.ok) {
          if (
            res.status === 429 ||
            res.status === 402 ||
            res.status === 403 ||
            res.status === 404
          ) {
            this.googlePool.markCooldown(picked.key, 5 * 60_000, `img:${model}`);
          }
          continue;
        }

        const data = (await res.json()) as {
          candidates?: Array<{
            content?: {
              parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }>;
            };
          }>;
        };

        const parts = data.candidates?.[0]?.content?.parts ?? [];
        const imgPart = parts.find((p) => p.inlineData?.data);
        if (imgPart?.inlineData?.data) {
          const mimeType = imgPart.inlineData.mimeType ?? 'image/png';
          const buffer = Buffer.from(imgPart.inlineData.data, 'base64');
          return {
            ok: true,
            buffer,
            mimeType,
            filename: `daiwa-image.${extFromMime(mimeType)}`,
            provider: 'google',
            model,
            aspectRatio,
          };
        }
      } catch (err) {
        this.logger.debug(
          { err, model },
          'Percobaan Gemini image generation gagal, lanjut fallback',
        );
      }
    }

    return null;
  }

  private async tryPollinations(
    prompt: string,
    aspectRatio: AspectRatioKey,
    timeoutMs: number,
  ): Promise<ImageGenResult | null> {
    const dims = ASPECT_DIMENSIONS[aspectRatio];
    const seed = Math.floor(Math.random() * 1_000_000_000);
    const query = new URLSearchParams({
      model: 'flux',
      width: String(dims.width),
      height: String(dims.height),
      seed: String(seed),
      nologo: 'true',
    });
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt.slice(0, 500))}?${query.toString()}`;

    try {
      const res = await this.fetchImpl(url, {
        headers: { 'User-Agent': 'DaiwaScarletBot/1.0' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return null;

      const mimeType =
        (res.headers.get('content-type') ?? 'image/jpeg').split(';')[0]?.trim() ?? 'image/jpeg';
      if (!mimeType.startsWith('image/')) return null;

      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.byteLength === 0 || buffer.byteLength > 10 * 1024 * 1024) return null;

      return {
        ok: true,
        buffer,
        mimeType,
        filename: `daiwa-image.${extFromMime(mimeType)}`,
        provider: 'pollinations',
        model: 'flux',
        aspectRatio,
      };
    } catch (err) {
      this.logger.debug({ err }, 'Pollinations image generation gagal');
      return null;
    }
  }

  public async generate(params: {
    prompt: string;
    aspectRatio?: string;
    timeoutMs?: number;
  }): Promise<ImageGenResult | ImageGenError> {
    const check = validateImagePrompt(params.prompt);
    if (!check.ok) return check;

    const ratio = detectAspectRatio(check.cleaned, params.aspectRatio);
    const timeoutMs = params.timeoutMs ?? 45_000;

    const fromGemini = await this.tryGeminiImage(check.cleaned, ratio, Math.min(timeoutMs, 30_000));
    if (fromGemini) return fromGemini;

    const fromPollinations = await this.tryPollinations(check.cleaned, ratio, timeoutMs);
    if (fromPollinations) return fromPollinations;

    return {
      ok: false,
      error:
        'Layanan pembuatan gambar gratis (Gemini Image & Pollinations) sedang padat. Coba ulangi 30 detik lagi ya!',
    };
  }
}
