import { z } from 'zod';
import type { DaiwaToolDefinition } from './types.js';

export const skillTools: DaiwaToolDefinition[] = [
  {
    name: 'list_bot_skills',
    description:
      'Lihat daftar skill khusus yang terpasang di bot (seperti Kyou copywriting & humanizer) beserta deskripsinya.',
    requiredRole: 'TRUSTED',
    requiresOwnerPrivate: false,
    inputSchema: z.object({}),
    async execute(_raw, ctx) {
      const skills = ctx.skillRegistry.list();
      return {
        ok: true,
        count: skills.length,
        skills: skills.map((s) => ({
          name: s.name,
          description: s.description,
          references: s.references,
        })),
      };
    },
  },
  {
    name: 'load_bot_skill',
    description:
      'Baca instruksi lengkap sebuah skill (SKILL.md) sebelum mengerjakan copywriting Kyou atau humanizer agar 100% patuh pada aturan skill tersebut.',
    requiredRole: 'TRUSTED',
    requiresOwnerPrivate: false,
    inputSchema: z.object({
      skillName: z.string().min(1),
      includeReference: z
        .string()
        .optional()
        .describe('Opsional: nama file di references/ seperti "examples.md"'),
    }),
    async execute(raw, ctx) {
      const input = raw as { skillName: string; includeReference?: string };
      const skill = ctx.skillRegistry.get(input.skillName);
      if (!skill) {
        return {
          ok: false,
          error: `Skill "${input.skillName}" tidak ditemukan. Panggil list_bot_skills untuk daftar skill aktif.`,
        };
      }

      const referenceText = input.includeReference
        ? ctx.skillRegistry.readReference(skill.name, input.includeReference)
        : null;

      return {
        ok: true,
        name: skill.name,
        references: skill.references,
        instructions: skill.body.slice(0, 14_000),
        referenceContent: referenceText ? referenceText.slice(0, 10_000) : null,
      };
    },
  },
];
