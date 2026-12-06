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
        const r = Math.max(obs.crownRadius, obs.trunkRadius) + radius;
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
    const config = createFlightConfig();
    const resolver = new CollisionResolver({ birdRadius: 0.9 });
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
    const config = createFlightConfig();
    const resolver = new CollisionResolver({ birdRadius: 0.9 });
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
    expect(state.position.y).toBeGreaterThanOrEqual(4.1);
    expect(state.pitch).toBeGreaterThanOrEqual(config.bounceMinPitchRad);
    expect(state.velocity.y).toBeGreaterThanOrEqual(config.bounceUpwardBoost);
  });

  it('deflects cleanly around tree trunks and canopies without stalling or getting stuck', () => {
    const config = createFlightConfig();
    const dynamics = new FlightDynamics(config);
    const resolver = new CollisionResolver({ birdRadius: 0.9 });

    const tree: TreeCollider = {
      x: 0,
      z: -12,
      baseY: 0,
      trunkHeight: 12,
      trunkRadius: 0.85,
      crownY: 14,
      crownRadius: 5.0,
    };
    const world = createMockWorld({ obstacles: [tree] });

    // Fly straight into the tree trunk at y = 6.
    const trunkState = createInitialFlightState({ x: 0.1, y: 6, z: -2 }, config.cruiseSpeed);
    let hitTrunk = false;

    for (let i = 0; i < 90; i++) {
      dynamics.step(trunkState, neutralInput(), FIXED_DT, -1000);
      const res = resolver.resolve(trunkState, config, world, FIXED_DT);
      if (res.collided && res.surface === 'tree') {
        hitTrunk = true;
      }
      expect(trunkState.speed).toBeGreaterThanOrEqual(config.minSpeed);
    }

    expect(hitTrunk).toBe(true);
    // Bird should have deflected past/around the trunk rather than remaining inside it.
    const finalTrunkDist = Math.hypot(
      trunkState.position.x - tree.x,
      trunkState.position.z - tree.z,
    );
    expect(finalTrunkDist).toBeGreaterThan(tree.trunkRadius + 0.9);

    // Dive directly into the spherical tree crown.
    const crownState = createInitialFlightState(
      { x: 0.5, y: 18.5, z: -12 },
      config.cruiseSpeed,
    );
    crownState.pitch = -0.4;
    const crownRes = resolver.resolve(crownState, config, world, FIXED_DT);
    expect(crownRes.collided).toBe(true);
    expect(crownRes.surface).toBe('tree');
    const crownDist = Math.hypot(
      crownState.position.x - tree.x,
      crownState.position.y - tree.crownY,
      crownState.position.z - tree.z,
    );
    expect(crownDist).toBeGreaterThanOrEqual(tree.crownRadius + 0.9);
  });

  it('gently guides the bird back toward the jungle center near the outer soft boundary', () => {
    const config = createFlightConfig({ arenaHalfExtent: 395 });
    const dynamics = new FlightDynamics(config);
    const resolver = new CollisionResolver({
      birdRadius: 0.9,
      softBoundaryStart: 330,
    });
    const world = createMockWorld();

    // Start near the northern outer boundary (z = -355) heading further north (yaw = 0 -> -Z).
    const state = createInitialFlightState({ x: 10, y: 25, z: -355 }, config.cruiseSpeed);
    state.yaw = 0;

    for (let i = 0; i < 120; i++) {
      dynamics.step(state, neutralInput(), FIXED_DT, -1000);
      resolver.resolve(state, config, world, FIXED_DT);
    }

    // Yaw should have rotated substantially away from 0 toward +/-PI (southward back to valley).
    expect(Math.abs(state.yaw)).toBeGreaterThan(1.2);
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
