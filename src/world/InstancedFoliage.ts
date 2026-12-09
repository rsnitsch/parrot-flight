import * as THREE from 'three';
import type { TreeCollider } from '../flightPhysics/CollisionResolver.ts';
import type { PerchSpot } from '../flightPhysics/FlightState.ts';
import type { BiomeDefinition } from './BiomeDefinition.ts';
import type { JungleTerrain } from './JungleTerrain.ts';
import { SeededRandom, SimplexNoise2D } from './SeededNoise.ts';

const SPATIAL_CELL_SIZE = 24;

export interface FoliageAnchor {
  x: number;
  y: number;
  z: number;
}

/**
 * Merges multiple non-indexed/indexed BufferGeometries with vertex brightness
 * multipliers into a single BufferGeometry so complex multi-part trees/palms
 * render via a single THREE.InstancedMesh draw call.
 */
function mergePartGeometries(
  parts: Array<{ geometry: THREE.BufferGeometry; shade?: number }>,
): THREE.BufferGeometry {
  const converted: Array<{ geo: THREE.BufferGeometry; shade: number }> = [];
  let totalVertices = 0;

  for (const part of parts) {
    const nonIndexed = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
    nonIndexed.computeVertexNormals();
    const pos = nonIndexed.getAttribute('position');
    totalVertices += pos.count;
    converted.push({ geo: nonIndexed, shade: part.shade ?? 1 });
  }

  const positions = new Float32Array(totalVertices * 3);
  const normals = new Float32Array(totalVertices * 3);
  const colors = new Float32Array(totalVertices * 3);

  let offset = 0;
  for (const { geo, shade } of converted) {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
    const count = pos.count;

    for (let i = 0; i < count; i++) {
      const dst = (offset + i) * 3;
      positions[dst] = pos.getX(i);
      positions[dst + 1] = pos.getY(i);
      positions[dst + 2] = pos.getZ(i);

      normals[dst] = norm.getX(i);
      normals[dst + 1] = norm.getY(i);
      normals[dst + 2] = norm.getZ(i);

      colors[dst] = shade;
      colors[dst + 1] = shade;
      colors[dst + 2] = shade;
    }

    offset += count;
    geo.dispose();
  }

  for (const part of parts) {
    part.geometry.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Uniform 2D spatial hash grid (16m x 16m cells) for O(1) 9-neighbor broadphase
 * collision queries around the flying bird.
 */
export class SpatialGrid {
  private readonly halfSize: number;
  private readonly cellSize: number;
  private readonly cols: number;
  private readonly cells: TreeCollider[][];

  constructor(worldSize: number, cellSize = SPATIAL_CELL_SIZE) {
    this.halfSize = worldSize * 0.5;
    this.cellSize = cellSize;
    this.cols = Math.max(1, Math.ceil(worldSize / cellSize));
    this.cells = Array.from({ length: this.cols * this.cols }, () => []);
  }

  public insert(collider: TreeCollider): void {
    const cx = this.toCellIndex(collider.x);
    const cz = this.toCellIndex(collider.z);
    this.cells[cz * this.cols + cx].push(collider);
  }

  /**
   * Checks strictly the 9 neighboring cells around (x, z) and writes matching
   * colliders into `out` without heap allocations.
   */
  public query9Cells(
    x: number,
    z: number,
    radius: number,
    out: TreeCollider[],
  ): number {
    const centerCx = this.toCellIndex(x);
    const centerCz = this.toCellIndex(z);
    let count = 0;

    for (let dz = -1; dz <= 1; dz++) {
      const cz = centerCz + dz;
      if (cz < 0 || cz >= this.cols) {
        continue;
      }
      const rowOffset = cz * this.cols;
      for (let dx = -1; dx <= 1; dx++) {
        const cx = centerCx + dx;
        if (cx < 0 || cx >= this.cols) {
          continue;
        }
        const bucket = this.cells[rowOffset + cx];
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          const crownX = item.crownX ?? item.x;
          const crownZ = item.crownZ ?? item.z;
          const leanSpan = Math.hypot(crownX - item.x, crownZ - item.z);
          const maxR = Math.max(item.crownRadius + leanSpan, item.trunkRadius) + radius;
          const ddx = x - item.x;
          const ddz = z - item.z;
          if (ddx * ddx + ddz * ddz <= maxR * maxR) {
            out[count++] = item;
          }
        }
      }
    }

    return count;
  }

  private toCellIndex(coord: number): number {
    const idx = Math.floor((coord + this.halfSize) / this.cellSize);
    return Math.min(this.cols - 1, Math.max(0, idx));
  }
}

/**
 * Uniform 2D spatial hash grid for O(1) allocation-free 9-neighbor perch queries.
 */
export class PerchSpatialGrid {
  private readonly halfSize: number;
  private readonly cellSize: number;
  private readonly cols: number;
  private readonly cells: PerchSpot[][];

  constructor(worldSize: number, cellSize = SPATIAL_CELL_SIZE) {
    this.halfSize = worldSize * 0.5;
    this.cellSize = cellSize;
    this.cols = Math.max(1, Math.ceil(worldSize / cellSize));
    this.cells = Array.from({ length: this.cols * this.cols }, () => []);
  }

  public insert(spot: PerchSpot): void {
    const cx = this.toCellIndex(spot.x);
    const cz = this.toCellIndex(spot.z);
    this.cells[cz * this.cols + cx].push(spot);
  }

  /**
   * Checks strictly the 9 neighboring cells around (x, z) and writes matching
   * perch spots into `out` without heap allocations.
   */
  public query9Cells(
    x: number,
    z: number,
    radius: number,
    out: PerchSpot[],
  ): number {
    const centerCx = this.toCellIndex(x);
    const centerCz = this.toCellIndex(z);
    let count = 0;

    for (let dz = -1; dz <= 1; dz++) {
      const cz = centerCz + dz;
      if (cz < 0 || cz >= this.cols) {
        continue;
      }
      const rowOffset = cz * this.cols;
      for (let dx = -1; dx <= 1; dx++) {
        const cx = centerCx + dx;
        if (cx < 0 || cx >= this.cols) {
          continue;
        }
        const bucket = this.cells[rowOffset + cx];
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          const maxR = Math.max(item.radius, radius);
          const ddx = x - item.x;
          const ddz = z - item.z;
          if (ddx * ddx + ddz * ddz <= maxR * maxR) {
            out[count++] = item;
          }
        }
      }
    }

    return count;
  }

  private toCellIndex(coord: number): number {
    const idx = Math.floor((coord + this.halfSize) / this.cellSize);
    return Math.min(this.cols - 1, Math.max(0, idx));
  }
}

