import type { TreeCollider } from '../../flightPhysics/CollisionResolver.ts';
import type { Vec3 } from '../../flightPhysics/FlightState.ts';
import type { BiomeWildlifeConfig } from '../../world/BiomeDefinition.ts';
import { SeededRandom } from '../../world/SeededNoise.ts';

export interface WildlifeWorldQuery {
  sampleTerrainHeight(x: number, z: number): number;
  sampleTerrainNormal(x: number, z: number, out: Vec3): Vec3;
  getRiverCenterX(z: number): number;
  getRiverHalfWidth(z: number): number;
  getSignedShoreDistance(x: number, z: number): number;
  getWaterLevel(): number;
  playableHalfExtent: number;
  spawnPosition: Vec3;
  giantTreeCanopyAnchors: ReadonlyArray<Vec3>;
  floweringBushAnchors: ReadonlyArray<Vec3>;
  queryObstacles?(x: number, z: number, radius: number, out: TreeCollider[]): number;
}

export interface FlockCircuit {
  centerX: number;
  centerZ: number;
  baseAltitude: number;
  radiusX: number;
  radiusZ: number;
  angularSpeed: number;
  altitudeWaveAmp: number;
  isFigureEight: boolean;
  direction: number;
}

export interface FlockBirdState {
  flockIndex: number;
  colorIndex: number;
  scale: number;
  phaseOffset: number;
  lateralOffset: number;
  verticalOffset: number;
  wingFreqHz: number;
  wingPhase: number;
  glidePhase: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  wingAngle: number;
}

export type HummingbirdMode = 'hover_drink' | 'darting';

export interface HummingbirdState {
  colorIndex: number;
  scale: number;
  territory: Vec3[];
  currentAnchorIndex: number;
  nextAnchorIndex: number;
  mode: HummingbirdMode;
  stateTimer: number;
  stateDuration: number;
  wingFreqHz: number;
  wingPhase: number;
  hoverOffsetAngle: number;
  startX: number;
  startY: number;
  startZ: number;
  ctrlX: number;
  ctrlY: number;
  ctrlZ: number;
  endX: number;
  endY: number;
  endZ: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  wingAngle: number;
}

export type GroundAnimalKind = 'turtle_bank' | 'turtle_swim' | 'capybara' | 'frog';
export type GroundAnimalMode = 'idle' | 'move';

export interface GroundAnimalState {
  kind: GroundAnimalKind;
  mode: GroundAnimalMode;
  scale: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  normalX: number;
  normalY: number;
  normalZ: number;
  speed: number;
  stateTimer: number;
  stateDuration: number;
  animPhase: number;
  swimDirZ: number;
  hopStartX: number;
  hopStartY: number;
  hopStartZ: number;
  hopEndX: number;
  hopEndY: number;
  hopEndZ: number;
  hopHeight: number;
}

export interface WildlifeSimulationState {
  circuits: FlockCircuit[];
  flockBirds: FlockBirdState[];
  hummingbirds: HummingbirdState[];
  groundAnimals: GroundAnimalState[];
  rng: SeededRandom;
  elapsedTime: number;
  scratchNormal: Vec3;
  scratchObstacles: TreeCollider[];
}

export const DEFAULT_WILDLIFE_CONFIG: Readonly<BiomeWildlifeConfig> = {
  flockCount: 3,
  birdsPerFlock: 7,
  hummingbirdCount: 12,
  riverTurtleCount: 6,
  capybaraCount: 6,
  frogCount: 4,
  flockColors: ['#1ec8c8', '#ff6e40', '#ffd23f', '#f43f5e', '#38bdf8'],
  hummingbirdColors: ['#10b981', '#06b6d4', '#14b8a6', '#22c55e', '#0ea5e9'],
  flowerColors: ['#ec4899', '#fb7185', '#facc15', '#ff6b6b', '#f472b6'],
};

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function steerAngle(current: number, target: number, maxStep: number): number {
  const diff = wrapAngle(target - current);
  return wrapAngle(current + clamp(diff, -maxStep, maxStep));
}

