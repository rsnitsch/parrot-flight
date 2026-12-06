/**
 * Deterministic Mulberry32 PRNG and 2D Simplex / FBM noise generator.
 * Used across terrain, river, foliage, and collectible placement so the
 * procedural jungle world is 100% reproducible without external assets.
 */
export class SeededRandom {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
    if (this.state === 0) {
      this.state = 0x6d2b79f5;
    }
  }

  /** Returns a deterministic float in [0, 1). */
  public next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Returns a deterministic float in [min, max). */
  public range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** Returns a deterministic integer in [min, max] inclusive. */
  public int(min: number, max: number): number {
    return Math.floor(this.range(min, max + 1));
  }

  /** Returns true with the specified probability in [0, 1]. */
  public chance(probability: number): boolean {
    return this.next() < probability;
  }
}

// 2D Simplex skew/unskew constants.
const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;

// 12 unit-ish 2D gradient directions flattened as [gx, gz, ...].
const GRAD2 = new Float32Array([
  1, 1, -1, 1, 1, -1, -1, -1,
  1, 0, -1, 0, 0, 1, 0, -1,
  1, 1, -1, 1, 0, -1, 0, 1,
]);

/**
 * Fast, allocation-free 2D Simplex noise with multi-octave FBM and ridged helpers.
 */
export class SimplexNoise2D {
  private readonly perm: Uint8Array;
  private readonly permMod12: Uint8Array;

  constructor(seed = 1337) {
    const rng = new SeededRandom(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      p[i] = i;
    }

    // Fisher-Yates shuffle.
    for (let i = 255; i > 0; i--) {
      const j = rng.int(0, i);
      const tmp = p[i];
      p[i] = p[j];
      p[j] = tmp;
    }

    this.perm = new Uint8Array(512);
    this.permMod12 = new Uint8Array(512);
    for (let i = 0; i < 512; i++) {
      const v = p[i & 255];
      this.perm[i] = v;
      this.permMod12[i] = v % 12;
    }
  }

  /** Evaluates 2D Simplex noise in [-1, 1]. */
  public noise2D(x: number, z: number): number {
    const s = (x + z) * F2;
    const i = Math.floor(x + s);
    const j = Math.floor(z + s);

    const t = (i + j) * G2;
    const x0 = x - (i - t);
    const z0 = z - (j - t);

    const i1 = x0 > z0 ? 1 : 0;
    const j1 = x0 > z0 ? 0 : 1;

    const x1 = x0 - i1 + G2;
    const z1 = z0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const z2 = z0 - 1 + 2 * G2;

    const ii = i & 255;
    const jj = j & 255;

    let n0 = 0;
    let t0 = 0.5 - x0 * x0 - z0 * z0;
    if (t0 > 0) {
      const gi0 = this.permMod12[ii + this.perm[jj]] * 2;
      t0 *= t0;
      n0 = t0 * t0 * (GRAD2[gi0] * x0 + GRAD2[gi0 + 1] * z0);
    }

    let n1 = 0;
    let t1 = 0.5 - x1 * x1 - z1 * z1;
    if (t1 > 0) {
      const gi1 = this.permMod12[ii + i1 + this.perm[jj + j1]] * 2;
      t1 *= t1;
      n1 = t1 * t1 * (GRAD2[gi1] * x1 + GRAD2[gi1 + 1] * z1);
    }

    let n2 = 0;
    let t2 = 0.5 - x2 * x2 - z2 * z2;
    if (t2 > 0) {
      const gi2 = this.permMod12[ii + 1 + this.perm[jj + 1]] * 2;
      t2 *= t2;
      n2 = t2 * t2 * (GRAD2[gi2] * x2 + GRAD2[gi2 + 1] * z2);
    }

    // Scale to [-1, 1].
    return 70 * (n0 + n1 + n2);
  }

  /**
   * Fractional Brownian Motion (FBM) normalized to approximately [-1, 1].
   */
  public fbm2D(
    x: number,
    z: number,
    octaves = 4,
    lacunarity = 2.05,
    gain = 0.5,
  ): number {
    let sum = 0;
    let amplitude = 1;
    let frequency = 1;
    let norm = 0;

    for (let o = 0; o < octaves; o++) {
      sum += this.noise2D(x * frequency, z * frequency) * amplitude;
      norm += amplitude;
      amplitude *= gain;
      frequency *= lacunarity;
    }

    return norm > 0 ? sum / norm : 0;
  }

  /**
   * Ridged multifractal-style noise in [0, 1] for soft tropical hill crests.
   */
  public ridged2D(
    x: number,
    z: number,
    octaves = 3,
    lacunarity = 2.1,
    gain = 0.5,
  ): number {
    let sum = 0;
    let amplitude = 1;
    let frequency = 1;
    let norm = 0;

    for (let o = 0; o < octaves; o++) {
      const n = 1 - Math.abs(this.noise2D(x * frequency, z * frequency));
      sum += n * n * amplitude;
      norm += amplitude;
      amplitude *= gain;
      frequency *= lacunarity;
    }

    return norm > 0 ? sum / norm : 0;
  }
}
