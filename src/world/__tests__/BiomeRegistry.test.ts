import { describe, expect, it } from 'vitest';
import { BiomeRegistry } from '../BiomeDefinition.ts';
import {
  COASTAL_ISLANDS_BIOME_STUB,
  JUNGLE_BIOME,
  SUNLIT_CANYON_BIOME_STUB,
  createDefaultBiomeRegistry,
} from '../JungleBiome.ts';

describe('BiomeRegistry (Milestone 4 biome readiness)', () => {
  it('registers Tropical Jungle as the default playable biome alongside future biome stubs', () => {
    const registry = createDefaultBiomeRegistry();

    expect(registry.getDefaultId()).toBe('jungle');
    expect(registry.getDefault()).toBe(JUNGLE_BIOME);
    expect(registry.has('jungle')).toBe(true);
    expect(registry.has(COASTAL_ISLANDS_BIOME_STUB.id)).toBe(true);
    expect(registry.has(SUNLIT_CANYON_BIOME_STUB.id)).toBe(true);

    const allBiomes = registry.list();
    expect(allBiomes.length).toBeGreaterThanOrEqual(3);

    const playableBiomes = registry.listAvailable();
    expect(playableBiomes.map((b) => b.id)).toEqual(['jungle']);
  });

  it('allows registering and selecting a new custom biome without modifying engine code', () => {
    const registry = new BiomeRegistry();
    registry.register(JUNGLE_BIOME, true);

    const customCoral = {
      ...COASTAL_ISLANDS_BIOME_STUB,
      available: true,
    };
    registry.register(customCoral, false);

    expect(registry.get('coastal_islands').available).toBe(true);
    expect(registry.listAvailable().map((b) => b.id)).toEqual(['jungle', 'coastal_islands']);
  });

  it('throws a clear error when requesting an unknown biome ID', () => {
    const registry = createDefaultBiomeRegistry();
    expect(() => registry.get('non_existent_biome')).toThrow(/Unknown biome ID/);
  });
});
