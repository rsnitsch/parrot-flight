export type FoodKind = 'fruit' | 'banana';

export interface SurvivalState {
  /** Current hunger level in [0, 100], where 100 is completely full. */
  hunger: number;
  /** Current thirst level in [0, 100], where 100 is completely hydrated. */
  thirst: number;
  /** True while actively refilling thirst by skimming low over water. */
  isDrinking: boolean;
  /** Kid-friendly flight performance multiplier in [0.65, 1.0]. */
  performanceScale: number;
}

export interface SurvivalConfig {
  /** Base hunger decay per second (~2.75 min from 100 to 0). */
  baseHungerDecayPerSec: number;
  /** Base thirst decay per second (~2.58 min from 100 to 0). */
  baseThirstDecayPerSec: number;
  /** Extra hunger cost applied on each flap step. */
  flapHungerCost: number;
  /** Extra thirst cost applied on each flap step. */
  flapThirstCost: number;
  /** Hunger restored when eating a tropical fruit. */
  fruitHungerRefill: number;
  /** Hunger restored when eating a jungle banana. */
  bananaHungerRefill: number;
  /** Thirst restored per second while skimming low over water. */
  thirstRefillPerSec: number;
  /** Maximum altitude above water surface (in meters) to drink while skimming. */
  maxDrinkAltitude: number;
  /** Threshold below which performance gently scales down. */
  lowThreshold: number;
  /** Minimum performance scale at 0 hunger/thirst (guarantees no stall). */
  minPerformanceScale: number;
}

export interface SurvivalStepInput {
  /** Fixed simulation step duration in seconds. */
  dt: number;
  /** True if the bird flapped during this simulation step. */
  flappedThisStep: boolean;
  /** True if the bird is currently positioned over river water. */
  isOverWater: boolean;
  /** Bird altitude above the water surface in meters. */
  heightAboveWater: number;
  /** True when standing near the river shoreline while grounded. */
  isNearShoreline?: boolean;
  /** Optional debug multiplier for hunger/thirst decay rates (defaults to 1). */
  decayMultiplier?: number;
}

export const DEFAULT_SURVIVAL_CONFIG: Readonly<SurvivalConfig> = {
  baseHungerDecayPerSec: 100 / 165,
  baseThirstDecayPerSec: 100 / 155,
  flapHungerCost: 0.22,
  flapThirstCost: 0.26,
  fruitHungerRefill: 30,
  bananaHungerRefill: 40,
  thirstRefillPerSec: 38,
  maxDrinkAltitude: 3.5,
  lowThreshold: 25,
  minPerformanceScale: 0.65,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function createInitialSurvivalState(): SurvivalState {
  return {
    hunger: 100,
    thirst: 100,
    isDrinking: false,
    performanceScale: 1.0,
  };
}

/**
 * Pure, kid-friendly Hunger & Thirst simulation.
 * Gently slows flight speed and flap lift when neglected (< 25%) down to a
 * safe 65% floor without ever causing a stall or crash.
 */
export class SurvivalSystem {
  private readonly config: SurvivalConfig;

  constructor(overrides?: Partial<SurvivalConfig>) {
    this.config = {
      ...DEFAULT_SURVIVAL_CONFIG,
      ...overrides,
    };
  }

  public getConfig(): Readonly<SurvivalConfig> {
    return this.config;
  }

  /**
   * Advances hunger/thirst decay, river-skimming hydration, and performance scaling.
   */
  public step(state: SurvivalState, input: Readonly<SurvivalStepInput>): void {
    const cfg = this.config;
    const dt = Math.max(0, input.dt);
    const decayMult = Math.max(0, input.decayMultiplier ?? 1);

    // 1. Hunger decay (+ slight extra effort on flap).
    let hungerDrain = cfg.baseHungerDecayPerSec * dt;
    if (input.flappedThisStep) {
      hungerDrain += cfg.flapHungerCost;
    }
    state.hunger = clamp(state.hunger - hungerDrain * decayMult, 0, 100);

    // 2. Thirst refill while skimming low over water or standing by the shoreline, otherwise gradual decay.
    const canDrink =
      (input.isOverWater && input.heightAboveWater <= cfg.maxDrinkAltitude) ||
      Boolean(input.isNearShoreline);
    if (canDrink) {
      const wasBelowFull = state.thirst < 99.9;
      state.thirst = clamp(state.thirst + cfg.thirstRefillPerSec * dt, 0, 100);
      state.isDrinking = wasBelowFull;
    } else {
      let thirstDrain = cfg.baseThirstDecayPerSec * dt;
      if (input.flappedThisStep) {
        thirstDrain += cfg.flapThirstCost;
      }
      state.thirst = clamp(state.thirst - thirstDrain * decayMult, 0, 100);
      state.isDrinking = false;
    }

    // 3. Kid-friendly performance scaling.
    state.performanceScale = this.computePerformanceScale(state.hunger, state.thirst);
  }

  /**
   * Refills hunger when eating a tropical fruit or jungle banana.
   */
  public feed(state: SurvivalState, kind: FoodKind): void {
    const refill =
      kind === 'banana' ? this.config.bananaHungerRefill : this.config.fruitHungerRefill;
    state.hunger = clamp(state.hunger + refill, 0, 100);
    state.performanceScale = this.computePerformanceScale(state.hunger, state.thirst);
  }

  private computePerformanceScale(hunger: number, thirst: number): number {
    const cfg = this.config;
    const limiting = Math.min(hunger, thirst);
    if (limiting >= cfg.lowThreshold) {
      return 1.0;
    }
    const t = clamp(limiting / Math.max(0.001, cfg.lowThreshold), 0, 1);
    return cfg.minPerformanceScale + (1 - cfg.minPerformanceScale) * t;
  }
}
