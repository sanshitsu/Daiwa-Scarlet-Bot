import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';
import { ConfigValidationError } from '../core/errors.js';

const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined));

export const envSchema = z.object({
  DISCORD_TOKEN: optionalString,
  DISCORD_CLIENT_ID: optionalString,
  DISCORD_GUILD_ID: optionalString,

  DATABASE_URL: z.string().trim().min(1).default('file:./data/daiwa.db'),

  GOOGLE_GENERATIVE_AI_API_KEY: optionalString,
  GOOGLE_GENERATIVE_AI_API_KEYS: optionalString,
  GROQ_API_KEY: optionalString,
  OPENROUTER_API_KEY: optionalString,
  OLLAMA_BASE_URL: z.string().trim().url().default('http://localhost:11434/v1'),

  // Google Drive Integration (pilih salah satu: Service Account JSON atau OAuth2 Refresh Token)
  GOOGLE_DRIVE_SERVICE_ACCOUNT_PATH: optionalString,
  GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON: optionalString,
  GOOGLE_DRIVE_CLIENT_ID: optionalString,
  GOOGLE_DRIVE_CLIENT_SECRET: optionalString,
  GOOGLE_DRIVE_REFRESH_TOKEN: optionalString,

  // D2D Multimedia Cloud (opsional — bisa juga login lewat /d2d login + OTP Discord)
  D2D_BEARER_TOKEN: optionalString,

  // Plane Task Tracking (opsional — untuk pengingat tugas started & deadline mepet)
  PLANE_API_KEY: optionalString,

  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  HEALTH_PORT: z
    .string()
    .trim()
    .optional()
    .transform((v) => {
      if (!v) return undefined;
      const n = Number.parseInt(v, 10);
      return Number.isNaN(n) ? undefined : n;
    }),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function loadEnv(
  source: Record<string, string | undefined> = process.env,
  options: { loadFile?: boolean; requireDiscord?: boolean } = {},
): EnvConfig {
  if (options.loadFile !== false) {
    loadDotenv({ quiet: true });
  }

  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new ConfigValidationError('.env', issues);
  }

  const env = parsed.data;
  if (options.requireDiscord) {
    const missing: string[] = [];
    if (!env.DISCORD_TOKEN) missing.push('DISCORD_TOKEN wajib diisi di .env');
    if (!env.DISCORD_CLIENT_ID) missing.push('DISCORD_CLIENT_ID wajib diisi di .env');
    if (missing.length > 0) {
      throw new ConfigValidationError('.env', missing);
    }
  }

  return env;
}

export function getGoogleApiKeys(env: EnvConfig): string[] {
  const rawList: string[] = [];
  if (env.GOOGLE_GENERATIVE_AI_API_KEYS) {
    rawList.push(
      ...env.GOOGLE_GENERATIVE_AI_API_KEYS.split(',')
        .map((k) => k.trim())
        .filter((k) => k.length > 0),
    );
  }
  if (env.GOOGLE_GENERATIVE_AI_API_KEY && !rawList.includes(env.GOOGLE_GENERATIVE_AI_API_KEY)) {
    rawList.unshift(env.GOOGLE_GENERATIVE_AI_API_KEY);
  }
  return rawList;
}

export function getConfiguredProviders(env: EnvConfig): string[] {
  const providers: string[] = [];
  if (getGoogleApiKeys(env).length > 0) providers.push('google');
  if (env.GROQ_API_KEY) providers.push('groq');
  if (env.OPENROUTER_API_KEY) providers.push('openrouter');
  if (env.OLLAMA_BASE_URL) providers.push('ollama');
  return providers;
}
