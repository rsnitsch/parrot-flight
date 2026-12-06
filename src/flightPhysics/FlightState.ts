/**
 * Lightweight 3D vector structure used by the pure flight physics module
 * to avoid direct Three.js dependencies.
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Mutable simulation state for the flying bird, including previous-tick
 * transforms for smooth render interpolation.
 */
export interface FlightState {
  position: Vec3;
  previousPosition: Vec3;
  velocity: Vec3;

  /** Heading angle around world Y (0 faces -Z; positive turns left). */
  yaw: number;
  previousYaw: number;

  /** Climb/dive angle around local X (positive climbs, negative dives). */
  pitch: number;
  previousPitch: number;

  /** Bank angle around local Z (negative banks right, positive banks left). */
  roll: number;
  previousRoll: number;

  /** Current forward airspeed along the heading vector (m/s). */
  speed: number;
  /** Decaying vertical velocity bonus from wing flaps and ground bounces (m/s). */
  verticalBoost: number;

  /** Remaining cooldown before the next manual flap impulse can trigger (s). */
  flapCooldown: number;
  /** Countdown timer indicating an active manual flap stroke (s). */
  flapImpulseTimer: number;
  /** Effective strength [0, 1] of the most recent manual flap. */
  lastFlapStrength: number;

  /** True only on the simulation step in which a manual flap fired. */
  flappedThisStep: boolean;
  /** True only on the simulation step in which a soft bounce occurred. */
  bouncedThisStep: boolean;
  /** Remaining grace period after a bounce to prevent nose-diving back into ground. */
  bounceGraceTimer: number;

  /** True when the bird is in a clear downward dive attitude. */
  isDiving: boolean;
  /** True when the bird should adopt a gliding wing posture. */
  isGliding: boolean;
}

/**
 * Creates a fresh FlightState at the given spawn position and initial cruise speed.
 */
export function createInitialFlightState(
  spawnPosition: Readonly<Vec3> = { x: 0, y: 14, z: 0 },
  initialSpeed = 14,
): FlightState {
  return {
    position: { ...spawnPosition },
    previousPosition: { ...spawnPosition },
    velocity: { x: 0, y: 0, z: -initialSpeed },

    yaw: 0,
    previousYaw: 0,
    pitch: 0,
    previousPitch: 0,
    roll: 0,
    previousRoll: 0,

    speed: initialSpeed,
    verticalBoost: 0,

    flapCooldown: 0,
    flapImpulseTimer: 0,
    lastFlapStrength: 0,

    flappedThisStep: false,
    bouncedThisStep: false,
    bounceGraceTimer: 0,

    isDiving: false,
    isGliding: false,
  };
}
