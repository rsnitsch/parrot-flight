import { describe, expect, it } from 'vitest';
import {
  CollisionResolver,
  type TreeCollider,
} from '../CollisionResolver.ts';
import { createFlightConfig } from '../FlightConfig.ts';
import { FlightDynamics } from '../FlightDynamics.ts';
import {
  createInitialFlightState,
  type PerchSpot,
  type Vec3,
} from '../FlightState.ts';
import {
  LocomotionController,
  type LocomotionControlInput,
  type WorldLocomotionQuery,
} from '../LocomotionController.ts';

function makeInput(overrides?: Partial<LocomotionControlInput>): LocomotionControlInput {
  return {
    steer: 0,
    pitch: 0,
    moveForward: 0,
    flapPressed: false,
    flapJustPressed: false,
    flapStrength: 0,
    landPressed: false,
    landJustPressed: false,
    ...overrides,
  };
}

function makeWorld(options?: {
  terrainHeight?: (x: number, z: number) => number;
  isWaterAt?: (x: number, z: number) => boolean;
  waterLevel?: number;
  obstacles?: TreeCollider[];
  perches?: PerchSpot[];
}): WorldLocomotionQuery {
  const obstacles = options?.obstacles ?? [];
  const perches = options?.perches ?? [];
  return {
    sampleTerrainHeight: options?.terrainHeight ?? (() => 2.0),
    sampleTerrainNormal: (_x: number, _z: number, out: Vec3) => {
      out.x = 0;
      out.y = 1;
      out.z = 0;
      return out;
    },
    getWaterLevel: () => options?.waterLevel ?? 0,
    isWaterAt: options?.isWaterAt ?? (() => false),
    queryObstacles: (_x: number, _z: number, _r: number, out: TreeCollider[]) => {
      for (let i = 0; i < obstacles.length; i++) {
        out[i] = obstacles[i];
      }
      return obstacles.length;
    },
    queryPerches: (_x: number, _z: number, _r: number, out: PerchSpot[]) => {
      for (let i = 0; i < perches.length; i++) {
        out[i] = perches[i];
      }
      return perches.length;
    },
  };
}