/**
 * Generates dense jungle flora (rainforest trees, curved coconut palms, bushes,
 * and riverside boulders) exclusively using THREE.InstancedMesh (6 draw calls total)
 * and registers trunks, crowns, and large rocks into a 16m SpatialGrid.
 */
export class InstancedFoliage {
  public readonly group = new THREE.Group();
  public readonly spatialGrid: SpatialGrid;
  public readonly treeColliders: TreeCollider[] = [];
  public readonly allColliders: TreeCollider[] = [];
  public readonly giantTreeAnchors: FoliageAnchor[] = [];
  public readonly giantTreeCanopyAnchors: FoliageAnchor[] = [];
  public readonly palmCrownAnchors: FoliageAnchor[] = [];
  public readonly floweringBushAnchors: FoliageAnchor[] = [];
  public readonly perchSpots: PerchSpot[] = [];

  private readonly perchGrid: PerchSpatialGrid;
  private nextPerchId = 1;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor(biome: Readonly<BiomeDefinition>, terrain: JungleTerrain) {
    this.spatialGrid = new SpatialGrid(biome.terrain.worldSize, SPATIAL_CELL_SIZE);
    this.perchGrid = new PerchSpatialGrid(biome.terrain.worldSize, SPATIAL_CELL_SIZE);

    const rng = new SeededRandom(biome.seed + 505);
    const groveNoise = new SimplexNoise2D(biome.seed + 606);

    this.buildRainforestTrees(biome, terrain, rng, groveNoise);
    this.buildPalmTrees(biome, terrain, rng);
    this.buildGiantTrees(biome, terrain, rng, groveNoise);
    this.buildBushes(biome, terrain, rng, groveNoise);
    this.buildRocks(biome, terrain, rng);
  }

  /**
   * Allocation-free 9-cell obstacle lookup used by CollisionResolver and collectibles placement.
   */
  public queryObstacles(
    x: number,
    z: number,
    radius: number,
    out: TreeCollider[],
  ): number {
    return this.spatialGrid.query9Cells(x, z, radius, out);
  }

  /**
   * Allocation-free 9-cell perch lookup used by LocomotionController.
   */
  public queryPerches(
    x: number,
    z: number,
    radius: number,
    out: PerchSpot[],
  ): number {
    return this.perchGrid.query9Cells(x, z, radius, out);
  }

  private registerPerchSpot(spot: Omit<PerchSpot, 'id'>): void {
    const entry: PerchSpot = {
      id: this.nextPerchId++,
      ...spot,
    };
    this.perchSpots.push(entry);
    this.perchGrid.insert(entry);
  }

  public dispose(): void {
    for (const geo of this.geometries) {
      geo.dispose();
    }
    for (const mat of this.materials) {
      mat.dispose();
    }
  }

