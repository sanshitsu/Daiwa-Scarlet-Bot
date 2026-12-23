import type { Client } from 'discord.js';
import { loadEnv } from './config/env.js';
import { createAppContainer, startHealthServer } from './core/bootstrap.js';
import { acquireSingleInstance, releaseSingleInstance } from './core/single-instance.js';
import { createDiscordClient } from './discord/client.js';
import { RhythmScheduler } from './rhythm/scheduler.js';

async function loginWithIntentFallback(
  container: Awaited<ReturnType<typeof createAppContainer>>,
  token: string,
): Promise<Client> {
  const primaryClient = createDiscordClient(container, { includeMessageContent: true });
  try {
    await primaryClient.login(token);
    return primaryClient;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.toLowerCase().includes('disallowed intents')) {
      throw err;
    }

    await primaryClient.destroy().catch(() => undefined);
    container.logger.warn(
      {
        portalUrl: `https://discord.com/developers/applications/${container.env.DISCORD_CLIENT_ID}/bot`,
      },
      'Privileged Intent "Message Content" belum aktif di Discord Developer Portal. Menjalankan mode kompatibilitas (DM, Slash Commands, Mention, Buttons & Scheduler tetap aktif penuh). Aktifkan Message Content Intent untuk fitur auto-reply channel & /recap.',
    );

    const fallbackClient = createDiscordClient(container, { includeMessageContent: false });
    await fallbackClient.login(token);
    return fallbackClient;
  }
}

async function main(): Promise<void> {
  const lock = acquireSingleInstance();
  if (!lock.ok) {
    console.error(`⚠️ ${lock.error}`);
    process.exit(1);
  }

  const env = loadEnv(process.env, { requireDiscord: true });
  const container = await createAppContainer(env);
  const client = await loginWithIntentFallback(container, env.DISCORD_TOKEN as string);

  container.scheduler = new RhythmScheduler(
    client,
    container.configManager,
    container.database,
    container.rhythmState,
    container.tasksRepo,
    container.remindersRepo,
    container.rhythmRepo,
    container.relayRepo,
    container.memoriesRepo,
    container.d2dMultimedia,
    container.plane,
    container.logger,
  );
  if (client.isReady()) {
    container.scheduler.start();
  }

  const healthServer = startHealthServer(container);

  let isShuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    container.logger.info({ signal }, 'Menerima sinyal berhenti, menutup Daiwa dengan rapi...');
    try {
      container.scheduler?.stop();
      healthServer?.close();
      await client.destroy();
      container.database.close();
      releaseSingleInstance();
    } finally {
      process.exit(0);
    }
  };

  process.on('exit', () => releaseSingleInstance());
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  container.requestShutdown = (reason: string) => shutdown(reason);
}

main().catch((err) => {
  console.error('❌ Gagal menjalankan Daiwa:', err instanceof Error ? err.message : err);
  process.exit(1);
});