function createFlockCircuits(
  flockCount: number,
  world: WildlifeWorldQuery,
  rng: SeededRandom,
): FlockCircuit[] {
  const circuits: FlockCircuit[] = [];
  const spawn = world.spawnPosition;
  const waterY = world.getWaterLevel();

  // Flock 0: River valley soarers centered near spawn so they are immediately visible.
  const valleyZ = spawn.z - 55;
  const valleyX = world.getRiverCenterX(valleyZ);
  circuits.push({
    centerX: valleyX,
    centerZ: valleyZ,
    baseAltitude: waterY + 31,
    radiusX: 74,
    radiusZ: 112,
    angularSpeed: 0.145,
    altitudeWaveAmp: 4.5,
    isFigureEight: true,
    direction: 1,
  });

  if (flockCount <= 1) {
    return circuits;
  }

  // Pick distinct giant tree canopy anchors for remaining flocks (preferring East and West/North).
  const chosenCanopies: Vec3[] = [];
  const anchors = world.giantTreeCanopyAnchors;
  const maxBound = world.playableHalfExtent - 110;

  for (let f = 1; f < flockCount; f++) {
    let bestAnchor: Vec3 | null = null;
    let bestScore = -Infinity;

    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      if (Math.abs(a.x) > maxBound || Math.abs(a.z) > maxBound) {
        continue;
      }
      const distFromSpawn = Math.hypot(a.x - spawn.x, a.z - spawn.z);
      if (distFromSpawn < 110 || distFromSpawn > 520) {
        continue;
      }
      let tooClose = false;
      for (let c = 0; c < chosenCanopies.length; c++) {
        if (Math.hypot(a.x - chosenCanopies[c].x, a.z - chosenCanopies[c].z) < 160) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) {
        continue;
      }

      // Bias Flock 1 toward East (+X) and Flock 2 toward West/North (-X, -Z).
      const sideBias = f === 1 ? a.x * 0.45 : -a.x * 0.35 - a.z * 0.25;
      const distScore = 240 - Math.abs(distFromSpawn - 240);
      const score = distScore + sideBias;
      if (score > bestScore) {
        bestScore = score;
        bestAnchor = a;
      }
    }

    if (bestAnchor) {
      chosenCanopies.push(bestAnchor);
      const radius = f === 1 ? 55 : 62;
      circuits.push({
        centerX: bestAnchor.x,
        centerZ: bestAnchor.z,
        baseAltitude: bestAnchor.y + (f === 1 ? 11 : 13),
        radiusX: radius,
        radiusZ: radius * rng.range(0.92, 1.12),
        angularSpeed: f === 1 ? 0.19 : 0.165,
        altitudeWaveAmp: 3.2,
        isFigureEight: false,
        direction: f % 2 === 1 ? 1 : -1,
      });
    } else {
      // Fallback orbital circuit if test world has no giant tree canopy anchors.
      const angle = (f / flockCount) * Math.PI * 2 + 0.6;
      const cx = clamp(spawn.x + Math.cos(angle) * 190, -maxBound, maxBound);
      const cz = clamp(spawn.z + Math.sin(angle) * 190, -maxBound, maxBound);
      const groundY = Math.max(world.sampleTerrainHeight(cx, cz), waterY);
      circuits.push({
        centerX: cx,
        centerZ: cz,
        baseAltitude: groundY + 34,
        radiusX: 56,
        radiusZ: 60,
        angularSpeed: 0.175,
        altitudeWaveAmp: 3.0,
        isFigureEight: false,
        direction: f % 2 === 1 ? 1 : -1,
      });
    }
  }

  return circuits;
}

function evaluateFlockBird(
  bird: FlockBirdState,
  circuit: FlockCircuit,
  elapsedTime: number,
  world: WildlifeWorldQuery,
): void {
  const w = circuit.angularSpeed * circuit.direction;
  const t = elapsedTime * w + bird.phaseOffset;

  let baseX: number;
  let baseZ: number;
  let vx: number;
  let vz: number;
  let ax: number;
  let az: number;

  if (circuit.isFigureEight) {
    // Smooth Lissajous figure-8 over the river valley.
    const sinT = Math.sin(t);
    const cosT = Math.cos(t);
    const sin2T = Math.sin(2 * t);
    const cos2T = Math.cos(2 * t);

    baseX = circuit.centerX + circuit.radiusX * sin2T * 0.72;
    baseZ = circuit.centerZ + circuit.radiusZ * sinT;

    vx = circuit.radiusX * 0.72 * 2 * cos2T * w;
    vz = circuit.radiusZ * cosT * w;

    ax = -circuit.radiusX * 0.72 * 4 * sin2T * w * w;
    az = -circuit.radiusZ * sinT * w * w;
  } else {
    const cosT = Math.cos(t);
    const sinT = Math.sin(t);

    baseX = circuit.centerX + circuit.radiusX * cosT;
    baseZ = circuit.centerZ + circuit.radiusZ * sinT;

    vx = -circuit.radiusX * sinT * w;
    vz = circuit.radiusZ * cosT * w;

    ax = -circuit.radiusX * cosT * w * w;
    az = -circuit.radiusZ * sinT * w * w;
  }

  const horizSpeedSq = vx * vx + vz * vz;
  const horizSpeed = Math.max(0.001, Math.sqrt(horizSpeedSq));

  // Right-hand lateral unit vector perpendicular to velocity in XZ.
  const rightX = -vz / horizSpeed;
  const rightZ = vx / horizSpeed;

  const limit = world.playableHalfExtent - 16;
  bird.x = clamp(baseX + rightX * bird.lateralOffset, -limit, limit);
  bird.z = clamp(baseZ + rightZ * bird.lateralOffset, -limit, limit);

  // Gentle multi-harmonic altitude wave.
  const wavePhase = t * 1.5 + bird.phaseOffset * 2.0;
  const waveY =
    Math.sin(wavePhase) * circuit.altitudeWaveAmp +
    Math.cos(wavePhase * 0.65) * (circuit.altitudeWaveAmp * 0.35);
  const vy =
    Math.cos(wavePhase) * circuit.altitudeWaveAmp * 1.5 * w -
    Math.sin(wavePhase * 0.65) * (circuit.altitudeWaveAmp * 0.35) * 0.65 * w;

  const groundFloor = Math.max(world.sampleTerrainHeight(bird.x, bird.z), world.getWaterLevel()) + 8;
  bird.y = Math.max(groundFloor, circuit.baseAltitude + bird.verticalOffset + waveY);

  // Heading faces local -Z: forward = (-sin(yaw), 0, -cos(yaw)).
  bird.yaw = Math.atan2(-vx, -vz);
  bird.pitch = clamp(Math.atan2(vy, horizSpeed), -0.35, 0.35);

  // Curvature-derived yaw rate for subtle inward banking into turns.
  const yawRate = (vx * az - vz * ax) / Math.max(0.1, horizSpeedSq);
  bird.roll = clamp(-yawRate * 0.55, -0.45, 0.45);

  // Smoothly alternate between active wingbeats and brief glides.
  const glideCycle = 0.5 + 0.5 * Math.sin(elapsedTime * 0.65 + bird.glidePhase);
  const flapAmp = 0.14 + 0.56 * glideCycle;
  bird.wingAngle = Math.sin(bird.wingPhase) * flapAmp;
}

