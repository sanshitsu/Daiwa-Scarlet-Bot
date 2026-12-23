import { loadEnv } from '../src/config/env.js';
import { backupSqliteDatabase } from '../src/db/backup.js';
import { createDatabase } from '../src/db/client.js';

async function main(): Promise<void> {
  const env = loadEnv();
  const dbCtx = await createDatabase(env.DATABASE_URL);
  try {
    const path = await backupSqliteDatabase({
      client: dbCtx.client,
      databaseUrl: env.DATABASE_URL,
    });
    console.log(path ? `✅ Backup SQLite berhasil: ${path}` : 'ℹ️ Mode in-memory, tidak dibackup.');
  } finally {
    dbCtx.close();
  }
}

main().catch((err) => {
  console.error('❌ Backup gagal:', err instanceof Error ? err.message : err);
  process.exit(1);
});
