import { describe, expect, it } from 'vitest';
import {
  createInitialSurvivalState,
  DEFAULT_SURVIVAL_CONFIG,
  SurvivalSystem,
} from '../SurvivalSystem.ts';

const FIXED_DT = 1 / 60;

describe('SurvivalSystem', () => {
  it('decays hunger and thirst smoothly over ~2.5-3 minutes and clamps at 0', () => {
    const system = new SurvivalSystem();
    const state = createInitialSurvivalState();

    // After 60 seconds of gliding over land, both hunger and thirst should be partially depleted.
    for (let i = 0; i < 60 * 60; i++) {
      system.step(state, {
        dt: FIXED_DT,
        flappedThisStep: false,
        isOverWater: false,
        heightAboveWater: 15,
      });
    }

    expect(state.hunger).toBeGreaterThan(55);
    expect(state.hunger).toBeLessThan(70);
    expect(state.thirst).toBeGreaterThan(50);
    expect(state.thirst).toBeLessThan(68);
    expect(state.isDrinking).toBe(false);

    // After another 150 seconds (210s total > 165s), both should clamp cleanly at 0.
    for (let i = 0; i < 150 * 60; i++) {
      system.step(state, {
        dt: FIXED_DT,
        flappedThisStep: false,
        isOverWater: false,
        heightAboveWater: 15,
      });
    }

    expect(state.hunger).toBe(0);
    expect(state.thirst).toBe(0);
    expect(state.performanceScale).toBeCloseTo(DEFAULT_SURVIVAL_CONFIG.minPerformanceScale, 5);
  });

  it('increases hunger and thirst decay when flapping frequently', () => {
    const system = new SurvivalSystem();
    const glideState = createInitialSurvivalState();
    const flapState = createInitialSurvivalState();

    // Simulate 30 seconds, flapping twice per second in flapState.
    for (let i = 0; i < 30 * 60; i++) {
      const flapped = i % 30 === 0;
      system.step(glideState, {
        dt: FIXED_DT,
        flappedThisStep: false,
        isOverWater: false,
        heightAboveWater: 15,
      });
      system.step(flapState, {
        dt: FIXED_DT,
        flappedThisStep: flapped,
        isOverWater: false,
        heightAboveWater: 15,
      });
    }

    expect(flapState.hunger).toBeLessThan(glideState.hunger - 5);
    expect(flapState.thirst).toBeLessThan(glideState.thirst - 5);
  });

  it('refills hunger by +30 for fruit and +40 for banana, clamped to 100', () => {
    const system = new SurvivalSystem();
    const state = createInitialSurvivalState();
    state.hunger = 20;

    system.feed(state, 'fruit');
    expect(state.hunger).toBe(50);

    system.feed(state, 'banana');
    expect(state.hunger).toBe(90);

    system.feed(state, 'fruit');
    expect(state.hunger).toBe(100);
  });

  it('refills thirst and sets isDrinking only when skimming low over water (<= 3.5m)', () => {
    const system = new SurvivalSystem();
    const state = createInitialSurvivalState();
    state.thirst = 40;

    // Flying high over water does not drink.
    system.step(state, {
      dt: 0.5,
      flappedThisStep: false,
      isOverWater: true,
      heightAboveWater: 6.0,
    });
    expect(state.isDrinking).toBe(false);
    expect(state.thirst).toBeLessThan(40);

    // Flying low over land does not drink.
    const thirstBeforeLand = state.thirst;
    system.step(state, {
      dt: 0.5,
      flappedThisStep: false,
      isOverWater: false,
      heightAboveWater: 1.5,
    });
    expect(state.isDrinking).toBe(false);
    expect(state.thirst).toBeLessThan(thirstBeforeLand);

    // Skimming low over water (<= 3.5m) refills thirst smoothly and sets isDrinking.
    const thirstBeforeDrink = state.thirst;
    system.step(state, {
      dt: 0.5,
      flappedThisStep: false,
      isOverWater: true,
      heightAboveWater: 2.5,
    });
    expect(state.isDrinking).toBe(true);
    expect(state.thirst).toBeGreaterThan(thirstBeforeDrink + 15);

    // Once full (100), isDrinking becomes false on subsequent ticks.
    state.thirst = 100;
    system.step(state, {
      dt: 0.1,
      flappedThisStep: false,
      isOverWater: true,
      heightAboveWater: 2.0,
    });
    expect(state.thirst).toBe(100);
    expect(state.isDrinking).toBe(false);
  });

  it('keeps performanceScale at 1.0 above 25, scales linearly below 25, and floors at 0.65', () => {
    const system = new SurvivalSystem();
    const state = createInitialSurvivalState();

    // Above 25 -> 1.0
    state.hunger = 25;
    state.thirst = 80;
    system.step(state, {
      dt: 0,
      flappedThisStep: false,
      isOverWater: false,
      heightAboveWater: 10,
    });
    expect(state.performanceScale).toBe(1.0);

    // Halfway between 0 and 25 (12.5) -> 0.65 + 0.35 * 0.5 = 0.825
    state.hunger = 12.5;
    state.thirst = 90;
    system.step(state, {
      dt: 0,
      flappedThisStep: false,
      isOverWater: false,
      heightAboveWater: 10,
    });
    expect(state.performanceScale).toBeCloseTo(0.825, 5);

    // Driven by whichever vital is lower (thirst = 0 -> 0.65)
    state.hunger = 100;
    state.thirst = 0;
    system.step(state, {
      dt: 0,
      flappedThisStep: false,
      isOverWater: false,
      heightAboveWater: 10,
    });
    expect(state.performanceScale).toBeCloseTo(0.65, 5);
  });

  it('refills thirst and sets isDrinking when standing near the river shoreline', () => {
    const system = new SurvivalSystem();
    const state = createInitialSurvivalState();
    state.thirst = 50;

    system.step(state, {
      dt: 0.5,
      flappedThisStep: false,
      isOverWater: false,
      heightAboveWater: 1.0,
      isNearShoreline: true,
    });

    expect(state.isDrinking).toBe(true);
    expect(state.thirst).toBeGreaterThan(65);
  });

  it('scales hunger and thirst decay proportionally with decayMultiplier (perched 0.25 < walking 0.5 < flying 1.0)', () => {
    const system = new SurvivalSystem();
    const perched = createInitialSurvivalState();
    const walking = createInitialSurvivalState();
    const flying = createInitialSurvivalState();

    system.step(perched, {
      dt: 10,
      flappedThisStep: false,
      isOverWater: false,
      heightAboveWater: 15,
      decayMultiplier: 0.25,
    });
    system.step(walking, {
      dt: 10,
      flappedThisStep: false,
      isOverWater: false,
      heightAboveWater: 15,
      decayMultiplier: 0.5,
    });
    system.step(flying, {
      dt: 10,
      flappedThisStep: false,
      isOverWater: false,
      heightAboveWater: 15,
      decayMultiplier: 1.0,
    });

    expect(perched.hunger).toBeGreaterThan(walking.hunger);
    expect(walking.hunger).toBeGreaterThan(flying.hunger);
    expect(perched.thirst).toBeGreaterThan(walking.thirst);
    expect(walking.thirst).toBeGreaterThan(flying.thirst);
  });
});