function buildHummingbirdTerritories(
  count: number,
  world: WildlifeWorldQuery,
  rng: SeededRandom,
): Vec3[][] {
  const anchors = world.floweringBushAnchors;
  const spawn = world.spawnPosition;
  const territories: Vec3[][] = [];

  if (anchors.length >= 3) {
    // Sort indices by distance to spawn so hummingbirds populate areas the player explores.
    const sortedIndices: number[] = [];
    for (let i = 0; i < anchors.length; i++) {
      sortedIndices.push(i);
    }
    sortedIndices.sort((a, b) => {
      const da = Math.hypot(anchors[a].x - spawn.x, anchors[a].z - spawn.z);
      const db = Math.hypot(anchors[b].x - spawn.x, anchors[b].z - spawn.z);
      return da - db;
    });

    const poolSize = Math.min(sortedIndices.length, Math.max(count * 3, 36));
    for (let h = 0; h < count; h++) {
      // Cluster the first half tightly around the closest bushes near spawn & riverbanks.
      const localPool = h < Math.ceil(count * 0.5) ? Math.min(poolSize, 22) : poolSize;
      const seedIdx = sortedIndices[(h * 2 + rng.int(0, 1)) % localPool];
      const seedAnchor = anchors[seedIdx];
      const territory: Vec3[] = [seedAnchor];
      const targetSize = rng.int(3, 5);

      // Gather nearest neighbor blossoms within ~48m.
      for (let step = 1; step < targetSize; step++) {
        let bestNeighbor: Vec3 | null = null;
        let bestDist = Infinity;

        for (let i = 0; i < anchors.length; i++) {
          const candidate = anchors[i];
          let alreadyIn = false;
          for (let j = 0; j < territory.length; j++) {
            if (territory[j] === candidate) {
              alreadyIn = true;
              break;
            }
          }
          if (alreadyIn) {
            continue;
          }
          const d = Math.hypot(candidate.x - seedAnchor.x, candidate.z - seedAnchor.z);
          if (d >= 3.5 && d <= 52 && d < bestDist) {
            bestDist = d;
            bestNeighbor = candidate;
          }
        }

        if (bestNeighbor) {
          territory.push(bestNeighbor);
        } else {
          break;
        }
      }

      // Ensure at least 2 anchors so darting always has a destination.
      if (territory.length < 2) {
        const fallback = anchors[(seedIdx + 1) % anchors.length];
        territory.push(fallback);
      }

      territories.push(territory);
    }

    return territories;
  }

  // Fallback for minimal test worlds without flowering bush anchors.
  const waterY = world.getWaterLevel();
  for (let h = 0; h < count; h++) {
    const baseAngle = (h / Math.max(1, count)) * Math.PI * 2;
    const cx = spawn.x + Math.cos(baseAngle) * 45;
    const cz = spawn.z + Math.sin(baseAngle) * 45;
    const territory: Vec3[] = [];
    for (let k = 0; k < 4; k++) {
      const a = baseAngle + k * 1.55;
      const fx = cx + Math.cos(a) * 10;
      const fz = cz + Math.sin(a) * 10;
      const fy = Math.max(world.sampleTerrainHeight(fx, fz), waterY) + 1.4;
      territory.push({ x: fx, y: fy, z: fz });
    }
    territories.push(territory);
  }

  return territories;
}

function setupHummingbirdHover(bird: HummingbirdState, rng: SeededRandom): void {
  const anchor = bird.territory[bird.currentAnchorIndex];
  bird.mode = 'hover_drink';
  bird.stateTimer = 0;
  bird.stateDuration = rng.range(2.2, 4.2);
  bird.hoverOffsetAngle = rng.range(0, Math.PI * 2);

  const hoverDist = 0.85;
  bird.x = anchor.x + Math.cos(bird.hoverOffsetAngle) * hoverDist;
  bird.z = anchor.z + Math.sin(bird.hoverOffsetAngle) * hoverDist;
  bird.y = anchor.y + 0.45;

  const toFlowerX = anchor.x - bird.x;
  const toFlowerZ = anchor.z - bird.z;
  bird.yaw = Math.atan2(-toFlowerX, -toFlowerZ);
  bird.pitch = 0;
  bird.roll = 0;
}

