import type {
  CollisionResolutionResult,
  CollisionResolver,
  TreeCollider,
  WorldCollisionQuery,
} from './CollisionResolver.ts';
import type { FlightControlInput, FlightDynamics } from './FlightDynamics.ts';
import type { FlightState, PerchSpot } from './FlightState.ts';

/**
 * Control input contract consumed by LocomotionController.
 * FlightInputState from src/input satisfies this interface directly.
 */
export interface LocomotionControlInput extends FlightControlInput {
  /** Un-inverted vertical left-stick axis: +1 forward, -1 backward. */
  moveForward: number;
  /** True while any land control (Xbox B, LT >= threshold, C, or Shift) is held. */
  landPressed: boolean;
  /** True only on the frame a land control transitions from released to pressed. */
  landJustPressed: boolean;
}

/**
 * Extended world query contract that adds branch perch lookups alongside
 * standard terrain, water, and tree obstacle queries.
 */
export interface WorldLocomotionQuery extends WorldCollisionQuery {
  queryPerches(x: number, z: number, radius: number, out: PerchSpot[]): number;
}

export interface LocomotionConfig {
  /** Maximum speed factor (relative to effectiveMinSpeed) allowed to land or perch. */
  maxLandingSpeedFactor: number;
  /** Maximum height above dry terrain (m) to allow ground landing. */
  groundLandingHeight: number;
  /** Height above dry terrain (m) for hands-free gentle low-speed touchdown. */
  gentleApproachHeight: number;
  /** Speed factor relative to effectiveMinSpeed for gentle low-speed touchdown. */
  gentleApproachMaxSpeedFactor: number;
  /** Bird body center height above terrain while standing/walking (m). */
  groundStandHeight: number;
  /** Forward walking speed on terrain (m/s). */
  walkSpeed: number;
  /** Backward walking speed on terrain (m/s). */
  walkBackwardSpeed: number;
  /** Yaw turn rate while walking on terrain (rad/s). */
  walkTurnRate: number;
  /** 3D search radius for nearby branch perch spots (m). */
  perchSearchRadius: number;
  /** Yaw turn rate while turning on a perch (rad/s). */
  perchTurnRate: number;
  /** Exponential magnetization rate onto a perch spot (1/s). */
  perchMagnetizeRate: number;
  /** Immediate upward lift boost applied on takeoff (m/s). */
  takeoffLiftBoost: number;
  /** Initial climb pitch angle on takeoff (rad). */
  takeoffPitchRad: number;
  /** Initial forward speed factor relative to effectiveCruiseSpeed on takeoff. */
  takeoffSpeedFactor: number;
  /** Tight horizontal bounding radius of the bird for ground obstacle blocking (m). */
  birdRadius: number;
}

