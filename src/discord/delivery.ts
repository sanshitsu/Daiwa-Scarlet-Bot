import { AttachmentBuilder, type Client } from 'discord.js';
import type { ConfigManager } from '../config/loader.js';

export async function deliverDiscordFile(params: {
  client: Client;
  configManager: ConfigManager;
  currentChannelId: string;
  destination: 'OWNER_DM' | 'CURRENT_CHANNEL' | 'CHANNEL_ID';
  targetChannelId?: string;
  filename: string;
  buffer: Buffer;
  caption: string;
}): Promise<{ ok: true; targetLabel: string } | { ok: false; error: string }> {
  const cfg = params.configManager.get();
  const attachment = new AttachmentBuilder(params.buffer, { name: params.filename });

  try {
    if (params.destination === 'OWNER_DM') {
      if (!cfg.permissions.owner_id) {
        return { ok: false, error: 'owner_id belum diisi di config/permissions.yaml.' };
      }
      const owner = await params.client.users.fetch(cfg.permissions.owner_id);
      await owner.send({ content: params.caption, files: [attachment] });
      return { ok: true, targetLabel: `DM ${cfg.persona.owner_nickname}` };
    }

    const channelId =
      params.destination === 'CURRENT_CHANNEL' ? params.currentChannelId : params.targetChannelId;
    if (!channelId) {
      return { ok: false, error: 'Channel tujuan tidak ditentukan.' };
    }

    const channel = await params.client.channels.fetch(channelId);
    if (!channel?.isTextBased() || !('send' in channel)) {
      return {
        ok: false,
        error: `Channel <#${channelId}> tidak ditemukan atau bukan channel teks.`,
      };
    }

    await channel.send({ content: params.caption, files: [attachment] });
    return { ok: true, targetLabel: `<#${channelId}>` };
  } catch (err) {
    return {
      ok: false,
      error: `Gagal mengirim file ke Discord: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
