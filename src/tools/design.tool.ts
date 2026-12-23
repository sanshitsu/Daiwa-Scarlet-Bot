import { z } from 'zod';
import type { DaiwaToolDefinition } from './types.js';

export interface CanvasSpec {
  key: string;
  label: string;
  dimensions: string;
  aspectRatio: string;
  colorMode: string;
  safeZone: string;
  exportFormat: string;
}

export const GRAPHIC_DESIGN_SPECS: CanvasSpec[] = [
  {
    key: 'ig_feed',
    label: 'Instagram Feed / Carousel (Portrait Optimal)',
    dimensions: '1080 × 1350 px',
    aspectRatio: '4:5',
    colorMode: 'sRGB (72–150 PPI)',
    safeZone: 'Margin minimal 60–80 px di semua sisi agar tidak terpotong di preview grid 3:4',
    exportFormat: 'PNG (teks tajam/ilustrasi) atau JPG 85–90% (foto)',
  },
  {
    key: 'ig_story',
    label: 'Instagram Story / Reels / TikTok',
    dimensions: '1080 × 1920 px',
    aspectRatio: '9:16',
    colorMode: 'sRGB',
    safeZone:
      'Hindari teks/logo di 250 px atas (header profil) & 340 px bawah (caption/CTA), 80 px kanan (ikon)',
    exportFormat: 'PNG / JPG / MP4 (H.264)',
  },
  {
    key: 'meta_ads',
    label: 'Meta Ads (Feed Square & Portrait)',
    dimensions: '1080 × 1080 px (1:1) & 1080 × 1350 px (4:5)',
    aspectRatio: '1:1 / 4:5',
    colorMode: 'sRGB',
    safeZone:
      'Teks ≤ 20% area visual agar delivery optimal; headline kontras tinggi mudah terbaca di layar HP',
    exportFormat: 'PNG / JPG ≤ 30 MB',
  },
  {
    key: 'youtube_thumb',
    label: 'YouTube Thumbnail',
    dimensions: '1280 × 720 px (atau 1920 × 1080 px)',
    aspectRatio: '16:9',
    colorMode: 'sRGB',
    safeZone:
      'Hindari teks penting di pojok kanan bawah (tertutup badge durasi video); maksimal 3–5 kata besar',
    exportFormat: 'JPG / PNG < 2 MB',
  },
  {
    key: 'print_a4',
    label: 'Cetak Poster / Flyer A4',
    dimensions: '210 × 297 mm (2480 × 3508 px @ 300 DPI)',
    aspectRatio: '1:√2 (ISO A)',
    colorMode: 'CMYK (FOGRA39 / Coated)',
    safeZone: 'Bleed 3 mm di luar trim; margin teks aman ≥ 10 mm dari garis potong',
    exportFormat: 'PDF/X-1a atau PDF Print High Quality (font di-outline/embed)',
  },
  {
    key: 'print_banner',
    label: 'X-Banner / Roll-Up Banner (60×160 / 80×200 cm)',
    dimensions: '60 × 160 cm atau 80 × 200 cm (@ 100–150 DPI skala 1:1)',
    aspectRatio: '3:8 / 2:5',
    colorMode: 'CMYK',
    safeZone:
      'Area 15 cm paling bawah sering tertutup mekanisme roll-up; letakkan pesan utama di 1/3 atas (eye level)',
    exportFormat: 'TIFF LZW atau PDF CMYK Print Ready',
  },
  {
    key: 'web_hero',
    label: 'Website Hero Banner',
    dimensions: '1920 × 1080 px (Desktop) & 750 × 1000 px (Mobile)',
    aspectRatio: '16:9 / 3:4',
    colorMode: 'sRGB',
    safeZone:
      'Sisakan ruang negatif untuk overlay teks & tombol CTA; jaga ukuran file < 300 KB (WebP)',
    exportFormat: 'WebP / AVIF / SVG (untuk vektor/ikon)',
  },
];

