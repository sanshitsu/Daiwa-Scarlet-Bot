import pino, { type Logger } from 'pino';

export function createLogger(options: { level?: string; isDev?: boolean } = {}): Logger {
  const level = options.level ?? process.env.LOG_LEVEL ?? 'info';
  const isDev = options.isDev ?? process.env.NODE_ENV !== 'production';

  return pino({
    level,
    redact: {
      paths: [
        'token',
        'apiKey',
        '*.token',
        '*.apiKey',
        '*.DISCORD_TOKEN',
        '*.GOOGLE_GENERATIVE_AI_API_KEY',
        '*.GOOGLE_GENERATIVE_AI_API_KEYS',
        '*.GROQ_API_KEY',
        '*.OPENROUTER_API_KEY',
        '*.PLANE_API_KEY',
        '*.D2D_BEARER_TOKEN',
        'headers.authorization',
        'headers["X-API-Key"]',
      ],
      censor: '[REDACTED]',
    },
    transport: isDev
      ? {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:yyyy-mm-dd HH:MM:ss',
            ignore: 'pid,hostname',
          },
        }
      : undefined,
  });
}
