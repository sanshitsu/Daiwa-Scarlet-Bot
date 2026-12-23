import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { z } from 'zod';
import { ConfigValidationError } from '../core/errors.js';
import {
  type AppConfig,
  modelsConfigSchema,
  permissionsConfigSchema,
  personaConfigSchema,
  rhythmConfigSchema,
} from './schemas.js';

function loadYamlFile<T extends z.ZodTypeAny>(filePath: string, schema: T): z.infer<T> {
  let rawText: string;
  try {
    rawText = readFileSync(filePath, 'utf8');
  } catch (err) {
    throw new ConfigValidationError(filePath, [
      `Gagal membaca file: ${err instanceof Error ? err.message : String(err)}`,
    ]);
  }

  let parsedYaml: unknown;
  try {
    parsedYaml = parseYaml(rawText);
  } catch (err) {
    throw new ConfigValidationError(filePath, [
      `Sintaks YAML tidak valid: ${err instanceof Error ? err.message : String(err)}`,
    ]);
  }

  const result = schema.safeParse(parsedYaml);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => {
      const keyPath = issue.path.length > 0 ? issue.path.join('.') : '(root)';
      return `${keyPath}: ${issue.message}`;
    });
    throw new ConfigValidationError(filePath, issues);
  }

  return result.data;
}

export function loadAppConfig(configDir = resolve(process.cwd(), 'config')): AppConfig {
  return {
    persona: loadYamlFile(resolve(configDir, 'persona.yaml'), personaConfigSchema),
    rhythm: loadYamlFile(resolve(configDir, 'rhythm.yaml'), rhythmConfigSchema),
    models: loadYamlFile(resolve(configDir, 'models.yaml'), modelsConfigSchema),
    permissions: loadYamlFile(resolve(configDir, 'permissions.yaml'), permissionsConfigSchema),
  };
}

export class ConfigManager {
  private current: AppConfig;
  private readonly configDir: string;
  private lastLoadedAt: Date;

  constructor(configDir = resolve(process.cwd(), 'config')) {
    this.configDir = configDir;
    this.current = loadAppConfig(configDir);
    this.lastLoadedAt = new Date();
  }

  public get(): AppConfig {
    return this.current;
  }

  public getLastLoadedAt(): Date {
    return this.lastLoadedAt;
  }

  public reload(): { ok: true; loadedAt: Date } | { ok: false; error: string } {
    try {
      const next = loadAppConfig(this.configDir);
      this.current = next;
      this.lastLoadedAt = new Date();
      return { ok: true, loadedAt: this.lastLoadedAt };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