function beginHummingbirdDart(bird: HummingbirdState, rng: SeededRandom): void {
  const count = bird.territory.length;
  let nextIdx = bird.currentAnchorIndex;
  if (count > 1) {
    nextIdx = (bird.currentAnchorIndex + rng.int(1, count - 1)) % count;
  }
  bird.nextAnchorIndex = nextIdx;
  const target = bird.territory[nextIdx];
  const nextAngle = rng.range(0, Math.PI * 2);
  bird.hoverOffsetAngle = nextAngle;

  bird.mode = 'darting';
  bird.stateTimer = 0;
  bird.stateDuration = rng.range(0.85, 1.55);

  bird.startX = bird.x;
  bird.startY = bird.y;
  bird.startZ = bird.z;

  bird.endX = target.x + Math.cos(nextAngle) * 0.85;
  bird.endY = target.y + 0.45;
  bird.endZ = target.z + Math.sin(nextAngle) * 0.85;

  const midX = (bird.startX + bird.endX) * 0.5;
  const midZ = (bird.startZ + bird.endZ) * 0.5;
  const dist = Math.hypot(bird.endX - bird.startX, bird.endZ - bird.startZ);
  const perpX = dist > 0.01 ? -(bird.endZ - bird.startZ) / dist : 0;
  const perpZ = dist > 0.01 ? (bird.endX - bird.startX) / dist : 0;
  const sideArc = rng.range(-2.2, 2.2);

  bird.ctrlX = midX + perpX * sideArc;
  bird.ctrlY = Math.max(bird.startY, bird.endY) + rng.range(1.6, 2.8);
  bird.ctrlZ = midZ + perpZ * sideArc;
}

function stepHummingbird(bird: HummingbirdState, dt: number, rng: SeededRandom): void {
  bird.wingPhase += dt * bird.wingFreqHz * Math.PI * 2;
  if (bird.wingPhase > Math.PI * 200) {
    bird.wingPhase -= Math.PI * 200;
  }
  bird.wingAngle = Math.sin(bird.wingPhase) * 0.95;

  bird.stateTimer += dt;

  if (bird.mode === 'hover_drink') {
    const anchor = bird.territory[bird.currentAnchorIndex];
    const hoverDist = 0.85;
    bird.x = anchor.x + Math.cos(bird.hoverOffsetAngle) * hoverDist;
    bird.z = anchor.z + Math.sin(bird.hoverOffsetAngle) * hoverDist;
    bird.y = anchor.y + 0.45 + Math.sin(bird.stateTimer * 5.5) * 0.08;

    const toFlowerX = anchor.x - bird.x;
    const toFlowerZ = anchor.z - bird.z;
    bird.yaw = Math.atan2(-toFlowerX, -toFlowerZ);
    // Gentle forward sipping pitch oscillation.
    bird.pitch = -0.12 - Math.sin(bird.stateTimer * 3.8) * 0.14;
    bird.roll = Math.sin(bird.stateTimer * 2.6) * 0.06;

    if (bird.stateTimer >= bird.stateDuration) {
      beginHummingbirdDart(bird, rng);
    }
    return;
  }

  // Darting along quadratic Bezier arc.
  const u = clamp(bird.stateTimer / Math.max(0.05, bird.stateDuration), 0, 1);
  // Smoothstep easing for crisp acceleration & deceleration.
  const t = u * u * (3 - 2 * u);
  const invT = 1 - t;

  bird.x = invT * invT * bird.startX + 2 * invT * t * bird.ctrlX + t * t * bird.endX;
  bird.y = invT * invT * bird.startY + 2 * invT * t * bird.ctrlY + t * t * bird.endY;
  bird.z = invT * invT * bird.startZ + 2 * invT * t * bird.ctrlZ + t * t * bird.endZ;

  // Analytical Bezier tangent.
  const tx = 2 * invT * (bird.ctrlX - bird.startX) + 2 * t * (bird.endX - bird.ctrlX);
  const ty = 2 * invT * (bird.ctrlY - bird.startY) + 2 * t * (bird.endY - bird.ctrlY);
  const tz = 2 * invT * (bird.ctrlZ - bird.startZ) + 2 * t * (bird.endZ - bird.ctrlZ);
  const horiz = Math.max(0.001, Math.hypot(tx, tz));

  bird.yaw = Math.atan2(-tx, -tz);
  bird.pitch = clamp(Math.atan2(ty, horiz), -0.5, 0.5);
  bird.roll = Math.sin(u * Math.PI) * 0.25;

  if (u >= 1) {
    bird.currentAnchorIndex = bird.nextAnchorIndex;
    setupHummingbirdHover(bird, rng);
  }
}

