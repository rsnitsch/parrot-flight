import { describe, expect, it } from 'vitest';
import {
  applyAxialDeadzone,
  applyRadialDeadzone,
  applyTriggerThreshold,
  mapPitchAxis,
} from '../deadzone.ts';

describe('applyRadialDeadzone', () => {
  it('returns zero inside and on the deadzone boundary', () => {
    expect(applyRadialDeadzone(0, 0, 0.15)).toEqual({ x: 0, y: 0, magnitude: 0 });
    expect(applyRadialDeadzone(0.1, 0.1, 0.15)).toEqual({ x: 0, y: 0, magnitude: 0 });
    expect(applyRadialDeadzone(0.15, 0, 0.15)).toEqual({ x: 0, y: 0, magnitude: 0 });
  });

  it('rescales smoothly from [deadzone, 1] onto [0, 1] without threshold jumps', () => {
    const justOutside = applyRadialDeadzone(0.16, 0, 0.15);
    expect(justOutside.x).toBeGreaterThan(0);
    expect(justOutside.x).toBeLessThan(0.02);
    expect(justOutside.y).toBe(0);

    const mid = applyRadialDeadzone(0.575, 0, 0.15);
    expect(mid.x).toBeCloseTo(0.5, 5);
    expect(mid.magnitude).toBeCloseTo(0.5, 5);

    const full = applyRadialDeadzone(1, 0, 0.15);
    expect(full.x).toBeCloseTo(1, 5);
    expect(full.magnitude).toBeCloseTo(1, 5);
  });

  it('preserves diagonal direction and clamps magnitude to 1 for square-gate sticks', () => {
    const diag = applyRadialDeadzone(1, -1, 0.15);
    expect(diag.magnitude).toBeCloseTo(1, 5);
    expect(diag.x).toBeCloseTo(Math.SQRT1_2, 5);
    expect(diag.y).toBeCloseTo(-Math.SQRT1_2, 5);
  });
});

describe('applyAxialDeadzone', () => {
  it('zeroes values inside the deadzone and rescales values outside', () => {
    expect(applyAxialDeadzone(0.14, 0.15)).toBe(0);
    expect(applyAxialDeadzone(-0.15, 0.15)).toBe(0);
    expect(applyAxialDeadzone(0.575, 0.15)).toBeCloseTo(0.5, 5);
    expect(applyAxialDeadzone(-1, 0.15)).toBeCloseTo(-1, 5);
  });
});

describe('applyTriggerThreshold', () => {
  it('ignores light analog trigger rests below threshold and scales above it', () => {
    expect(applyTriggerThreshold(0, 0.25)).toEqual({ pressed: false, strength: 0 });
    expect(applyTriggerThreshold(0.24, 0.25)).toEqual({ pressed: false, strength: 0 });

    const lightPress = applyTriggerThreshold(0.25, 0.25);
    expect(lightPress.pressed).toBe(true);
    expect(lightPress.strength).toBeGreaterThanOrEqual(0.25);

    const fullPress = applyTriggerThreshold(1, 0.25);
    expect(fullPress.pressed).toBe(true);
    expect(fullPress.strength).toBeCloseTo(1, 5);
  });
});

describe('mapPitchAxis', () => {
  it('maps stick up (-1) to climb (+1) by default (child-friendly direct mode)', () => {
    expect(mapPitchAxis(-1, false)).toBe(1);
    expect(mapPitchAxis(1, false)).toBe(-1);
    expect(mapPitchAxis(0, false)).toBe(0);
  });

  it('maps stick up (-1) to dive (-1) when Y-axis inversion is enabled', () => {
    expect(mapPitchAxis(-1, true)).toBe(-1);
    expect(mapPitchAxis(1, true)).toBe(1);
    expect(mapPitchAxis(0, true)).toBe(0);
  });
});
