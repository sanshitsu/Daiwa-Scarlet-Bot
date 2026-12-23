import { REST, Routes } from 'discord.js';
import { loadEnv } from '../src/config/env.js';
import { commands } from '../src/discord/commands/index.js';

async function deploy(): Promise<void> {
  const env = loadEnv(process.env, { requireDiscord: true });
  const rest = new REST().setToken(env.DISCORD_TOKEN as string);
  const body = commands.map((c) => c.data.toJSON());

  if (env.DISCORD_GUILD_ID) {
    console.log(
      `Mendaftarkan ${body.length} slash command ke Guild ${env.DISCORD_GUILD_ID} (sinkron instan)...`,
    );
    await rest.put(
      Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID as string, env.DISCORD_GUILD_ID),
      { body },
    );
  } else {
    console.log(`Mendaftarkan ${body.length} slash command secara global...`);
    await rest.put(Routes.applicationCommands(env.DISCORD_CLIENT_ID as string), { body });
  }

  console.log('✅ Slash commands berhasil didaftarkan!');
}

deploy().catch((err) => {
  console.error('❌ Gagal mendaftarkan slash commands:', err instanceof Error ? err.message : err);
  process.exit(1);
});
