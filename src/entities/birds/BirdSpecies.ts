import type { SpeciesFlightModifiers } from '../../flightPhysics/FlightConfig.ts';

export type BirdSpeciesId = 'hyacinth_macaw' | 'spix_macaw' | 'macaw' | 'toucan' | 'cockatoo';

export interface BirdPalette {
  /** Primary torso and head feather color. */
  bodyPrimary: string;
  /** Subtle chest/belly or bib accent color. */
  bodySecondary: string;
  /** Optional distinct head, neck, and crown feather color (e.g. Spix's Macaw pale blue-grey head). */
  headColor?: string;
  /** Inner shoulder/wing covert color. */
  wingInner: string;
  /** Mid-wing covert band color (bright yellow on Scarlet Macaw, soft lemon on Cockatoo). */
  wingBand: string;
  /** Outer primary flight feather color. */
  wingPrimary: string;
  /** Facial cheek patch, bare eye-ring, or throat accent color. */
  cheekPatch: string;
  /** Upper curved mandible color. */
  beakUpper: string;
  /** Lower mandible / beak tip color. */
  beakLower: string;
  /** Central tail feather color. */
  tailPrimary: string;
  /** Outer and tip tail feather color. */
  tailAccent: string;
  /** Eye iris / eye-ring highlight color. */
  eyeIris: string;
  /** Foot/claw color. */
  feet: string;
  /** Optional crest feather color (e.g. sulphur-yellow Cockatoo crest). */
  crestColor?: string;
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

export interface BirdUiStats {
  /** Display rating 1..5 for airspeed. */
  speed: number;
  /** Display rating 1..5 for turn agility. */
  agility: number;
  /** Display rating 1..5 for glide calmness. */
  glide: number;
}

export interface BirdSpeciesConfig {
  id: BirdSpeciesId;
  displayName: string;
  tagline: string;
  description: string;
  swatches: readonly [string, string, string];
  stats: BirdUiStats;
  palette: BirdPalette;
  scale: number;
  flightModifiers: SpeciesFlightModifiers;
  wingAnim: BirdWingAnimationParams;
}

/**
 * Default Milestone 4 playable species: majestic Hyacinth Macaw (Blauara).
 * Deep cobalt-blue plumage with unmistakable bright golden-yellow eye rings
 * and lower-beak lappets.
 */
export const HYACINTH_MACAW_CONFIG: Readonly<BirdSpeciesConfig> = {
  id: 'hyacinth_macaw',
  displayName: 'Hyacinth Macaw',
  tagline: 'Majestic Cobalt Flyer',
  description:
    'Deep royal-blue plumage with bright golden eye rings and lower beak patch. Smooth, confident all-rounder.',
  swatches: ['#1d4ed8', '#1e3a8a', '#facc15'],
  stats: { speed: 4, agility: 4, glide: 4 },
  palette: {
    bodyPrimary: '#1d4ed8',
    bodySecondary: '#2563eb',
    wingInner: '#1e40af',
    wingBand: '#2563eb',
    wingPrimary: '#172554',
    cheekPatch: '#facc15',
    beakUpper: '#18181b',
    beakLower: '#27272a',
    tailPrimary: '#1d4ed8',
    tailAccent: '#1e3a8a',
    eyeIris: '#fde047',
    feet: '#3f3f46',
  },
  scale: 1.04,
  flightModifiers: {
    speedMultiplier: 1.03,
    turnMultiplier: 1.0,
    flapLiftMultiplier: 1.04,
    glideStabilityMultiplier: 1.06,
  },
  wingAnim: {
    cruiseBeatSpeed: 6.9,
    cruiseBeatAmplitude: 0.24,
    flapStrokeSpeed: 16.0,
    flapShoulderAmplitude: 0.8,
    flapOuterAmplitude: 0.56,
    outerPhaseLag: 0.58,
    glideDihedralRad: 0.29,
  },
};

/**
 * Spix's Macaw ("Rio"-style sky-blue parrot): bright sky-blue/turquoise plumage,
 * paler blue-grey head and neck, pale grey bare facial skin, and agile lively flight.
 */
export const SPIX_MACAW_CONFIG: Readonly<BirdSpeciesConfig> = {
  id: 'spix_macaw',
  displayName: "Spix's Macaw",
  tagline: 'Agile Sky-Blue Flyer',
  description:
    'Vibrant Rio azure-blue plumage with a bright sky-blue head tuft, crisp icy-white eye patches, and long pointed tail. Quick and nimble.',
  swatches: ['#1ca7ec', '#0d6efd', '#084298'],
  stats: { speed: 4, agility: 5, glide: 3 },
  palette: {
    bodyPrimary: '#0d6efd',
    bodySecondary: '#2998ff',
    headColor: '#1ca7ec',
    wingInner: '#0b5ed7',
    wingBand: '#1d8cf8',
    wingPrimary: '#084298',
    cheekPatch: '#e6f4ff',
    beakUpper: '#3b3f4a',
    beakLower: '#23262e',
    tailPrimary: '#0b5ed7',
    tailAccent: '#084298',
    eyeIris: '#b45309',
    feet: '#27272a',
  },
  scale: 0.92,
  flightModifiers: {
    speedMultiplier: 1.02,
    turnMultiplier: 1.24,
    flapLiftMultiplier: 1.16,
    glideStabilityMultiplier: 1.02,
  },
  wingAnim: {
    cruiseBeatSpeed: 7.9,
    cruiseBeatAmplitude: 0.25,
    flapStrokeSpeed: 17.8,
    flapShoulderAmplitude: 0.82,
    flapOuterAmplitude: 0.6,
    outerPhaseLag: 0.6,
    glideDihedralRad: 0.26,
  },
};

/**
 * Classic Scarlet Macaw (Scharlach-Ara): balanced all-rounder with vivid
 * scarlet, golden-yellow, and cobalt-blue plumage.
 */
export const SCARLET_MACAW_CONFIG: Readonly<BirdSpeciesConfig> = {
  id: 'macaw',
  displayName: 'Scarlet Macaw',
  tagline: 'Balanced All-Rounder',
  description:
    'Vivid scarlet, golden-yellow, and cobalt-blue feathers with a long graduated tail. Great at everything.',
  swatches: ['#e11d2e', '#fbbf24', '#1d4ed8'],
  stats: { speed: 4, agility: 4, glide: 3 },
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
    glideDihedralRad: 0.28,
  },
};

