import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import type { PermissionsConfig } from '../config/schemas.js';
import type { DaiwaToolDefinition } from './types.js';

export interface PendingCodePatch {
  id: string;
  absolutePath: string;
  relativePath: string;
  reason: string;
  newContent: string;
  preview: string;
  createdAt: number;
  expiresAt: number;
}

const ALWAYS_BLOCKED_SEGMENTS = new Set(['node_modules', '.git', 'dist']);

function matchesSimpleGlob(filename: string, pattern: string): boolean {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i').test(filename);
}

export function resolveSandboxedPath(
  targetPath: string,
  workspaceCfg: PermissionsConfig['workspace'],
):
  | { ok: true; absolutePath: string; root: string; relativePath: string }
  | { ok: false; error: string } {
  if (!workspaceCfg.enabled) {
    return {
      ok: false,
      error:
        'Akses workspace sedang nonaktif. Ubah `workspace.enabled: true` di `config/permissions.yaml` lalu jalankan `/config reload`.',
    };
  }

  const primaryRoot = workspaceCfg.allowed_roots[0];
  if (!primaryRoot) {
    return {
      ok: false,
      error: 'Belum ada direktori yang didaftarkan di `workspace.allowed_roots`.',
    };
  }

  const candidateAbs = resolve(primaryRoot, targetPath);
  const normalizedCandidate =
    process.platform === 'win32' ? candidateAbs.toLowerCase() : candidateAbs;

  let matchedRoot: string | null = null;
  for (const rootRaw of workspaceCfg.allowed_roots) {
    const rootAbs = resolve(rootRaw);
    const normalizedRoot = process.platform === 'win32' ? rootAbs.toLowerCase() : rootAbs;
    if (
      normalizedCandidate === normalizedRoot ||
      normalizedCandidate.startsWith(
        normalizedRoot.endsWith(sep) ? normalizedRoot : `${normalizedRoot}${sep}`,
      )
    ) {
      matchedRoot = rootAbs;
      break;
    }
  }

  if (!matchedRoot) {
    return { ok: false, error: 'Path berada di luar direktori proyek yang diizinkan (sandbox).' };
  }

  const rel = relative(matchedRoot, candidateAbs);
  const segments = rel.split(/[\\/]+/).filter(Boolean);
  for (const seg of segments) {
    if (ALWAYS_BLOCKED_SEGMENTS.has(seg.toLowerCase())) {
      return { ok: false, error: `Akses ke folder "${seg}" diblokir oleh sandbox.` };
    }
  }

  const fileName = basename(candidateAbs);
  for (const pat of workspaceCfg.blocked_patterns) {
    if (matchesSimpleGlob(fileName, pat)) {
      return { ok: false, error: `File "${fileName}" diblokir demi keamanan secret (${pat}).` };
    }
  }

  return {
    ok: true,
    absolutePath: candidateAbs,
    root: matchedRoot,
    relativePath: rel || '.',
  };
}

export class PatchProposalStore {
  private readonly patches = new Map<string, PendingCodePatch>();

  public create(params: {
    absolutePath: string;
    relativePath: string;
    reason: string;
    newContent: string;
  }): PendingCodePatch {
    const id = randomBytes(4).toString('hex');
    const oldLines = existsSync(params.absolutePath)
      ? readFileSync(params.absolutePath, 'utf8').split('\n').length
      : 0;
    const newLines = params.newContent.split('\n').length;
    const preview = [
      `--- a/${params.relativePath} (${oldLines} lines)`,
      `+++ b/${params.relativePath} (${newLines} lines)`,
      ...params.newContent
        .split('\n')
        .slice(0, 35)
        .map((line) => `+ ${line}`),
      newLines > 35 ? `... (+${newLines - 35} baris lagi)` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const patch: PendingCodePatch = {
      id,
      absolutePath: params.absolutePath,
      relativePath: params.relativePath,
      reason: params.reason,
      newContent: params.newContent,
      preview,
      createdAt: Date.now(),
      expiresAt: Date.now() + 30 * 60_000,
    };
    this.patches.set(id, patch);
    return patch;
  }

  public get(id: string): PendingCodePatch | null {
    const patch = this.patches.get(id);
    if (!patch) return null;
    if (Date.now() > patch.expiresAt) {
      this.patches.delete(id);
      return null;
    }
    return patch;
  }

  public apply(id: string): { ok: true; relativePath: string } | { ok: false; error: string } {
    const patch = this.get(id);
    if (!patch) return { ok: false, error: 'Patch tidak ditemukan atau sudah kedaluwarsa.' };
    mkdirSync(dirname(patch.absolutePath), { recursive: true });
    writeFileSync(patch.absolutePath, patch.newContent, 'utf8');
    this.patches.delete(id);
    return { ok: true, relativePath: patch.relativePath };
  }

  public reject(id: string): boolean {
    return this.patches.delete(id);
  }
}

function walkTree(
  dir: string,
  root: string,
  blockedPatterns: string[],
  depth: number,
  maxDepth: number,
  out: string[],
): void {
  if (depth > maxDepth || out.length >= 120) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (ALWAYS_BLOCKED_SEGMENTS.has(entry.name.toLowerCase())) continue;
    if (blockedPatterns.some((p) => matchesSimpleGlob(entry.name, p))) continue;

    const full = resolve(dir, entry.name);
    const rel = relative(root, full).replace(/\\/g, '/');
    out.push(entry.isDirectory() ? `${rel}/` : rel);
    if (entry.isDirectory()) {
      walkTree(full, root, blockedPatterns, depth + 1, maxDepth, out);
    }
  }
}

