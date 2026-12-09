import type { FlightConfig } from './FlightConfig.ts';
import type { FlightState } from './FlightState.ts';

/**
 * Minimal control input interface required by FlightDynamics.
 * FlightInputState from src/input satisfies this interface directly.
 */
export interface FlightControlInput {
  /** Horizontal steering input: -1 (left) to +1 (right). */
  steer: number;
  /** Vertical pitch input: +1 (climb) to -1 (dive). */
  pitch: number;
  /** True while a flap button/trigger is held. */
  flapPressed: boolean;
  /** True only on the frame a flap button/trigger is newly pressed. */
  flapJustPressed: boolean;
  /** Normalized flap strength in [0, 1]. */
  flapStrength: number;
  /** Optional air-brake strength in [0, 1] to slow down for landing/perching. */
  brakeStrength?: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Kid-friendly arcade flight physics solver:
 * - Guaranteed no-stall (speed is strictly bounded above minSpeed > 0).
 * - Smooth bank-to-turn steering with gentle auto-leveling when the stick is centered.
 * - Responsive flap impulse (upward lift + short forward boost) with cooldown.
 * - Soft, frustration-free upward bounce when touching the ground plane.
 */
export class FlightDynamics {
  private config: FlightConfig;

  constructor(config: FlightConfig) {
    this.config = { ...config };
  }

  public getConfig(): Readonly<FlightConfig> {
    return this.config;
  }

  public setConfig(config: FlightConfig): void {
    this.config = { ...config };
  }

