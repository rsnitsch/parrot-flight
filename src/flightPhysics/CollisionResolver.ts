import type { FlightConfig } from './FlightConfig.ts';
import type { FlightState, Vec3 } from './FlightState.ts';

export type CollisionSurfaceType = 'terrain' | 'water' | 'tree';

/**
 * Pure data representation of a tree or boulder collider stored in the world's SpatialGrid.
 * Kept free of Three.js dependencies so collision math is directly unit-testable.
 */
export interface TreeCollider {
  x: number;
  z: number;
  baseY: number;
  /** Height of vertical trunk cylinder above baseY (0 for rocks/bushes without trunks). */
  trunkHeight: number;
  /** Radius of vertical trunk cylinder (0 if none). */
  trunkRadius: number;
  /** World Y center of spherical foliage crown or boulder volume. */
  crownY: number;
  /** Radius of spherical foliage crown or boulder volume (0 if none). */
  crownRadius: number;
}

/**
 * World query contract consumed by CollisionResolver.
 */
export interface WorldCollisionQuery {
  sampleTerrainHeight(x: number, z: number): number;
  sampleTerrainNormal(x: number, z: number, out: Vec3): Vec3;
  getWaterLevel(): number;
  isWaterAt(x: number, z: number): boolean;
  /**
   * Fills `out` with obstacles overlapping the horizontal circle (x, z, radius)
   * and returns the number of entries written (allocation-free).
   */
  queryObstacles(x: number, z: number, radius: number, out: TreeCollider[]): number;
}

export interface CollisionResolutionResult {
  collided: boolean;
  surface: CollisionSurfaceType | null;
  normal: Vec3;
}

export interface CollisionResolverOptions {
  /** Bounding sphere radius of the bird in meters (default 0.9). */
  birdRadius?: number;
  /** Distance from world center where gentle turn-back steering begins (meters). */
  softBoundaryStart?: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function wrapAnglePi(angle: number): number {
  let a = (angle + Math.PI) % (Math.PI * 2);
  if (a < 0) {
    a += Math.PI * 2;
  }
  return a - Math.PI;
}

/**
 * Kid-friendly soft collision & world-boundary resolver:
 * - No crash, no game over, no getting stuck in trees or hillsides.
 * - Upward-biased bounce normals (normal.y >= 0.6) with pitch recovery and grace timer.
 * - Gentle automatic turn-back guidance near the outer edge of the ~800m x 800m jungle.
 */
export class CollisionResolver {
  private readonly birdRadius: number;
  private readonly softBoundaryStart: number;

  // Pre-allocated scratch buffers to guarantee zero GC allocations per 60 Hz tick.
  private readonly obstacleBuffer: TreeCollider[] = [];
  private readonly scratchNormal: Vec3 = { x: 0, y: 1, z: 0 };
  private readonly result: CollisionResolutionResult = {
    collided: false,
    surface: null,
    normal: { x: 0, y: 1, z: 0 },
  };

  constructor(options?: CollisionResolverOptions) {
    this.birdRadius = options?.birdRadius ?? 0.9;
    this.softBoundaryStart = options?.softBoundaryStart ?? 330;
  }

