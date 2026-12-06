import { describe, expect, it } from 'vitest';
import {
  CollisionResolver,
  type TreeCollider,
  type WorldCollisionQuery,
} from '../CollisionResolver.ts';
import { createFlightConfig } from '../FlightConfig.ts';
import { FlightDynamics, type FlightControlInput } from '../FlightDynamics.ts';
import { createInitialFlightState, type Vec3 } from '../FlightState.ts';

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

function createMockWorld(options?: {
  heightFn?: (x: number, z: number) => number;
  waterLevel?: number;
  isWaterFn?: (x: number, z: number) => boolean;
  obstacles?: TreeCollider[];
}): WorldCollisionQuery {
  const heightFn = options?.heightFn ?? (() => 0);
  const waterLevel = options?.waterLevel ?? 2.5;
  const isWaterFn = options?.isWaterFn ?? (() => false);
  const obstacles = options?.obstacles ?? [];

  return {
    sampleTerrainHeight: heightFn,
    sampleTerrainNormal(x: number, z: number, out: Vec3): Vec3 {
      const eps = 1.0;
      const nx = heightFn(x - eps, z) - heightFn(x + eps, z);
      const ny = 2 * eps;
      const nz = heightFn(x, z - eps) - heightFn(x, z + eps);
      const len = Math.hypot(nx, ny, nz);
      out.x = nx / len;
      out.y = ny / len;
      out.z = nz / len;
      return out;
    },
    getWaterLevel: () => waterLevel,
    isWaterAt: isWaterFn,
    queryObstacles(x: number, z: number, radius: number, out: TreeCollider[]): number {
      let count = 0;
      for (const obs of obstacles) {
        const cx = obs.crownX ?? obs.x;
        const cz = obs.crownZ ?? obs.z;
        const r =
          Math.max(
            obs.crownRadius + Math.hypot(cx - obs.x, cz - obs.z),
            obs.trunkRadius,
          ) + radius;
        if (Math.hypot(x - obs.x, z - obs.z) <= r) {
          out[count++] = obs;
        }
      }
      return count;
    },
  };
}

