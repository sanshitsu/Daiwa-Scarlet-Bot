import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SkillRegistry } from '../../src/skills/loader.js';

describe('Bot SkillRegistry (Kyou Copywriting & Humanizer)', () => {
  it('loads all 4 Kyou copywriting & humanizer skills with references', () => {
    const registry = new SkillRegistry(resolve(process.cwd(), 'skills'));
    const names = registry.list().map((s) => s.name);

    expect(names).toContain('kyou-announcement-copywriting');
    expect(names).toContain('kyou-ads-copywriting');
    expect(names).toContain('kyou-product-copywriting');
    expect(names).toContain('humanizer');

    const ann = registry.get('kyou-announcement-copywriting');
    expect(ann?.references).toContain('examples.md');

    const examples = registry.readReference('kyou-announcement-copywriting', 'examples.md');
    expect(examples).toBeTruthy();

    // Blokir path traversal pada readReference
    expect(registry.readReference('kyou-announcement-copywriting', '../../.env')).toBeNull();
  });

  it('auto-matches relevant Kyou copywriting skills and pairs with humanizer', () => {
    const registry = new SkillRegistry(resolve(process.cwd(), 'skills'));

    const ads = registry.matchAutoSkills('Tolong bikinin primary text meta ads untuk figure Miku');
    expect(ads.map((s) => s.name)).toContain('kyou-ads-copywriting');
    expect(ads.map((s) => s.name)).toContain('humanizer');

    const prod = registry.matchAutoSkills('Buatin caption PO Nendoroid Daiwa Scarlet dong');
    expect(prod.map((s) => s.name)).toContain('kyou-product-copywriting');
    expect(prod.map((s) => s.name)).toContain('humanizer');

    const sale = registry.matchAutoSkills('Poles caption sale Nataru Grand Sale H-1');
    expect(sale.map((s) => s.name)).toContain('kyou-announcement-copywriting');
    expect(sale.map((s) => s.name)).toContain('humanizer');

    const unrelated = registry.matchAutoSkills('Hari ini hujan deras banget ya');
    expect(unrelated).toHaveLength(0);
  });
});
