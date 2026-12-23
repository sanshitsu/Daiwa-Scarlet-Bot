import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { ConfigManager, loadAppConfig } from '../../src/config/loader.js';
import { ConfigValidationError } from '../../src/core/errors.js';
import { claimOwnerInPermissionsFile } from '../../src/discord/commands/config.command.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('Configuration Loader & Validation', () => {
  it('loads default config/*.yaml cleanly', () => {
    const cfg = loadAppConfig(resolve(process.cwd(), 'config'));
    expect(cfg.persona.name).toBe('Daiwa');
    expect(cfg.persona.tsundere_level).toBe(3);
    expect(cfg.rhythm.timezone).toBe('Asia/Jakarta');
    expect(cfg.models.profiles.chat_agent.chain.length).toBeGreaterThanOrEqual(3);
    expect(cfg.permissions.rate_limits.owner.max_requests).toBeGreaterThan(
      cfg.permissions.rate_limits.guest.max_requests,
    );
  });

  it('rejects invalid YAML values and preserves previous config on hot-reload', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'daiwa-cfg-'));
    tempDirs.push(tmp);
    cpSync(resolve(process.cwd(), 'config'), tmp, { recursive: true });

    const manager = new ConfigManager(tmp);
    expect(manager.get().persona.tsundere_level).toBe(3);

    // Tulis nilai tidak valid (tsundere_level di luar rentang 1..5)
    writeFileSync(join(tmp, 'persona.yaml'), 'tsundere_level: 99\n', 'utf8');
    const reloadResult = manager.reload();
    expect(reloadResult.ok).toBe(false);
    // Konfigurasi valid sebelumnya harus tetap aman
    expect(manager.get().persona.tsundere_level).toBe(3);
  });

  it('enforces DISCORD_TOKEN and DISCORD_CLIENT_ID when requireDiscord=true', () => {
    expect(() => loadEnv({ NODE_ENV: 'test' }, { loadFile: false, requireDiscord: true })).toThrow(
      ConfigValidationError,
    );

    const valid = loadEnv(
      {
        DISCORD_TOKEN: 'dummy-token',
        DISCORD_CLIENT_ID: '123456',
        NODE_ENV: 'test',
      },
      { loadFile: false, requireDiscord: true },
    );
    expect(valid.DISCORD_TOKEN).toBe('dummy-token');
  });

  it('allows claim-owner only once when owner_id is empty, then permanently locks it', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'daiwa-claim-'));
    tempDirs.push(tmp);
    cpSync(resolve(process.cwd(), 'config'), tmp, { recursive: true });

    const permPath = join(tmp, 'permissions.yaml');
    const rawPerm = readFileSync(permPath, 'utf8').replace(/owner_id:\s*".*"/, 'owner_id: ""');
    writeFileSync(permPath, rawPerm, 'utf8');
    const first = claimOwnerInPermissionsFile(permPath, '9876543210');
    expect(first.ok).toBe(true);

    const second = claimOwnerInPermissionsFile(permPath, 'attacker-999');
    expect(second.ok).toBe(false);

    const cfg = loadAppConfig(tmp);
    expect(cfg.permissions.owner_id).toBe('9876543210');
  });
});
