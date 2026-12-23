import { Client, Events, GatewayIntentBits, GuildMember, MessageFlags, Partials } from 'discord.js';
import type { AppContainer } from '../core/container.js';
import { handleIncomingMessage } from './chat-orchestrator.js';
import { commandMap } from './commands/index.js';
import { hasRequiredRole, resolveUserRole, SlidingWindowRateLimiter } from './guard.js';
import { handleButtonInteraction, handleModalSubmit } from './interactions/handler.js';

export function createDiscordClient(
  container: AppContainer,
  options: { includeMessageContent?: boolean } = {},
): Client {
  const rateLimiter = new SlidingWindowRateLimiter();
  const intents = [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.DirectMessages,
  ];
  if (options.includeMessageContent !== false) {
    intents.push(GatewayIntentBits.MessageContent);
  }

  const client = new Client({
    intents,
    partials: [Partials.Channel, Partials.Message, Partials.User],
  });

  client.once(Events.ClientReady, (readyClient) => {
    const persona = container.configManager.get().persona;
    container.logger.info(
      {
        botTag: readyClient.user.tag,
        guilds: readyClient.guilds.cache.size,
      },
      `${persona.full_name} online dan siap bertugas!`,
    );
    container.scheduler?.start();
  });

  client.on(Events.MessageCreate, (message) => {
    void handleIncomingMessage(message, container, rateLimiter).catch((err) => {
      container.logger.error({ err, messageId: message.id }, 'Unhandled error di MessageCreate');
    });
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    try {
      if (interaction.isButton()) {
        await handleButtonInteraction(interaction, container);
        return;
      }

      if (interaction.isModalSubmit()) {
        await handleModalSubmit(interaction, container);
        return;
      }

      if (!interaction.isChatInputCommand()) return;

      const command = commandMap.get(interaction.commandName);
      if (!command) return;

      const cfg = container.configManager.get();
      const memberRoleIds =
        interaction.member instanceof GuildMember ? [...interaction.member.roles.cache.keys()] : [];
      const userRole = resolveUserRole(interaction.user.id, memberRoleIds, cfg.permissions);

      if (!hasRequiredRole(userRole, command.requiredRole)) {
        const hint =
          cfg.permissions.owner_id.length === 0
            ? ' (`owner_id` di `config/permissions.yaml` belum diisi — jalankan `npm run setup`).'
            : '';
        await interaction.reply({
          content: `Maaf, perintah \`/${command.data.name}\` hanya untuk role **${command.requiredRole}**.${hint}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const limitRule =
        userRole === 'OWNER'
          ? cfg.permissions.rate_limits.owner
          : userRole === 'TRUSTED'
            ? cfg.permissions.rate_limits.trusted
            : cfg.permissions.rate_limits.guest;

      const rateCheck = rateLimiter.check(
        `cmd:${interaction.user.id}`,
        limitRule.max_requests,
        limitRule.window_seconds,
      );
      if (!rateCheck.allowed) {
        await interaction.reply({
          content: `Tunggu sebentar ya! Coba lagi dalam **${rateCheck.retryAfterSeconds} detik**.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      await command.execute(interaction, container);

      // Jika /config reload sukses, muat ulang jadwal Croner agar perubahan rhythm.yaml langsung aktif
      if (
        interaction.commandName === 'config' &&
        interaction.options.getSubcommand(false) === 'reload'
      ) {
        container.scheduler?.start();
      }
    } catch (err) {
      container.logger.error({ err }, 'Error saat memproses interaction Discord');
      const replyContent = 'Ups, terjadi kesalahan internal saat memproses interaksi.';
      if (interaction.isRepliable()) {
        if (interaction.replied || interaction.deferred) {
          await interaction
            .followUp({ content: replyContent, flags: MessageFlags.Ephemeral })
            .catch(() => undefined);
        } else {
          await interaction
            .reply({ content: replyContent, flags: MessageFlags.Ephemeral })
            .catch(() => undefined);
        }
      }
    }
  });

  return client;
}