function spawnGroundAnimals(
  config: Readonly<BiomeWildlifeConfig>,
  world: WildlifeWorldQuery,
  rng: SeededRandom,
  scratchNormal: Vec3,
): GroundAnimalState[] {
  const animals: GroundAnimalState[] = [];
  const spawn = world.spawnPosition;
  const maxBound = world.playableHalfExtent - 45;
  const waterY = world.getWaterLevel();

  const bankTurtleCount = Math.ceil(config.riverTurtleCount / 2);
  const swimTurtleCount = Math.max(0, config.riverTurtleCount - bankTurtleCount);

  const findBankSpot = (
    minShore: number,
    maxShore: number,
    maxSlopeY: number,
  ): { x: number; z: number } => {
    for (let attempt = 0; attempt < 80; attempt++) {
      const z = clamp(spawn.z + rng.range(-260, 180), -maxBound, maxBound);
      const riverX = world.getRiverCenterX(z);
      const halfW = world.getRiverHalfWidth(z);
      const side = rng.chance(0.5) ? 1 : -1;
      const shoreOffset = rng.range(minShore, maxShore);
      const x = clamp(riverX + side * (halfW + shoreOffset), -maxBound, maxBound);

      const sd = world.getSignedShoreDistance(x, z);
      if (sd < minShore || sd > maxShore) {
        continue;
      }
      world.sampleTerrainNormal(x, z, scratchNormal);
      if (scratchNormal.y < maxSlopeY) {
        continue;
      }
      return { x, z };
    }

    // Deterministic fallback near spawn river bank.
    const z = clamp(spawn.z - 25, -maxBound, maxBound);
    const x = world.getRiverCenterX(z) + world.getRiverHalfWidth(z) + (minShore + maxShore) * 0.5;
    return { x: clamp(x, -maxBound, maxBound), z };
  };

  // 1. Riverbank Turtles (basking & crawling on sandy banks).
  for (let i = 0; i < bankTurtleCount; i++) {
    const spot = findBankSpot(1.2, 6.2, 0.85);
    const y = world.sampleTerrainHeight(spot.x, spot.z);
    world.sampleTerrainNormal(spot.x, spot.z, scratchNormal);
    animals.push({
      kind: 'turtle_bank',
      mode: i % 2 === 0 ? 'idle' : 'move',
      scale: rng.range(0.88, 1.15),
      x: spot.x,
      y,
      z: spot.z,
      yaw: rng.range(-Math.PI, Math.PI),
      pitch: 0,
      roll: 0,
      normalX: scratchNormal.x,
      normalY: scratchNormal.y,
      normalZ: scratchNormal.z,
      speed: 0.45,
      stateTimer: 0,
      stateDuration: rng.range(4.0, 9.0),
      animPhase: rng.range(0, Math.PI * 2),
      swimDirZ: 1,
      hopStartX: spot.x,
      hopStartY: y,
      hopStartZ: spot.z,
      hopEndX: spot.x,
      hopEndY: y,
      hopEndZ: spot.z,
      hopHeight: 0,
    });
  }

  // 2. Swimming Turtles (gliding on the river surface).
  for (let i = 0; i < swimTurtleCount; i++) {
    const z = clamp(spawn.z - 20 - i * 48 + rng.range(-12, 12), -maxBound + 30, maxBound - 30);
    const riverX = world.getRiverCenterX(z);
    const halfW = world.getRiverHalfWidth(z);
    const x = riverX + rng.range(-Math.max(1, halfW - 3.5), Math.max(1, halfW - 3.5));
    const swimDirZ = i % 2 === 0 ? -1 : 1;
    animals.push({
      kind: 'turtle_swim',
      mode: 'move',
      scale: rng.range(0.92, 1.18),
      x,
      y: waterY - 0.04,
      z,
      yaw: swimDirZ < 0 ? 0 : Math.PI,
      pitch: 0,
      roll: 0,
      normalX: 0,
      normalY: 1,
      normalZ: 0,
      speed: rng.range(0.9, 1.25),
      stateTimer: 0,
      stateDuration: 10,
      animPhase: rng.range(0, Math.PI * 2),
      swimDirZ,
      hopStartX: x,
      hopStartY: waterY - 0.04,
      hopStartZ: z,
      hopEndX: x,
      hopEndY: waterY - 0.04,
      hopEndZ: z,
      hopHeight: 0,
    });
  }

  // 3. Jungle Capybaras (wandering riverbanks & sunny glades).
  for (let i = 0; i < config.capybaraCount; i++) {
    const spot = findBankSpot(3.2, 26.0, 0.88);
    const y = world.sampleTerrainHeight(spot.x, spot.z);
    world.sampleTerrainNormal(spot.x, spot.z, scratchNormal);
    animals.push({
      kind: 'capybara',
      mode: i % 2 === 0 ? 'idle' : 'move',
      scale: rng.range(0.9, 1.12),
      x: spot.x,
      y,
      z: spot.z,
      yaw: rng.range(-Math.PI, Math.PI),
      pitch: 0,
      roll: 0,
      normalX: scratchNormal.x,
      normalY: scratchNormal.y,
      normalZ: scratchNormal.z,
      speed: rng.range(1.2, 1.55),
      stateTimer: 0,
      stateDuration: rng.range(3.0, 7.0),
      animPhase: rng.range(0, Math.PI * 2),
      swimDirZ: 1,
      hopStartX: spot.x,
      hopStartY: y,
      hopStartZ: spot.z,
      hopEndX: spot.x,
      hopEndY: y,
      hopEndZ: spot.z,
      hopHeight: 0,
    });
  }

  // 4. Riverbank Frogs (perched & hopping along damp grass shore).
  for (let i = 0; i < config.frogCount; i++) {
    const spot = findBankSpot(1.5, 7.2, 0.85);
    const y = world.sampleTerrainHeight(spot.x, spot.z);
    world.sampleTerrainNormal(spot.x, spot.z, scratchNormal);
    animals.push({
      kind: 'frog',
      mode: 'idle',
      scale: rng.range(0.88, 1.18),
      x: spot.x,
      y,
      z: spot.z,
      yaw: rng.range(-Math.PI, Math.PI),
      pitch: 0,
      roll: 0,
      normalX: scratchNormal.x,
      normalY: scratchNormal.y,
      normalZ: scratchNormal.z,
      speed: 0,
      stateTimer: 0,
      stateDuration: rng.range(2.5, 5.5),
      animPhase: rng.range(0, Math.PI * 2),
      swimDirZ: 1,
      hopStartX: spot.x,
      hopStartY: y,
      hopStartZ: spot.z,
      hopEndX: spot.x,
      hopEndY: y,
      hopEndZ: spot.z,
      hopHeight: 0,
    });
  }

  return animals;
}

