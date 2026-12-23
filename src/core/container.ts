import type { Logger } from 'pino';
import type { FreeImageGenerator } from '../ai/image-gen.js';
import type { ProviderFactory } from '../ai/providers.js';
import type { QuotaTracker } from '../ai/quota-tracker.js';
import type { LlmRouter } from '../ai/router.js';
import type { EnvConfig } from '../config/env.js';
import type { ConfigManager } from '../config/loader.js';
import type { DatabaseContext } from '../db/client.js';
import type { ConversationsRepository } from '../db/repositories/conversations.repo.js';
import type { MemoriesRepository } from '../db/repositories/memories.repo.js';
import type { RelayRepository } from '../db/repositories/relay.repo.js';
import type { RemindersRepository } from '../db/repositories/reminders.repo.js';
import type { RhythmRepository } from '../db/repositories/rhythm.repo.js';
import type { TasksRepository } from '../db/repositories/tasks.repo.js';
import type { D2dMultimediaService } from '../integrations/d2d-multimedia.js';
import type { GoogleDriveService } from '../integrations/google-drive.js';
import type { PlaneService } from '../integrations/plane.js';
import type { MemoryLearner } from '../memory/learner.js';
import type { MemoryManager } from '../memory/manager.js';
import type { RhythmScheduler } from '../rhythm/scheduler.js';
import type { RhythmStateMachine } from '../rhythm/state-machine.js';
import type { SkillRegistry } from '../skills/loader.js';
import type { PatchProposalStore } from '../tools/workspace.tool.js';

export interface AppContainer {
  env: EnvConfig;
  configManager: ConfigManager;
  logger: Logger;
  database: DatabaseContext;
  startedAt: Date;

  usersRepo: import('../db/repositories/users.repo.js').UsersRepository;
  conversationsRepo: ConversationsRepository;
  memoriesRepo: MemoriesRepository;
  tasksRepo: TasksRepository;
  remindersRepo: RemindersRepository;
  rhythmRepo: RhythmRepository;
  relayRepo: RelayRepository;

  providerFactory: ProviderFactory;
  quotaTracker: QuotaTracker;
  llmRouter: LlmRouter;
  rhythmState: RhythmStateMachine;
  memoryManager: MemoryManager;
  memoryLearner: MemoryLearner;
  patchStore: PatchProposalStore;
  googleDrive: GoogleDriveService;
  d2dMultimedia: D2dMultimediaService;
  plane: PlaneService;
  skillRegistry: SkillRegistry;
  imageGenerator: FreeImageGenerator;
  scheduler?: RhythmScheduler;
  requestShutdown?: (reason: string) => Promise<void>;
}
