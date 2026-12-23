import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';

export interface LoadedSkill {
  name: string;
  description: string;
  body: string;
  directory: string;
  references: string[];
}

function parseFrontmatter(raw: string): { meta: Record<string, unknown>; body: string } {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { meta: {}, body: raw.trim() };
  }
  try {
    const parsed = parseYaml(match[1] ?? '') as Record<string, unknown> | null;
    return {
      meta: parsed && typeof parsed === 'object' ? parsed : {},
      body: (match[2] ?? '').trim(),
    };
  } catch {
    return { meta: {}, body: (match[2] ?? raw).trim() };
  }
}

export class SkillRegistry {
  private readonly skillsDir: string;
  private skills = new Map<string, LoadedSkill>();

  constructor(skillsDir = resolve(process.cwd(), 'skills')) {
    this.skillsDir = skillsDir;
    this.reload();
  }

  public reload(): number {
    const next = new Map<string, LoadedSkill>();
    if (!existsSync(this.skillsDir)) {
      this.skills = next;
      return 0;
    }

    for (const entry of readdirSync(this.skillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const skillDir = join(this.skillsDir, entry.name);
      const skillFile = join(skillDir, 'SKILL.md');
      if (!existsSync(skillFile)) continue;

      const raw = readFileSync(skillFile, 'utf8');
      const { meta, body } = parseFrontmatter(raw);
      const name =
        typeof meta.name === 'string' && meta.name.trim() ? meta.name.trim() : entry.name;
      const description =
        typeof meta.description === 'string' ? meta.description.trim() : `Skill ${name}`;

      const refsDir = join(skillDir, 'references');
      const references = existsSync(refsDir)
        ? readdirSync(refsDir).filter((f) => f.toLowerCase().endsWith('.md'))
        : [];

      next.set(name, {
        name,
        description,
        body,
        directory: skillDir,
        references,
      });
    }

    this.skills = next;
    return this.skills.size;
  }

  public list(): LoadedSkill[] {
    return [...this.skills.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  public get(name: string): LoadedSkill | null {
    return this.skills.get(name) ?? null;
  }

  public readReference(skillName: string, refFilename: string): string | null {
    const skill = this.skills.get(skillName);
    if (!skill) return null;
    // Cegah path traversal — hanya terima nama file yang memang ada di references[]
    if (!skill.references.includes(refFilename)) return null;
    const refPath = join(skill.directory, 'references', refFilename);
    return existsSync(refPath) ? readFileSync(refPath, 'utf8') : null;
  }

  /**
   * Deteksi otomatis skill copywriting / humanizer yang relevan berdasarkan isi pesan user.
   */
  public matchAutoSkills(text: string): LoadedSkill[] {
    const matchedNames = new Set<string>();
    const lower = text.toLowerCase();

    if (
      /\b(meta ads|iklan meta|primary text|headline ads|voucher line|copy ads|iklan fb|iklan ig|fb ads|ig ads)\b/i.test(
        lower,
      )
    ) {
      matchedNames.add('kyou-ads-copywriting');
    }

    if (
      /\b(caption po|pre-order|preorder|carousel produk|nendoroid|scale figure|pop up parade|plushie|blind box|announcement figure|caption produk)\b/i.test(
        lower,
      )
    ) {
      matchedNames.add('kyou-product-copywriting');
    }

    if (
      /\b(caption announcement|pengumuman kyou|caption sale|caption promo|nataru|grand sale|caption event|caption booth|caption kompetisi|caption hiring|caption anniversary|teaser h-)\b/i.test(
        lower,
      )
    ) {
      matchedNames.add('kyou-announcement-copywriting');
    }

    if (
      /\b(humanize|humanizer|buang ciri ai|terlalu ai|poles caption|poles teks|naturalkan)\b/i.test(
        lower,
      )
    ) {
      matchedNames.add('humanizer');
    }

    // Jika menyebut nama skill secara eksplisit
    for (const skill of this.skills.values()) {
      if (lower.includes(skill.name.toLowerCase())) {
        matchedNames.add(skill.name);
      }
    }

    // Jika ada skill Kyou copywriting yang cocok, otomatis pasangkan humanizer bila tersedia
    if (
      (matchedNames.has('kyou-announcement-copywriting') ||
        matchedNames.has('kyou-ads-copywriting') ||
        matchedNames.has('kyou-product-copywriting')) &&
      this.skills.has('humanizer')
    ) {
      matchedNames.add('humanizer');
    }

    const result: LoadedSkill[] = [];
    for (const name of matchedNames) {
      const skill = this.skills.get(name);
      if (skill) result.push(skill);
    }
    return result;
  }
}
