/**
 * Lightweight 3D vector structure used by the pure flight physics module
 * to avoid direct Three.js dependencies.
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type LocomotionMode = 'flying' | 'walking' | 'perched';

export type LandingPromptKind =
  | 'none'
  | 'ground'
  | 'perch'
  | 'brake_ground'
  | 'brake_perch';

/**
 * Pure data representation of a perchable spot on a tree branch or limb.
 */
export interface PerchSpot {
  id: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  branchYaw: number;
  kind: 'giant_branch' | 'rainforest_limb';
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

  /** Current locomotion mode: flying, walking on dry terrain, or perched on a branch. */
  mode: LocomotionMode;
  /** Current horizontal walking speed in m/s (used for ground hop animation). */
  groundSpeed: number;
  /** Currently occupied branch spot when perched, or null otherwise. */
  activePerch: PerchSpot | null;
  /** Whether a valid perch or ground landing spot is currently in range. */
  nearbyPrompt: LandingPromptKind;
  /** Subtle head look-around yaw offset (radians) while perched. */
  headLookYaw: number;
  /** Subtle head look-around pitch offset (radians) while perched. */
  headLookPitch: number;
  /** True only on the simulation step in which the bird transitioned to landed/perched. */
  landedThisStep: boolean;
  /** True only on the simulation step in which the bird took off into flight. */
  tookOffThisStep: boolean;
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

    mode: 'flying',
    groundSpeed: 0,
    activePerch: null,
    nearbyPrompt: 'none',
    headLookYaw: 0,
    headLookPitch: 0,
    landedThisStep: false,
    tookOffThisStep: false,
  };
}
