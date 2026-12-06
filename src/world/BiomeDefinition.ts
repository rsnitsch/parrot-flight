/**
 * Data contract and registry for procedural biomes.
 * Designed in Milestone 3 to power the Jungle world while keeping world generation
 * cleanly decoupled for future biome expansions in Milestone 4.
 */
export interface BiomeTerrainConfig {
  /** Total terrain mesh width/depth in meters (e.g. 840m covering the ~800m playable zone). */
  worldSize: number;
  /** Grid subdivisions along X and Z. */
  segments: number;
  /** Playable half-extent before hard clamping (meters). */
  playableHalfExtent: number;
  /** Radius from origin where gentle turn-back guidance begins (meters). */
  softBoundaryStart: number;
  /** Water surface elevation in world Y meters. */
  waterLevel: number;
  /** Base lowland elevation above water level (meters). */
  baseLandOffset: number;
  /** Primary rolling hill amplitude (meters). */
  hillAmplitude: number;
  /** Primary hill spatial frequency (1 / meters). */
  hillFrequency: number;
  /** Extra rim elevation framing the outer valley perimeter (meters). */
  rimElevation: number;
  /** Base half-width of the winding river channel (meters). */
  riverHalfWidth: number;
  /** Width of the smooth flood-plain transition on either side of the river (meters). */
  riverValleyWidth: number;
  /** Maximum depth of the carved riverbed below waterLevel (meters). */
  riverDepth: number;
  /** Primary river meander amplitude in X (meters). */
  riverMeanderAmplitude: number;
  /** Primary river meander spatial frequency along Z (rad / meter). */
  riverMeanderFrequency: number;
  /** Vertex shading palette (hex strings). */
  colors: {
    riverbed: string;
    sandWet: string;
    sandDry: string;
    lowlandGrass: string;
    jungleRich: string;
    canopyRidge: string;
    steepRock: string;
  };
}

export interface BiomeAtmosphereConfig {
  skyZenithColor: string;
  skyMidColor: string;
  skyHorizonColor: string;
  skyGroundColor: string;
  sunColor: string;
  sunIntensity: number;
  sunDirection: { x: number; y: number; z: number };
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
  fogColor: string;
  fogDensity: number;
}

export interface BiomeFoliageConfig {
  rainforestTreeCount: number;
  palmTreeCount: number;
  bushCount: number;
  rockCount: number;
  trunkColors: string[];
  palmTrunkColors: string[];
  canopyColors: string[];
  palmFrondColors: string[];
  bushColors: string[];
  rockColors: string[];
}

export interface BiomeCollectiblesConfig {
  riverRingCount: number;
  valleyRingCount: number;
  fruitCount: number;
  fruitColors: string[];
}

export interface BiomeDefinition {
  id: string;
  name: string;
  seed: number;
  spawnPosition: { x: number; y: number; z: number };
  terrain: BiomeTerrainConfig;
  atmosphere: BiomeAtmosphereConfig;
  foliage: BiomeFoliageConfig;
  collectibles: BiomeCollectiblesConfig;
}

/**
 * Lightweight registry storing available BiomeDefinitions by ID.
 */
export class BiomeRegistry {
  private readonly biomes = new Map<string, BiomeDefinition>();
  private defaultBiomeId: string | null = null;

  public register(biome: BiomeDefinition, isDefault = false): void {
    this.biomes.set(biome.id, biome);
    if (isDefault || this.defaultBiomeId === null) {
      this.defaultBiomeId = biome.id;
    }
  }

  public get(id: string): BiomeDefinition {
    const found = this.biomes.get(id);
    if (!found) {
      throw new Error(`Unknown biome ID: "${id}"`);
    }
    return found;
  }

  public getDefault(): BiomeDefinition {
    if (!this.defaultBiomeId) {
      throw new Error('BiomeRegistry has no registered biomes');
    }
    return this.get(this.defaultBiomeId);
  }

  public list(): BiomeDefinition[] {
    return Array.from(this.biomes.values());
  }
}