  /**
   * Advances the bird's flight state by one fixed simulation step (dt in seconds).
   */
  public step(
    state: FlightState,
    input: FlightControlInput,
    dt: number,
    groundHeight = 0,
    performanceScale = 1,
  ): void {
    const cfg = this.config;
    const scale = clamp(performanceScale, 0.5, 1);
    const fitnessNorm = clamp((scale - 0.65) / 0.35, 0, 1);
    const flapScale = lerp(0.35, 1, fitnessNorm);
    const effectiveMinSpeed = cfg.minSpeed * scale;
    const effectiveCruiseSpeed = cfg.cruiseSpeed * scale;
    const effectiveMaxSpeed = cfg.maxSpeed * scale;
    const effectiveFlapLiftImpulse = cfg.flapLiftImpulse * flapScale;
    const effectiveFlapSpeedBoost = cfg.flapSpeedBoost * flapScale;
    const effectiveMaxVerticalBoost = cfg.maxVerticalBoost * flapScale;
    const effectiveFlapCooldown = cfg.flapCooldown + (1 - fitnessNorm) * 2.0;

    // Snapshot previous transform for smooth render interpolation.
    state.previousPosition.x = state.position.x;
    state.previousPosition.y = state.position.y;
    state.previousPosition.z = state.position.z;
    state.previousYaw = state.yaw;
    state.previousPitch = state.pitch;
    state.previousRoll = state.roll;

    state.flappedThisStep = false;
    state.bouncedThisStep = false;

    const steer = clamp(input.steer, -1, 1);
    const pitchInput = clamp(input.pitch, -1, 1);

    // 1. Timers.
    if (state.flapCooldown > 0) {
      state.flapCooldown = Math.max(0, state.flapCooldown - dt);
    }
    if (state.flapImpulseTimer > 0) {
      state.flapImpulseTimer = Math.max(0, state.flapImpulseTimer - dt);
    }
    if (state.bounceGraceTimer > 0) {
      state.bounceGraceTimer = Math.max(0, state.bounceGraceTimer - dt);
    }

    // 2. Roll (banking into turns) and auto-leveling when stick is released.
    const steeringActive = Math.abs(steer) > 0.001;
    const targetRoll = -steer * cfg.maxRollRad;
    const rollRate = steeringActive ? cfg.rollResponse : cfg.rollAutoLevelResponse;
    const rollAlpha = 1 - Math.exp(-rollRate * dt);
    state.roll = lerp(state.roll, targetRoll, rollAlpha);

    // 3. Yaw turning: direct stick steering + subtle bank-to-turn coupling.
    const directYawDelta = -steer * cfg.yawRate * dt;
    const bankYawDelta = state.roll * cfg.bankTurnFactor * dt;
    state.yaw += directYawDelta + bankYawDelta;

    // 4. Pitch control with gentle auto-leveling and bounce grace protection.
    const pitchingActive = Math.abs(pitchInput) > 0.001;
    let targetPitch = pitchingActive
      ? pitchInput * cfg.maxPitchRad
      : cfg.neutralGlidePitchRad;

    if (state.bounceGraceTimer > 0 && targetPitch < cfg.bounceMinPitchRad) {
      targetPitch = cfg.bounceMinPitchRad;
    }

    // Softly guide pitch downward when approaching the flight ceiling.
    const ceilingMargin = cfg.maxAltitude - 8;
    if (state.position.y > ceilingMargin && targetPitch > 0) {
      const ceilingFactor = clamp((state.position.y - ceilingMargin) / 8, 0, 1);
      targetPitch *= 1 - ceilingFactor;
    }

    const pitchRate = pitchingActive ? cfg.pitchResponse : cfg.pitchAutoLevelResponse;
    const pitchAlpha = 1 - Math.exp(-pitchRate * dt);
    state.pitch = clamp(
      lerp(state.pitch, targetPitch, pitchAlpha),
      -cfg.maxPitchRad,
      cfg.maxPitchRad,
    );

    // 5. Flap impulse (A / RT / Space) adds lift and a short forward speed boost.
    if (input.flapJustPressed && state.flapCooldown <= 0) {
      const strength = clamp(
        Math.max(cfg.minFlapStrength, input.flapStrength),
        cfg.minFlapStrength,
        1,
      );
      state.verticalBoost = Math.min(
        state.verticalBoost + effectiveFlapLiftImpulse * strength,
        effectiveMaxVerticalBoost,
      );
      state.speed = Math.min(state.speed + effectiveFlapSpeedBoost * strength, effectiveMaxSpeed);
      state.flapCooldown = effectiveFlapCooldown;
      state.flapImpulseTimer = cfg.flapPulseDuration;
      state.lastFlapStrength = strength * lerp(0.55, 1, fitnessNorm);
      state.flappedThisStep = true;
    }

    // 6. Airspeed dynamics (dive acceleration, gentle climb drag, guaranteed no-stall).
    const sinPitch = Math.sin(state.pitch);
    if (sinPitch < 0) {
      // Diving builds exhilarating momentum.
      state.speed += -sinPitch * cfg.diveAcceleration * dt;
    } else if (sinPitch > 0) {
      // Climbing bleeds excess speed softly without ever stalling.
      state.speed -= sinPitch * cfg.climbDrag * dt;
    }

    const brake = clamp(input.brakeStrength ?? 0, 0, 1);
    const activeMinSpeed = effectiveMinSpeed * (1 - 0.58 * brake);

    const diveCruiseBonus = Math.max(0, -sinPitch) * 4.5 * (1 - brake * 0.75);
    const normalDesiredCruise = clamp(
      effectiveCruiseSpeed + diveCruiseBonus,
      effectiveMinSpeed,
      effectiveMaxSpeed,
    );
    const desiredCruise = lerp(normalDesiredCruise, activeMinSpeed, brake);
    const relaxRate = lerp(cfg.speedRelaxRate, cfg.speedRelaxRate + 4.8, brake);
    const speedRelaxAlpha = 1 - Math.exp(-relaxRate * dt);
    state.speed = clamp(
      lerp(state.speed, desiredCruise, speedRelaxAlpha),
      activeMinSpeed,
      effectiveMaxSpeed,
    );

    // Decay vertical flap/bounce boost smoothly.
    const boostDecayAlpha = 1 - Math.exp(-cfg.verticalBoostDecay * dt);
    state.verticalBoost = lerp(state.verticalBoost, 0, boostDecayAlpha);
    if (Math.abs(state.verticalBoost) < 0.01) {
      state.verticalBoost = 0;
    }

    // 7. Compute forward vector (yaw=0 faces -Z) and integrate position.
    const cosPitch = Math.cos(state.pitch);
    const forwardX = -Math.sin(state.yaw) * cosPitch;
    const forwardY = sinPitch;
    const forwardZ = -Math.cos(state.yaw) * cosPitch;

    state.velocity.x = forwardX * state.speed;
    state.velocity.y = forwardY * state.speed + state.verticalBoost;
    state.velocity.z = forwardZ * state.speed;

    state.position.x += state.velocity.x * dt;
    state.position.y += state.velocity.y * dt;
    state.position.z += state.velocity.z * dt;

    // 8. Soft ground bounce (no crash / no game over).
    const floorY = groundHeight + cfg.minAltitude;
    if (state.position.y < floorY) {
      state.position.y = floorY;
      if (state.pitch < cfg.bounceMinPitchRad) {
        state.pitch = cfg.bounceMinPitchRad;
      }
      state.verticalBoost = Math.max(state.verticalBoost, cfg.bounceUpwardBoost);
      state.bounceGraceTimer = cfg.bounceGraceDuration;
      state.bouncedThisStep = true;
      state.velocity.y = Math.max(state.velocity.y, cfg.bounceUpwardBoost);
    }

    // 9. Soft ceiling and horizontal arena bounds.
    if (state.position.y > cfg.maxAltitude) {
      state.position.y = cfg.maxAltitude;
      if (state.velocity.y > 0) {
        state.velocity.y = 0;
      }
    }

    const bound = cfg.arenaHalfExtent;
    state.position.x = clamp(state.position.x, -bound, bound);
    state.position.z = clamp(state.position.z, -bound, bound);

    // 10. Derive flight attitude flags for wing animation and camera feedback.
    state.isDiving = state.pitch < -0.14;
    state.isGliding =
      state.flapImpulseTimer <= 0 &&
      (state.isDiving || (state.pitch <= 0.02 && state.speed >= effectiveCruiseSpeed * 0.96));
  }
}
