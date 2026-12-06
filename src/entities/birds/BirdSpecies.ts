import type { SpeciesFlightModifiers } from '../../flightPhysics/FlightConfig.ts';

export type BirdSpeciesId = 'macaw' | 'toucan' | 'cockatoo';

export interface BirdPalette {
  /** Primary torso and head feather color. */
  bodyPrimary: string;
  /** Subtle chest/belly accent color. */
  bodySecondary: string;
  /** Inner shoulder/wing covert color. */
  wingInner: string;
  /** Mid-wing covert band color (bright yellow on the Scarlet Macaw). */
  wingBand: string;
  /** Outer primary flight feather color. */
  wingPrimary: string;
  /** Facial cheek patch color. */
  cheekPatch: string;
  /** Upper curved mandible color. */
  beakUpper: string;
  /** Lower mandible / beak tip color. */
  beakLower: string;
  /** Central tail feather color. */
  tailPrimary: string;
  /** Outer and tip tail feather color. */
  tailAccent: string;
  /** Eye iris ring color. */
  eyeIris: string;
  /** Foot/claw color. */
  feet: string;
}

export interface BirdWingAnimationParams {
  /** Base frequency (rad/s) of calm maintenance wingbeats during cruise flight. */
  cruiseBeatSpeed: number;
  /** Amplitude (rad) of calm maintenance wingbeats during cruise flight. */
  cruiseBeatAmplitude: number;
  /** Frequency (rad/s) of energetic manual flap strokes. */
  flapStrokeSpeed: number;
  /** Peak shoulder amplitude (rad) during a full-strength manual flap. */
  flapShoulderAmplitude: number;
  /** Peak outer-wing bend amplitude (rad) during a full-strength manual flap. */
  flapOuterAmplitude: number;
  /** Phase lag (rad) of outer wing relative to shoulder for natural whip motion. */
  outerPhaseLag: number;
  /** Upward V-dihedral angle (rad) held by the shoulders during a dive glide. */
  glideDihedralRad: number;
}

export interface BirdSpeciesConfig {
  id: BirdSpeciesId;
  displayName: string;
  description: string;
  palette: BirdPalette;
  scale: number;
  flightModifiers: SpeciesFlightModifiers;
  wingAnim: BirdWingAnimationParams;
}

/**
 * Default Milestone 2 playable species: vibrant Scarlet Macaw (Scharlach-Ara).
 * Additional species (Toucan, Cockatoo) will extend this registry in Milestone 4.
 */
export const SCARLET_MACAW_CONFIG: Readonly<BirdSpeciesConfig> = {
  id: 'macaw',
  displayName: 'Scarlet Macaw',
  description: 'Balanced all-rounder with vivid scarlet, golden-yellow, and cobalt-blue plumage.',
  palette: {
    bodyPrimary: '#e11d2e',
    bodySecondary: '#f43f5e',
    wingInner: '#dc2626',
    wingBand: '#fbbf24',
    wingPrimary: '#1d4ed8',
    cheekPatch: '#fff7e6',
    beakUpper: '#f5e6c8',
    beakLower: '#27272a',
    tailPrimary: '#dc2626',
    tailAccent: '#2563eb',
    eyeIris: '#fde047',
    feet: '#3f3f46',
  },
  scale: 1.0,
  flightModifiers: {
    speedMultiplier: 1.0,
    turnMultiplier: 1.0,
    flapLiftMultiplier: 1.0,
    glideStabilityMultiplier: 1.0,
  },
  wingAnim: {
    cruiseBeatSpeed: 7.2,
    cruiseBeatAmplitude: 0.24,
    flapStrokeSpeed: 16.5,
    flapShoulderAmplitude: 0.78,
    flapOuterAmplitude: 0.56,
    outerPhaseLag: 0.58,
    glideDihedralRad: 0.16,
  },
};

const SPECIES_REGISTRY: Partial<Record<BirdSpeciesId, Readonly<BirdSpeciesConfig>>> = {
  macaw: SCARLET_MACAW_CONFIG,
};

/**
 * Looks up a species configuration by id, falling back to Scarlet Macaw.
 */
export function getBirdSpeciesConfig(id: BirdSpeciesId): Readonly<BirdSpeciesConfig> {
  return SPECIES_REGISTRY[id] ?? SCARLET_MACAW_CONFIG;
}