function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return null;
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const toLinear = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function calculateWcagContrast(
  foregroundHex: string,
  backgroundHex: string,
):
  | {
      ok: true;
      ratio: number;
      aaNormal: boolean;
      aaLarge: boolean;
      aaaNormal: boolean;
      aaaLarge: boolean;
      verdict: string;
    }
  | { ok: false; error: string } {
  const fg = hexToRgb(foregroundHex);
  const bg = hexToRgb(backgroundHex);
  if (!fg || !bg) {
    return { ok: false, error: 'Format warna harus hex 6 digit, misalnya #FFFFFF dan #DC2626.' };
  }

  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  const ratio = Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;

  const aaNormal = ratio >= 4.5;
  const aaLarge = ratio >= 3.0;
  const aaaNormal = ratio >= 7.0;
  const aaaLarge = ratio >= 4.5;

  const verdict = aaaNormal
    ? 'Sangat Tajam (Lulus WCAG AAA untuk teks kecil & besar)'
    : aaNormal
      ? 'Aman & Terbaca Jelas (Lulus WCAG AA teks normal & AAA teks besar)'
      : aaLarge
        ? 'Hanya aman untuk Headline/Teks Besar ≥18pt atau Bold ≥14pt (Lulus WCAG AA Large)'
        : 'Kontras terlalu rendah — teks sulit dibaca, gelapkan atau terangkan salah satu warna!';

  return { ok: true, ratio, aaNormal, aaLarge, aaaNormal, aaaLarge, verdict };
}

export const designTools: DaiwaToolDefinition[] = [
  {
    name: 'design_canvas_specs',
    description:
      'Ambil spesifikasi ukuran kanvas, safe zone, color mode (sRGB/CMYK), dan format ekspor standar industri desain grafis.',
    requiredRole: 'GUEST',
    requiresOwnerPrivate: false,
    inputSchema: z.object({
      format: z
        .enum([
          'all',
          'ig_feed',
          'ig_story',
          'meta_ads',
          'youtube_thumb',
          'print_a4',
          'print_banner',
          'web_hero',
        ])
        .default('all'),
    }),
    async execute(raw) {
      const input = raw as { format: string };
      if (input.format === 'all') {
        return { ok: true, specs: GRAPHIC_DESIGN_SPECS };
      }
      const match = GRAPHIC_DESIGN_SPECS.find((s) => s.key === input.format);
      return match ? { ok: true, spec: match } : { ok: false, error: 'Format tidak ditemukan.' };
    },
  },
  {
    name: 'check_color_contrast',
    description:
      'Hitung rasio kontras WCAG 2.1 secara eksak antara warna teks (foreground) dan latar belakang (background) dari kode Hex (#RRGGBB).',
    requiredRole: 'GUEST',
    requiresOwnerPrivate: false,
    inputSchema: z.object({
      foregroundHex: z.string().describe('Kode hex warna teks, misal #FFFFFF'),
      backgroundHex: z.string().describe('Kode hex warna background, misal #DC2626'),
    }),
    async execute(raw) {
      const input = raw as { foregroundHex: string; backgroundHex: string };
      return calculateWcagContrast(input.foregroundHex, input.backgroundHex);
    },
  },
  {
    name: 'buat_gambar',
    description:
      'Generate gambar/ilustrasi/aset visual baru gratis (Gemini Image + fallback Pollinations Flux) dan langsung kirim hasilnya ke channel/DM Discord.',
    requiredRole: 'TRUSTED',
    requiresOwnerPrivate: false,
    inputSchema: z.object({
      prompt: z
        .string()
        .min(3)
        .max(850)
        .describe('Prompt visual bahasa Inggris yang rinci dan akurat sesuai permintaan user'),
      aspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4']).default('1:1'),
      caption: z.string().max(300).optional(),
    }),
    async execute(raw, ctx) {
      const input = raw as {
        prompt: string;
        aspectRatio: '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
        caption?: string;
      };
      if (!ctx.deliverFileToDiscord) {
        return { ok: false, error: 'Layanan pengiriman gambar Discord tidak tersedia.' };
      }
      const generated = await ctx.imageGenerator.generate({
        prompt: input.prompt,
        aspectRatio: input.aspectRatio,
      });
      if (!generated.ok) return { ok: false, error: generated.error };

      const delivered = await ctx.deliverFileToDiscord({
        destination: 'CURRENT_CHANNEL',
        filename: generated.filename,
        buffer: generated.buffer,
        caption:
          input.caption ??
          `🎨 Gambar selesai dibuat (\`${generated.provider}:${generated.model}\` • ${generated.aspectRatio})`,
      });
      if (!delivered.ok) return { ok: false, error: delivered.error };
      return {
        ok: true,
        provider: generated.provider,
        model: generated.model,
        aspectRatio: generated.aspectRatio,
        sentTo: delivered.targetLabel,
      };
    },
  },
];
