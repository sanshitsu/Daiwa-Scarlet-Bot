import { configCommand } from './config.command.js';
import { copyCommand } from './copy.command.js';
import { d2dCommand } from './d2d.command.js';
import { designCommand } from './design.command.js';
import { devCommand } from './dev.command.js';
import { driveCommand } from './drive.command.js';
import { focusCommand } from './focus.command.js';
import { inboxCommand } from './inbox.command.js';
import { memoryCommand } from './memory.command.js';
import { noteCommand } from './note.command.js';
import { planeCommand } from './plane.command.js';
import { recapCommand } from './recap.command.js';
import { remindCommand } from './remind.command.js';
import { rhythmCommand } from './rhythm.command.js';
import { statusCommand } from './status.command.js';
import { summarizeCommand } from './summarize.command.js';
import { taskCommand } from './task.command.js';
import type { SlashCommand } from './types.js';

export const commands: SlashCommand[] = [
  statusCommand,
  configCommand,
  focusCommand,
  taskCommand,
  remindCommand,
  rhythmCommand,
  noteCommand,
  inboxCommand,
  devCommand,
  designCommand,
  copyCommand,
  d2dCommand,
  planeCommand,
  driveCommand,
  summarizeCommand,
  recapCommand,
  memoryCommand,
];

export const commandMap = new Map<string, SlashCommand>(
  commands.map((cmd) => [cmd.data.name, cmd]),
);