export const workspaceTools: DaiwaToolDefinition[] = [
  {
    name: 'list_project_tree',
    description:
      'Lihat struktur file proyek di dalam workspace yang diizinkan (khusus Owner, sandboxed).',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: true,
    inputSchema: z.object({
      subpath: z.string().default('.'),
      maxDepth: z.number().int().min(1).max(4).default(3),
    }),
    async execute(raw, ctx) {
      const input = raw as { subpath: string; maxDepth: number };
      const ws = ctx.configManager.get().permissions.workspace;
      const check = resolveSandboxedPath(input.subpath, ws);
      if (!check.ok) return { ok: false, error: check.error };
      if (!existsSync(check.absolutePath) || !statSync(check.absolutePath).isDirectory()) {
        return { ok: false, error: 'Direktori tidak ditemukan.' };
      }

      const entries: string[] = [];
      walkTree(check.absolutePath, check.root, ws.blocked_patterns, 0, input.maxDepth, entries);
      return { ok: true, root: check.relativePath, entries };
    },
  },
  {
    name: 'read_project_file',
    description:
      'Baca isi file kode di dalam workspace proyek yang diizinkan (khusus Owner, memblokir .env/secret).',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: true,
    inputSchema: z.object({
      filePath: z.string().min(1),
      startLine: z.number().int().min(1).default(1),
      endLine: z.number().int().min(1).max(1000).default(200),
    }),
    async execute(raw, ctx) {
      const input = raw as { filePath: string; startLine: number; endLine: number };
      const ws = ctx.configManager.get().permissions.workspace;
      const check = resolveSandboxedPath(input.filePath, ws);
      if (!check.ok) return { ok: false, error: check.error };
      if (!existsSync(check.absolutePath) || statSync(check.absolutePath).isDirectory()) {
        return { ok: false, error: 'File tidak ditemukan.' };
      }

      const lines = readFileSync(check.absolutePath, 'utf8').split('\n');
      const slice = lines.slice(input.startLine - 1, input.endLine);
      return {
        ok: true,
        path: check.relativePath,
        totalLines: lines.length,
        content: slice.join('\n').slice(0, 12_000),
      };
    },
  },
  {
    name: 'search_codebase',
    description: 'Cari string atau simbol tertentu di seluruh file teks dalam proyek sandbox.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: true,
    inputSchema: z.object({
      query: z.string().min(2).max(120),
    }),
    async execute(raw, ctx) {
      const input = raw as { query: string };
      const ws = ctx.configManager.get().permissions.workspace;
      const check = resolveSandboxedPath('.', ws);
      if (!check.ok) return { ok: false, error: check.error };

      const files: string[] = [];
      walkTree(check.absolutePath, check.root, ws.blocked_patterns, 0, 4, files);
      const q = input.query.toLowerCase();
      const matches: Array<{ file: string; line: number; preview: string }> = [];

      for (const rel of files) {
        if (rel.endsWith('/') || matches.length >= 25) continue;
        const abs = resolve(check.root, rel);
        try {
          if (statSync(abs).size > 200_000) continue;
          const lines = readFileSync(abs, 'utf8').split('\n');
          for (let i = 0; i < lines.length && matches.length < 25; i += 1) {
            const line = lines[i] ?? '';
            if (line.toLowerCase().includes(q)) {
              matches.push({ file: rel, line: i + 1, preview: line.trim().slice(0, 140) });
            }
          }
        } catch {
          // Lewati file biner / tidak terbaca
        }
      }

      return { ok: true, query: input.query, matches };
    },
  },
  {
    name: 'propose_code_patch',
    description:
      'Ajukan usulan file baru atau perubahan kode ke proyek. Perubahan TIDAK langsung diterapkan — Owner akan menerima tombol persetujuan di Discord.',
    requiredRole: 'OWNER',
    requiresOwnerPrivate: true,
    inputSchema: z.object({
      filePath: z.string().min(1),
      reason: z.string().min(1).max(300),
      newContent: z.string().min(1).max(50_000),
    }),
    async execute(raw, ctx) {
      const input = raw as { filePath: string; reason: string; newContent: string };
      const ws = ctx.configManager.get().permissions.workspace;
      if (!ws.allow_patch_proposals) {
        return { ok: false, error: 'Fitur patch proposal dinonaktifkan di permissions.yaml.' };
      }
      const check = resolveSandboxedPath(input.filePath, ws);
      if (!check.ok) return { ok: false, error: check.error };

      const patch = ctx.patchStore.create({
        absolutePath: check.absolutePath,
        relativePath: check.relativePath,
        reason: input.reason,
        newContent: input.newContent,
      });

      ctx.onPatchProposed?.(patch.id);
      return {
        ok: true,
        patchId: patch.id,
        relativePath: patch.relativePath,
        status: 'AWAITING_OWNER_APPROVAL',
      };
    },
  },
];