  /**
   * Resolves soft world boundary steering and collisions against trees, water, and terrain.
   */
  public resolve(
    state: FlightState,
    config: Readonly<FlightConfig>,
    world: WorldCollisionQuery,
    dt: number,
  ): CollisionResolutionResult {
    this.result.collided = false;
    this.result.surface = null;
    this.result.normal.x = 0;
    this.result.normal.y = 1;
    this.result.normal.z = 0;

    // 1. Gentle turn-back guidance near the outer perimeter of the playable jungle.
    this.applySoftBoundaryGuidance(state, config, dt);

    // 2. Broadphase + narrowphase against nearby tree trunks, canopies, and boulders.
    const queryRadius = this.birdRadius + 9.5;
    const count = world.queryObstacles(
      state.position.x,
      state.position.z,
      queryRadius,
      this.obstacleBuffer,
    );

    for (let i = 0; i < count; i++) {
      const obs = this.obstacleBuffer[i];
      if (this.resolveSingleObstacle(state, config, obs)) {
        this.result.collided = true;
        this.result.surface = 'tree';
      }
    }

    // 3. Terrain and river water surface soft bounce (evaluated after obstacle push-out
    // so the bird can never be pushed below ground or water).
    const terrainY = world.sampleTerrainHeight(state.position.x, state.position.z);
    const overWater = world.isWaterAt(state.position.x, state.position.z);
    const waterY = world.getWaterLevel();

    const terrainFloorY = terrainY + Math.max(config.minAltitude, this.birdRadius);
    const waterFloorY = waterY + Math.max(1.1, this.birdRadius);

    if (overWater && waterFloorY >= terrainFloorY && state.position.y < waterFloorY) {
      state.position.y = waterFloorY;
      this.applyUpwardBounce(state, config, 0, 1, 0, 'water');
    } else if (state.position.y < terrainFloorY) {
      state.position.y = terrainFloorY;
      world.sampleTerrainNormal(state.position.x, state.position.z, this.scratchNormal);
      this.applyUpwardBounce(
        state,
        config,
        this.scratchNormal.x,
        this.scratchNormal.y,
        this.scratchNormal.z,
        'terrain',
      );
    }

    // Refresh attitude flags if pitch changed due to a soft bounce.
    if (this.result.collided) {
      state.isDiving = state.pitch < -0.14;
      state.isGliding =
        state.flapImpulseTimer <= 0 &&
        (state.isDiving ||
          (state.pitch <= 0.02 && state.speed >= config.cruiseSpeed * 0.96));
    }

    return this.result;
  }

  /**
   * Computes the safe ground/water surface elevation under the camera so
   * FollowCamera never clips into hillsides or dips underwater.
   */
  public sampleCameraFloorHeight(
    camX: number,
    camZ: number,
    birdX: number,
    birdZ: number,
    world: WorldCollisionQuery,
  ): number {
    const camTerrain = world.sampleTerrainHeight(camX, camZ);
    const midTerrain = world.sampleTerrainHeight(
      (camX + birdX) * 0.5,
      (camZ + birdZ) * 0.5,
    );
    let floor = Math.max(camTerrain, midTerrain - 0.8);
    if (world.isWaterAt(camX, camZ)) {
      floor = Math.max(floor, world.getWaterLevel());
    }
    return floor;
  }

  private resolveSingleObstacle(
    state: FlightState,
    config: Readonly<FlightConfig>,
    obs: TreeCollider,
  ): boolean {
    let hit = false;

    // A. Spherical foliage crown / boulder check.
    if (obs.crownRadius > 0) {
      const dx = state.position.x - obs.x;
      const dy = state.position.y - obs.crownY;
      const dz = state.position.z - obs.z;
      const minDist = obs.crownRadius + this.birdRadius;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        let nx = 0;
        let ny = 1;
        let nz = 0;
        if (dist > 1e-5) {
          nx = dx / dist;
          ny = dy / dist;
          nz = dz / dist;
        }
        const pushDist = minDist + 0.04;
        state.position.x = obs.x + nx * pushDist;
        state.position.y = obs.crownY + ny * pushDist;
        state.position.z = obs.z + nz * pushDist;

        this.applyUpwardBounce(state, config, nx, ny, nz, 'tree');
        hit = true;
      }
    }

    // B. Vertical trunk cylinder/capsule check.
    if (obs.trunkRadius > 0 && obs.trunkHeight > 0) {
      const clampedY = clamp(
        state.position.y,
        obs.baseY,
        obs.baseY + obs.trunkHeight,
      );
      const dx = state.position.x - obs.x;
      const dy = state.position.y - clampedY;
      const dz = state.position.z - obs.z;
      const minDist = obs.trunkRadius + this.birdRadius;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq < minDist * minDist) {
        const horizDist = Math.hypot(dx, dz);
        let nx = 0;
        let nz = 1;
        if (horizDist > 1e-5) {
          nx = dx / horizDist;
          nz = dz / horizDist;
        } else {
          // Push opposite current heading if centered exactly on trunk axis.
          nx = Math.sin(state.yaw);
          nz = Math.cos(state.yaw);
        }

        const pushHoriz = obs.trunkRadius + this.birdRadius + 0.05;
        state.position.x = obs.x + nx * pushHoriz;
        state.position.z = obs.z + nz * pushHoriz;

        this.applyUpwardBounce(state, config, nx, 0.65, nz, 'tree');
        hit = true;
      }
    }

