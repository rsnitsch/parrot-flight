import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../flightPhysics/FlightState.ts';
import { JUNGLE_BIOME } from '../../../world/JungleBiome.ts';
import {
  createWildlifeSimulation,
  DEFAULT_WILDLIFE_CONFIG,
  stepWildlifeSimulation,
  type WildlifeWorldQuery,
} from '../WildlifeSimulation.ts';

function createMockWorld(): WildlifeWorldQuery {
  const waterLevel = 2.5;
  const riverHalfWidth = 19;

  const getRiverCenterX = (z: number): number => Math.sin(z * 0.008) * 45;
  const getRiverHalfWidth = (): number => riverHalfWidth;
  const getSignedShoreDistance = (x: number, z: number): number =>
    Math.abs(x - getRiverCenterX(z)) - getRiverHalfWidth();

  const sampleTerrainHeight = (x: number, z: number): number => {
    const sd = getSignedShoreDistance(x, z);
    if (sd <= 0) {
      return waterLevel - 2.0;
    }
    return waterLevel + 0.35 + Math.min(24, sd * 0.14);
  };

  const sampleTerrainNormal = (_x: number, _z: number, out: Vec3): Vec3 => {
    out.x = 0;
    out.y = 1;
    out.z = 0;
    return out;
  };

  const giantTreeCanopyAnchors: Vec3[] = [
    { x: 185, y: 44, z: 40 },
    { x: -175, y: 46, z: -95 },
    { x: 240, y: 42, z: -180 },
  ];

  const floweringBushAnchors: Vec3[] = [];
  for (let i = 0; i < 40; i++) {
    const z = -120 + i * 8;
    const side = i % 2 === 0 ? 1 : -1;
    const x = getRiverCenterX(z) + side * (riverHalfWidth + 6 + (i % 5) * 4);
    floweringBushAnchors.push({
      x,
      y: sampleTerrainHeight(x, z) + 1.2,
      z,
    });
  }

  return {
    sampleTerrainHeight,
    sampleTerrainNormal,
    getRiverCenterX,
    getRiverHalfWidth,
    getSignedShoreDistance,
    getWaterLevel: () => waterLevel,
    playableHalfExtent: 850,
    spawnPosition: { x: 0, y: 20, z: 110 },
    giantTreeCanopyAnchors,
    floweringBushAnchors,
  };
}