function applyPlayerAvoidance(
  animal: GroundAnimalState,
  playerPos: Vec3 | undefined,
  dt: number,
): void {
  if (!playerPos) {
    return;
  }
  const dx = animal.x - playerPos.x;
  const dz = animal.z - playerPos.z;
  const distSq = dx * dx + dz * dz;
  if (distSq > 0.0001 && distSq < 2.2 * 2.2) {
    const awayYaw = Math.atan2(-dx, -dz);
    animal.yaw = steerAngle(animal.yaw, awayYaw, 3.2 * dt);
  }
}

function stepGroundAnimal(
  animal: GroundAnimalState,
  world: WildlifeWorldQuery,
  dt: number,
  rng: SeededRandom,
  scratchNormal: Vec3,
  scratchObstacles: TreeCollider[],
  playerPos?: Vec3,
): void {
  const maxBound = world.playableHalfExtent - 25;
  animal.animPhase += dt * 4.2;

  if (animal.kind === 'turtle_swim') {
    // Swim along the river channel at waterLevel - 0.04.
    const fwdX = -Math.sin(animal.yaw);
    const fwdZ = -Math.cos(animal.yaw);

    // Compute desired heading along river centerline.
    const lookAheadZ = clamp(animal.z + animal.swimDirZ * 14, -maxBound, maxBound);
    const targetX = world.getRiverCenterX(lookAheadZ);
    const dx = targetX - animal.x;
    const dz = lookAheadZ - animal.z;
    const desiredYaw = Math.atan2(-dx, -dz);
    animal.yaw = steerAngle(animal.yaw, desiredYaw, 1.35 * dt);

    // Reverse cleanly before world boundary.
    const turnLimit = world.playableHalfExtent - 60;
    if (animal.z > turnLimit && animal.swimDirZ > 0) {
      animal.swimDirZ = -1;
    } else if (animal.z < -turnLimit && animal.swimDirZ < 0) {
      animal.swimDirZ = 1;
    }

    const nextX = clamp(animal.x + fwdX * animal.speed * dt, -maxBound, maxBound);
    const nextZ = clamp(animal.z + fwdZ * animal.speed * dt, -maxBound, maxBound);

    // Keep strictly inside the river channel.
    const riverX = world.getRiverCenterX(nextZ);
    const halfW = world.getRiverHalfWidth(nextZ);
    const maxOffset = Math.max(1.5, halfW - 2.4);
    animal.x = clamp(nextX, riverX - maxOffset, riverX + maxOffset);
    animal.z = nextZ;
    animal.y = world.getWaterLevel() - 0.04 + Math.sin(animal.animPhase * 0.7) * 0.03;
    animal.normalX = 0;
    animal.normalY = 1;
    animal.normalZ = 0;
    animal.pitch = Math.sin(animal.animPhase * 0.7) * 0.04;
    animal.roll = Math.sin(animal.animPhase * 0.5) * 0.05;
    return;
  }

  if (animal.kind === 'frog') {
    animal.stateTimer += dt;

    if (animal.mode === 'idle') {
      animal.y = world.sampleTerrainHeight(animal.x, animal.z);
      world.sampleTerrainNormal(animal.x, animal.z, scratchNormal);
      animal.normalX = scratchNormal.x;
      animal.normalY = scratchNormal.y;
      animal.normalZ = scratchNormal.z;
      animal.pitch = 0;
      animal.roll = 0;

      if (animal.stateTimer >= animal.stateDuration) {
        // Attempt a validated short parabolic hop that stays out of deep water.
        let foundHop = false;
        for (let attempt = 0; attempt < 8; attempt++) {
          const hopYaw = animal.yaw + rng.range(-1.35, 1.35);
          const hopDist = rng.range(0.7, 1.1);
          const endX = clamp(animal.x - Math.sin(hopYaw) * hopDist, -maxBound, maxBound);
          const endZ = clamp(animal.z - Math.cos(hopYaw) * hopDist, -maxBound, maxBound);
          const sd = world.getSignedShoreDistance(endX, endZ);
          if (sd >= 1.0 && sd <= 10.5) {
            animal.yaw = hopYaw;
            animal.hopStartX = animal.x;
            animal.hopStartY = animal.y;
            animal.hopStartZ = animal.z;
            animal.hopEndX = endX;
            animal.hopEndY = world.sampleTerrainHeight(endX, endZ);
            animal.hopEndZ = endZ;
            animal.hopHeight = rng.range(0.38, 0.52);
            animal.mode = 'move';
            animal.stateTimer = 0;
            animal.stateDuration = 0.42;
            foundHop = true;
            break;
          }
        }
        if (!foundHop) {
          animal.yaw = wrapAngle(animal.yaw + Math.PI * 0.65);
          animal.stateTimer = 0;
          animal.stateDuration = rng.range(1.5, 3.0);
        }
      }
      return;
    }

    // Parabolic hop arc.
    const u = clamp(animal.stateTimer / Math.max(0.05, animal.stateDuration), 0, 1);
    animal.x = animal.hopStartX + (animal.hopEndX - animal.hopStartX) * u;
    animal.z = animal.hopStartZ + (animal.hopEndZ - animal.hopStartZ) * u;
    const baseY = animal.hopStartY + (animal.hopEndY - animal.hopStartY) * u;
    const arcY = 4 * u * (1 - u) * animal.hopHeight;
    const terrainY = world.sampleTerrainHeight(animal.x, animal.z);
    animal.y = Math.max(terrainY, baseY + arcY);
    animal.pitch = (0.5 - u) * 0.65;
    animal.roll = 0;

    if (u >= 1) {
      animal.x = animal.hopEndX;
      animal.z = animal.hopEndZ;
      animal.y = world.sampleTerrainHeight(animal.x, animal.z);
      animal.mode = 'idle';
      animal.stateTimer = 0;
      animal.stateDuration = rng.range(2.5, 5.5);
    }
    return;
  }

  // Land wanderers: turtle_bank & capybara.
  animal.stateTimer += dt;
  const isTurtle = animal.kind === 'turtle_bank';
  const minShore = isTurtle ? 0.7 : 2.0;
  const maxShore = isTurtle ? 8.5 : 32.0;

  if (animal.mode === 'idle') {
    animal.y = world.sampleTerrainHeight(animal.x, animal.z);
    world.sampleTerrainNormal(animal.x, animal.z, scratchNormal);
    animal.normalX = scratchNormal.x;
    animal.normalY = scratchNormal.y;
    animal.normalZ = scratchNormal.z;
    // Subtle grazing head-bob for capybaras.
    animal.pitch = isTurtle ? 0 : Math.sin(animal.animPhase * 0.9) * 0.06;
    animal.roll = 0;

    if (animal.stateTimer >= animal.stateDuration) {
      animal.mode = 'move';
      animal.stateTimer = 0;
      animal.stateDuration = isTurtle ? rng.range(3.5, 7.5) : rng.range(4.0, 8.5);
      animal.yaw = wrapAngle(animal.yaw + rng.range(-1.1, 1.1));
    }
    return;
  }

  // Gentle player avoidance for wandering land animals.
  applyPlayerAvoidance(animal, playerPos, dt);

  // Subtle organic wander drift.
  animal.yaw = wrapAngle(animal.yaw + Math.sin(animal.animPhase * 0.25) * 0.35 * dt);

  // Steer away from shoreline bounds.
  const shoreDist = world.getSignedShoreDistance(animal.x, animal.z);
  const riverX = world.getRiverCenterX(animal.z);
  const sideSign = animal.x >= riverX ? 1 : -1;
  if (shoreDist < minShore + 0.5) {
    // Steer away from water.
    const awayWaterYaw = Math.atan2(-sideSign, 0);
    animal.yaw = steerAngle(animal.yaw, awayWaterYaw, 2.5 * dt);
  } else if (shoreDist > maxShore - 1.0) {
    // Steer gently back toward riverbank band.
    const towardRiverYaw = Math.atan2(sideSign, 0);
    animal.yaw = steerAngle(animal.yaw, towardRiverYaw, 2.0 * dt);
  }

  // Avoid tree trunks for capybaras via SpatialGrid if available.
  if (!isTurtle && world.queryObstacles) {
    const count = world.queryObstacles(animal.x, animal.z, 2.4, scratchObstacles);
    for (let i = 0; i < count; i++) {
      const obs = scratchObstacles[i];
      const dx = animal.x - obs.x;
      const dz = animal.z - obs.z;
      const dist = Math.hypot(dx, dz);
      const minR = obs.trunkRadius + 1.25;
      if (dist > 0.001 && dist < minR) {
        const awayObsYaw = Math.atan2(-dx, -dz);
        animal.yaw = steerAngle(animal.yaw, awayObsYaw, 4.0 * dt);
      }
    }
  }

  const fwdX = -Math.sin(animal.yaw);
  const fwdZ = -Math.cos(animal.yaw);
  const candX = clamp(animal.x + fwdX * animal.speed * dt, -maxBound, maxBound);
  const candZ = clamp(animal.z + fwdZ * animal.speed * dt, -maxBound, maxBound);

  const candShore = world.getSignedShoreDistance(candX, candZ);
  world.sampleTerrainNormal(candX, candZ, scratchNormal);

  if (candShore >= minShore && scratchNormal.y >= 0.78) {
    animal.x = candX;
    animal.z = candZ;
    animal.normalX = scratchNormal.x;
    animal.normalY = scratchNormal.y;
    animal.normalZ = scratchNormal.z;
  } else {
    // Turn around smoothly if candidate step would enter water or steep cliff.
    animal.yaw = wrapAngle(animal.yaw + 2.4 * dt);
    world.sampleTerrainNormal(animal.x, animal.z, scratchNormal);
    animal.normalX = scratchNormal.x;
    animal.normalY = scratchNormal.y;
    animal.normalZ = scratchNormal.z;
  }

  animal.y = world.sampleTerrainHeight(animal.x, animal.z);
  animal.pitch = 0;
  // Gentle side-to-side waddle while moving.
  animal.roll = Math.sin(animal.animPhase * (isTurtle ? 1.2 : 1.8)) * (isTurtle ? 0.04 : 0.065);

  if (animal.stateTimer >= animal.stateDuration) {
    animal.mode = 'idle';
    animal.stateTimer = 0;
    animal.stateDuration = isTurtle ? rng.range(4.0, 9.0) : rng.range(3.0, 7.0);
  }
}