describe('LocomotionController', () => {
  const dt = 1 / 60;

  it('lands smoothly on dry terrain when slowed below maxLandingSpeed with landPressed, leveling pitch/roll without bounce', () => {
    const config = createFlightConfig();
    const dynamics = new FlightDynamics(config);
    const resolver = new CollisionResolver();
    const controller = new LocomotionController();
    const world = makeWorld({ terrainHeight: () => 2.0 });

    const state = createInitialFlightState({ x: 0, y: 3.8, z: 0 }, 5.0);
    state.pitch = -0.25;
    state.roll = 0.35;

    const col = controller.step(
      state,
      makeInput({ landPressed: true, landJustPressed: true }),
      dynamics,
      resolver,
      world,
      dt,
    );

    expect(col).toBeNull();
    expect(state.mode).toBe('walking');
    expect(state.landedThisStep).toBe(true);
    expect(state.bouncedThisStep).toBe(false);

    // Step for 1 second so pitch, roll, and standing height settle cleanly.
    for (let i = 0; i < 60; i++) {
      controller.step(state, makeInput(), dynamics, resolver, world, dt);
    }

    expect(state.mode).toBe('walking');
    expect(Math.abs(state.pitch)).toBeLessThan(0.01);
    expect(Math.abs(state.roll)).toBeLessThan(0.01);
    expect(state.position.y).toBeCloseTo(2.0 + controller.getConfig().groundStandHeight, 2);
  });

  it('requires braking below maxLandingSpeed before allowing ground landing or branch perching', () => {
    const config = createFlightConfig();
    const dynamics = new FlightDynamics(config);
    const resolver = new CollisionResolver();
    const controller = new LocomotionController();
    const perch: PerchSpot = {
      id: 7,
      x: 0,
      y: 18,
      z: -10,
      radius: 3.0,
      branchYaw: 0,
      kind: 'giant_branch',
    };
    const world = makeWorld({ terrainHeight: () => 2.0, perches: [perch] });

    // Approaching perch at full cruise speed (14 m/s) -> shows brake_perch and does not perch yet.
    const state = createInitialFlightState({ x: 0.4, y: 18.2, z: -9.0 }, 14);
    controller.step(
      state,
      makeInput({ landPressed: true, landJustPressed: true }),
      dynamics,
      resolver,
      world,
      dt,
    );
    expect(state.mode).toBe('flying');
    expect(state.nearbyPrompt).toBe('brake_perch');

    // Holding air-brake slows the bird smoothly below maxLandingSpeed without stalling.
    for (let i = 0; i < 45; i++) {
      dynamics.step(state, makeInput({ brakeStrength: 1 }), dt, -1000, 1);
    }
    const maxLandingSpeed = config.minSpeed * controller.getConfig().maxLandingSpeedFactor;
    expect(state.speed).toBeLessThanOrEqual(maxLandingSpeed);
    expect(state.speed).toBeGreaterThan(2.0);
  });

  it('never lands on water even when landPressed is held', () => {
    const config = createFlightConfig();
    const dynamics = new FlightDynamics(config);
    const resolver = new CollisionResolver();
    const controller = new LocomotionController();
    const world = makeWorld({
      terrainHeight: () => -1.5,
      waterLevel: 0,
      isWaterAt: () => true,
    });

    const state = createInitialFlightState({ x: 0, y: 0.9, z: 0 }, 12);
    controller.step(
      state,
      makeInput({ landPressed: true, landJustPressed: true }),
      dynamics,
      resolver,
      world,
      dt,
    );

    expect(state.mode).toBe('flying');
    expect(state.nearbyPrompt).toBe('none');
  });

  it('walks and turns smoothly along sloped terrain while grounded', () => {
    const config = createFlightConfig();
    const dynamics = new FlightDynamics(config);
    const resolver = new CollisionResolver();
    const controller = new LocomotionController();
    const world = makeWorld({
      terrainHeight: (x, z) => 2.0 + x * 0.1 - z * 0.15,
    });

    const state = createInitialFlightState({ x: 0, y: 2.42, z: 0 }, 0);
    state.mode = 'walking';

    const startZ = state.position.z;
    for (let i = 0; i < 30; i++) {
      controller.step(
        state,
        makeInput({ moveForward: 1, steer: 0.3 }),
        dynamics,
        resolver,
        world,
        dt,
      );
    }

    expect(state.mode).toBe('walking');
    expect(state.position.z).toBeLessThan(startZ);
    expect(state.yaw).toBeLessThan(0);
    expect(state.groundSpeed).toBeGreaterThan(1.0);
    const expectedY =
      world.sampleTerrainHeight(state.position.x, state.position.z) +
      controller.getConfig().groundStandHeight;
    expect(state.position.y).toBeCloseTo(expectedY, 1);
  });

  it('gently blocks tree trunks while walking without bouncing into the air', () => {
    const config = createFlightConfig();
    const dynamics = new FlightDynamics(config);
    const resolver = new CollisionResolver();
    const controller = new LocomotionController();
    const trunk: TreeCollider = {
      x: 0,
      z: -2.0,
      baseY: 2.0,
      trunkHeight: 12,
      trunkRadius: 1.0,
      crownY: 14,
      crownRadius: 4,
    };
    const world = makeWorld({ terrainHeight: () => 2.0, obstacles: [trunk] });

    const state = createInitialFlightState({ x: 0, y: 2.42, z: -0.4 }, 0);
    state.mode = 'walking';

    for (let i = 0; i < 40; i++) {
      controller.step(state, makeInput({ moveForward: 1 }), dynamics, resolver, world, dt);
    }

    expect(state.mode).toBe('walking');
    expect(state.bouncedThisStep).toBe(false);
    const distToTrunk = Math.hypot(state.position.x - trunk.x, state.position.z - trunk.z);
    expect(distToTrunk).toBeGreaterThanOrEqual(
      trunk.trunkRadius + controller.getConfig().birdRadius - 0.01,
    );
    expect(state.position.y).toBeCloseTo(2.0 + controller.getConfig().groundStandHeight, 2);
  });

  it('stops cleanly at the dry shoreline when walking toward river water', () => {
    const config = createFlightConfig();
    const dynamics = new FlightDynamics(config);
    const resolver = new CollisionResolver();
    const controller = new LocomotionController();
    const world = makeWorld({
      terrainHeight: () => 1.0,
      isWaterAt: (_x, z) => z < -1.0,
    });

    const state = createInitialFlightState({ x: 0, y: 1.42, z: -0.5 }, 0);
    state.mode = 'walking';

    for (let i = 0; i < 40; i++) {
      controller.step(state, makeInput({ moveForward: 1 }), dynamics, resolver, world, dt);
    }

    expect(state.mode).toBe('walking');
    expect(world.isWaterAt(state.position.x, state.position.z)).toBe(false);
    expect(state.position.z).toBeGreaterThanOrEqual(-1.0);
  });

  it('detects nearby perch, magnetizes onto branch without tree bounce, and allows turning', () => {
    const config = createFlightConfig();
    const dynamics = new FlightDynamics(config);
    const resolver = new CollisionResolver();
    const controller = new LocomotionController();
    const perch: PerchSpot = {
      id: 1,
      x: 10,
      y: 18,
      z: -15,
      radius: 3.0,
      branchYaw: 0.5,
      kind: 'giant_branch',
    };
    const world = makeWorld({ perches: [perch] });

    // Fly within 3.0m of perch at braked speed without pressing Land -> shows perch prompt.
    const state = createInitialFlightState({ x: 10.5, y: 18.8, z: -13.5 }, 5.0);
    controller.step(state, makeInput({ brakeStrength: 1 }), dynamics, resolver, world, dt);
    expect(state.mode).toBe('flying');
    expect(state.nearbyPrompt).toBe('perch');

    // Press Land -> transitions immediately to perched without bounce.
    const col = controller.step(
      state,
      makeInput({ landPressed: true, landJustPressed: true }),
      dynamics,
      resolver,
      world,
      dt,
    );
    expect(col).toBeNull();
    expect(state.mode).toBe('perched');
    expect(state.activePerch?.id).toBe(1);
    expect(state.landedThisStep).toBe(true);
    expect(state.bouncedThisStep).toBe(false);

    // Hold steer while perched -> bird magnetizes to perch and rotates yaw without leaving branch.
    const initialYaw = state.yaw;
    for (let i = 0; i < 45; i++) {
      controller.step(state, makeInput({ steer: 0.6 }), dynamics, resolver, world, dt);
    }

    expect(state.mode).toBe('perched');
    expect(state.position.x).toBeCloseTo(perch.x, 2);
    expect(state.position.y).toBeCloseTo(perch.y, 2);
    expect(state.position.z).toBeCloseTo(perch.z, 2);
    expect(state.yaw).toBeLessThan(initialYaw);
  });

  it('takes off immediately on Flap from walking and perched even at minimum performanceScale (0.65)', () => {
    const config = createFlightConfig();
    const dynamics = new FlightDynamics(config);
    const resolver = new CollisionResolver();
    const controller = new LocomotionController();
    const perch: PerchSpot = {
      id: 2,
      x: 0,
      y: 15,
      z: 0,
      radius: 3.0,
      branchYaw: 0,
      kind: 'rainforest_limb',
    };
    const world = makeWorld({ perches: [perch] });

    // 1. Takeoff from walking at low fitness.
    const walkState = createInitialFlightState({ x: 0, y: 2.42, z: 0 }, 0);
    walkState.mode = 'walking';
    walkState.flapCooldown = 2.0; // even with active cooldown, takeoff must never be blocked

    controller.step(
      walkState,
      makeInput({ flapPressed: true, flapJustPressed: true, flapStrength: 1 }),
      dynamics,
      resolver,
      world,
      dt,
      0.65,
    );

    expect(walkState.mode).toBe('flying');
    expect(walkState.tookOffThisStep).toBe(true);
    expect(walkState.flappedThisStep).toBe(true);
    expect(walkState.verticalBoost).toBeGreaterThan(0);
    expect(walkState.speed).toBeGreaterThan(0);

    // 2. Takeoff from perched at low fitness.
    const perchState = createInitialFlightState({ x: 0, y: 15, z: 0 }, 0);
    perchState.mode = 'perched';
    perchState.activePerch = perch;

    controller.step(
      perchState,
      makeInput({ flapPressed: true, flapJustPressed: true, flapStrength: 1 }),
      dynamics,
      resolver,
      world,
      dt,
      0.65,
    );

    expect(perchState.mode).toBe('flying');
    expect(perchState.activePerch).toBeNull();
    expect(perchState.tookOffThisStep).toBe(true);
    expect(perchState.verticalBoost).toBeGreaterThan(0);
    expect(perchState.speed).toBeGreaterThan(0);
  });

  it('maintains valid state invariants across rapid flying -> walking -> flying -> perched -> flying transitions', () => {
    const config = createFlightConfig();
    const dynamics = new FlightDynamics(config);
    const resolver = new CollisionResolver();
    const controller = new LocomotionController();
    const perch: PerchSpot = {
      id: 9,
      x: 0,
      y: 3.5,
      z: 0,
      radius: 3.0,
      branchYaw: 0,
      kind: 'giant_branch',
    };
    const world = makeWorld({ terrainHeight: () => 2.0, perches: [perch] });

    const state = createInitialFlightState({ x: 20, y: 3.5, z: 0 }, 12);

    for (let cycle = 0; cycle < 5; cycle++) {
      // Land on ground (far from perch, slowed down).
      state.position.x = 20;
      state.position.y = 3.5;
      state.position.z = 0;
      state.speed = 5.0;
      controller.step(
        state,
        makeInput({ landPressed: true, landJustPressed: true }),
        dynamics,
        resolver,
        world,
        dt,
      );
      expect(state.mode).toBe('walking');
      expect(state.activePerch).toBeNull();

      // Take off.
      controller.step(
        state,
        makeInput({ flapPressed: true, flapJustPressed: true, flapStrength: 1 }),
        dynamics,
        resolver,
        world,
        dt,
      );
      expect(state.mode).toBe('flying');

      // Perch on branch (slowed down).
      state.position.x = 0.5;
      state.position.y = 3.6;
      state.position.z = 0.5;
      state.speed = 5.0;
      controller.step(
        state,
        makeInput({ landPressed: true, landJustPressed: true }),
        dynamics,
        resolver,
        world,
        dt,
      );
      expect(state.mode).toBe('perched');
      expect(state.activePerch).toBe(perch);

      // Take off again.
      controller.step(
        state,
        makeInput({ flapPressed: true, flapJustPressed: true, flapStrength: 1 }),
        dynamics,
        resolver,
        world,
        dt,
      );
      expect(state.mode).toBe('flying');
      expect(state.activePerch).toBeNull();

      expect(Number.isFinite(state.position.x)).toBe(true);
      expect(Number.isFinite(state.position.y)).toBe(true);
      expect(Number.isFinite(state.position.z)).toBe(true);
      expect(Number.isFinite(state.speed)).toBe(true);
    }
  });
});
