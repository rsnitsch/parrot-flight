import { BiomeRegistry, type BiomeDefinition } from './BiomeDefinition.ts';

/**
 * Phase 1 Tropical Jungle Biome preset:
 * Lush rolling emerald hills, a winding turquoise river valley with warm sandy
 * banks, dense rainforest & coconut palm groves, golden sunlight, and soft mist.
 */
export const JUNGLE_BIOME: Readonly<BiomeDefinition> = {
  id: 'jungle',
  name: 'Tropical Jungle',
  description: 'Lush emerald hills, winding turquoise river, and dense rainforest groves.',
  available: true,
  themeColor: '#2ea84e',
  seed: 202603,
  spawnPosition: { x: 0, y: 20, z: 110 },
  terrain: {
    worldSize: 1720,
    segments: 192,
    playableHalfExtent: 850,
    softBoundaryStart: 838,
    waterLevel: 2.5,
    baseLandOffset: 2.2,
    hillAmplitude: 34,
    hillFrequency: 0.0046,
    rimElevation: 26,
    riverHalfWidth: 19,
    riverValleyWidth: 68,
    riverDepth: 3.1,
    riverMeanderAmplitude: 92,
    riverMeanderFrequency: 0.0082,
    colors: {
      riverbed: '#1b5f59',
      sandWet: '#c7aa67',
      sandDry: '#e2c985',
      lowlandGrass: '#52ab44',
      jungleRich: '#2d7f39',
      canopyRidge: '#6eb544',
      steepRock: '#6f6959',
    },
  },
  atmosphere: {
    skyZenithColor: '#1f7fb8',
    skyMidColor: '#5ec9e6',
    skyHorizonColor: '#d8f4e8',
    skyGroundColor: '#5fa88e',
    sunColor: '#fff2cf',
    sunIntensity: 1.9,
    sunDirection: { x: 0.52, y: 0.74, z: 0.42 },
    hemiSkyColor: '#ccf2ff',
    hemiGroundColor: '#2f6d3d',
    hemiIntensity: 0.9,
    fogColor: '#bfeadf',
    fogDensity: 0.0011,
  },
  foliage: {
    rainforestTreeCount: 1350,
    palmTreeCount: 420,
    giantTreeCount: 48,
    bushCount: 1600,
    rockCount: 520,
    trunkColors: ['#6b4a32', '#5c3f2b', '#7a563b', '#634632'],
    palmTrunkColors: ['#8c6b48', '#9b7852', '#7d5e3f'],
    canopyColors: ['#258039', '#2e9440', '#3ca646', '#1e6e32', '#4db548'],
    palmFrondColors: ['#3ca842', '#4eba49', '#2f9439', '#64c44b'],
    bushColors: ['#34963f', '#46ad47', '#298237', '#58bd4c'],
    rockColors: ['#7d796d', '#8c877a', '#6b685e', '#969081'],
  },
  collectibles: {
    riverRingCount: 26,
    valleyRingCount: 18,
    fruitCount: 54,
    bananaCount: 28,
    fruitColors: ['#ff8c24', '#ff5263', '#ffd426', '#f72585'],
  },
  wildlife: {
    flockCount: 3,
    birdsPerFlock: 7,
    hummingbirdCount: 12,
    riverTurtleCount: 6,
    capybaraCount: 6,
    frogCount: 4,
    flockColors: ['#1ec8c8', '#ff6e40', '#ffd23f', '#f43f5e', '#38bdf8'],
    hummingbirdColors: ['#10b981', '#06b6d4', '#14b8a6', '#22c55e', '#0ea5e9'],
    flowerColors: ['#ec4899', '#fb7185', '#facc15', '#ff6b6b', '#f472b6'],
  },
};

/**
 * Prepared Phase 2 biome stub: sunny turquoise archipelago with palm atolls.
 * Registered with `available: false` to validate plug-and-play BiomeRegistry
 * extensibility without modifying engine or flight physics modules.
 */
export const COASTAL_ISLANDS_BIOME_STUB: Readonly<BiomeDefinition> = {
  ...JUNGLE_BIOME,
  id: 'coastal_islands',
  name: 'Coral Islands',
  description: 'Sun-drenched turquoise lagoons and sandy palm atolls (Phase 2).',
  available: false,
  themeColor: '#06b6d4',
  seed: 202604,
};

/**
 * Prepared Phase 2 biome stub: warm red-rock mesas and winding desert river gorge.
 */
export const SUNLIT_CANYON_BIOME_STUB: Readonly<BiomeDefinition> = {
  ...JUNGLE_BIOME,
  id: 'sunlit_canyon',
  name: 'Sunlit Canyon',
  description: 'Golden sandstone arches and soaring desert thermals (Phase 2).',
  available: false,
  themeColor: '#f59e0b',
  seed: 202605,
};

export function createDefaultBiomeRegistry(): BiomeRegistry {
  const registry = new BiomeRegistry();
  registry.register(JUNGLE_BIOME, true);
  registry.register(COASTAL_ISLANDS_BIOME_STUB, false);
  registry.register(SUNLIT_CANYON_BIOME_STUB, false);
  return registry;
}
