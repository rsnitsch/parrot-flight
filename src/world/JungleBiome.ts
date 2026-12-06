import { BiomeRegistry, type BiomeDefinition } from './BiomeDefinition.ts';

/**
 * Phase 1 Tropical Jungle Biome preset:
 * Lush rolling emerald hills, a winding turquoise river valley with warm sandy
 * banks, dense rainforest & coconut palm groves, golden sunlight, and soft mist.
 */
export const JUNGLE_BIOME: Readonly<BiomeDefinition> = {
  id: 'jungle',
  name: 'Tropical Jungle',
  seed: 202603,
  spawnPosition: { x: 0, y: 20, z: 110 },
  terrain: {
    worldSize: 860,
    segments: 128,
    playableHalfExtent: 395,
    softBoundaryStart: 330,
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
    fogDensity: 0.0019,
  },
  foliage: {
    rainforestTreeCount: 560,
    palmTreeCount: 190,
    bushCount: 720,
    rockCount: 240,
    trunkColors: ['#6b4a32', '#5c3f2b', '#7a563b', '#634632'],
    palmTrunkColors: ['#8c6b48', '#9b7852', '#7d5e3f'],
    canopyColors: ['#258039', '#2e9440', '#3ca646', '#1e6e32', '#4db548'],
    palmFrondColors: ['#3ca842', '#4eba49', '#2f9439', '#64c44b'],
    bushColors: ['#34963f', '#46ad47', '#298237', '#58bd4c'],
    rockColors: ['#7d796d', '#8c877a', '#6b685e', '#969081'],
  },
  collectibles: {
    riverRingCount: 16,
    valleyRingCount: 12,
    fruitCount: 36,
    fruitColors: ['#ff8c24', '#ff5263', '#ffd426', '#f72585'],
  },
};

export function createDefaultBiomeRegistry(): BiomeRegistry {
  const registry = new BiomeRegistry();
  registry.register(JUNGLE_BIOME, true);
  return registry;
}
