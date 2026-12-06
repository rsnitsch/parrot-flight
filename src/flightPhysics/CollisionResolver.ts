import type { FlightConfig } from './FlightConfig.ts';
import type { FlightState, Vec3 } from './FlightState.ts';

export type CollisionSurfaceType = 'terrain' | 'water' | 'tree';

/**
 * Pure data representation of a tree or boulder collider stored in the world's SpatialGrid.
 * Supports oblate ellipsoid canopies (`crownRadius` in XZ, `crownRadiusY` in Y) and
 * optional leaning crown offsets (`crownX`, `crownZ`) so colliders fit visual foliage tightly.
 */
export interface TreeCollider {
  x: number;
  z: number;
  baseY: number;
  /** Height of vertical trunk cylinder above baseY (0 for rocks/bushes without trunks). */
  trunkHeight: number;
  /** Radius of vertical trunk cylinder (0 if none). */
  trunkRadius: number;
  /** Optional world X center of foliage crown if leaning (defaults to x). */
  crownX?: number;
  /** World Y center of oblate foliage crown or boulder volume. */
  crownY: number;
  /** Optional world Z center of foliage crown if leaning (defaults to z). */
  crownZ?: number;
  /** Horizontal XZ radius of foliage crown or boulder volume (0 if none). */
  crownRadius: number;
  /** Vertical Y half-height of oblate foliage crown (defaults to crownRadius). */
  crownRadiusY?: number;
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
  /** Tight body bounding radius of the bird in meters (default 0.42). */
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
 * Maximum horizontal yaw nudge (radians) applied in a single physics tick during
 * a side/trunk glance so the bird and chase camera never whip violently sideways.
 */
const MAX_GLANCE_YAW_STEP_RAD = 0.14;

/**
 * Kid-friendly soft collision & world-boundary resolver:
 * - Tight oblate canopy & trunk bounds so close flybys (0.5m+) never trigger phantom hits.
 * - Treetop brushes apply a gentle upward cushion with ZERO horizontal yaw spin.
 * - Direct trunk/side hits glide tangentially forward around the tree without camera whip.
 * - Gentle automatic turn-back guidance near the outer edge of the ~800m x 800m jungle.
 */
export class CollisionResolver {
  private readonly birdRadius: number;
  private readonly softBoundaryStart?: number;

  // Pre-allocated scratch buffers to guarantee zero GC allocations per 60 Hz tick.
  private readonly obstacleBuffer: TreeCollider[] = [];
  private readonly scratchNormal: Vec3 = { x: 0, y: 1, z: 0 };
  private readonly result: CollisionResolutionResult = {
    collided: false,
    surface: null,
    normal: { x: 0, y: 1, z: 0 },
  };

