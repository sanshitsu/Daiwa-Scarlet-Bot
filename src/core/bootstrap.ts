import { createServer, type Server } from 'node:http';
import { FreeImageGenerator } from '../ai/image-gen.js';
import { ProviderFactory } from '../ai/providers.js';
import { QuotaTracker } from '../ai/quota-tracker.js';
import { LlmRouter } from '../ai/router.js';
import type { EnvConfig } from '../config/env.js';
import { ConfigManager } from '../config/loader.js';
import { createDatabase } from '../db/client.js';
import {
  ConversationsRepository,
  MemoriesRepository,
  RelayRepository,
  RemindersRepository,
  RhythmRepository,
  TasksRepository,
  UsersRepository,
} from '../db/repositories/index.js';
import { D2dMultimediaService } from '../integrations/d2d-multimedia.js';
import { GoogleDriveService } from '../integrations/google-drive.js';
import { PlaneService } from '../integrations/plane.js';
import { MemoryLearner } from '../memory/learner.js';
import { MemoryManager } from '../memory/manager.js';
import { RhythmStateMachine } from '../rhythm/state-machine.js';
import { SkillRegistry } from '../skills/loader.js';
import { PatchProposalStore } from '../tools/workspace.tool.js';
import type { AppContainer } from './container.js';
import { createLogger } from './logger.js';

export async function createAppContainer(env: EnvConfig): Promise<AppContainer> {
  const logger = createLogger({
    level: env.LOG_LEVEL,
    isDev: env.NODE_ENV !== 'production',
  });

  const configManager = new ConfigManager();
  const database = await createDatabase(env.DATABASE_URL);

  const usersRepo = new UsersRepository(database.db);
  const conversationsRepo = new ConversationsRepository(database.db);
  const memoriesRepo = new MemoriesRepository(database.db);
  const tasksRepo = new TasksRepository(database.db);
  const remindersRepo = new RemindersRepository(database.db);
  const rhythmRepo = new RhythmRepository(database.db);
  const relayRepo = new RelayRepository(database.db);

  const providerFactory = new ProviderFactory(env);
  const quotaTracker = new QuotaTracker(database.db);
  await quotaTracker.loadTodayCountsFromDb();

  const llmRouter = new LlmRouter(configManager, providerFactory, quotaTracker, logger);
  const rhythmState = new RhythmStateMachine(rhythmRepo);
  await rhythmState.restoreFromDb();

  const memoryManager = new MemoryManager(
    conversationsRepo,
    memoriesRepo,
    tasksRepo,
    remindersRepo,
    relayRepo,
    rhythmState,
    llmRouter,
    logger,
  );
  const memoryLearner = new MemoryLearner(llmRouter, memoriesRepo, usersRepo, logger);
  const patchStore = new PatchProposalStore();
  const googleDrive = new GoogleDriveService(env);
  const d2dMultimedia = new D2dMultimediaService(configManager, rhythmRepo, {
    envToken: env.D2D_BEARER_TOKEN,
  });
  const plane = new PlaneService(configManager, env.PLANE_API_KEY);
  const skillRegistry = new SkillRegistry();
  const imageGenerator = new FreeImageGenerator(providerFactory.getGoogleKeyPool(), logger);

  return {
    env,
    configManager,
    logger,
    database,
    startedAt: new Date(),
    usersRepo,
    conversationsRepo,
    memoriesRepo,
    tasksRepo,
    remindersRepo,
    rhythmRepo,
    relayRepo,
    providerFactory,
    quotaTracker,
    llmRouter,
    rhythmState,
    memoryManager,
    memoryLearner,
    patchStore,
    googleDrive,
    d2dMultimedia,
    plane,
    skillRegistry,
    imageGenerator,
  };
}

export function startHealthServer(container: AppContainer): Server | null {
  const port = container.env.HEALTH_PORT;
  if (!port) return null;

  const server = createServer((req, res) => {
    if (req.url === '/health' || req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          bot: container.configManager.get().persona.full_name,
          uptimeSec: Math.floor((Date.now() - container.startedAt.getTime()) / 1000),
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });

  server.listen(port, () => {
    container.logger.info({ port }, 'HTTP healthcheck endpoint aktif di /health');
  });

  return server;
}
