import type { z } from 'zod';
import type { FreeImageGenerator } from '../ai/image-gen.js';
import type { ConfigManager } from '../config/loader.js';
import type { MemoriesRepository } from '../db/repositories/memories.repo.js';
import type { RelayRepository } from '../db/repositories/relay.repo.js';
import type { RemindersRepository } from '../db/repositories/reminders.repo.js';
import type { RhythmRepository } from '../db/repositories/rhythm.repo.js';
import type { TasksRepository } from '../db/repositories/tasks.repo.js';
import type { UserRole } from '../discord/guard.js';
import type { D2dMultimediaService } from '../integrations/d2d-multimedia.js';
import type { GoogleDriveService } from '../integrations/google-drive.js';
import type { PlaneService } from '../integrations/plane.js';
import type { PrivacyPolicy } from '../memory/firewall.js';
import type { RhythmStateMachine } from '../rhythm/state-machine.js';
import type { SkillRegistry } from '../skills/loader.js';
import type { PatchProposalStore } from './workspace.tool.js';

export interface ToolExecutionContext {
  userId: string;
  userDisplayName: string;
  userRole: UserRole;
  channelId: string;
  conversationId: string;
  policy: PrivacyPolicy;
  configManager: ConfigManager;
  tasksRepo: TasksRepository;
  remindersRepo: RemindersRepository;
  rhythmRepo: RhythmRepository;
  memoriesRepo: MemoriesRepository;
  relayRepo: RelayRepository;
  rhythmState: RhythmStateMachine;
  patchStore: PatchProposalStore;
  googleDrive: GoogleDriveService;
  d2dMultimedia: D2dMultimediaService;
  plane: PlaneService;
  skillRegistry: SkillRegistry;
  imageGenerator: FreeImageGenerator;
  onPatchProposed?: (patchId: string) => void;
  deliverFileToDiscord?: (params: {
    destination: 'OWNER_DM' | 'CURRENT_CHANNEL' | 'CHANNEL_ID';
    targetChannelId?: string;
    filename: string;
    buffer: Buffer;
    caption: string;
  }) => Promise<{ ok: true; targetLabel: string } | { ok: false; error: string }>;
}

export interface DaiwaToolDefinition<TInput extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;
  description: string;
  requiredRole: UserRole;
  requiresOwnerPrivate?: boolean;
  inputSchema: TInput;
  execute: (input: z.infer<TInput>, ctx: ToolExecutionContext) => Promise<Record<string, unknown>>;
}
