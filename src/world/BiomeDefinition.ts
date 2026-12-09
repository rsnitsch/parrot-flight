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
  giantTreeCount: number;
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
  bananaCount: number;
  fruitColors: string[];
}

export interface BiomeWildlifeConfig {
  flockCount: number;
  birdsPerFlock: number;
  hummingbirdCount: number;
  riverTurtleCount: number;
  capybaraCount: number;
  frogCount: number;
  flockColors: string[];
  hummingbirdColors: string[];
  flowerColors: string[];
}

export interface BiomeDefinition {
  id: string;
  name: string;
  /** Short player-facing biome summary shown in the selection menu. */
  description?: string;
  /** True when the biome is playable; false for prepared future-biome stubs. */
  available?: boolean;
  /** Accent hex color for biome badges in the UI. */
  themeColor?: string;
  seed: number;
  spawnPosition: { x: number; y: number; z: number };
  terrain: BiomeTerrainConfig;
  atmosphere: BiomeAtmosphereConfig;
  foliage: BiomeFoliageConfig;
  collectibles: BiomeCollectiblesConfig;
  wildlife?: BiomeWildlifeConfig;
}

/**
 * Lightweight registry storing available and planned BiomeDefinitions by ID.
 * Enables swapping or adding new biomes (e.g., Coastal Islands, Sunlit Canyon)
 * without modifying the engine or flight physics modules.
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

  public has(id: string): boolean {
    return this.biomes.has(id);
  }

  public get(id: string): BiomeDefinition {
    const found = this.biomes.get(id);
    if (!found) {
      throw new Error(`Unknown biome ID: "${id}"`);
    }
    return found;
  }

  public getDefaultId(): string {
    if (!this.defaultBiomeId) {
      throw new Error('BiomeRegistry has no registered biomes');
    }
    return this.defaultBiomeId;
  }

  public getDefault(): BiomeDefinition {
    return this.get(this.getDefaultId());
  }

  public list(): BiomeDefinition[] {
    return Array.from(this.biomes.values());
  }

  public listAvailable(): BiomeDefinition[] {
    return this.list().filter((biome) => biome.available !== false);
  }
}
