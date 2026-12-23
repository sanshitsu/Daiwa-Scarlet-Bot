import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadAppConfig } from '../../src/config/loader.js';
import { compileDaiwaSystemPrompt } from '../../src/persona/compiler.js';
import { calculateWcagContrast, GRAPHIC_DESIGN_SPECS } from '../../src/tools/design.tool.js';

describe('Graphic Design Skill & Work Hours (09:00–19:00 WIB)', () => {
  it('loads Owner work hours 09:00-19:00 WIB and aligned rhythm schedule', () => {
    const cfg = loadAppConfig(resolve(process.cwd(), 'config'));
    expect(cfg.rhythm.work_hours.start).toBe('09:00');
    expect(cfg.rhythm.work_hours.end).toBe('19:00');
    expect(cfg.rhythm.schedule.morning_briefing).toBe('08:50');
    expect(cfg.rhythm.schedule.evening_review).toBe('19:00');
    expect(cfg.models.profiles.creative_studio.chain.length).toBeGreaterThanOrEqual(2);
  });

  it('computes WCAG 2.1 contrast ratios accurately', () => {
    const blackOnWhite = calculateWcagContrast('#000000', '#FFFFFF');
    expect(blackOnWhite.ok).toBe(true);
    if (blackOnWhite.ok) {
      expect(blackOnWhite.ratio).toBe(21);
      expect(blackOnWhite.aaaNormal).toBe(true);
    }

    const lowContrast = calculateWcagContrast('#CCCCCC', '#FFFFFF');
    expect(lowContrast.ok).toBe(true);
    if (lowContrast.ok) {
      expect(lowContrast.aaNormal).toBe(false);
      expect(lowContrast.aaLarge).toBe(false);
    }

    const invalid = calculateWcagContrast('red', '#FFFFFF');
    expect(invalid.ok).toBe(false);
  });

  it('provides industry standard canvas specs and injects creative_director + work hours into system prompt', () => {
    expect(GRAPHIC_DESIGN_SPECS.some((s) => s.key === 'ig_feed')).toBe(true);
    expect(GRAPHIC_DESIGN_SPECS.some((s) => s.key === 'print_a4')).toBe(true);

    const cfg = loadAppConfig(resolve(process.cwd(), 'config'));
    const prompt = compileDaiwaSystemPrompt({
      persona: cfg.persona,
      mood: 'ENERGETIC',
      mode: 'creative_director',
      speakerName: 'Rivaldo',
      speakerRole: 'OWNER',
      currentTimeIso: '2026-12-23T03:00:00.000Z',
      timezone: cfg.rhythm.timezone,
      workHours: cfg.rhythm.work_hours,
    });

    expect(prompt).toContain('CREATIVE DIRECTOR & SENIOR GRAPHIC DESIGNER');
    expect(prompt).toContain('09:00 – 19:00 WIB');
  });
});
