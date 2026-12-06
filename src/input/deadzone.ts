import type { StickVector } from './InputTypes.ts';

/**
 * Normalizes negative zero (-0) to +0 for clean numeric comparisons and display.
 */
function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

/**
 * Applies a pure radial deadzone to a 2D analog stick vector and rescales
 * the remaining range [deadzone, 1] smoothly onto [0, 1] without threshold jumps.
 */
export function applyRadialDeadzone(
  rawX: number,
  rawY: number,
  deadzone = 0.15,
): StickVector {
  const clampedDeadzone = Math.max(0, Math.min(deadzone, 0.99));
  const length = Math.hypot(rawX, rawY);

  if (length <= clampedDeadzone || length === 0) {
    return { x: 0, y: 0, magnitude: 0 };
  }

  const clampedLength = Math.min(length, 1);
  const normalized = (clampedLength - clampedDeadzone) / (1 - clampedDeadzone);
  const scale = normalized / length;

  return {
    x: normalizeZero(rawX * scale),
    y: normalizeZero(rawY * scale),
    magnitude: normalized,
  };
}

/**
 * Applies a 1D axial deadzone to a scalar axis in [-1, 1] with smooth rescaling.
 */
export function applyAxialDeadzone(rawValue: number, deadzone = 0.15): number {
  const clampedDeadzone = Math.max(0, Math.min(deadzone, 0.99));
  const absValue = Math.abs(rawValue);

  if (absValue <= clampedDeadzone) {
    return 0;
  }

  const clampedAbs = Math.min(absValue, 1);
  const normalized = (clampedAbs - clampedDeadzone) / (1 - clampedDeadzone);
  return normalizeZero(Math.sign(rawValue) * normalized);
}

/**
 * Evaluates an analog trigger value in [0, 1] against an activation threshold.
 */
export function applyTriggerThreshold(
  rawValue: number,
  threshold = 0.25,
): { pressed: boolean; strength: number } {
  const clampedThreshold = Math.max(0, Math.min(threshold, 0.99));
  const clampedValue = Math.max(0, Math.min(rawValue, 1));

  if (clampedValue < clampedThreshold) {
    return { pressed: false, strength: 0 };
  }

  const strength = (clampedValue - clampedThreshold) / (1 - clampedThreshold);
  return {
    pressed: true,
    strength: Math.max(0.25, Math.min(1, strength)),
  };
}

/**
 * Converts a filtered stick Y axis (where -1 is stick up and +1 is stick down)
 * into flight pitch (+1 = climb, -1 = dive) respecting the Y-inversion flag.
 */
export function mapPitchAxis(filteredStickY: number, invertY: boolean): number {
  const pitch = invertY ? filteredStickY : -filteredStickY;
  return normalizeZero(Math.max(-1, Math.min(1, pitch)));
}