  private buildRainforestTrees(
    biome: Readonly<BiomeDefinition>,
    terrain: JungleTerrain,
    rng: SeededRandom,
    groveNoise: SimplexNoise2D,
  ): void {
    const fol = biome.foliage;
    const halfBound = biome.terrain.worldSize * 0.5 - 18;
    const spawn = biome.spawnPosition;

    const placements: Array<{
      x: number;
      y: number;
      z: number;
      trunkH: number;
      trunkScaleXZ: number;
      crownScale: number;
      rotY: number;
      trunkColor: string;
      crownColor: string;
    }> = [];

    let attempts = 0;
    const maxAttempts = fol.rainforestTreeCount * 8;

    while (placements.length < fol.rainforestTreeCount && attempts < maxAttempts) {
      attempts++;
      const x = rng.range(-halfBound, halfBound);
      const z = rng.range(-halfBound, halfBound);

      // Keep spawn zone and immediate forward flight corridor clear.
      if (Math.hypot(x - spawn.x, z - (spawn.z - 22)) < 36) {
        continue;
      }

      // Keep river channel and wet sandy beach clear for palms & low flight.
      const shoreDist = terrain.getSignedShoreDistance(x, z);
      if (shoreDist < 10.5) {
        continue;
      }

      // Cluster organically into dense rainforest groves with sunny glades.
      const density = (groveNoise.fbm2D(x * 0.011, z * 0.011, 2, 2.0, 0.5) + 1) * 0.5;
      if (rng.next() > 0.25 + density * 0.85) {
        continue;
      }

      const groundY = terrain.sampleHeight(x, z);
      const scaleFactor = rng.range(0.82, 1.48);
      const trunkH = 9.5 * scaleFactor;
      const trunkScaleXZ = scaleFactor * rng.range(0.9, 1.18);
      const crownScale = 5.2 * scaleFactor * rng.range(0.92, 1.15);

      placements.push({
        x,
        y: groundY - 0.35, // sink roots slightly into hillside slopes
        z,
        trunkH,
        trunkScaleXZ,
        crownScale,
        rotY: rng.range(0, Math.PI * 2),
        trunkColor: fol.trunkColors[rng.int(0, fol.trunkColors.length - 1)],
        crownColor: fol.canopyColors[rng.int(0, fol.canopyColors.length - 1)],
      });

      const crownOriginY = groundY - 0.35 + trunkH * 0.9;
      const collider: TreeCollider = {
        x,
        z,
        baseY: groundY,
        trunkHeight: trunkH * 0.78,
        trunkRadius: 0.46 * trunkScaleXZ,
        crownY: crownOriginY + crownScale * 0.32,
        crownRadius: crownScale * 0.72,
        crownRadiusY: crownScale * 0.46,
      };
      this.treeColliders.push(collider);
      this.allColliders.push(collider);
      this.spatialGrid.insert(collider);
    }

    // Trunk geometry: tapered cylinder + flared root base + 2 visible tapered upper limbs (unit height 1).
    const mainTrunk = new THREE.CylinderGeometry(0.46, 0.72, 1.0, 7);
    mainTrunk.translate(0, 0.5, 0);
    const rootButtress = new THREE.CylinderGeometry(0.62, 1.08, 0.24, 6);
    rootButtress.translate(0, 0.12, 0);

    // Primary upper perch limb extending along +X around y = 0.68, angled slightly upward (~10 deg).
    const primaryLimbLen = 2.6;
    const primaryLimb = new THREE.CylinderGeometry(0.1, 0.18, primaryLimbLen, 6);
    primaryLimb.rotateZ(-Math.PI * 0.5);
    primaryLimb.scale(1, 0.11, 1);
    primaryLimb.rotateZ(0.018);
    primaryLimb.translate(0.35 + primaryLimbLen * 0.5, 0.68, 0);

    // Secondary counter-limb angled away around y = 0.64.
    const secondaryLimbLen = 2.0;
    const secondaryLimb = new THREE.CylinderGeometry(0.08, 0.15, secondaryLimbLen, 6);
    secondaryLimb.rotateZ(-Math.PI * 0.5);
    secondaryLimb.scale(1, 0.11, 1);
    secondaryLimb.rotateZ(0.016);
    secondaryLimb.translate(0.3 + secondaryLimbLen * 0.5, 0.64, 0);
    secondaryLimb.rotateY(2.35);

    const trunkGeo = mergePartGeometries([
      { geometry: mainTrunk, shade: 1.0 },
      { geometry: rootButtress, shade: 0.84 },
      { geometry: primaryLimb, shade: 0.92 },
      { geometry: secondaryLimb, shade: 0.88 },
    ]);
    this.geometries.push(trunkGeo);

    // Multi-layered lush canopy geometry (4 stylized faceted lobes = 80 tris/tree).
    const centerDome = new THREE.IcosahedronGeometry(0.92, 0);
    centerDome.scale(1.2, 0.8, 1.16);
    centerDome.translate(0, 0.32, 0);

    const upperPuff = new THREE.IcosahedronGeometry(0.68, 0);
    upperPuff.scale(1.02, 0.78, 1.02);
    upperPuff.translate(0.06, 0.78, -0.05);

    const leftLobe = new THREE.IcosahedronGeometry(0.65, 0);
    leftLobe.scale(1.06, 0.72, 1.0);
    leftLobe.translate(-0.56, 0.18, 0.22);

    const rightLobe = new THREE.IcosahedronGeometry(0.63, 0);
    rightLobe.scale(1.02, 0.7, 1.04);
    rightLobe.translate(0.54, 0.22, -0.24);

    const crownGeo = mergePartGeometries([
      { geometry: centerDome, shade: 0.94 },
      { geometry: upperPuff, shade: 1.12 },
      { geometry: leftLobe, shade: 0.86 },
      { geometry: rightLobe, shade: 0.9 },
    ]);
    this.geometries.push(crownGeo);

    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.0,
    });
    const crownMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.02,
      flatShading: true,
    });
    this.materials.push(trunkMat, crownMat);

    const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, placements.length);
    trunkMesh.castShadow = true;
    trunkMesh.receiveShadow = true;

    const crownMesh = new THREE.InstancedMesh(crownGeo, crownMat, placements.length);
    crownMesh.castShadow = true;
    crownMesh.receiveShadow = true;

    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const euler = new THREE.Euler();
    const color = new THREE.Color();

    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];

      euler.set(0, p.rotY, 0);
      quat.setFromEuler(euler);

      pos.set(p.x, p.y, p.z);
      scale.set(p.trunkScaleXZ, p.trunkH, p.trunkScaleXZ);
      mat4.compose(pos, quat, scale);
      trunkMesh.setMatrixAt(i, mat4);
      color.set(p.trunkColor);
      trunkMesh.setColorAt(i, color);

      pos.set(p.x, p.y + p.trunkH * 0.9, p.z);
      scale.set(p.crownScale, p.crownScale, p.crownScale);
      mat4.compose(pos, quat, scale);
      crownMesh.setMatrixAt(i, mat4);
      color.set(p.crownColor);
      crownMesh.setColorAt(i, color);

      // Register world-space perch point on the outer span of the primary upper limb.
      const limbLocalX = (0.35 + primaryLimbLen * 0.72) * p.trunkScaleXZ;
      const limbLocalY = (0.68 + 0.032) * p.trunkH + 0.16 * p.trunkScaleXZ + 0.34;
      this.registerPerchSpot({
        x: p.x + limbLocalX * Math.cos(p.rotY),
        y: p.y + limbLocalY,
        z: p.z - limbLocalX * Math.sin(p.rotY),
        radius: 3.0,
        branchYaw: p.rotY,
        kind: 'rainforest_limb',
      });
    }

    this.finalizeInstancedMesh(trunkMesh);
    this.finalizeInstancedMesh(crownMesh);
    this.group.add(trunkMesh, crownMesh);
  }

  private buildPalmTrees(
    biome: Readonly<BiomeDefinition>,
    terrain: JungleTerrain,
    rng: SeededRandom,
  ): void {
    const fol = biome.foliage;
    const halfBound = biome.terrain.worldSize * 0.5 - 22;
    const spawn = biome.spawnPosition;

    const placements: Array<{
      x: number;
      y: number;
      z: number;
      height: number;
      crownScale: number;
      rotY: number;
      lean: number;
      trunkColor: string;
      frondColor: string;
    }> = [];

    let attempts = 0;
    const maxAttempts = fol.palmTreeCount * 12;

    while (placements.length < fol.palmTreeCount && attempts < maxAttempts) {
      attempts++;
      const z = rng.range(-halfBound, halfBound);
      const riverX = terrain.getRiverCenterX(z);
      const halfW = terrain.getRiverHalfWidth(z);
      const side = rng.chance(0.5) ? 1 : -1;
      // Place palms preferentially along sandy riverbanks and sunny lower slopes.
      const bankOffset = rng.chance(0.78)
        ? rng.range(3.2, 22)
        : rng.range(22, 95);
      const x = riverX + side * (halfW + bankOffset);

      if (Math.abs(x) > halfBound) {
        continue;
      }
      if (Math.hypot(x - spawn.x, z - (spawn.z - 18)) < 30) {
        continue;
      }
      if (terrain.getSignedShoreDistance(x, z) < 2.6) {
        continue;
      }

      const groundY = terrain.sampleHeight(x, z);
      if (groundY > biome.terrain.waterLevel + 18) {
        continue;
      }

      const height = rng.range(8.5, 14.2);
      const crownScale = rng.range(3.4, 4.8);
      // Lean gracefully toward the river channel!
      const towardRiverYaw = side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      const rotY = towardRiverYaw + rng.range(-0.65, 0.65);
      const lean = rng.range(0.06, 0.16);

      placements.push({
        x,
        y: groundY - 0.25,
        z,
        height,
        crownScale,
        rotY,
        lean,
        trunkColor: fol.palmTrunkColors[rng.int(0, fol.palmTrunkColors.length - 1)],
        frondColor: fol.palmFrondColors[rng.int(0, fol.palmFrondColors.length - 1)],
      });
    }

    // Segmented curved palm trunk (unit height 1, curving slightly toward -Z).
    const trunkParts: Array<{ geometry: THREE.BufferGeometry; shade: number }> = [];
    const segCount = 5;
    for (let s = 0; s < segCount; s++) {
      const t0 = s / segCount;
      const segH = 1 / segCount + 0.015;
      const rBottom = 0.36 * (1 - t0 * 0.38);
      const rTop = 0.36 * (1 - (t0 + 1 / segCount) * 0.38);
      const seg = new THREE.CylinderGeometry(rTop, rBottom, segH, 6);
      const curveZ = -Math.pow(t0, 1.7) * 0.14;
      seg.rotateX(-t0 * 0.22);
      seg.translate(0, t0 + segH * 0.5, curveZ);
      trunkParts.push({ geometry: seg, shade: s % 2 === 0 ? 1.0 : 0.9 });
    }
    const palmTrunkGeo = mergePartGeometries(trunkParts);
    this.geometries.push(palmTrunkGeo);

    // 7 arched palm fronds radiating from crown center.
    const frondParts: Array<{ geometry: THREE.BufferGeometry; shade: number }> = [];
    const frondCount = 7;
    for (let f = 0; f < frondCount; f++) {
      const yaw = (f / frondCount) * Math.PI * 2;
      for (let segIdx = 0; segIdx < 3; segIdx++) {
        const len = 0.42;
        const width = segIdx === 0 ? 0.26 : segIdx === 1 ? 0.32 : 0.18;
        const blade = new THREE.BoxGeometry(width, 0.045, len);
        // Arch upward then droop gracefully at outer tip.
        const pitch = segIdx === 0 ? 0.28 : segIdx === 1 ? -0.14 : -0.58;
        const radial = 0.18 + segIdx * 0.37;
        const heightOff = segIdx === 0 ? 0.08 : segIdx === 1 ? 0.12 : -0.06;

        blade.rotateX(pitch);
        blade.translate(0, heightOff, -radial);
        blade.rotateY(yaw);
        frondParts.push({
          geometry: blade,
          shade: 1.06 - segIdx * 0.08,
        });
      }
    }
    const palmCrownGeo = mergePartGeometries(frondParts);
    this.geometries.push(palmCrownGeo);

    const palmTrunkMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.0,
    });
    const palmFrondMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.68,
      metalness: 0.03,
      flatShading: true,
    });
    this.materials.push(palmTrunkMat, palmFrondMat);

    const palmTrunkMesh = new THREE.InstancedMesh(
      palmTrunkGeo,
      palmTrunkMat,
      placements.length,
    );
    palmTrunkMesh.castShadow = true;
    palmTrunkMesh.receiveShadow = true;

    const palmCrownMesh = new THREE.InstancedMesh(
      palmCrownGeo,
      palmFrondMat,
      placements.length,
    );
    palmCrownMesh.castShadow = true;
    palmCrownMesh.receiveShadow = true;

    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const euler = new THREE.Euler();
    const color = new THREE.Color();
    const tipLocal = new THREE.Vector3();

    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      euler.set(-p.lean, p.rotY, 0, 'YXZ');
      quat.setFromEuler(euler);

      pos.set(p.x, p.y, p.z);
      scale.set(1, p.height, 1);
      mat4.compose(pos, quat, scale);
      palmTrunkMesh.setMatrixAt(i, mat4);
      color.set(p.trunkColor);
      palmTrunkMesh.setColorAt(i, color);

      // Compute exact world position of curved trunk tip (0, 1, -0.14 in local scaled trunk space).
      tipLocal.set(0, p.height, -0.14).applyQuaternion(quat).add(pos);
      scale.setScalar(p.crownScale);
      mat4.compose(tipLocal, quat, scale);
      palmCrownMesh.setMatrixAt(i, mat4);
      color.set(p.frondColor);
      palmCrownMesh.setColorAt(i, color);

      this.palmCrownAnchors.push({
        x: tipLocal.x,
        y: tipLocal.y - 0.5,
        z: tipLocal.z,
      });

      // Flat umbrella collider centered at exact palm crown heart, leaving outer frond tips forgiving.
      const collider: TreeCollider = {
        x: (p.x + tipLocal.x) * 0.5,
        z: (p.z + tipLocal.z) * 0.5,
        baseY: p.y + 0.25,
        trunkHeight: p.height * 0.88,
        trunkRadius: 0.28,
        crownX: tipLocal.x,
        crownY: tipLocal.y,
        crownZ: tipLocal.z,
        crownRadius: p.crownScale * 0.42,
        crownRadiusY: p.crownScale * 0.16,
      };
      this.treeColliders.push(collider);
      this.allColliders.push(collider);
      this.spatialGrid.insert(collider);
    }

    this.finalizeInstancedMesh(palmTrunkMesh);
    this.finalizeInstancedMesh(palmCrownMesh);
    this.group.add(palmTrunkMesh, palmCrownMesh);
  }

  private buildGiantTrees(
    biome: Readonly<BiomeDefinition>,
    terrain: JungleTerrain,
    rng: SeededRandom,
    groveNoise: SimplexNoise2D,
  ): void {
    const fol = biome.foliage;
    if (fol.giantTreeCount <= 0) {
      return;
    }

    const halfBound = biome.terrain.worldSize * 0.5 - 65;
    const spawn = biome.spawnPosition;

    const placements: Array<{
      x: number;
      y: number;
      z: number;
      trunkH: number;
      trunkScaleXZ: number;
      crownScale: number;
      rotY: number;
      trunkColor: string;
      crownColor: string;
    }> = [];

    let attempts = 0;
    const maxAttempts = fol.giantTreeCount * 24;

    while (placements.length < fol.giantTreeCount && attempts < maxAttempts) {
      attempts++;
      const x = rng.range(-halfBound, halfBound);
      const z = rng.range(-halfBound, halfBound);

      // Keep spawn zone and immediate forward flight corridor clear.
      if (Math.hypot(x - spawn.x, z - (spawn.z - 28)) < 58) {
        continue;
      }

      // Keep river channel and sandy beaches clear.
      if (terrain.getSignedShoreDistance(x, z) < 22) {
        continue;
      }

      // Prefer lush highland groves.
      const density = (groveNoise.fbm2D(x * 0.008, z * 0.008, 2, 2.0, 0.5) + 1) * 0.5;
      if (rng.next() > 0.35 + density * 0.65) {
        continue;
      }

      // Maintain generous spacing between emergent giants so their wide crowns don't intersect.
      let tooClose = false;
      for (let i = 0; i < placements.length; i++) {
        const other = placements[i];
        if (Math.hypot(x - other.x, z - other.z) < 56) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) {
        continue;
      }

      const groundY = terrain.sampleHeight(x, z);
      const trunkH = rng.range(26, 42);
      const trunkScaleXZ = (trunkH / 32) * rng.range(0.95, 1.18);
      const crownScale = trunkH * rng.range(0.32, 0.37);

      placements.push({
        x,
        y: groundY - 0.8,
        z,
        trunkH,
        trunkScaleXZ,
        crownScale,
        rotY: rng.range(0, Math.PI * 2),
        trunkColor: fol.trunkColors[rng.int(0, fol.trunkColors.length - 1)],
        crownColor: fol.canopyColors[rng.int(0, fol.canopyColors.length - 1)],
      });
    }

    if (placements.length === 0) {
      return;
    }

    // 1. Giant Trunk + 5 Buttress Root Fins in 1:1 meter proportions (ref height 34m).
    const REF_TRUNK_H = 34;
    const trunkParts: Array<{ geometry: THREE.BufferGeometry; shade: number }> = [];

    const mainTrunk = new THREE.CylinderGeometry(0.92, 1.68, REF_TRUNK_H, 9);
    mainTrunk.translate(0, REF_TRUNK_H * 0.5, 0);
    trunkParts.push({ geometry: mainTrunk, shade: 1.0 });

    // 5 wide flared buttress root fins around the base.
    const buttressCount = 5;
    for (let b = 0; b < buttressCount; b++) {
      const yaw = (b / buttressCount) * Math.PI * 2 + 0.15;
      const fin = new THREE.BoxGeometry(0.62, 5.2, 2.8);
      fin.rotateX(-0.34);
      fin.translate(0, 2.1, 1.55);
      fin.rotateY(yaw);
      trunkParts.push({ geometry: fin, shade: 0.82 });
    }

    const giantTrunkGeo = mergePartGeometries(trunkParts);
    this.geometries.push(giantTrunkGeo);

    // 2. Separate unit-length tapered limb geometry (+Z from 0 to 1) for per-limb variation.
    const rawLimb = new THREE.CylinderGeometry(0.24, 0.54, 1.0, 7);
    rawLimb.translate(0, 0.5, 0);
    rawLimb.rotateX(Math.PI * 0.5);
    const giantLimbGeo = mergePartGeometries([{ geometry: rawLimb, shade: 0.92 }]);
    this.geometries.push(giantLimbGeo);

    // 3. Broad Multi-Lobed Canopy (6 flattened icosahedron lobes).
    const crownParts: Array<{ geometry: THREE.BufferGeometry; shade: number }> = [];

    const centerDome = new THREE.IcosahedronGeometry(1.02, 1);
    centerDome.scale(1.32, 0.54, 1.28);
    centerDome.translate(0, 0.22, 0);
    crownParts.push({ geometry: centerDome, shade: 0.95 });

    const upperCrown = new THREE.IcosahedronGeometry(0.76, 1);
    upperCrown.scale(1.12, 0.52, 1.08);
    upperCrown.translate(0.06, 0.56, -0.05);
    crownParts.push({ geometry: upperCrown, shade: 1.12 });

    const lobeYaws = [0.25, 1.82, 3.4, 4.95];
    for (let i = 0; i < lobeYaws.length; i++) {
      const yaw = lobeYaws[i];
      const lobe = new THREE.IcosahedronGeometry(0.72, 1);
      lobe.scale(1.12, 0.46, 1.05);
      const radial = 0.78 + (i % 2) * 0.08;
      lobe.translate(
        Math.sin(yaw) * radial,
        0.12 + (i % 2) * 0.06,
        Math.cos(yaw) * radial,
      );
      crownParts.push({ geometry: lobe, shade: i % 2 === 0 ? 0.88 : 1.02 });
    }

    const giantCrownGeo = mergePartGeometries(crownParts);
    this.geometries.push(giantCrownGeo);

    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
    });
    const crownMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.02,
      flatShading: true,
    });
    this.materials.push(trunkMat, crownMat);

    const LIMBS_PER_TREE = 4;
    const trunkMesh = new THREE.InstancedMesh(giantTrunkGeo, trunkMat, placements.length);
    trunkMesh.castShadow = true;
    trunkMesh.receiveShadow = true;

    const limbMesh = new THREE.InstancedMesh(
      giantLimbGeo,
      trunkMat,
      placements.length * LIMBS_PER_TREE,
    );
    limbMesh.castShadow = true;
    limbMesh.receiveShadow = true;

    const crownMesh = new THREE.InstancedMesh(giantCrownGeo, crownMat, placements.length);
    crownMesh.castShadow = true;
    crownMesh.receiveShadow = true;

    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const euler = new THREE.Euler();
    const color = new THREE.Color();

    let limbInstanceIdx = 0;

    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      euler.set(0, p.rotY, 0);
      quat.setFromEuler(euler);

      const scaleY = p.trunkH / REF_TRUNK_H;
      pos.set(p.x, p.y, p.z);
      scale.set(p.trunkScaleXZ, scaleY, p.trunkScaleXZ);
      mat4.compose(pos, quat, scale);
      trunkMesh.setMatrixAt(i, mat4);
      color.set(p.trunkColor);
      trunkMesh.setColorAt(i, color);

      const crownOriginY = p.y + p.trunkH * 0.92;
      pos.set(p.x, crownOriginY, p.z);
      scale.set(p.crownScale, p.crownScale, p.crownScale);
      mat4.compose(pos, quat, scale);
      crownMesh.setMatrixAt(i, mat4);
      color.set(p.crownColor);
      crownMesh.setColorAt(i, color);

      this.giantTreeCanopyAnchors.push({
        x: p.x,
        y: crownOriginY + p.crownScale * 0.45,
        z: p.z,
      });

      // Compute canopy bottom so limbs stay visibly clear below the foliage without a bare gap.
      const canopyBottomY = crownOriginY - p.crownScale * 0.24;
      const minCrownClearance = 1.8;
      const maxAllowedTipY = canopyBottomY - minCrownClearance;

      // 4 randomized limbs spanning from lower trunk up to below the canopy (26%-74% height) at 5-20 deg.
      const baseYaw = p.rotY + rng.range(0, Math.PI * 0.5);
      for (let l = 0; l < LIMBS_PER_TREE; l++) {
        const worldYaw = baseYaw + l * (Math.PI * 0.5) + rng.range(-0.42, 0.42);
        const elevationRad = THREE.MathUtils.degToRad(rng.range(5, 20));
        const limbLen = rng.range(6.8, 10.2) * p.trunkScaleXZ;
        const limbRise = Math.sin(elevationRad) * limbLen;

        // Spread limbs evenly from lower trunk upward while clamping below canopy clearance.
        const tierFrac = 0.26 + (l / (LIMBS_PER_TREE - 1)) * 0.48 + rng.range(-0.03, 0.03);
        const rawStartY = p.y + p.trunkH * tierFrac;
        const maxStartY = maxAllowedTipY - limbRise;
        const startY = Math.min(rawStartY, maxStartY);
        const thickScale = p.trunkScaleXZ * rng.range(0.85, 1.12);

        pos.set(p.x, startY, p.z);
        euler.set(-elevationRad, worldYaw, 0, 'YXZ');
        quat.setFromEuler(euler);
        scale.set(thickScale, thickScale, limbLen);
        mat4.compose(pos, quat, scale);
        limbMesh.setMatrixAt(limbInstanceIdx, mat4);
        color.set(p.trunkColor);
        limbMesh.setColorAt(limbInstanceIdx, color);
        limbInstanceIdx++;

        // Expose outer-limb world anchor positions for CollectiblesManager banana placement.
        const horizReach = Math.cos(elevationRad) * limbLen * 0.82;
        this.giantTreeAnchors.push({
          x: p.x + Math.sin(worldYaw) * horizReach,
          y: startY + limbRise * 0.82,
          z: p.z + Math.cos(worldYaw) * horizReach,
        });

        // Register 2 perch spots along the clear outer span of each giant limb.
        const perchFractions = [0.54, 0.8] as const;
        for (let pf = 0; pf < perchFractions.length; pf++) {
          const t = perchFractions[pf];
          const reachAtT = Math.cos(elevationRad) * limbLen * t;
          const branchRadiusAtT = (0.54 * (1 - t) + 0.24 * t) * thickScale;
          this.registerPerchSpot({
            x: p.x + Math.sin(worldYaw) * reachAtT,
            y: startY + limbRise * t + branchRadiusAtT + 0.34,
            z: p.z + Math.cos(worldYaw) * reachAtT,
            radius: 3.0,
            branchYaw: worldYaw,
            kind: 'giant_branch',
          });
        }
      }

      // Register thick trunk cylinder + wide oblate canopy ellipsoid into SpatialGrid.
      const collider: TreeCollider = {
        x: p.x,
        z: p.z,
        baseY: p.y + 0.8,
        trunkHeight: p.trunkH * 0.84,
        trunkRadius: 1.32 * p.trunkScaleXZ,
        crownY: crownOriginY + p.crownScale * 0.22,
        crownRadius: Math.min(14, p.crownScale * 1.05),
        crownRadiusY: p.crownScale * 0.44,
      };
      this.treeColliders.push(collider);
      this.allColliders.push(collider);
      this.spatialGrid.insert(collider);
    }

    this.finalizeInstancedMesh(trunkMesh);
    this.finalizeInstancedMesh(limbMesh);
    this.finalizeInstancedMesh(crownMesh);
    this.group.add(trunkMesh, limbMesh, crownMesh);
  }

  private buildBushes(
    biome: Readonly<BiomeDefinition>,
    terrain: JungleTerrain,
    rng: SeededRandom,
    groveNoise: SimplexNoise2D,
  ): void {
    const fol = biome.foliage;
    const halfBound = biome.terrain.worldSize * 0.5 - 16;

    const bushParts: Array<{ geometry: THREE.BufferGeometry; shade: number }> = [];
    const mainPuff = new THREE.IcosahedronGeometry(0.88, 0);
    mainPuff.scale(1.15, 0.72, 1.1);
    mainPuff.translate(0, 0.45, 0);
    bushParts.push({ geometry: mainPuff, shade: 0.96 });

    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * Math.PI * 2 + 0.4;
      const lobe = new THREE.OctahedronGeometry(0.62, 0);
      lobe.scale(1.1, 0.68, 0.92);
      lobe.translate(Math.cos(angle) * 0.54, 0.34, Math.sin(angle) * 0.54);
      bushParts.push({ geometry: lobe, shade: i % 2 === 0 ? 1.06 : 0.88 });
    }

    const bushGeo = mergePartGeometries(bushParts);
    this.geometries.push(bushGeo);

    const bushMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.01,
      flatShading: true,
    });
    this.materials.push(bushMat);

    const placements: Array<{
      x: number;
      y: number;
      z: number;
      s: number;
      rotY: number;
      color: string;
    }> = [];

    let attempts = 0;
    const maxAttempts = fol.bushCount * 6;
    while (placements.length < fol.bushCount && attempts < maxAttempts) {
      attempts++;
      const x = rng.range(-halfBound, halfBound);
      const z = rng.range(-halfBound, halfBound);
      if (terrain.getSignedShoreDistance(x, z) < 2.2) {
        continue;
      }
      const patch = (groveNoise.noise2D(x * 0.02, z * 0.02) + 1) * 0.5;
      if (rng.next() > 0.35 + patch * 0.65) {
        continue;
      }

      const y = terrain.sampleHeight(x, z) - 0.15;
      placements.push({
        x,
        y,
        z,
        s: rng.range(1.1, 2.45),
        rotY: rng.range(0, Math.PI * 2),
        color: fol.bushColors[rng.int(0, fol.bushColors.length - 1)],
      });
    }

    const bushMesh = new THREE.InstancedMesh(bushGeo, bushMat, placements.length);
    bushMesh.receiveShadow = true;

    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const euler = new THREE.Euler();
    const color = new THREE.Color();

    const flowerColors =
      biome.wildlife?.flowerColors && biome.wildlife.flowerColors.length > 0
        ? biome.wildlife.flowerColors
        : ['#ec4899', '#fb7185', '#facc15', '#ff6b6b'];
    const spawn = biome.spawnPosition;
    const targetFlowerCount = Math.min(220, placements.length);
    const flowerPlacements: Array<{
      x: number;
      y: number;
      z: number;
      s: number;
      rotY: number;
      color: string;
    }> = [];

    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      pos.set(p.x, p.y, p.z);
      euler.set(0, p.rotY, 0);
      quat.setFromEuler(euler);
      scale.set(p.s, p.s * 0.85, p.s);
      mat4.compose(pos, quat, scale);
      bushMesh.setMatrixAt(i, mat4);
      color.set(p.color);
      bushMesh.setColorAt(i, color);

      if (flowerPlacements.length < targetFlowerCount) {
        const distFromSpawn = Math.hypot(p.x - spawn.x, p.z - spawn.z);
        const shoreDist = terrain.getSignedShoreDistance(p.x, p.z);
        const nearValley = distFromSpawn <= 420;
        const nearShore = shoreDist <= 42;
        const pickChance = nearValley ? (nearShore ? 0.34 : 0.22) : 0.06;
        if (rng.chance(pickChance)) {
          flowerPlacements.push({
            x: p.x,
            y: p.y + p.s * 0.85,
            z: p.z,
            s: p.s * rng.range(0.32, 0.44),
            rotY: rng.range(0, Math.PI * 2),
            color: flowerColors[rng.int(0, flowerColors.length - 1)],
          });
        }
      }
    }

    this.finalizeInstancedMesh(bushMesh);
    this.group.add(bushMesh);

    if (flowerPlacements.length > 0) {
      // Single merged tropical blossom cluster: 4 angled petal-star cups around a bright center.
      const blossomParts: Array<{ geometry: THREE.BufferGeometry; shade: number }> = [];
      const centerBud = new THREE.OctahedronGeometry(0.18, 0);
      centerBud.scale(1.1, 0.65, 1.1);
      centerBud.translate(0, 0.06, 0);
      blossomParts.push({ geometry: centerBud, shade: 1.25 });

      const cupOffsets = [
        { x: 0.0, y: 0.08, z: 0.0, tiltX: 0.0, tiltZ: 0.0, scale: 1.0 },
        { x: 0.36, y: -0.04, z: 0.14, tiltX: 0.25, tiltZ: -0.35, scale: 0.85 },
        { x: -0.32, y: -0.05, z: 0.22, tiltX: 0.28, tiltZ: 0.32, scale: 0.82 },
        { x: -0.04, y: -0.03, z: -0.35, tiltX: -0.32, tiltZ: 0.1, scale: 0.88 },
      ];

      for (let c = 0; c < cupOffsets.length; c++) {
        const cup = cupOffsets[c];
        const cupGeo = new THREE.ConeGeometry(0.28 * cup.scale, 0.18 * cup.scale, 5);
        cupGeo.rotateX(Math.PI + cup.tiltX);
        cupGeo.rotateZ(cup.tiltZ);
        cupGeo.translate(cup.x, cup.y, cup.z);
        blossomParts.push({ geometry: cupGeo, shade: c === 0 ? 1.05 : 0.94 });
      }

      const blossomGeo = mergePartGeometries(blossomParts);
      this.geometries.push(blossomGeo);

      const blossomMat = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.62,
        metalness: 0.02,
        flatShading: true,
      });
      this.materials.push(blossomMat);

      const blossomMesh = new THREE.InstancedMesh(blossomGeo, blossomMat, flowerPlacements.length);
      blossomMesh.castShadow = false;
      blossomMesh.receiveShadow = true;

      for (let i = 0; i < flowerPlacements.length; i++) {
        const fp = flowerPlacements[i];
        pos.set(fp.x, fp.y, fp.z);
        euler.set(0, fp.rotY, 0);
        quat.setFromEuler(euler);
        scale.set(fp.s, fp.s, fp.s);
        mat4.compose(pos, quat, scale);
        blossomMesh.setMatrixAt(i, mat4);
        color.set(fp.color);
        blossomMesh.setColorAt(i, color);

        this.floweringBushAnchors.push({
          x: fp.x,
          y: fp.y,
          z: fp.z,
        });
      }

      this.finalizeInstancedMesh(blossomMesh);
      this.group.add(blossomMesh);
    }
  }

  private buildRocks(
    biome: Readonly<BiomeDefinition>,
    terrain: JungleTerrain,
    rng: SeededRandom,
  ): void {
    const fol = biome.foliage;
    const halfBound = biome.terrain.worldSize * 0.5 - 18;

    const boulderBase = new THREE.DodecahedronGeometry(1.0, 0);
    boulderBase.scale(1.22, 0.76, 0.96);
    boulderBase.translate(0, 0.38, 0);
    const rockGeo = mergePartGeometries([{ geometry: boulderBase, shade: 1.0 }]);
    this.geometries.push(rockGeo);

    const rockMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.04,
      flatShading: true,
    });
    this.materials.push(rockMat);

    const placements: Array<{
      x: number;
      y: number;
      z: number;
      sx: number;
      sy: number;
      sz: number;
      rotY: number;
      color: string;
    }> = [];

    let attempts = 0;
    const maxAttempts = fol.rockCount * 8;
    while (placements.length < fol.rockCount && attempts < maxAttempts) {
      attempts++;
      const z = rng.range(-halfBound, halfBound);
      const nearRiver = rng.chance(0.72);
      let x: number;
      if (nearRiver) {
        const riverX = terrain.getRiverCenterX(z);
        const halfW = terrain.getRiverHalfWidth(z);
        const side = rng.chance(0.5) ? 1 : -1;
        x = riverX + side * (halfW + rng.range(-1.2, 9.5));
      } else {
        x = rng.range(-halfBound, halfBound);
      }

      if (Math.abs(x) > halfBound) {
        continue;
      }

      const groundY = terrain.sampleHeight(x, z);
      const baseScale = rng.range(0.95, 2.9);
      const sx = baseScale * rng.range(0.85, 1.25);
      const sy = baseScale * rng.range(0.7, 1.1);
      const sz = baseScale * rng.range(0.85, 1.25);

      placements.push({
        x,
        y: groundY - 0.25,
        z,
        sx,
        sy,
        sz,
        rotY: rng.range(0, Math.PI * 2),
        color: fol.rockColors[rng.int(0, fol.rockColors.length - 1)],
      });

      // Register larger boulders in SpatialGrid with tight oblate bounds.
      if (baseScale >= 2.0) {
        const rockCollider: TreeCollider = {
          x,
          z,
          baseY: groundY,
          trunkHeight: 0,
          trunkRadius: 0,
          crownY: groundY + sy * 0.18,
          crownRadius: Math.max(sx, sz) * 0.65,
          crownRadiusY: sy * 0.45,
        };
        this.allColliders.push(rockCollider);
        this.spatialGrid.insert(rockCollider);
      }
    }

    const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, placements.length);
    rockMesh.castShadow = true;
    rockMesh.receiveShadow = true;

    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const euler = new THREE.Euler();
    const color = new THREE.Color();

    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      pos.set(p.x, p.y, p.z);
      euler.set(0, p.rotY, 0);
      quat.setFromEuler(euler);
      scale.set(p.sx, p.sy, p.sz);
      mat4.compose(pos, quat, scale);
      rockMesh.setMatrixAt(i, mat4);
      color.set(p.color);
      rockMesh.setColorAt(i, color);
    }

    this.finalizeInstancedMesh(rockMesh);
    this.group.add(rockMesh);
  }

  private finalizeInstancedMesh(mesh: THREE.InstancedMesh): void {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
    mesh.computeBoundingSphere();
  }
}