describe('WildlifeSimulation', () => {
  it('spawns expected counts within spec and is deterministic for identical seeds', () => {
    const world = createMockWorld();
    const cfg = JUNGLE_BIOME.wildlife ?? DEFAULT_WILDLIFE_CONFIG;

    const simA = createWildlifeSimulation(cfg, world, 202603);
    const simB = createWildlifeSimulation(cfg, world, 202603);

    expect(simA.circuits.length).toBeGreaterThanOrEqual(2);
    expect(simA.circuits.length).toBeLessThanOrEqual(3);
    expect(simA.flockBirds.length).toBeGreaterThanOrEqual(18);
    expect(simA.flockBirds.length).toBeLessThanOrEqual(24);
    expect(simA.hummingbirds.length).toBe(cfg.hummingbirdCount);
    expect(simA.groundAnimals.length).toBeGreaterThanOrEqual(12);
    expect(simA.groundAnimals.length).toBeLessThanOrEqual(18);

    expect(simA.flockBirds[0].x).toBe(simB.flockBirds[0].x);
    expect(simA.flockBirds[0].y).toBe(simB.flockBirds[0].y);
    expect(simA.hummingbirds[0].x).toBe(simB.hummingbirds[0].x);
    expect(simA.groundAnimals[0].x).toBe(simB.groundAnimals[0].x);
  });

  it('advances flock birds along looping paths with altitude waves, turn banking, and staggered wings', () => {
    const world = createMockWorld();
    const cfg = JUNGLE_BIOME.wildlife ?? DEFAULT_WILDLIFE_CONFIG;
    const sim = createWildlifeSimulation(cfg, world, 202603);

    const b0 = sim.flockBirds[0];
    const b1 = sim.flockBirds[1];
    expect(b0.wingPhase).not.toBe(b1.wingPhase);

    const startX = b0.x;
    const startZ = b0.z;
    let minY = b0.y;
    let maxY = b0.y;
    let sawBank = false;

    for (let i = 0; i < 300; i++) {
      stepWildlifeSimulation(sim, world, 1 / 60);
      minY = Math.min(minY, b0.y);
      maxY = Math.max(maxY, b0.y);
      if (Math.abs(b0.roll) > 0.01) {
        sawBank = true;
      }
    }

    expect(Math.hypot(b0.x - startX, b0.z - startZ)).toBeGreaterThan(5);
    expect(maxY - minY).toBeGreaterThan(0.5);
    expect(sawBank).toBe(true);
  });

  it('animates hummingbirds with rapid wingbeats and transitions between hover_drink and darting', () => {
    const world = createMockWorld();
    const cfg = JUNGLE_BIOME.wildlife ?? DEFAULT_WILDLIFE_CONFIG;
    const sim = createWildlifeSimulation(cfg, world, 202603);

    const h = sim.hummingbirds[0];
    let sawHover = h.mode === 'hover_drink';
    let sawDart = h.mode === 'darting';
    let wingSignChanges = 0;
    let prevSign = Math.sign(h.wingAngle);

    for (let i = 0; i < 420; i++) {
      stepWildlifeSimulation(sim, world, 1 / 60);
      if (h.mode === 'hover_drink') sawHover = true;
      if (h.mode === 'darting') sawDart = true;
      const s = Math.sign(h.wingAngle);
      if (s !== 0 && prevSign !== 0 && s !== prevSign) {
        wingSignChanges++;
      }
      if (s !== 0) prevSign = s;
    }

    expect(sawHover).toBe(true);
    expect(sawDart).toBe(true);
    // Rapid wingbeats (>30 Hz over 7s -> hundreds of zero crossings).
    expect(wingSignChanges).toBeGreaterThan(100);
  });

  it('keeps ground animals snapped to terrain/shore and swimming turtles in the river channel', () => {
    const world = createMockWorld();
    const cfg = JUNGLE_BIOME.wildlife ?? DEFAULT_WILDLIFE_CONFIG;
    const sim = createWildlifeSimulation(cfg, world, 202603);

    for (let step = 0; step < 600; step++) {
      stepWildlifeSimulation(sim, world, 1 / 60);
      for (const a of sim.groundAnimals) {
        const sd = world.getSignedShoreDistance(a.x, a.z);
        if (a.kind === 'turtle_swim') {
          expect(sd).toBeLessThan(0);
          expect(Math.abs(a.y - world.getWaterLevel())).toBeLessThan(0.25);
        } else if (a.kind === 'frog') {
          const terrainY = world.sampleTerrainHeight(a.x, a.z);
          expect(sd).toBeGreaterThan(0);
          expect(a.y).toBeGreaterThanOrEqual(terrainY - 1e-4);
        } else {
          const terrainY = world.sampleTerrainHeight(a.x, a.z);
          expect(sd).toBeGreaterThan(0);
          expect(Math.abs(a.y - terrainY)).toBeLessThan(1e-4);
        }
      }
    }
  });

  it('remains numerically stable and within playable bounds over 3,600 frames (60s @ 60Hz)', () => {
    const world = createMockWorld();
    const cfg = JUNGLE_BIOME.wildlife ?? DEFAULT_WILDLIFE_CONFIG;
    const sim = createWildlifeSimulation(cfg, world, 202603);
    const playerPos: Vec3 = { x: 25, y: 4, z: 100 };

    for (let i = 0; i < 3600; i++) {
      stepWildlifeSimulation(sim, world, 1 / 60, playerPos);
    }

    const limit = world.playableHalfExtent;
    for (const b of sim.flockBirds) {
      expect(Number.isFinite(b.x)).toBe(true);
      expect(Number.isFinite(b.y)).toBe(true);
      expect(Number.isFinite(b.z)).toBe(true);
      expect(Math.abs(b.x)).toBeLessThanOrEqual(limit);
      expect(Math.abs(b.z)).toBeLessThanOrEqual(limit);
    }
    for (const h of sim.hummingbirds) {
      expect(Number.isFinite(h.x)).toBe(true);
      expect(Number.isFinite(h.y)).toBe(true);
      expect(Number.isFinite(h.z)).toBe(true);
      expect(Math.abs(h.x)).toBeLessThanOrEqual(limit);
      expect(Math.abs(h.z)).toBeLessThanOrEqual(limit);
    }
    for (const a of sim.groundAnimals) {
      expect(Number.isFinite(a.x)).toBe(true);
      expect(Number.isFinite(a.y)).toBe(true);
      expect(Number.isFinite(a.z)).toBe(true);
      expect(Math.abs(a.x)).toBeLessThanOrEqual(limit);
      expect(Math.abs(a.z)).toBeLessThanOrEqual(limit);
    }
  });
});
