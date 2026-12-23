import { blob, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(), // Discord User ID
  displayName: text('display_name').notNull(),
  role: text('role', { enum: ['OWNER', 'TRUSTED', 'GUEST'] })
    .notNull()
    .default('GUEST'),
  personaNote: text('persona_note'),
  timezone: text('timezone').default('Asia/Jakarta'),
  createdAt: integer('created_at').notNull(),
  lastSeenAt: integer('last_seen_at').notNull(),
});

export const conversations = sqliteTable('conversations', {
  id: text('id').primaryKey(), // Channel / DM / Thread ID
  type: text('type', { enum: ['OWNER_DM', 'GUILD_CHANNEL', 'THREAD'] }).notNull(),
  scope: text('scope', { enum: ['owner_private', 'channel_shared', 'user_public'] }).notNull(),
  rollingSummary: text('rolling_summary'),
  summaryUpdatedAt: integer('summary_updated_at'),
});

export const messages = sqliteTable('messages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  conversationId: text('conversation_id')
    .notNull()
    .references(() => conversations.id, { onDelete: 'cascade' }),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  role: text('role', { enum: ['user', 'assistant', 'system', 'tool'] }).notNull(),
  content: text('content').notNull(),
  tokenEstimate: integer('token_estimate').notNull().default(0),
  createdAt: integer('created_at').notNull(),
});

export const memories = sqliteTable('memories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
  conversationId: text('conversation_id').references(() => conversations.id, {
    onDelete: 'set null',
  }),
  scope: text('scope', { enum: ['owner_private', 'channel_shared', 'user_public'] }).notNull(),
  category: text('category', {
    enum: ['fact', 'preference', 'project', 'social', 'note', 'lesson'],
  })
    .notNull()
    .default('fact'),
  content: text('content').notNull(),
  importance: integer('importance').notNull().default(3),
  embedding: blob('embedding'),
  createdAt: integer('created_at').notNull(),
  lastAccessedAt: integer('last_accessed_at').notNull(),
});

export const tasks = sqliteTable('tasks', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  title: text('title').notNull(),
  description: text('description'),
  priority: text('priority', { enum: ['P1', 'P2', 'P3'] })
    .notNull()
    .default('P2'),
  status: text('status', { enum: ['TODO', 'IN_PROGRESS', 'DONE', 'DROPPED'] })
    .notNull()
    .default('TODO'),
  isMit: integer('is_mit').notNull().default(0),
  dueAt: integer('due_at'),
  completedAt: integer('completed_at'),
  createdAt: integer('created_at').notNull(),
});

export const reminders = sqliteTable('reminders', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  targetChannelId: text('target_channel_id').notNull(),
  message: text('message').notNull(),
  cronExpr: text('cron_expr'),
  nextRunAt: integer('next_run_at').notNull(),
  isUrgent: integer('is_urgent').notNull().default(0),
  status: text('status', { enum: ['ACTIVE', 'FIRED', 'CANCELLED'] })
    .notNull()
    .default('ACTIVE'),
  createdAt: integer('created_at').notNull(),
});

export const rhythmSessions = sqliteTable('rhythm_sessions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  taskId: integer('task_id').references(() => tasks.id, { onDelete: 'set null' }),
  mode: text('mode', { enum: ['DEEP_WORK', 'SHORT_BREAK', 'POMODORO'] }).notNull(),
  plannedMinutes: integer('planned_minutes').notNull(),
  actualMinutes: integer('actual_minutes'),
  status: text('status', { enum: ['RUNNING', 'COMPLETED', 'INTERRUPTED', 'ABANDONED'] })
    .notNull()
    .default('RUNNING'),
  energyRating: text('energy_rating', { enum: ['ON_FIRE', 'STABLE', 'LOW', 'STUCK'] }),
  blockerNote: text('blocker_note'),
  startedAt: integer('started_at').notNull(),
  endedAt: integer('ended_at'),
});

export const habits = sqliteTable('habits', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  scheduleCron: text('schedule_cron').notNull(),
  currentStreak: integer('current_streak').notNull().default(0),
  bestStreak: integer('best_streak').notNull().default(0),
  active: integer('active').notNull().default(1),
  createdAt: integer('created_at').notNull(),
});

export const habitLogs = sqliteTable('habit_logs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  habitId: integer('habit_id')
    .notNull()
    .references(() => habits.id, { onDelete: 'cascade' }),
  dateKey: text('date_key').notNull(), // YYYY-MM-DD
  status: text('status', { enum: ['DONE', 'SKIPPED', 'PAUSED'] }).notNull(),
  createdAt: integer('created_at').notNull(),
});

export const relayInbox = sqliteTable('relay_inbox', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  fromUserId: text('from_user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  sourceChannelId: text('source_channel_id').notNull(),
  summary: text('summary').notNull(),
  rawMessage: text('raw_message').notNull(),
  isRead: integer('is_read').notNull().default(0),
  createdAt: integer('created_at').notNull(),
});

export const llmUsageLogs = sqliteTable('llm_usage_logs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  taskProfile: text('task_profile').notNull(),
  inputTokens: integer('input_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  latencyMs: integer('latency_ms').notNull().default(0),
  success: integer('success').notNull().default(1),
  errorCode: text('error_code'),
  createdAt: integer('created_at').notNull(),
});

export const botState = sqliteTable('bot_state', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at').notNull(),
});
