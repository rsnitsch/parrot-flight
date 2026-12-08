import { describe, expect, it } from 'vitest';
import { createFlightConfig } from '../FlightConfig.ts';
import { FlightDynamics, type FlightControlInput } from '../FlightDynamics.ts';
import { createInitialFlightState } from '../FlightState.ts';

const FIXED_DT = 1 / 60;

function neutralInput(overrides?: Partial<FlightControlInput>): FlightControlInput {
  return {
    steer: 0,
    pitch: 0,
    flapPressed: false,
    flapJustPressed: false,
    flapStrength: 0,
    ...overrides,
  };
}

describe('FlightDynamics', () => {
  it('never stalls even during prolonged steep climbs', () => {
    const config = createFlightConfig();
    const dynamics = new FlightDynamics(config);
    const state = createInitialFlightState({ x: 0, y: 15, z: 0 }, config.cruiseSpeed);

    // Hold full climb input for 6 seconds.
    for (let i = 0; i < 360; i++) {
      dynamics.step(state, neutralInput({ pitch: 1 }), FIXED_DT);
      expect(state.speed).toBeGreaterThanOrEqual(config.minSpeed);
      expect(state.speed).toBeLessThanOrEqual(config.maxSpeed);
    }

    expect(state.position.y).toBeGreaterThan(15);
  });

  it('adds vertical lift and forward speed boost on flap and enforces cooldown', () => {
    const config = createFlightConfig();
    const dynamics = new FlightDynamics(config);
    const state = createInitialFlightState({ x: 0, y: 15, z: 0 }, config.cruiseSpeed);

    const speedBefore = state.speed;
    dynamics.step(
      state,
      neutralInput({ flapPressed: true, flapJustPressed: true, flapStrength: 1 }),
      FIXED_DT,
    );

    expect(state.flappedThisStep).toBe(true);
    expect(state.verticalBoost).toBeGreaterThan(4);
    expect(state.speed).toBeGreaterThan(speedBefore + 2);
    expect(state.flapCooldown).toBeGreaterThan(0);

    // Immediate second flap on the very next frame should be blocked by cooldown.
    const boostAfterFirst = state.verticalBoost;
    dynamics.step(
      state,
      neutralInput({ flapPressed: true, flapJustPressed: true, flapStrength: 1 }),
      FIXED_DT,
    );
    expect(state.flappedThisStep).toBe(false);
    expect(state.verticalBoost).toBeLessThanOrEqual(boostAfterFirst);
  });

  it('scales flap lift with analog trigger strength above minFlapStrength', () => {
    const config = createFlightConfig();
    const dynamics = new FlightDynamics(config);

    const lightState = createInitialFlightState({ x: 0, y: 15, z: 0 }, config.cruiseSpeed);
    dynamics.step(
      lightState,
      neutralInput({ flapPressed: true, flapJustPressed: true, flapStrength: 0.3 }),
      FIXED_DT,
    );

    const fullState = createInitialFlightState({ x: 0, y: 15, z: 0 }, config.cruiseSpeed);
    dynamics.step(
      fullState,
      neutralInput({ flapPressed: true, flapJustPressed: true, flapStrength: 1.0 }),
      FIXED_DT,
    );

    expect(lightState.verticalBoost).toBeGreaterThan(0);
    expect(fullState.verticalBoost).toBeGreaterThan(lightState.verticalBoost);
    expect(fullState.speed).toBeGreaterThan(lightState.speed);
  });

  it('banks into turns and smoothly auto-levels roll when stick is centered', () => {
    const config = createFlightConfig();
    const dynamics = new FlightDynamics(config);
    const state = createInitialFlightState({ x: 0, y: 15, z: 0 }, config.cruiseSpeed);

    // Steer right for 0.5 seconds.
    for (let i = 0; i < 30; i++) {
      dynamics.step(state, neutralInput({ steer: 1 }), FIXED_DT);
    }

    expect(state.yaw).toBeLessThan(-0.3);
    expect(state.roll).toBeLessThan(-0.4);

    // Release stick for 1.5 seconds and verify auto-leveling back toward 0 roll.
    for (let i = 0; i < 90; i++) {
      dynamics.step(state, neutralInput(), FIXED_DT);
    }

    expect(Math.abs(state.roll)).toBeLessThan(0.02);
  });

  it('accelerates in a dive and enters gliding/diving attitude', () => {
    const config = createFlightConfig();
    const dynamics = new FlightDynamics(config);
    const state = createInitialFlightState({ x: 0, y: 40, z: 0 }, config.cruiseSpeed);

    for (let i = 0; i < 60; i++) {
      dynamics.step(state, neutralInput({ pitch: -1 }), FIXED_DT);
    }

    expect(state.isDiving).toBe(true);
    expect(state.isGliding).toBe(true);
    expect(state.speed).toBeGreaterThan(config.cruiseSpeed + 2);
  });

  it('performs a soft upward bounce on ground contact without crashing', () => {
    const config = createFlightConfig();
    const dynamics = new FlightDynamics(config);
    const state = createInitialFlightState({ x: 0, y: 2.0, z: 0 }, config.cruiseSpeed);

    let bounced = false;
    for (let i = 0; i < 60; i++) {
      dynamics.step(state, neutralInput({ pitch: -1 }), FIXED_DT, 0);
      expect(state.position.y).toBeGreaterThanOrEqual(config.minAltitude);
      if (state.bouncedThisStep) {
        bounced = true;
        expect(state.pitch).toBeGreaterThanOrEqual(config.bounceMinPitchRad);
        expect(state.verticalBoost).toBeGreaterThanOrEqual(config.bounceUpwardBoost);
        expect(state.bounceGraceTimer).toBeGreaterThan(0);
        break;
      }
    }

    expect(bounced).toBe(true);
  });

  it('keeps the bird within arena bounds and below maxAltitude', () => {
    const config = createFlightConfig({ arenaHalfExtent: 50, maxAltitude: 30 });
    const dynamics = new FlightDynamics(config);
    const state = createInitialFlightState({ x: 0, y: 25, z: -45 }, config.maxSpeed);

    for (let i = 0; i < 120; i++) {
      dynamics.step(state, neutralInput({ pitch: 1 }), FIXED_DT);
      expect(state.position.y).toBeLessThanOrEqual(config.maxAltitude);
      expect(Math.abs(state.position.x)).toBeLessThanOrEqual(config.arenaHalfExtent);
      expect(Math.abs(state.position.z)).toBeLessThanOrEqual(config.arenaHalfExtent);
    }
  });

  it('reduces cruise speed and flap lift at performanceScale 0.65 while never stalling', () => {
    const config = createFlightConfig();
    const dynamics = new FlightDynamics(config);
    const scale = 0.65;

    // Compare flap lift at full performance vs 0.65 performance.
    const fullFlapState = createInitialFlightState({ x: 0, y: 15, z: 0 }, config.cruiseSpeed);
    dynamics.step(
      fullFlapState,
      neutralInput({ flapPressed: true, flapJustPressed: true, flapStrength: 1 }),
      FIXED_DT,
      0,
      1.0,
    );

    const tiredFlapState = createInitialFlightState(
      { x: 0, y: 15, z: 0 },
      config.cruiseSpeed * scale,
    );
    dynamics.step(
      tiredFlapState,
      neutralInput({ flapPressed: true, flapJustPressed: true, flapStrength: 1 }),
      FIXED_DT,
      0,
      scale,
    );

    expect(tiredFlapState.verticalBoost).toBeLessThan(fullFlapState.verticalBoost * 0.5);
    expect(tiredFlapState.speed).toBeLessThan(fullFlapState.speed);
    expect(tiredFlapState.flapCooldown).toBeCloseTo(config.flapCooldown + 2.0, 5);
    expect(fullFlapState.flapCooldown).toBeCloseTo(config.flapCooldown, 5);

    // Hold prolonged steep climb at performanceScale = 0.65 and verify no stall.
    const climbState = createInitialFlightState(
      { x: 0, y: 15, z: 0 },
      config.cruiseSpeed * scale,
    );
    const minScaledSpeed = config.minSpeed * scale;
    for (let i = 0; i < 360; i++) {
      dynamics.step(climbState, neutralInput({ pitch: 1 }), FIXED_DT, 0, scale);
      expect(climbState.speed).toBeGreaterThanOrEqual(minScaledSpeed);
      expect(climbState.speed).toBeGreaterThan(0);
    }
    expect(climbState.speed).toBeLessThan(config.cruiseSpeed);
  });
});
