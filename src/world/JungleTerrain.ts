import * as THREE from 'three';
import { createTerrainDetailTexture } from '../engine/ProceduralTextures.ts';
import type { Vec3 } from '../flightPhysics/FlightState.ts';
import type { BiomeDefinition } from './BiomeDefinition.ts';
import { SimplexNoise2D } from './SeededNoise.ts';

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Procedural vertex-colored jungle terrain (~860m x 860m) featuring FBM rolling
 * hills, an outer misty mountain rim, a carved meandering river valley with
 * sandy banks, and O(1) exact height/normal queries for physics and foliage.
 */
export class JungleTerrain {
  public readonly mesh: THREE.Mesh;
  public readonly geometry: THREE.BufferGeometry;
  public readonly material: THREE.MeshStandardMaterial;

  private readonly biome: Readonly<BiomeDefinition>;
  private readonly detailTexture: THREE.DataTexture;
  private readonly hillNoise: SimplexNoise2D;
  private readonly riverNoise: SimplexNoise2D;
  private readonly colorNoise: SimplexNoise2D;

  private readonly size: number;
  private readonly halfSize: number;
  private readonly segments: number;
  private readonly stride: number;
  private readonly cellSize: number;
  private readonly heights: Float32Array;

  constructor(biome: Readonly<BiomeDefinition>) {
    this.biome = biome;
    const cfg = biome.terrain;

    this.size = cfg.worldSize;
    this.halfSize = cfg.worldSize * 0.5;
    this.segments = cfg.segments;
    this.stride = cfg.segments + 1;
    this.cellSize = this.size / this.segments;

    this.hillNoise = new SimplexNoise2D(biome.seed + 101);
    this.riverNoise = new SimplexNoise2D(biome.seed + 202);
    this.colorNoise = new SimplexNoise2D(biome.seed + 303);

    const vertexCount = this.stride * this.stride;
    this.heights = new Float32Array(vertexCount);

    const positions = new Float32Array(vertexCount * 3);
    const uvs = new Float32Array(vertexCount * 2);
    const colors = new Float32Array(vertexCount * 3);

    // 1. Sample heights across the regular XZ grid.
    for (let iz = 0; iz < this.stride; iz++) {
      const z = -this.halfSize + iz * this.cellSize;
      const v = iz / this.segments;
      for (let ix = 0; ix < this.stride; ix++) {
        const x = -this.halfSize + ix * this.cellSize;
        const u = ix / this.segments;
        const idx = iz * this.stride + ix;
        const y = this.evaluateProceduralHeight(x, z);

        this.heights[idx] = y;
        const p3 = idx * 3;
        positions[p3] = x;
        positions[p3 + 1] = y;
        positions[p3 + 2] = z;

        const p2 = idx * 2;
        uvs[p2] = u;
        uvs[p2 + 1] = v;
      }
    }

    // 2. Build triangle indices matching sampleHeight's exact diagonal split.
    const quadCount = this.segments * this.segments;
    const indices = new Uint32Array(quadCount * 6);
    let writeIdx = 0;
    for (let iz = 0; iz < this.segments; iz++) {
      for (let ix = 0; ix < this.segments; ix++) {
        const v00 = iz * this.stride + ix;
        const v10 = v00 + 1;
        const v01 = (iz + 1) * this.stride + ix;
        const v11 = v01 + 1;

        // Triangle 1 (fx + fz <= 1): (v00, v01, v10)
        indices[writeIdx++] = v00;
        indices[writeIdx++] = v01;
        indices[writeIdx++] = v10;

        // Triangle 2 (fx + fz > 1): (v10, v01, v11)
        indices[writeIdx++] = v10;
        indices[writeIdx++] = v01;
        indices[writeIdx++] = v11;
      }
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    this.geometry.computeVertexNormals();

    // 3. Compute lush tropical vertex colors using height, river proximity, and slope.
    const normalsAttr = this.geometry.getAttribute('normal') as THREE.BufferAttribute;
    this.populateVertexColors(colors, normalsAttr);
    this.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.geometry.computeBoundingSphere();

    this.detailTexture = createTerrainDetailTexture(144);
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: this.detailTexture,
      roughness: 0.88,
      metalness: 0.02,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.receiveShadow = true;
  }

  /**
   * Returns the world X coordinate of the meandering river centerline at world Z.
   */
  public getRiverCenterX(z: number): number {
    const cfg = this.biome.terrain;
    const shiftedZ = z - 105;
    const primary = Math.sin(shiftedZ * cfg.riverMeanderFrequency) * cfg.riverMeanderAmplitude;
    const secondary =
      Math.sin(shiftedZ * cfg.riverMeanderFrequency * 2.15 + 0.45) *
      (cfg.riverMeanderAmplitude * 0.3);
    const organic = this.riverNoise.noise2D(1.7, z * 0.0032) * 18;
    return primary + secondary + organic;
  }

  /**
   * Returns the half-width of the water channel at world Z (in meters).
   */
  public getRiverHalfWidth(z: number): number {
    const base = this.biome.terrain.riverHalfWidth;
    const variation = this.riverNoise.noise2D(7.3, z * 0.009) * 4.2;
    return Math.max(12, base + variation);
  }

  /**
   * Returns the signed horizontal distance from (x, z) to the river shoreline
   * (negative inside the water channel, positive on dry land).
   */
  public getSignedShoreDistance(x: number, z: number): number {
    const distToCenter = Math.abs(x - this.getRiverCenterX(z));
    return distToCenter - this.getRiverHalfWidth(z);
  }

  /**
   * Returns true when (x, z) lies over the river water surface.
   */
  public isWaterAt(x: number, z: number): boolean {
    if (Math.abs(x) > this.halfSize || Math.abs(z) > this.halfSize) {
      return false;
    }
    return this.getSignedShoreDistance(x, z) <= 0.35;
  }

  public getWaterLevel(): number {
    return this.biome.terrain.waterLevel;
  }

  /**
   * Fast O(1) exact piecewise-linear height lookup matching the rendered terrain triangles.
   */
  public sampleHeight(x: number, z: number): number {
    const clampedX = clamp(x, -this.halfSize, this.halfSize);
    const clampedZ = clamp(z, -this.halfSize, this.halfSize);

    const gx = (clampedX + this.halfSize) / this.cellSize;
    const gz = (clampedZ + this.halfSize) / this.cellSize;

    const ix = Math.min(this.segments - 1, Math.max(0, Math.floor(gx)));
    const iz = Math.min(this.segments - 1, Math.max(0, Math.floor(gz)));

    const fx = gx - ix;
    const fz = gz - iz;

    const row0 = iz * this.stride + ix;
    const row1 = row0 + this.stride;

    const h00 = this.heights[row0];
    const h10 = this.heights[row0 + 1];
    const h01 = this.heights[row1];
    const h11 = this.heights[row1 + 1];

    if (fx + fz <= 1) {
      return h00 + fx * (h10 - h00) + fz * (h01 - h00);
    }
    return h11 + (1 - fx) * (h01 - h11) + (1 - fz) * (h10 - h11);
  }

  /**
   * Computes a smooth unit surface normal at (x, z) into `out` without allocations.
   */
  public sampleNormal(x: number, z: number, out: Vec3): Vec3 {
    const eps = this.cellSize * 0.65;
    const hL = this.sampleHeight(x - eps, z);
    const hR = this.sampleHeight(x + eps, z);
    const hD = this.sampleHeight(x, z - eps);
    const hU = this.sampleHeight(x, z + eps);

    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const invLen = 1 / Math.max(1e-6, Math.hypot(nx, ny, nz));

    out.x = nx * invLen;
    out.y = ny * invLen;
    out.z = nz * invLen;
    return out;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.detailTexture.dispose();
  }

  private evaluateProceduralHeight(x: number, z: number): number {
    const cfg = this.biome.terrain;
    const f = cfg.hillFrequency;

    // Multi-octave rolling jungle hills + sculpted tropical ridges.
    const fbm = (this.hillNoise.fbm2D(x * f, z * f, 4, 2.05, 0.5) + 1) * 0.5;
    const ridge = this.hillNoise.ridged2D(
      x * f * 0.82 + 13.7,
      z * f * 0.82 - 8.4,
      3,
      2.1,
      0.5,
    );
    const detail = this.hillNoise.noise2D(x * 0.022, z * 0.022) * 1.35;

    const shapedHill = Math.pow(fbm, 1.25) * 0.68 + ridge * 0.32;
    let landHeight =
      cfg.waterLevel + cfg.baseLandOffset + shapedHill * cfg.hillAmplitude + detail;

    // Gentle perimeter ridge framing the outer valley (independent of flight turn-back margin).
    const radialDist = Math.hypot(x, z);
    const rimFactor = smoothstep(this.halfSize - 190, this.halfSize - 15, radialDist);
    landHeight += rimFactor * cfg.rimElevation * (0.62 + 0.38 * ridge);

    // Carve the continuous winding river channel and sandy flood plain.
    const riverX = this.getRiverCenterX(z);
    const halfWidth = this.getRiverHalfWidth(z);
    const distToRiver = Math.abs(x - riverX);

    if (distToRiver <= halfWidth) {
      const norm = distToRiver / halfWidth;
      return cfg.waterLevel - cfg.riverDepth * (1 - norm * norm);
    }

    const bankDist = distToRiver - halfWidth;
    const beachProfile = cfg.waterLevel + Math.min(bankDist * 0.17, 1.9);
    const valleyBlend = smoothstep(0, cfg.riverValleyWidth, bankDist);

    return beachProfile * (1 - valleyBlend) + landHeight * valleyBlend;
  }

  private populateVertexColors(
    colors: Float32Array,
    normalsAttr: THREE.BufferAttribute,
  ): void {
    const cfg = this.biome.terrain;
    const pal = cfg.colors;

    const colRiverbed = new THREE.Color(pal.riverbed);
    const colSandWet = new THREE.Color(pal.sandWet);
    const colSandDry = new THREE.Color(pal.sandDry);
    const colLowGrass = new THREE.Color(pal.lowlandGrass);
    const colJungle = new THREE.Color(pal.jungleRich);
    const colRidge = new THREE.Color(pal.canopyRidge);
    const colRock = new THREE.Color(pal.steepRock);
    const working = new THREE.Color();

    for (let iz = 0; iz < this.stride; iz++) {
      const z = -this.halfSize + iz * this.cellSize;
      for (let ix = 0; ix < this.stride; ix++) {
        const x = -this.halfSize + ix * this.cellSize;
        const idx = iz * this.stride + ix;
        const y = this.heights[idx];
        const ny = normalsAttr.getY(idx);
        const shoreDist = this.getSignedShoreDistance(x, z);

        const relY = y - cfg.waterLevel;
        const patch = this.colorNoise.fbm2D(x * 0.018, z * 0.018, 2, 2.0, 0.5);

        if (relY < -0.25) {
          const t = smoothstep(-cfg.riverDepth, -0.25, relY);
          working.copy(colRiverbed).lerp(colSandWet, t * 0.65);
        } else if (relY < 1.35 && shoreDist < 12) {
          const t = smoothstep(-0.25, 1.35, relY);
          working.copy(colSandWet).lerp(colSandDry, t);
        } else if (relY < 4.2 && shoreDist < 24) {
          const sandFade = smoothstep(1.1, 4.2, relY);
          working.copy(colSandDry).lerp(colLowGrass, sandFade);
        } else {
          const midBlend = smoothstep(2.5, 14, relY + patch * 2.5);
          const ridgeBlend = smoothstep(16, 33, relY + patch * 3.0);
          working.copy(colLowGrass).lerp(colJungle, midBlend).lerp(colRidge, ridgeBlend);
        }

        // Blend warm tropical limestone/volcanic rock onto steeper slopes.
        const slopeRock = smoothstep(0.83, 0.62, ny);
        if (slopeRock > 0.001 && relY > 1.5) {
          working.lerp(colRock, slopeRock * 0.78);
        }

        // Subtle organic canopy dapple variation.
        const dapple = 1 + patch * 0.08;
        const c3 = idx * 3;
        colors[c3] = clamp(working.r * dapple, 0, 1);
        colors[c3 + 1] = clamp(working.g * dapple, 0, 1);
        colors[c3 + 2] = clamp(working.b * dapple, 0, 1);
      }
    }
  }
}
