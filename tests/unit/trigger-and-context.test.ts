import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadAppConfig } from '../../src/config/loader.js';
import { isBotNameCalled, stripBotMentions } from '../../src/discord/chat-orchestrator.js';
import { compileDaiwaSystemPrompt } from '../../src/persona/compiler.js';

describe('Discord Mention/Name Triggers & Live Channel Context', () => {
  it('strips both user mentions and managed bot role mentions cleanly', () => {
    expect(stripBotMentions('<@1585330265453240434> halo!', '1585330265453240434', [])).toBe(
      'halo!',
    );
    expect(stripBotMentions('<@!1585330265453240434>', '1585330265453240434', [])).toBe('');
    expect(
      stripBotMentions('<@&999888777> menurutmu gimana?', '1585330265453240434', ['999888777']),
    ).toBe('menurutmu gimana?');
  });

  it('detects when Daiwa is called by name in natural conversation', () => {
    expect(isBotNameCalled('Daiwa menurutmu desain ini gimana?', 'Daiwa')).toBe(true);
    expect(isBotNameCalled('hei scarlet!', 'Daiwa')).toBe(true);
    expect(isBotNameCalled('Halo semua, apa kabar?', 'Daiwa')).toBe(false);
  });

  it('injects live channel conversation context into Daiwa system prompt', () => {
    const cfg = loadAppConfig(resolve(process.cwd(), 'config'));
    const prompt = compileDaiwaSystemPrompt({
      persona: cfg.persona,
      mood: 'SOCIAL_PLAYFUL',
      mode: 'social_multi_user',
      speakerName: 'Budi',
      speakerRole: 'GUEST',
      liveChannelContext:
        '[Andi]: Kita mau bikin poster promo besok\n[Budi]: Warnanya merah atau biru ya?',
      currentTimeIso: '2026-12-23T05:00:00.000Z',
      timezone: cfg.rhythm.timezone,
    });

    expect(prompt).toContain('KONTEKS OBROLAN CHANNEL SAAT INI');
    expect(prompt).toContain('Warnanya merah atau biru ya?');
  });
});