describe('CollisionResolver', () => {
  it('bounces softly off sloped terrain with an upward-biased normal and grace timer', () => {
    const config = createFlightConfig({ minAltitude: 0.85, bounceUpwardBoost: 2.1 });
    const resolver = new CollisionResolver({ birdRadius: 0.42 });
    // Steep hillside rising toward -Z.
    const world = createMockWorld({
      heightFn: (_x, z) => -z * 0.6,
    });

    const state = createInitialFlightState({ x: 0, y: 0.4, z: 0 }, config.cruiseSpeed);
    state.pitch = -0.45;

    const res = resolver.resolve(state, config, world, FIXED_DT);

    expect(res.collided).toBe(true);
    expect(res.surface).toBe('terrain');
    expect(res.normal.y).toBeGreaterThanOrEqual(0.5);
    expect(state.position.y).toBeGreaterThanOrEqual(config.minAltitude);
    expect(state.pitch).toBeGreaterThanOrEqual(config.bounceMinPitchRad);
    expect(state.bounceGraceTimer).toBeGreaterThanOrEqual(config.bounceGraceDuration);
    expect(state.bouncedThisStep).toBe(true);
    expect(state.velocity.y).toBeGreaterThan(0);
    expect(state.speed).toBeGreaterThanOrEqual(config.minSpeed);
  });

  it('skims and bounces off the river water surface even when the riverbed is deeper', () => {
    const config = createFlightConfig({ bounceUpwardBoost: 2.1 });
    const resolver = new CollisionResolver({ birdRadius: 0.42 });
    const world = createMockWorld({
      heightFn: () => -1.5, // Deep riverbed below water
      waterLevel: 3.0,
      isWaterFn: () => true,
    });

    const state = createInitialFlightState({ x: 0, y: 3.4, z: 0 }, config.cruiseSpeed);
    state.pitch = -0.35;

    const res = resolver.resolve(state, config, world, FIXED_DT);

    expect(res.collided).toBe(true);
    expect(res.surface).toBe('water');
    expect(state.position.y).toBeGreaterThanOrEqual(3.75);
    expect(state.pitch).toBeGreaterThanOrEqual(config.bounceMinPitchRad);
    expect(state.velocity.y).toBeGreaterThanOrEqual(config.bounceUpwardBoost * 0.85);
  });

  it('allows close treetop flybys without phantom hits and cushions upper canopy grazes with zero yaw whip', () => {
    const config = createFlightConfig({ bounceUpwardBoost: 2.1, bounceMinPitchRad: 0.07 });
    const resolver = new CollisionResolver({ birdRadius: 0.42 });

    // Wide, flattened rainforest canopy (crownRadius XZ = 4.5m, crownRadiusY = 2.8m).
    const tree: TreeCollider = {
      x: 0,
      z: -10,
      baseY: 0,
      trunkHeight: 9,
      trunkRadius: 0.5,
      crownY: 12,
      crownRadius: 4.5,
      crownRadiusY: 2.8,
    };
    const world = createMockWorld({ obstacles: [tree] });

    // 1. Close skim 0.55m above oblate crown top (y = 12 + 2.8 + 0.55 = 15.35, well below old 16.5m sphere!).
    const skimState = createInitialFlightState(
      { x: 0, y: 15.35, z: -10 },
      config.cruiseSpeed,
    );
    const skimRes = resolver.resolve(skimState, config, world, FIXED_DT);
    expect(skimRes.collided).toBe(false);
    expect(skimState.yaw).toBe(0);

    // 2. Dipping slightly into the upper-front slope of the canopy cushions upward WITHOUT changing yaw!
    const grazeState = createInitialFlightState(
      { x: 0.4, y: 14.6, z: -8.2 },
      config.cruiseSpeed,
    );
    grazeState.yaw = 0;
    grazeState.pitch = -0.25;
    const grazeRes = resolver.resolve(grazeState, config, world, FIXED_DT);
    expect(grazeRes.collided).toBe(true);
    expect(grazeRes.surface).toBe('tree');
    expect(grazeState.yaw).toBe(0); // Zero sideways "slap"!
    expect(grazeState.velocity.y).toBeGreaterThan(0);
  });

  it('slides tangentially past tree trunks without violent yaw snaps, stalling, or getting stuck', () => {
    const config = createFlightConfig({ bounceUpwardBoost: 2.1 });
    const dynamics = new FlightDynamics(config);
    const resolver = new CollisionResolver({ birdRadius: 0.42 });

    const tree: TreeCollider = {
      x: 0,
      z: -12,
      baseY: 0,
      trunkHeight: 12,
      trunkRadius: 0.55,
      crownY: 14,
      crownRadius: 4.2,
      crownRadiusY: 2.6,
    };
    const world = createMockWorld({ obstacles: [tree] });

    // Fly nearly dead-center into the tree trunk at y = 6.
    const trunkState = createInitialFlightState({ x: 0.08, y: 6, z: -2 }, config.cruiseSpeed);
    let hitTrunk = false;

    for (let i = 0; i < 90; i++) {
      const prevYaw = trunkState.yaw;
      dynamics.step(trunkState, neutralInput(), FIXED_DT, -1000);
      const res = resolver.resolve(trunkState, config, world, FIXED_DT);
      if (res.collided && res.surface === 'tree') {
        hitTrunk = true;
      }
      // Per-step yaw change must remain gentle (never a sudden 90-140 deg slap).
      expect(Math.abs(trunkState.yaw - prevYaw)).toBeLessThan(0.2);
      expect(trunkState.speed).toBeGreaterThanOrEqual(config.minSpeed);
    }

    expect(hitTrunk).toBe(true);
    // Bird should have glided past the trunk (z < -12) while roughly keeping its northward direction!
    expect(trunkState.position.z).toBeLessThan(tree.z - 2);
    expect(Math.abs(trunkState.yaw)).toBeLessThan(0.85);
  });

  it('leaves flight untouched until 4m before the outer border and then turns inward', () => {
    const config = createFlightConfig({ arenaHalfExtent: 425 });
    const dynamics = new FlightDynamics(config);
    const resolver = new CollisionResolver({
      birdRadius: 0.42,
      softBoundaryStart: 421,
    });
    const world = createMockWorld();

    // 1. At z = -419 (6m before the 425m border), zero turn-back interference occurs.
    const freeState = createInitialFlightState({ x: 10, y: 25, z: -419 }, config.cruiseSpeed);
    freeState.yaw = 0;
    resolver.resolve(freeState, config, world, FIXED_DT);
    expect(freeState.yaw).toBe(0);

    // 2. Inside the 4m outer border zone (z = -422..425), bird smoothly turns back inward.
    const edgeState = createInitialFlightState({ x: 10, y: 25, z: -422 }, config.cruiseSpeed);
    edgeState.yaw = 0;

    for (let i = 0; i < 120; i++) {
      dynamics.step(edgeState, neutralInput(), FIXED_DT, -1000);
      resolver.resolve(edgeState, config, world, FIXED_DT);
    }

    expect(Math.abs(edgeState.yaw)).toBeGreaterThan(1.2);
  });

  it('computes safe camera floor elevation over hills and river water', () => {
    const resolver = new CollisionResolver();
    const world = createMockWorld({
      heightFn: (x) => (x > 0 ? 12 : -1),
      waterLevel: 2.5,
      isWaterFn: (x) => x <= 0,
    });

    // Over river water (terrain -1, water 2.5) -> floor must be >= 2.5.
    expect(resolver.sampleCameraFloorHeight(-5, 0, -5, -8, world)).toBeGreaterThanOrEqual(2.5);
    // Over hill (terrain 12) -> floor must be >= 12.
    expect(resolver.sampleCameraFloorHeight(10, 0, 10, -8, world)).toBeGreaterThanOrEqual(12);
  });
});