/**
 * Toco Toucan (Tukan): glossy black plumage, crisp white chest bib, iconic
 * oversized orange-yellow beak, and extra-calm, steady gliding flight.
 */
export const TOUCAN_CONFIG: Readonly<BirdSpeciesConfig> = {
  id: 'toucan',
  displayName: 'Toco Toucan',
  tagline: 'Calm Jungle Glider',
  description:
    'Glossy black feathers, snowy white chest bib, and a giant orange-yellow beak. Extra calm and steady in glides.',
  swatches: ['#18181b', '#fffbeb', '#ff9500'],
  stats: { speed: 3, agility: 3, glide: 5 },
  palette: {
    bodyPrimary: '#18181b',
    bodySecondary: '#fffbeb',
    wingInner: '#1f2937',
    wingBand: '#27272a',
    wingPrimary: '#0f172a',
    cheekPatch: '#fffbeb',
    beakUpper: '#ff9500',
    beakLower: '#ffd000',
    tailPrimary: '#18181b',
    tailAccent: '#ef4444',
    eyeIris: '#38bdf8',
    feet: '#475569',
  },
  scale: 1.02,
  flightModifiers: {
    speedMultiplier: 0.96,
    turnMultiplier: 0.94,
    flapLiftMultiplier: 0.98,
    glideStabilityMultiplier: 1.38,
  },
  wingAnim: {
    cruiseBeatSpeed: 6.2,
    cruiseBeatAmplitude: 0.22,
    flapStrokeSpeed: 14.8,
    flapShoulderAmplitude: 0.74,
    flapOuterAmplitude: 0.5,
    outerPhaseLag: 0.52,
    glideDihedralRad: 0.34,
  },
};

/**
 * Sulphur-Crested Cockatoo (Kakadu): bright white plumage with an expressive
 * sulphur-yellow crest that fans upward when flapping; super nimble & agile.
 */
export const COCKATOO_CONFIG: Readonly<BirdSpeciesConfig> = {
  id: 'cockatoo',
  displayName: 'Sulphur Cockatoo',
  tagline: 'Nimble Acrobatic Flyer',
  description:
    'Snowy white plumage with a bright yellow feather crest that flares on every flap. Super agile in tight turns.',
  swatches: ['#f8fafc', '#fde047', '#facc15'],
  stats: { speed: 4, agility: 5, glide: 3 },
  palette: {
    bodyPrimary: '#f8fafc',
    bodySecondary: '#fefce8',
    wingInner: '#f1f5f9',
    wingBand: '#fef9c3',
    wingPrimary: '#e2e8f0',
    cheekPatch: '#fef08a',
    beakUpper: '#3f3f46',
    beakLower: '#27272a',
    tailPrimary: '#f8fafc',
    tailAccent: '#fef08a',
    eyeIris: '#92400e',
    feet: '#64748b',
    crestColor: '#facc15',
  },
  scale: 0.96,
  flightModifiers: {
    speedMultiplier: 0.98,
    turnMultiplier: 1.28,
    flapLiftMultiplier: 1.12,
    glideStabilityMultiplier: 0.95,
  },
  wingAnim: {
    cruiseBeatSpeed: 8.1,
    cruiseBeatAmplitude: 0.26,
    flapStrokeSpeed: 18.2,
    flapShoulderAmplitude: 0.84,
    flapOuterAmplitude: 0.62,
    outerPhaseLag: 0.62,
    glideDihedralRad: 0.25,
  },
};

export const DEFAULT_BIRD_SPECIES_ID: BirdSpeciesId = 'hyacinth_macaw';

/**
 * Ordered list of all playable bird species shown in the Bird Select Menu.
 * Hyacinth Macaw (Blauara) is first and serves as the default bird.
 */
export const BIRD_SPECIES_LIST: ReadonlyArray<Readonly<BirdSpeciesConfig>> = [
  HYACINTH_MACAW_CONFIG,
  SPIX_MACAW_CONFIG,
  SCARLET_MACAW_CONFIG,
  TOUCAN_CONFIG,
  COCKATOO_CONFIG,
];

const SPECIES_REGISTRY: Record<BirdSpeciesId, Readonly<BirdSpeciesConfig>> = {
  hyacinth_macaw: HYACINTH_MACAW_CONFIG,
  spix_macaw: SPIX_MACAW_CONFIG,
  macaw: SCARLET_MACAW_CONFIG,
  toucan: TOUCAN_CONFIG,
  cockatoo: COCKATOO_CONFIG,
};

/**
 * Looks up a species configuration by id, falling back to Hyacinth Macaw.
 */
export function getBirdSpeciesConfig(id: BirdSpeciesId): Readonly<BirdSpeciesConfig> {
  return SPECIES_REGISTRY[id] ?? HYACINTH_MACAW_CONFIG;
}
