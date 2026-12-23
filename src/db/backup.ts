import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Client as LibSqlClient } from '@libsql/client';

export async function backupSqliteDatabase(params: {
  client: LibSqlClient;
  databaseUrl: string;
  backupDir?: string;
  retainCount?: number;
}): Promise<string | null> {
  if (!params.databaseUrl.startsWith('file:') || params.databaseUrl === 'file::memory:') {
    return null;
  }

  const dbPath = resolve(params.databaseUrl.slice('file:'.length));
  const backupDir = params.backupDir ?? resolve(dirname(dbPath), 'backups');
  mkdirSync(backupDir, { recursive: true });

  const dateStamp = new Date().toISOString().slice(0, 10);
  const backupPath = join(backupDir, `daiwa-${dateStamp}.db`);
  const escaped = backupPath.replace(/'/g, "''");

  rmSync(backupPath, { force: true });
  await params.client.execute(`VACUUM INTO '${escaped}';`);

  const retain = params.retainCount ?? 14;
  const files = readdirSync(backupDir)
    .filter((f) => f.startsWith('daiwa-') && f.endsWith('.db'))
    .sort()
    .reverse();

  for (const oldFile of files.slice(retain)) {
    rmSync(join(backupDir, oldFile), { force: true });
  }

  return backupPath;
}
