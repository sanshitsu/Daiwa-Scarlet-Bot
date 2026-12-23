import type {
  ChatInputCommandInteraction,
  SlashCommandBuilder,
  SlashCommandOptionsOnlyBuilder,
  SlashCommandSubcommandsOnlyBuilder,
} from 'discord.js';
import type { AppContainer } from '../../core/container.js';
import type { UserRole } from '../guard.js';

export type SlashCommandData =
  SlashCommandBuilder | SlashCommandSubcommandsOnlyBuilder | SlashCommandOptionsOnlyBuilder;

export interface SlashCommand {
  data: SlashCommandData;
  requiredRole: UserRole;
  execute: (interaction: ChatInputCommandInteraction, container: AppContainer) => Promise<void>;
}