export const DEFAULT_LOCOMOTION_CONFIG: Readonly<LocomotionConfig> = {
  maxLandingSpeedFactor: 0.78,
  groundLandingHeight: 2.5,
  gentleApproachHeight: 1.25,
  gentleApproachMaxSpeedFactor: 0.72,
  groundStandHeight: 0.42,
  walkSpeed: 4.2,
  walkBackwardSpeed: 2.0,
  walkTurnRate: 2.8,
  perchSearchRadius: 3.0,
  perchTurnRate: 2.4,
  perchMagnetizeRate: 12.0,
  takeoffLiftBoost: 6.8,
  takeoffPitchRad: 0.24,
  takeoffSpeedFactor: 0.88,
  birdRadius: 0.42,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Pure, allocation-free locomotion state machine managing transitions between
 * flying, ground walking, and branch perching.
 */
export class LocomotionController {
  private readonly config: LocomotionConfig;

  // Pre-allocated scratch buffers to guarantee zero GC allocations at 60 Hz.
  private readonly perchBuffer: PerchSpot[] = [];
  private readonly obstacleBuffer: TreeCollider[] = [];

  constructor(overrides?: Partial<LocomotionConfig>) {
    this.config = {
      ...DEFAULT_LOCOMOTION_CONFIG,
      ...overrides,
    };
  }

  public getConfig(): Readonly<LocomotionConfig> {
    return this.config;
  }

  /**
   * Advances the bird's locomotion state by one fixed simulation step.
   * Returns the CollisionResolutionResult when in flying mode, or null when
   * landing, walking, or perched.
   */
  public step(
    state: FlightState,
    input: Readonly<LocomotionControlInput>,
    flightDynamics: FlightDynamics,
    collisionResolver: CollisionResolver,
    world: WorldLocomotionQuery,
    dt: number,
    performanceScale = 1,
  ): CollisionResolutionResult | null {
    state.landedThisStep = false;
    state.tookOffThisStep = false;

    if (state.mode === 'flying') {
      return this.stepFlying(
        state,
        input,
        flightDynamics,
        collisionResolver,
        world,
        dt,
        performanceScale,
      );
    }

    if (state.mode === 'walking') {
      this.stepWalking(state, input, flightDynamics, world, dt, performanceScale);
      return null;
    }

    this.stepPerched(state, input, flightDynamics, dt, performanceScale);
    return null;
  }

  private stepFlying(
    state: FlightState,
    input: Readonly<LocomotionControlInput>,
    flightDynamics: FlightDynamics,
    collisionResolver: CollisionResolver,
    world: WorldLocomotionQuery,
    dt: number,
    performanceScale: number,
  ): CollisionResolutionResult | null {
    const cfg = this.config;
    const flightCfg = flightDynamics.getConfig();
    const scale = clamp(performanceScale, 0.5, 1);
    const effectiveMinSpeed = flightCfg.minSpeed * scale;

    // 1. Check nearby perches, dry-ground landing eligibility, and landing speed limit.
    const nearbyPerch = this.findClosestPerch(state, world);
    const terrainY = world.sampleTerrainHeight(state.position.x, state.position.z);
    const overWater = world.isWaterAt(state.position.x, state.position.z);
    const heightAboveGround = state.position.y - terrainY;
    const canLandGround = !overWater && heightAboveGround < cfg.groundLandingHeight;
    const maxLandingSpeed = effectiveMinSpeed * cfg.maxLandingSpeedFactor;
    const isSlowEnough = state.speed <= maxLandingSpeed;

    if (nearbyPerch !== null) {
      state.nearbyPrompt = isSlowEnough ? 'perch' : 'brake_perch';
    } else if (canLandGround) {
      state.nearbyPrompt = isSlowEnough ? 'ground' : 'brake_ground';
    } else {
      state.nearbyPrompt = 'none';
    }

    // 2. Perch transition (requires slow approach speed; bypasses tree soft-bounce).
    if (nearbyPerch !== null && isSlowEnough && (input.landJustPressed || input.landPressed)) {
      this.snapshotPreviousTransform(state);
      state.mode = 'perched';
      state.activePerch = nearbyPerch;
      state.nearbyPrompt = 'none';
      state.verticalBoost = 0;
      state.bounceGraceTimer = 0;
      state.speed = 0;
      state.groundSpeed = 0;
      state.velocity.x = 0;
      state.velocity.y = 0;
      state.velocity.z = 0;
      state.isDiving = false;
      state.isGliding = false;
      state.flappedThisStep = false;
      state.bouncedThisStep = false;
      state.landedThisStep = true;
      return null;
    }

    // 3. Ground landing transition (requires slow approach speed; explicit Land or gentle touchdown).
    const gentleTouchdown =
      !overWater &&
      heightAboveGround < cfg.gentleApproachHeight &&
      state.speed <= effectiveMinSpeed * cfg.gentleApproachMaxSpeedFactor &&
      state.pitch <= 0.05 &&
      state.verticalBoost <= 0.5;

    if (
      canLandGround &&
      isSlowEnough &&
      (input.landJustPressed || input.landPressed || gentleTouchdown)
    ) {
      this.snapshotPreviousTransform(state);
      state.mode = 'walking';
      state.activePerch = null;
      state.nearbyPrompt = 'none';
      state.verticalBoost = 0;
      state.bounceGraceTimer = 0;
      state.speed = 0;
      state.groundSpeed = 0;
      state.velocity.x = 0;
      state.velocity.y = 0;
      state.velocity.z = 0;
      state.isDiving = false;
      state.isGliding = false;
      state.flappedThisStep = false;
      state.bouncedThisStep = false;
      state.landedThisStep = true;
      return null;
    }

    // 5. Normal flight dynamics and collision resolution.
    state.groundSpeed = 0;
    state.activePerch = null;
    state.headLookYaw = 0;
    state.headLookPitch = 0;

    flightDynamics.step(state, input, dt, -1000, performanceScale);
    return collisionResolver.resolve(state, flightCfg, world, dt);
  }

  private stepWalking(
    state: FlightState,
    input: Readonly<LocomotionControlInput>,
    flightDynamics: FlightDynamics,
    world: WorldLocomotionQuery,
    dt: number,
    performanceScale: number,
  ): void {
    const cfg = this.config;
    const flightCfg = flightDynamics.getConfig();

    this.snapshotPreviousTransform(state);
    state.flappedThisStep = false;
    state.bouncedThisStep = false;
    state.nearbyPrompt = 'none';
    state.activePerch = null;
    state.headLookYaw = 0;
    state.headLookPitch = 0;

    if (state.flapCooldown > 0) {
      state.flapCooldown = Math.max(0, state.flapCooldown - dt);
    }
    if (state.flapImpulseTimer > 0) {
      state.flapImpulseTimer = Math.max(0, state.flapImpulseTimer - dt);
    }

    // Immediate takeoff on Flap (always allowed regardless of cooldown or low fitness).
    if (input.flapJustPressed) {
      this.triggerTakeoff(state, flightDynamics, performanceScale);
      return;
    }

    // Level pitch and roll smoothly to 0.
    const levelAlpha = 1 - Math.exp(-10 * dt);
    state.pitch = lerp(state.pitch, 0, levelAlpha);
    state.roll = lerp(state.roll, 0, levelAlpha);
    if (Math.abs(state.pitch) < 1e-4) state.pitch = 0;
    if (Math.abs(state.roll) < 1e-4) state.roll = 0;

    // Turn yaw with Left Stick steer and translate along heading with un-inverted moveForward.
    const steer = clamp(input.steer, -1, 1);
    const moveForward = clamp(input.moveForward, -1, 1);
    state.yaw -= steer * cfg.walkTurnRate * dt;

    const targetMoveSpeed =
      moveForward >= 0 ? moveForward * cfg.walkSpeed : moveForward * cfg.walkBackwardSpeed;

    const fwdX = -Math.sin(state.yaw);
    const fwdZ = -Math.cos(state.yaw);

    const startX = state.position.x;
    const startZ = state.position.z;
    let nextX = startX + fwdX * targetMoveSpeed * dt;
    let nextZ = startZ + fwdZ * targetMoveSpeed * dt;

    // Water shoreline guard: keep bird on dry ground at the water's edge.
    if (world.isWaterAt(nextX, nextZ)) {
      const xDry = !world.isWaterAt(nextX, startZ);
      const zDry = !world.isWaterAt(startX, nextZ);
      if (xDry && !zDry) {
        nextZ = startZ;
      } else if (zDry && !xDry) {
        nextX = startX;
      } else {
        nextX = startX;
        nextZ = startZ;
      }
    }

    // Gentle trunk & ground-level boulder blocking in XZ with zero upward bounce.
    const queryRadius = cfg.birdRadius + 6.0;
    const obsCount = world.queryObstacles(nextX, nextZ, queryRadius, this.obstacleBuffer);
    for (let i = 0; i < obsCount; i++) {
      const obs = this.obstacleBuffer[i];

      // Vertical trunk cylinder check.
      if (obs.trunkRadius > 0 && obs.trunkHeight > 0) {
        const minDist = obs.trunkRadius + cfg.birdRadius;
        const dx = nextX - obs.x;
        const dz = nextZ - obs.z;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          if (dist > 1e-5) {
            const scalePush = minDist / dist;
            nextX = obs.x + dx * scalePush;
            nextZ = obs.z + dz * scalePush;
          } else {
            nextX = obs.x + minDist;
          }
        }
      }

      // Ground-level boulder / low crown check (obstacles without a tall trunk).
      if (obs.trunkHeight <= 0 && obs.crownRadius > 0) {
        const cx = obs.crownX ?? obs.x;
        const cz = obs.crownZ ?? obs.z;
        const ry = obs.crownRadiusY ?? obs.crownRadius;
        const birdY = state.position.y;
        if (birdY >= obs.crownY - ry - cfg.birdRadius && birdY <= obs.crownY + ry + cfg.birdRadius) {
          const minDist = obs.crownRadius + cfg.birdRadius;
          const dx = nextX - cx;
          const dz = nextZ - cz;
          const distSq = dx * dx + dz * dz;
          if (distSq < minDist * minDist) {
            const dist = Math.sqrt(distSq);
            if (dist > 1e-5) {
              const scalePush = minDist / dist;
              nextX = cx + dx * scalePush;
              nextZ = cz + dz * scalePush;
            } else {
              nextX = cx + minDist;
            }
          }
        }
      }
    }

    // Clamp to arena bounds.
    const bound = flightCfg.arenaHalfExtent;
    nextX = clamp(nextX, -bound, bound);
    nextZ = clamp(nextZ, -bound, bound);

    // Smoothly settle Y onto terrain surface + standing height.
    const terrainY = world.sampleTerrainHeight(nextX, nextZ);
    const targetY = terrainY + cfg.groundStandHeight;
    const settleAlpha = 1 - Math.exp(-14 * dt);
    const nextY =
      Math.abs(state.position.y - targetY) < 0.01
        ? targetY
        : lerp(state.position.y, targetY, settleAlpha);

    const movedDist = Math.hypot(nextX - startX, nextZ - startZ);
    state.groundSpeed = dt > 1e-6 ? movedDist / dt : 0;

    state.position.x = nextX;
    state.position.y = nextY;
    state.position.z = nextZ;

    state.velocity.x = dt > 1e-6 ? (nextX - startX) / dt : 0;
    state.velocity.y = 0;
    state.velocity.z = dt > 1e-6 ? (nextZ - startZ) / dt : 0;
    state.speed = 0;
    state.verticalBoost = 0;
    state.isDiving = false;
    state.isGliding = false;
  }

  private stepPerched(
    state: FlightState,
    input: Readonly<LocomotionControlInput>,
    flightDynamics: FlightDynamics,
    dt: number,
    performanceScale: number,
  ): void {
    const cfg = this.config;

    this.snapshotPreviousTransform(state);
    state.flappedThisStep = false;
    state.bouncedThisStep = false;
    state.nearbyPrompt = 'none';

    if (state.flapCooldown > 0) {
      state.flapCooldown = Math.max(0, state.flapCooldown - dt);
    }
    if (state.flapImpulseTimer > 0) {
      state.flapImpulseTimer = Math.max(0, state.flapImpulseTimer - dt);
    }

    // Immediate takeoff on Flap (or defensive guard if activePerch is somehow missing).
    if (input.flapJustPressed || state.activePerch === null) {
      this.triggerTakeoff(state, flightDynamics, performanceScale);
      return;
    }

    const perch = state.activePerch;

    // Smoothly magnetize position onto the perch spot and snap once within 0.01m.
    const dx = perch.x - state.position.x;
    const dy = perch.y - state.position.y;
    const dz = perch.z - state.position.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist <= 0.01) {
      state.position.x = perch.x;
      state.position.y = perch.y;
      state.position.z = perch.z;
    } else {
      const magAlpha = 1 - Math.exp(-cfg.perchMagnetizeRate * dt);
      state.position.x = lerp(state.position.x, perch.x, magAlpha);
      state.position.y = lerp(state.position.y, perch.y, magAlpha);
      state.position.z = lerp(state.position.z, perch.z, magAlpha);
    }

    // Level pitch and roll smoothly to 0.
    const levelAlpha = 1 - Math.exp(-10 * dt);
    state.pitch = lerp(state.pitch, 0, levelAlpha);
    state.roll = lerp(state.roll, 0, levelAlpha);
    if (Math.abs(state.pitch) < 1e-4) state.pitch = 0;
    if (Math.abs(state.roll) < 1e-4) state.roll = 0;

    // Left Stick turns the bird around on the branch and adjusts subtle head look pitch.
    const steer = clamp(input.steer, -1, 1);
    const moveForward = clamp(input.moveForward, -1, 1);
    state.yaw -= steer * cfg.perchTurnRate * dt;

    const targetHeadPitch = moveForward * 0.35;
    const headAlpha = 1 - Math.exp(-8 * dt);
    state.headLookPitch = lerp(state.headLookPitch, targetHeadPitch, headAlpha);
    state.headLookYaw = lerp(state.headLookYaw, -steer * 0.25, headAlpha);

    state.speed = 0;
    state.groundSpeed = 0;
    state.verticalBoost = 0;
    state.velocity.x = 0;
    state.velocity.y = 0;
    state.velocity.z = 0;
    state.isDiving = false;
    state.isGliding = false;
  }

  private triggerTakeoff(
    state: FlightState,
    flightDynamics: FlightDynamics,
    performanceScale: number,
  ): void {
    const cfg = this.config;
    const flightCfg = flightDynamics.getConfig();
    const scale = clamp(performanceScale, 0.5, 1);
    const effectiveMinSpeed = flightCfg.minSpeed * scale;
    const effectiveCruiseSpeed = flightCfg.cruiseSpeed * scale;
    const effectiveMaxSpeed = flightCfg.maxSpeed * scale;

    state.mode = 'flying';
    state.activePerch = null;
    state.nearbyPrompt = 'none';
    state.groundSpeed = 0;
    state.headLookYaw = 0;
    state.headLookPitch = 0;

    state.pitch = cfg.takeoffPitchRad;
    state.roll = 0;
    state.speed = clamp(
      effectiveCruiseSpeed * cfg.takeoffSpeedFactor,
      effectiveMinSpeed,
      effectiveMaxSpeed,
    );
    state.verticalBoost = cfg.takeoffLiftBoost;
    state.flapCooldown = flightCfg.flapCooldown;
    state.flapImpulseTimer = flightCfg.flapPulseDuration;
    state.lastFlapStrength = 1;
    state.flappedThisStep = true;
    state.tookOffThisStep = true;
    state.isDiving = false;
    state.isGliding = false;

    const cosPitch = Math.cos(state.pitch);
    const sinPitch = Math.sin(state.pitch);
    state.velocity.x = -Math.sin(state.yaw) * cosPitch * state.speed;
    state.velocity.y = sinPitch * state.speed + state.verticalBoost;
    state.velocity.z = -Math.cos(state.yaw) * cosPitch * state.speed;

    // Slight initial lift so the bird clears the ground/branch immediately.
    state.position.y += 0.15;
  }

  private findClosestPerch(state: FlightState, world: WorldLocomotionQuery): PerchSpot | null {
    const searchRadius = this.config.perchSearchRadius;
    const count = world.queryPerches(
      state.position.x,
      state.position.z,
      searchRadius,
      this.perchBuffer,
    );

    let closest: PerchSpot | null = null;
    let closestDistSq = Infinity;

    for (let i = 0; i < count; i++) {
      const spot = this.perchBuffer[i];
      const maxR = Math.min(searchRadius, spot.radius);
      const dx = state.position.x - spot.x;
      const dy = state.position.y - spot.y;
      const dz = state.position.z - spot.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq <= maxR * maxR && distSq < closestDistSq) {
        closestDistSq = distSq;
        closest = spot;
      }
    }

    return closest;
  }

  private snapshotPreviousTransform(state: FlightState): void {
    state.previousPosition.x = state.position.x;
    state.previousPosition.y = state.position.y;
    state.previousPosition.z = state.position.z;
    state.previousYaw = state.yaw;
    state.previousPitch = state.pitch;
    state.previousRoll = state.roll;
  }
}
