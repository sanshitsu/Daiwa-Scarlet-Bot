import { mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { type Client, createClient } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import * as schema from './schema.js';

export type DaiwaDb = LibSQLDatabase<typeof schema>;

export interface DatabaseContext {
  client: Client;
  db: DaiwaDb;
  url: string;
  close: () => void;
  getFileSizeBytes: () => number | null;
}

const BOOTSTRAP_STATEMENTS: string[] = [
  'PRAGMA foreign_keys = ON;',
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'GUEST',
    persona_note TEXT,
    timezone TEXT DEFAULT 'Asia/Jakarta',
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    scope TEXT NOT NULL,
    rolling_summary TEXT,
    summary_updated_at INTEGER
  );`,
  `CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    token_estimate INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
    scope TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'fact',
    content TEXT NOT NULL,
    importance INTEGER NOT NULL DEFAULT 3,
    embedding BLOB,
    created_at INTEGER NOT NULL,
    last_accessed_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT,
    priority TEXT NOT NULL DEFAULT 'P2',
    status TEXT NOT NULL DEFAULT 'TODO',
    is_mit INTEGER NOT NULL DEFAULT 0,
    due_at INTEGER,
    completed_at INTEGER,
    created_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    target_channel_id TEXT NOT NULL,
    message TEXT NOT NULL,
    cron_expr TEXT,
    next_run_at INTEGER NOT NULL,
    is_urgent INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    created_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS rhythm_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    mode TEXT NOT NULL,
    planned_minutes INTEGER NOT NULL,
    actual_minutes INTEGER,
    status TEXT NOT NULL DEFAULT 'RUNNING',
    energy_rating TEXT,
    blocker_note TEXT,
    started_at INTEGER NOT NULL,
    ended_at INTEGER
  );`,
  `CREATE TABLE IF NOT EXISTS habits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    schedule_cron TEXT NOT NULL,
    current_streak INTEGER NOT NULL DEFAULT 0,
    best_streak INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS habit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
    date_key TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS relay_inbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source_channel_id TEXT NOT NULL,
    summary TEXT NOT NULL,
    raw_message TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS llm_usage_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    task_profile TEXT NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    success INTEGER NOT NULL DEFAULT 1,
    error_code TEXT,
    created_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS bot_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
];

export async function createDatabase(url = 'file:./data/daiwa.db'): Promise<DatabaseContext> {
  let filePath: string | null = null;
  if (url.startsWith('file:')) {
    const rawPath = url.slice('file:'.length);
    if (rawPath !== ':memory:' && rawPath.length > 0) {
      filePath = resolve(rawPath);
      mkdirSync(dirname(filePath), { recursive: true });
    }
  }

  const client = createClient({ url });
  if (filePath) {
    await client.execute('PRAGMA journal_mode = WAL;');
  }
  for (const sql of BOOTSTRAP_STATEMENTS) {
    await client.execute(sql);
  }

  const db = drizzle(client, { schema });

  return {
    client,
    db,
    url,
    close: () => {
      client.close();
    },
    getFileSizeBytes: () => {
      if (!filePath) return null;
      try {
        return statSync(filePath).size;
      } catch {
        return null;
      }
    },
  };
}
