/**
 * Tunable parameters for the kid-friendly arcade flight model.
 * Kept strictly independent of Three.js so physics can be unit-tested directly.
 */
export interface FlightConfig {
  /** Minimum forward speed in m/s (always > 0 to guarantee no stalling). */
  minSpeed: number;
  /** Natural cruising speed in m/s when flying level. */
  cruiseSpeed: number;
  /** Maximum forward speed in m/s during dives and flap boosts. */
  maxSpeed: number;

  /** Direct yaw turn rate in rad/s at full horizontal stick deflection. */
  yawRate: number;
  /** Additional yaw rate contribution from banking angle (rad/s per rad of roll). */
  bankTurnFactor: number;

  /** Maximum bank (roll) angle in radians. */
  maxRollRad: number;
  /** Maximum climb/dive pitch angle in radians. */
  maxPitchRad: number;

  /** Exponential smoothing rate for rolling into a turn. */
  rollResponse: number;
  /** Exponential smoothing rate for auto-leveling roll when stick is centered. */
  rollAutoLevelResponse: number;
  /** Exponential smoothing rate for pitch changes when stick is deflected. */
  pitchResponse: number;
  /** Exponential smoothing rate for auto-leveling pitch when stick is centered. */
  pitchAutoLevelResponse: number;
  /** Gentle glide pitch angle (radians) when no vertical input is held. */
  neutralGlidePitchRad: number;

  /** Forward acceleration (m/s^2) gained while diving. */
  diveAcceleration: number;
  /** Gentle speed bleed (m/s^2) while climbing (never drops below minSpeed). */
  climbDrag: number;
  /** Exponential rate at which speed relaxes toward cruise speed. */
  speedRelaxRate: number;

  /** Minimum time in seconds between manual flap impulses. */
  flapCooldown: number;
  /** Upward velocity impulse (m/s) at full flap strength. */
  flapLiftImpulse: number;
  /** Maximum accumulated upward boost from consecutive flaps (m/s). */
  maxVerticalBoost: number;
  /** Exponential decay rate of vertical flap lift. */
  verticalBoostDecay: number;
  /** Forward speed boost (m/s) at full flap strength. */
  flapSpeedBoost: number;
  /** Minimum effective strength for light analog trigger pulls. */
  minFlapStrength: number;
  /** Duration in seconds that a manual flap pulse remains visually active. */
  flapPulseDuration: number;

  /** Minimum clearance above ground height before soft bounce triggers (meters). */
  minAltitude: number;
  /** Soft flight ceiling height (meters). */
  maxAltitude: number;
  /** Minimum upward velocity boost applied on a soft ground bounce (m/s). */
  bounceUpwardBoost: number;
  /** Minimum upward pitch angle applied on a soft ground bounce (radians). */
  bounceMinPitchRad: number;
  /** Duration in seconds after a bounce where downward pitch is gently resisted. */
  bounceGraceDuration: number;

  /** Half-extent of the playable horizontal area (meters). */
  arenaHalfExtent: number;
}

/**
 * Per-species multipliers applied on top of the base FlightConfig.
 * Used by BirdSpecies presets in Milestone 2 and Milestone 4.
 */
export interface SpeciesFlightModifiers {
  speedMultiplier: number;
  turnMultiplier: number;
  flapLiftMultiplier: number;
  glideStabilityMultiplier: number;
}

export const DEFAULT_FLIGHT_CONFIG: Readonly<FlightConfig> = {
  minSpeed: 9,
  cruiseSpeed: 14,
  maxSpeed: 24,

  yawRate: 1.75,
  bankTurnFactor: 0.55,

  maxRollRad: 0.78, // ~45 deg
  maxPitchRad: 0.66, // ~38 deg

  rollResponse: 6.5,
  rollAutoLevelResponse: 5.0,
  pitchResponse: 5.5,
  pitchAutoLevelResponse: 3.0,
  neutralGlidePitchRad: -0.035, // ~-2 deg gentle natural glide

  diveAcceleration: 8.0,
  climbDrag: 3.0,
  speedRelaxRate: 1.5,

  flapCooldown: 0.22,
  flapLiftImpulse: 6.8,
  maxVerticalBoost: 10.5,
  verticalBoostDecay: 4.2,
  flapSpeedBoost: 4.2,
  minFlapStrength: 0.45,
  flapPulseDuration: 0.36,

  minAltitude: 1.4,
  maxAltitude: 85,
  bounceUpwardBoost: 3.8,
  bounceMinPitchRad: 0.16, // ~9 deg upward recovery
  bounceGraceDuration: 0.25,

  arenaHalfExtent: 185,
};

/**
 * Produces a concrete FlightConfig by combining base defaults with optional
 * overrides and species-specific flight modifiers.
 */
export function createFlightConfig(
  overrides?: Partial<FlightConfig>,
  speciesModifiers?: Partial<SpeciesFlightModifiers>,
): FlightConfig {
  const base: FlightConfig = {
    ...DEFAULT_FLIGHT_CONFIG,
    ...overrides,
  };

  if (!speciesModifiers) {
    return base;
  }

  const speedMult = speciesModifiers.speedMultiplier ?? 1;
  const turnMult = speciesModifiers.turnMultiplier ?? 1;
  const liftMult = speciesModifiers.flapLiftMultiplier ?? 1;
  const glideMult = speciesModifiers.glideStabilityMultiplier ?? 1;

  return {
    ...base,
    minSpeed: base.minSpeed * speedMult,
    cruiseSpeed: base.cruiseSpeed * speedMult,
    maxSpeed: base.maxSpeed * speedMult,
    yawRate: base.yawRate * turnMult,
    rollResponse: base.rollResponse * turnMult,
    flapLiftImpulse: base.flapLiftImpulse * liftMult,
    pitchAutoLevelResponse: base.pitchAutoLevelResponse * glideMult,
  };
}