export function createWildlifeSimulation(
  config: Readonly<BiomeWildlifeConfig>,
  world: WildlifeWorldQuery,
  seed: number,
): WildlifeSimulationState {
  const rng = new SeededRandom(seed + 4040);
  const scratchNormal: Vec3 = { x: 0, y: 1, z: 0 };
  const scratchObstacles: TreeCollider[] = [];

  const flockCount = Math.max(1, config.flockCount);
  const birdsPerFlock = Math.max(1, config.birdsPerFlock);
  const circuits = createFlockCircuits(flockCount, world, rng);
  const flockBirds: FlockBirdState[] = [];
  const flockColorCount = Math.max(1, config.flockColors.length);

  for (let f = 0; f < circuits.length; f++) {
    const circuit = circuits[f];
    const flockBaseColor = f % flockColorCount;
    for (let b = 0; b < birdsPerFlock; b++) {
      // Stagger birds in a loose organic V/echelon formation.
      const rank = b - (birdsPerFlock - 1) * 0.5;
      const bird: FlockBirdState = {
        flockIndex: f,
        colorIndex: (flockBaseColor + (b % 2)) % flockColorCount,
        scale: rng.range(0.88, 1.15),
        phaseOffset: b * 0.085 + rng.range(-0.02, 0.02),
        lateralOffset: rank * 3.4 + rng.range(-1.2, 1.2),
        verticalOffset: rng.range(-2.6, 2.6),
        wingFreqHz: rng.range(4.8, 6.0),
        wingPhase: rng.range(0, Math.PI * 2),
        glidePhase: rng.range(0, Math.PI * 2),
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        pitch: 0,
        roll: 0,
        wingAngle: 0,
      };
      evaluateFlockBird(bird, circuit, 0, world);
      flockBirds.push(bird);
    }
  }

  const territories = buildHummingbirdTerritories(config.hummingbirdCount, world, rng);
  const hummingbirds: HummingbirdState[] = [];
  const humColorCount = Math.max(1, config.hummingbirdColors.length);

  for (let i = 0; i < territories.length; i++) {
    const territory = territories[i];
    const bird: HummingbirdState = {
      colorIndex: i % humColorCount,
      scale: rng.range(0.9, 1.15),
      territory,
      currentAnchorIndex: 0,
      nextAnchorIndex: territory.length > 1 ? 1 : 0,
      mode: 'hover_drink',
      stateTimer: 0,
      stateDuration: rng.range(1.2, 3.8),
      wingFreqHz: rng.range(30, 36),
      wingPhase: rng.range(0, Math.PI * 2),
      hoverOffsetAngle: 0,
      startX: 0,
      startY: 0,
      startZ: 0,
      ctrlX: 0,
      ctrlY: 0,
      ctrlZ: 0,
      endX: 0,
      endY: 0,
      endZ: 0,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      roll: 0,
      wingAngle: 0,
    };
    setupHummingbirdHover(bird, rng);
    // Stagger initial timer so hummingbirds don't all dart in lockstep.
    bird.stateTimer = rng.range(0, bird.stateDuration * 0.85);
    hummingbirds.push(bird);
  }

  const groundAnimals = spawnGroundAnimals(config, world, rng, scratchNormal);

  return {
    circuits,
    flockBirds,
    hummingbirds,
    groundAnimals,
    rng,
    elapsedTime: 0,
    scratchNormal,
    scratchObstacles,
  };
}

export function stepWildlifeSimulation(
  state: WildlifeSimulationState,
  world: WildlifeWorldQuery,
  dt: number,
  playerPos?: Vec3,
): void {
  if (dt <= 0) {
    return;
  }

  state.elapsedTime += dt;

  // 1. Update flock birds.
  for (let i = 0; i < state.flockBirds.length; i++) {
    const bird = state.flockBirds[i];
    bird.wingPhase += dt * bird.wingFreqHz * Math.PI * 2;
    if (bird.wingPhase > Math.PI * 200) {
      bird.wingPhase -= Math.PI * 200;
    }
    const circuit = state.circuits[bird.flockIndex];
    evaluateFlockBird(bird, circuit, state.elapsedTime, world);
  }

  // 2. Update hummingbirds.
  for (let i = 0; i < state.hummingbirds.length; i++) {
    stepHummingbird(state.hummingbirds[i], dt, state.rng);
  }

  // 3. Update ground & riverbank animals.
  for (let i = 0; i < state.groundAnimals.length; i++) {
    stepGroundAnimal(
      state.groundAnimals[i],
      world,
      dt,
      state.rng,
      state.scratchNormal,
      state.scratchObstacles,
      playerPos,
    );
  }
}