  constructor(options?: CollisionResolverOptions) {
    this.birdRadius = options?.birdRadius ?? 0.42;
    this.softBoundaryStart = options?.softBoundaryStart;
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

    // 2. Broadphase + narrowphase against nearby tree trunks, oblate canopies, and boulders.
    const queryRadius = this.birdRadius + 8.5;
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
    const waterFloorY = waterY + Math.max(0.75, this.birdRadius + 0.2);

    if (overWater && waterFloorY >= terrainFloorY && state.position.y < waterFloorY) {
      state.position.y = waterFloorY;
      this.applyUpwardBounce(state, config, 0, 1, 0, 0.85, 'water');
    } else if (state.position.y < terrainFloorY) {
      state.position.y = terrainFloorY;
      world.sampleTerrainNormal(state.position.x, state.position.z, this.scratchNormal);
      this.applyUpwardBounce(
        state,
        config,
        this.scratchNormal.x,
        this.scratchNormal.y,
        this.scratchNormal.z,
        0.9,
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

    // A. Oblate ellipsoid foliage crown / boulder check.
    if (obs.crownRadius > 0) {
      const cx = obs.crownX ?? obs.x;
      const cy = obs.crownY;
      const cz = obs.crownZ ?? obs.z;

      const rx = obs.crownRadius + this.birdRadius;
      const ry = (obs.crownRadiusY ?? obs.crownRadius) + this.birdRadius;

      const dx = state.position.x - cx;
      const dy = state.position.y - cy;
      const dz = state.position.z - cz;

      const ux = dx / rx;
      const uy = dy / ry;
      const uz = dz / rx;
      const uSq = ux * ux + uy * uy + uz * uz;

      if (uSq < 1) {
        const uLen = Math.sqrt(uSq);
        const penetration = 1 - uLen;

        let nx = 0;
        let ny = 1;
        let nz = 0;

        if (uLen > 1e-5) {
          // Push smoothly right onto the ellipsoid boundary (+1.5cm margin).
          const surfaceScale = 1.005 / uLen;
          state.position.x = cx + dx * surfaceScale;
          state.position.y = cy + dy * surfaceScale;
          state.position.z = cz + dz * surfaceScale;

          // True outward surface normal of the ellipsoid: gradient (dx/rx^2, dy/ry^2, dz/rx^2).
          const gx = ux / rx;
          const gy = uy / ry;
          const gz = uz / rx;
          const gInv = 1 / Math.max(1e-6, Math.hypot(gx, gy, gz));
          nx = gx * gInv;
          ny = gy * gInv;
          nz = gz * gInv;
        } else {
          state.position.y = cy + ry + 0.02;
        }

        // Scale lift softly with penetration depth so light leaf grazes feel cushioned.
        const impactScale = clamp(0.48 + penetration * 1.6, 0.48, 1.0);
        this.applyUpwardBounce(state, config, nx, ny, nz, impactScale, 'tree');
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
          // Slight lateral offset perpendicular to current heading if exactly on axis.
          nx = Math.cos(state.yaw);
          nz = -Math.sin(state.yaw);
        }

        const pushHoriz = minDist + 0.02;
        state.position.x = obs.x + nx * pushHoriz;
        state.position.z = obs.z + nz * pushHoriz;

        this.applyUpwardBounce(state, config, nx, 0.2, nz, 0.85, 'tree');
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
    impactScale: number,
    surface: CollisionSurfaceType,
  ): void {
    // Guarantee an upward-biased bounce normal (normal.y >= 0.6 per architecture spec).
    const biasedY = Math.max(rawNy, 0.6);
    const invLen = 1 / Math.max(1e-6, Math.hypot(rawNx, biasedY, rawNz));
    const nx = rawNx * invLen;
    const ny = biasedY * invLen;
    const nz = rawNz * invLen;

    // Only nudge horizontal heading on genuine side/frontal hits (rawNy < 0.38).
    // Treetop skims (rawNy >= 0.38), water skims, and normal hills keep 100% of current yaw!
    const horizLen = Math.hypot(rawNx, rawNz);
    if (surface !== 'water' && rawNy < 0.38 && horizLen > 0.25) {
      const hnx = rawNx / horizLen;
      const hnz = rawNz / horizLen;

      // Current horizontal forward vector (yaw=0 -> (0, -1)).
      const fwdX = -Math.sin(state.yaw);
      const fwdZ = -Math.cos(state.yaw);
      const intoSurface = fwdX * hnx + fwdZ * hnz;

      if (intoSurface < -0.05) {
        // Choose the forward-preserving tangent around the obstacle instead of
        // mirror-reflecting backward (prevents disorienting 180-degree whip!).
        const t1x = -hnz;
        const t1z = hnx;
        const dot1 = fwdX * t1x + fwdZ * t1z;
        const tangX = dot1 >= 0 ? t1x : -t1x;
        const tangZ = dot1 >= 0 ? t1z : -t1z;

        const slideX = tangX * 0.88 + hnx * 0.24;
        const slideZ = tangZ * 0.88 + hnz * 0.24;
        const targetYaw = Math.atan2(-slideX, -slideZ);
        const yawDelta = wrapAnglePi(targetYaw - state.yaw);

        const maxStep = MAX_GLANCE_YAW_STEP_RAD * clamp(-intoSurface, 0.25, 1);
        const clampedStep = clamp(yawDelta, -maxStep, maxStep);
        state.yaw += clampedStep;
        state.roll = clamp(state.roll - clampedStep * 0.8, -0.55, 0.55);
      }
    }

    // Gentle pitch recovery and soft upward lift without skyrocketing.
    const minRecoveryPitch =
      surface === 'tree' && rawNy >= 0.38
        ? config.bounceMinPitchRad * 0.75
        : config.bounceMinPitchRad;

    if (state.pitch < minRecoveryPitch) {
      state.pitch = minRecoveryPitch;
    }

    const boostTarget = config.bounceUpwardBoost * impactScale;
    state.verticalBoost = Math.max(state.verticalBoost, boostTarget);
    state.speed = clamp(state.speed * 0.96, config.minSpeed, config.maxSpeed);
    state.bounceGraceTimer = Math.max(state.bounceGraceTimer, config.bounceGraceDuration);
    state.bouncedThisStep = true;

    // Recompute velocity vector consistent with updated heading, pitch, and upward boost.
    const cosPitch = Math.cos(state.pitch);
    const sinPitch = Math.sin(state.pitch);
    state.velocity.x = -Math.sin(state.yaw) * cosPitch * state.speed;
    state.velocity.y = Math.max(sinPitch * state.speed + state.verticalBoost, boostTarget);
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
    const configuredStart = this.softBoundaryStart ?? maxExtent - 4;
    const start = Math.min(configuredStart, maxExtent - 2);

    const overX = Math.max(0, Math.abs(state.position.x) - start);
    const overZ = Math.max(0, Math.abs(state.position.z) - start);

    if (overX <= 0 && overZ <= 0) {
      return;
    }

    const span = Math.max(1, maxExtent - start);
    const strength = clamp(Math.max(overX, overZ) / span, 0, 1);

    // Point inward strictly from whichever outer border(s) were reached, with a tiny
    // center bias to break exact 180-degree head-on symmetry cleanly.
    const inX =
      (overX > 0 ? -Math.sign(state.position.x) * overX : 0) -
      state.position.x * 0.002;
    const inZ =
      (overZ > 0 ? -Math.sign(state.position.z) * overZ : 0) -
      state.position.z * 0.002;

    // Yaw convention: yaw=0 faces -Z -> forward = (-sin(yaw), -cos(yaw)).
    const inwardYaw = Math.atan2(-inX, -inZ);
    const yawDiff = wrapAnglePi(inwardYaw - state.yaw);

    // Only steer while the bird is still angled outward toward the border.
    if (Math.abs(yawDiff) > 0.25) {
      const turnRate = 0.8 + strength * 3.2;
      const turnStep =
        Math.sign(yawDiff) * Math.min(Math.abs(yawDiff), turnRate * dt);
      state.yaw += turnStep;
      const bankTarget = clamp(Math.sign(yawDiff) * strength * 0.45, -0.5, 0.5);
      state.roll += (bankTarget - state.roll) * Math.min(1, 4 * dt);
    }
  }
}