    return hit;
  }

  private applyUpwardBounce(
    state: FlightState,
    config: Readonly<FlightConfig>,
    rawNx: number,
    rawNy: number,
    rawNz: number,
    surface: CollisionSurfaceType,
  ): void {
    // Guarantee an upward-biased bounce normal (normal.y >= 0.6 per architecture spec).
    const biasedY = Math.max(rawNy, 0.6);
    const invLen = 1 / Math.max(1e-6, Math.hypot(rawNx, biasedY, rawNz));
    const nx = rawNx * invLen;
    const ny = biasedY * invLen;
    const nz = rawNz * invLen;

    // Reflect horizontal heading smoothly away from steep slopes or tree trunks/crowns.
    const horizLen = Math.hypot(nx, nz);
    if (horizLen > 0.18) {
      const hnx = nx / horizLen;
      const hnz = nz / horizLen;

      // Current horizontal forward vector (yaw=0 -> (0, -1)).
      const fwdX = -Math.sin(state.yaw);
      const fwdZ = -Math.cos(state.yaw);
      const intoSurface = fwdX * hnx + fwdZ * hnz;

      if (intoSurface < -0.05) {
        // Reflect horizontal direction across horizontal normal.
        const reflX = fwdX - 2 * intoSurface * hnx;
        const reflZ = fwdZ - 2 * intoSurface * hnz;
        const targetYaw = Math.atan2(-reflX, -reflZ);
        const yawDelta = wrapAnglePi(targetYaw - state.yaw);
        const blend = surface === 'tree' ? 0.78 : 0.55;
        state.yaw += yawDelta * blend;
      }
    }

    // Enforce gentle upward climb angle, upward lift boost, and no-stall speed floor.
    if (state.pitch < config.bounceMinPitchRad) {
      state.pitch = config.bounceMinPitchRad;
    }
    state.verticalBoost = Math.max(
      state.verticalBoost,
      config.bounceUpwardBoost * (0.85 + 0.25 * ny),
    );
    state.speed = clamp(state.speed * 0.92, config.minSpeed, config.maxSpeed);
    state.bounceGraceTimer = Math.max(state.bounceGraceTimer, config.bounceGraceDuration);
    state.bouncedThisStep = true;

    // Recompute velocity vector consistent with updated heading, pitch, and upward boost.
    const cosPitch = Math.cos(state.pitch);
    const sinPitch = Math.sin(state.pitch);
    state.velocity.x = -Math.sin(state.yaw) * cosPitch * state.speed;
    state.velocity.y = Math.max(
      sinPitch * state.speed + state.verticalBoost,
      config.bounceUpwardBoost,
    );
    state.velocity.z = -Math.cos(state.yaw) * cosPitch * state.speed;

    this.result.collided = true;
    this.result.surface = surface;
    this.result.normal.x = nx;
    this.result.normal.y = ny;
    this.result.normal.z = nz;
  }

  private applySoftBoundaryGuidance(
    state: FlightState,
    config: Readonly<FlightConfig>,
    dt: number,
  ): void {
    const maxExtent = config.arenaHalfExtent;
    const start = Math.min(this.softBoundaryStart, maxExtent - 20);
    const radial = Math.max(Math.abs(state.position.x), Math.abs(state.position.z));

    if (radial <= start) {
      return;
    }

    const strength = clamp((radial - start) / Math.max(1, maxExtent - start), 0, 1);
    // Inward yaw pointing back toward world center (0, 0).
    const inwardYaw = Math.atan2(state.position.x, state.position.z);
    const yawDiff = wrapAnglePi(inwardYaw - state.yaw);

    // Only guide the bird inward if it is still angled away from the valley center.
    if (Math.abs(yawDiff) > 0.12) {
      const turnStep =
        Math.sign(yawDiff) *
        Math.min(Math.abs(yawDiff), (1.1 + strength * 2.4) * dt);
      state.yaw += turnStep;
      const bankTarget = clamp(Math.sign(yawDiff) * strength * 0.45, -0.5, 0.5);
      state.roll += (bankTarget - state.roll) * Math.min(1, 4 * dt);
    }
  }
}
