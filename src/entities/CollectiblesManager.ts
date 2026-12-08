import * as THREE from 'three';
import type { TreeCollider } from '../flightPhysics/CollisionResolver.ts';
import type { Vec3 } from '../flightPhysics/FlightState.ts';
import type { BiomeDefinition } from '../world/BiomeDefinition.ts';
import type { InstancedFoliage } from '../world/InstancedFoliage.ts';
import type { JungleTerrain } from '../world/JungleTerrain.ts';
import { SeededRandom } from '../world/SeededNoise.ts';

export type CollectibleKind = 'ring' | 'fruit' | 'banana';

export interface CollectibleScoreState {
  ringsCollected: number;
  totalRings: number;
  fruitsCollected: number;
  totalFruits: number;
  bananasCollected: number;
  totalBananas: number;
}

export interface PickupEvent {
  kind: CollectibleKind;
  score: CollectibleScoreState;
  position: Vec3;
}

interface CollectibleInstance {
  kind: CollectibleKind;
  meshIndex: number;
  baseX: number;
  baseY: number;
  baseZ: number;
  yaw: number;
  phase: number;
  color: THREE.Color;
  state: 'active' | 'collecting' | 'collected' | 'respawning';
  animTimer: number;
  respawnTimer: number;
}

interface BurstParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  lifetime: number;
  color: THREE.Color;
}

const COLLECT_ANIM_DURATION = 0.28;
const RESPAWN_ANIM_DURATION = 0.45;
const RING_PICKUP_RADIUS = 3.85;
const FRUIT_PICKUP_RADIUS = 2.65;
const BURST_POOL_SIZE = 48;

/**
 * Squared distance from point P to segment AB in 3D (allocation-free) so fast
 * dives never tunnel through rings or fruits between simulation steps.
 */
function distToSegmentSq(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const lenSq = abx * abx + aby * aby + abz * abz;
  if (lenSq < 1e-8) {
    const dx = px - bx;
    const dy = py - by;
    const dz = pz - bz;
    return dx * dx + dy * dy + dz * dz;
  }
  const t = Math.max(
    0,
    Math.min(1, ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq),
  );
  const cx = ax + abx * t - px;
  const cy = ay + aby * t - py;
  const cz = az + abz * t - pz;
  return cx * cx + cy * cy + cz * cz;
}

/**
 * Manages golden fly-through rings along scenic river/valley flight routes and
 * colorful tropical fruits near tree canopies and riverbanks.
 * Rendered exclusively via THREE.InstancedMesh (4 draw calls total including FX).
 */
export class CollectiblesManager {
  public readonly group = new THREE.Group();

  private readonly items: CollectibleInstance[] = [];
  private readonly ringMesh: THREE.InstancedMesh;
  private readonly fruitBodyMesh: THREE.InstancedMesh;
  private readonly fruitLeafMesh: THREE.InstancedMesh;
  private readonly bananaMesh: THREE.InstancedMesh;
  private readonly burstMesh: THREE.InstancedMesh;
  private readonly burstPool: BurstParticle[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private readonly score: CollectibleScoreState = {
    ringsCollected: 0,
    totalRings: 0,
    fruitsCollected: 0,
    totalFruits: 0,
    bananasCollected: 0,
    totalBananas: 0,
  };

  private elapsed = 0;
  private burstCursor = 0;

  // Pre-allocated scratch objects for zero-allocation per-frame matrix updates.
  private readonly mat4 = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private readonly euler = new THREE.Euler();
  private readonly zeroScale = new THREE.Vector3(0, 0, 0);

  constructor(
    biome: Readonly<BiomeDefinition>,
    terrain: JungleTerrain,
    foliage: InstancedFoliage,
  ) {
    const rng = new SeededRandom(biome.seed + 909);

    const ringSpecs = this.generateRingPlacements(biome, terrain, foliage);
    const fruitSpecs = this.generateFruitPlacements(biome, terrain, foliage, rng);
    const bananaSpecs = this.generateBananaPlacements(biome, terrain, foliage, rng);

    this.score.totalRings = ringSpecs.length;
    this.score.totalFruits = fruitSpecs.length;
    this.score.totalBananas = bananaSpecs.length;

    // 1. Radiant golden torus rings (1 InstancedMesh).
    const ringGeo = new THREE.TorusGeometry(2.7, 0.25, 12, 28);
    this.geometries.push(ringGeo);
    const ringMat = new THREE.MeshStandardMaterial({
      color: '#ffd447',
      emissive: '#d98600',
      emissiveIntensity: 0.34,
      roughness: 0.22,
      metalness: 0.68,
    });
    this.materials.push(ringMat);

    this.ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, ringSpecs.length);
    this.ringMesh.frustumCulled = false;
    this.group.add(this.ringMesh);

    const goldColor = new THREE.Color('#ffd447');
    for (let i = 0; i < ringSpecs.length; i++) {
      const r = ringSpecs[i];
      this.items.push({
        kind: 'ring',
        meshIndex: i,
        baseX: r.x,
        baseY: r.y,
        baseZ: r.z,
        yaw: r.yaw,
        phase: i * 0.55,
        color: goldColor.clone(),
        state: 'active',
        animTimer: 0,
        respawnTimer: 0,
      });
    }

    // 2. Plump tropical fruit bodies + leafy green crowns (2 InstancedMeshes).
    const fruitBodyGeo = new THREE.IcosahedronGeometry(0.78, 0);
    fruitBodyGeo.scale(0.86, 1.12, 0.86);
    this.geometries.push(fruitBodyGeo);

    const fruitBodyMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: '#3a1204',
      emissiveIntensity: 0.22,
      roughness: 0.28,
      metalness: 0.06,
      flatShading: true,
    });
    this.materials.push(fruitBodyMat);

    const fruitLeafGeo = this.buildFruitLeafCrownGeometry();
    this.geometries.push(fruitLeafGeo);
    const fruitLeafMat = new THREE.MeshStandardMaterial({
      color: '#3ed64b',
      emissive: '#144a18',
      emissiveIntensity: 0.2,
      roughness: 0.48,
      metalness: 0.02,
      flatShading: true,
    });
    this.materials.push(fruitLeafMat);

    this.fruitBodyMesh = new THREE.InstancedMesh(
      fruitBodyGeo,
      fruitBodyMat,
      fruitSpecs.length,
    );
    this.fruitBodyMesh.frustumCulled = false;

    this.fruitLeafMesh = new THREE.InstancedMesh(
      fruitLeafGeo,
      fruitLeafMat,
      fruitSpecs.length,
    );
    this.fruitLeafMesh.frustumCulled = false;
    this.group.add(this.fruitBodyMesh, this.fruitLeafMesh);

    for (let i = 0; i < fruitSpecs.length; i++) {
      const f = fruitSpecs[i];
      const col = new THREE.Color(f.color);
      this.fruitBodyMesh.setColorAt(i, col);
      this.items.push({
        kind: 'fruit',
        meshIndex: i,
        baseX: f.x,
        baseY: f.y,
        baseZ: f.z,
        yaw: f.yaw,
        phase: i * 0.85,
        color: col,
        state: 'active',
        animTimer: 0,
        respawnTimer: 0,
      });
    }
    if (this.fruitBodyMesh.instanceColor) {
      this.fruitBodyMesh.instanceColor.needsUpdate = true;
    }

    // 3. Curved yellow tropical banana bunches (1 InstancedMesh, vertex-colored).
    const bananaGeo = this.buildBananaGeometry();
    this.geometries.push(bananaGeo);
    const bananaMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      emissive: '#3b3000',
      emissiveIntensity: 0.2,
      roughness: 0.34,
      metalness: 0.04,
      flatShading: true,
    });
    this.materials.push(bananaMat);

    this.bananaMesh = new THREE.InstancedMesh(
      bananaGeo,
      bananaMat,
      Math.max(1, bananaSpecs.length),
    );
    this.bananaMesh.frustumCulled = false;
    this.group.add(this.bananaMesh);

    const bananaSparkleColor = new THREE.Color('#ffe135');
    for (let i = 0; i < bananaSpecs.length; i++) {
      const b = bananaSpecs[i];
      this.items.push({
        kind: 'banana',
        meshIndex: i,
        baseX: b.x,
        baseY: b.y,
        baseZ: b.z,
        yaw: b.yaw,
        phase: i * 0.95,
        color: bananaSparkleColor.clone(),
        state: 'active',
        animTimer: 0,
        respawnTimer: 0,
      });
    }
    if (bananaSpecs.length === 0) {
      this.mat4.compose(this.pos.set(0, -200, 0), this.quat.identity(), this.zeroScale);
      this.bananaMesh.setMatrixAt(0, this.mat4);
      this.bananaMesh.instanceMatrix.needsUpdate = true;
    }

    // 4. Sparkling pickup burst particle pool (1 InstancedMesh).
    const burstGeo = new THREE.OctahedronGeometry(0.28, 0);
    this.geometries.push(burstGeo);
    const burstMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
    });
    this.materials.push(burstMat);

    this.burstMesh = new THREE.InstancedMesh(burstGeo, burstMat, BURST_POOL_SIZE);
    this.burstMesh.frustumCulled = false;
    this.group.add(this.burstMesh);

    for (let i = 0; i < BURST_POOL_SIZE; i++) {
      const col = new THREE.Color('#ffd447');
      this.burstPool.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        lifetime: 0.45,
        color: col,
      });
      this.mat4.compose(this.pos.set(0, -100, 0), this.quat.identity(), this.zeroScale);
      this.burstMesh.setMatrixAt(i, this.mat4);
      this.burstMesh.setColorAt(i, col);
    }
    this.burstMesh.instanceMatrix.needsUpdate = true;
    if (this.burstMesh.instanceColor) {
      this.burstMesh.instanceColor.needsUpdate = true;
    }

    // Initialize collectible matrices immediately for the first frame.
    this.updateVisuals(0);
  }

  public getScore(): Readonly<CollectibleScoreState> {
    return this.score;
  }

  public getItemCount(): number {
    return this.items.length;
  }

  /**
   * Reads the live pickup sphere for collectible `index` into `out` (allocation-free)
   * for hitbox debug visualization. Returns false if already collected.
   */
  public readDebugHitbox(
    index: number,
    out: { x: number; y: number; z: number; radius: number; kind: CollectibleKind },
  ): boolean {
    const item = this.items[index];
    if (!item || item.state !== 'active') {
      return false;
    }
    out.x = item.baseX;
    out.y = item.baseY + Math.sin(this.elapsed * 2.3 + item.phase) * 0.45;
    out.z = item.baseZ;
    out.radius = item.kind === 'ring' ? RING_PICKUP_RADIUS : FRUIT_PICKUP_RADIUS;
    out.kind = item.kind;
    return true;
  }

  /**
   * Checks swept segment pickups from `prevBirdPos` to `birdPos` and triggers
   * pickup animations + callback events without per-tick allocations.
   */
  public checkPickups(
    prevBirdPos: Readonly<Vec3>,
    birdPos: Readonly<Vec3>,
    onPickup?: (event: PickupEvent) => void,
  ): void {
    const ringRadSq = RING_PICKUP_RADIUS * RING_PICKUP_RADIUS;
    const fruitRadSq = FRUIT_PICKUP_RADIUS * FRUIT_PICKUP_RADIUS;

    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      if (item.state !== 'active') {
        continue;
      }

      const bobY = item.baseY + Math.sin(this.elapsed * 2.3 + item.phase) * 0.45;
      const dSq = distToSegmentSq(
        item.baseX,
        bobY,
        item.baseZ,
        prevBirdPos.x,
        prevBirdPos.y,
        prevBirdPos.z,
        birdPos.x,
        birdPos.y,
        birdPos.z,
      );

      const thresholdSq = item.kind === 'ring' ? ringRadSq : fruitRadSq;
      if (dSq <= thresholdSq) {
        item.state = 'collecting';
        item.animTimer = 0;

        if (item.kind === 'ring') {
          this.score.ringsCollected += 1;
        } else if (item.kind === 'banana') {
          this.score.bananasCollected += 1;
        } else {
          this.score.fruitsCollected += 1;
        }

        this.spawnBurst(item.baseX, bobY, item.baseZ, item.color);

        if (onPickup) {
          onPickup({
            kind: item.kind,
            score: { ...this.score },
            position: { x: item.baseX, y: bobY, z: item.baseZ },
          });
        }
      }
    }
  }

  /**
   * Updates bobbing, shimmer rotation, pickup pop-shrink animations, and sparkle FX.
   */
  public updateVisuals(dt: number): void {
    this.elapsed += dt;
    const t = this.elapsed;

    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];

      if (item.state === 'collected') {
        item.respawnTimer -= dt;
        if (item.respawnTimer <= 0) {
          item.state = 'respawning';
          item.animTimer = 0;
          item.respawnTimer = 0;
        } else {
          continue;
        }
      }

      const bobOffset = Math.sin(t * 2.3 + item.phase) * 0.45;
      let s = 1;
      let extraSpin = 0;
      let liftOffset = 0;

      if (item.state === 'collecting') {
        item.animTimer += dt;
        const progress = Math.min(1, item.animTimer / COLLECT_ANIM_DURATION);
        if (progress >= 1) {
          item.state = 'collected';
          item.respawnTimer =
            item.kind === 'ring' ? 40 + Math.random() * 10 : 25 + Math.random() * 10;
          this.pos.set(item.baseX, -200, item.baseZ);
          this.quat.identity();
          this.mat4.compose(this.pos, this.quat, this.zeroScale);
          if (item.kind === 'ring') {
            this.ringMesh.setMatrixAt(item.meshIndex, this.mat4);
          } else if (item.kind === 'banana') {
            this.bananaMesh.setMatrixAt(item.meshIndex, this.mat4);
          } else {
            this.fruitBodyMesh.setMatrixAt(item.meshIndex, this.mat4);
            this.fruitLeafMesh.setMatrixAt(item.meshIndex, this.mat4);
          }
          continue;
        }

        // Quick joyful pop-out followed by smooth shrink-away.
        s =
          progress < 0.3
            ? 1 + (progress / 0.3) * 0.42
            : 1.42 * (1 - (progress - 0.3) / 0.7);
        extraSpin = progress * 5.2;
        liftOffset = progress * 1.4;
      } else if (item.state === 'respawning') {
        item.animTimer += dt;
        const progress = Math.min(1, item.animTimer / RESPAWN_ANIM_DURATION);
        if (progress >= 1) {
          item.state = 'active';
          item.animTimer = 0;
          s = 1;
        } else {
          // Smooth ease-out-back pop-in (0 -> ~1.12 -> 1.0).
          const c1 = 2.0;
          const c3 = c1 + 1;
          const u = progress - 1;
          s = Math.max(0.001, 1 + c3 * u * u * u + c1 * u * u);
        }
      }

      const y = item.baseY + bobOffset + liftOffset;
      this.pos.set(item.baseX, y, item.baseZ);

      if (item.kind === 'ring') {
        const gentleSway = Math.sin(t * 1.6 + item.phase) * 0.14;
        this.euler.set(0, item.yaw + gentleSway + extraSpin, t * 0.8 + item.phase, 'YXZ');
        this.quat.setFromEuler(this.euler);
        this.scale.setScalar(s);
        this.mat4.compose(this.pos, this.quat, this.scale);
        this.ringMesh.setMatrixAt(item.meshIndex, this.mat4);
      } else if (item.kind === 'banana') {
        const spinYaw = item.yaw + t * 1.6 + extraSpin;
        const tilt = Math.sin(t * 2.2 + item.phase) * 0.14;
        this.euler.set(tilt, spinYaw, 0.12, 'YXZ');
        this.quat.setFromEuler(this.euler);
        this.scale.setScalar(s);
        this.mat4.compose(this.pos, this.quat, this.scale);
        this.bananaMesh.setMatrixAt(item.meshIndex, this.mat4);
      } else {
        const spinYaw = item.yaw + t * 1.45 + extraSpin;
        const tilt = Math.sin(t * 2.0 + item.phase) * 0.12;
        this.euler.set(tilt, spinYaw, 0, 'YXZ');
        this.quat.setFromEuler(this.euler);
        this.scale.setScalar(s);
        this.mat4.compose(this.pos, this.quat, this.scale);
        this.fruitBodyMesh.setMatrixAt(item.meshIndex, this.mat4);
        this.fruitLeafMesh.setMatrixAt(item.meshIndex, this.mat4);
      }
    }

    this.ringMesh.instanceMatrix.needsUpdate = true;
    this.fruitBodyMesh.instanceMatrix.needsUpdate = true;
    this.fruitLeafMesh.instanceMatrix.needsUpdate = true;
    this.bananaMesh.instanceMatrix.needsUpdate = true;

    this.updateBurstParticles(dt);
  }

  public dispose(): void {
    for (const geo of this.geometries) {
      geo.dispose();
    }
    for (const mat of this.materials) {
      mat.dispose();
    }
  }

  private generateRingPlacements(
    biome: Readonly<BiomeDefinition>,
    terrain: JungleTerrain,
    foliage: InstancedFoliage,
  ): Array<{ x: number; y: number; z: number; yaw: number }> {
    const rings: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    const scratchObs: TreeCollider[] = [];
    const waterLevel = biome.terrain.waterLevel;

    // Route 1: Scenic Winding River Run starting directly ahead of spawn (facing -Z).
    const riverCount = biome.collectibles.riverRingCount;
    const zStart = biome.spawnPosition.z - 36;
    const zEnd = -720;
    const riverPoints: Array<{ x: number; y: number; z: number }> = [];

    for (let i = 0; i < riverCount; i++) {
      const frac = i / Math.max(1, riverCount - 1);
      const z = zStart + (zEnd - zStart) * frac;
      const riverX = terrain.getRiverCenterX(z);
      // Smoothly blend the very first ring toward spawn X so it lines up right in front.
      const spawnBlend = i === 0 ? 0.55 : i === 1 ? 0.2 : 0;
      const x = riverX * (1 - spawnBlend) + biome.spawnPosition.x * spawnBlend;
      const waveArc = Math.sin(i * 0.65) * 3.8 + 8.5;
      const y = Math.max(terrain.sampleHeight(x, z) + 5.5, waterLevel + waveArc);
      riverPoints.push({ x, y, z });
    }

    for (let i = 0; i < riverPoints.length; i++) {
      const curr = riverPoints[i];
      const prev = riverPoints[Math.max(0, i - 1)];
      const next = riverPoints[Math.min(riverPoints.length - 1, i + 1)];
      const yaw = Math.atan2(-(next.x - prev.x), -(next.z - prev.z));
      rings.push({ x: curr.x, y: curr.y, z: curr.z, yaw });
    }

    // Route 2: Sunlit Jungle Valley & Canopy Loop (east & west hillsides).
    const valleyCount = biome.collectibles.valleyRingCount;
    const loopPoints: Array<{ x: number; y: number; z: number }> = [];

    for (let i = 0; i < valleyCount; i++) {
      const angle = (i / valleyCount) * Math.PI * 2 + 0.25;
      const x = Math.cos(angle) * 380;
      const z = Math.sin(angle) * 480;
      let y = Math.max(terrain.sampleHeight(x, z), waterLevel) + 12.5;

      // Lift ring safely above any nearby tree canopy so flight lines stay clear.
      const obsCount = foliage.queryObstacles(x, z, 9.5, scratchObs);
      for (let k = 0; k < obsCount; k++) {
        const obs = scratchObs[k];
        const cx = obs.crownX ?? obs.x;
        const cz = obs.crownZ ?? obs.z;
        const crownHalfY = obs.crownRadiusY ?? obs.crownRadius;
        const d = Math.hypot(x - cx, z - cz);
        if (d < obs.crownRadius + 5.0) {
          y = Math.max(y, obs.crownY + crownHalfY + 5.8);
        }
      }
      loopPoints.push({ x, y, z });
    }

    for (let i = 0; i < loopPoints.length; i++) {
      const curr = loopPoints[i];
      const prev = loopPoints[(i - 1 + loopPoints.length) % loopPoints.length];
      const next = loopPoints[(i + 1) % loopPoints.length];
      const yaw = Math.atan2(-(next.x - prev.x), -(next.z - prev.z));
      rings.push({ x: curr.x, y: curr.y, z: curr.z, yaw });
    }

    return rings;
  }

  private generateFruitPlacements(
    biome: Readonly<BiomeDefinition>,
    terrain: JungleTerrain,
    foliage: InstancedFoliage,
    rng: SeededRandom,
  ): Array<{ x: number; y: number; z: number; yaw: number; color: string }> {
    const fruits: Array<{
      x: number;
      y: number;
      z: number;
      yaw: number;
      color: string;
    }> = [];
    const targetCount = biome.collectibles.fruitCount;
    const palette = biome.collectibles.fruitColors;
    const trees = foliage.treeColliders;
    const canopyTarget = Math.min(Math.floor(targetCount * 0.62), trees.length);

    const maxFruitRadius = biome.terrain.playableHalfExtent - 110;

    // 1. Canopy-top tropical fruits hovering invitingly above sunlit tree crowns.
    let treeAttempts = 0;
    while (fruits.length < canopyTarget && treeAttempts < canopyTarget * 10) {
      treeAttempts++;
      const tree = trees[rng.int(0, trees.length - 1)];
      const x = tree.crownX ?? tree.x;
      const z = tree.crownZ ?? tree.z;
      if (Math.hypot(x, z) > maxFruitRadius) {
        continue;
      }

      const crownHalfY = tree.crownRadiusY ?? tree.crownRadius;
      const y = tree.crownY + crownHalfY + 3.2;

      if (this.isTooCloseToExistingFruit(fruits, x, z, 28)) {
        continue;
      }

      fruits.push({
        x,
        y,
        z,
        yaw: rng.range(0, Math.PI * 2),
        color: palette[fruits.length % palette.length],
      });
    }

    // 2. Sunny sandy riverbank fruits for fun low-altitude skimming runs.
    const scratchObs: TreeCollider[] = [];
    let bankAttempts = 0;
    while (fruits.length < targetCount && bankAttempts < targetCount * 15) {
      bankAttempts++;
      const z = rng.range(-680, 620);
      const riverX = terrain.getRiverCenterX(z);
      const halfW = terrain.getRiverHalfWidth(z);
      const side = rng.chance(0.5) ? 1 : -1;
      const x = riverX + side * (halfW + rng.range(3.5, 11.5));

      if (Math.abs(x) > maxFruitRadius) {
        continue;
      }
      if (this.isTooCloseToExistingFruit(fruits, x, z, 24)) {
        continue;
      }

      let y = terrain.sampleHeight(x, z) + 4.2;
      const obsCount = foliage.queryObstacles(x, z, 6.0, scratchObs);
      for (let k = 0; k < obsCount; k++) {
        const obs = scratchObs[k];
        const cx = obs.crownX ?? obs.x;
        const cz = obs.crownZ ?? obs.z;
        const crownHalfY = obs.crownRadiusY ?? obs.crownRadius;
        if (Math.hypot(x - cx, z - cz) < obs.crownRadius + 3.0) {
          y = Math.max(y, obs.crownY + crownHalfY + 3.0);
        }
      }

      fruits.push({
        x,
        y,
        z,
        yaw: rng.range(0, Math.PI * 2),
        color: palette[fruits.length % palette.length],
      });
    }

    return fruits;
  }

  private generateBananaPlacements(
    biome: Readonly<BiomeDefinition>,
    terrain: JungleTerrain,
    foliage: InstancedFoliage,
    rng: SeededRandom,
  ): Array<{ x: number; y: number; z: number; yaw: number }> {
    const bananas: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    const targetCount = biome.collectibles.bananaCount;
    if (targetCount <= 0) {
      return bananas;
    }

    const maxRadius = biome.terrain.playableHalfExtent - 70;
    const giantTarget = Math.round(targetCount * 0.6);

    // 1. ~60% near giant emergent tree upper limbs.
    const giantAnchors = foliage.giantTreeAnchors;
    if (giantAnchors.length > 0) {
      let attempts = 0;
      while (bananas.length < giantTarget && attempts < giantTarget * 14) {
        attempts++;
        const anchor = giantAnchors[rng.int(0, giantAnchors.length - 1)];
        const angle = rng.range(0, Math.PI * 2);
        const offsetDist = rng.range(2.2, 4.2);
        const x = anchor.x + Math.cos(angle) * offsetDist;
        const z = anchor.z + Math.sin(angle) * offsetDist;
        const y = Math.max(terrain.sampleHeight(x, z) + 4.0, anchor.y - rng.range(0.6, 2.0));

        if (Math.hypot(x, z) > maxRadius) {
          continue;
        }
        if (this.isTooCloseToExistingFruit(bananas, x, z, 28)) {
          continue;
        }

        bananas.push({ x, y, z, yaw: rng.range(0, Math.PI * 2) });
      }
    }

    // 2. ~40% near palm crowns along the sunlit riverbanks.
    const palmAnchors = foliage.palmCrownAnchors;
    if (palmAnchors.length > 0) {
      let attempts = 0;
      while (bananas.length < targetCount && attempts < targetCount * 18) {
        attempts++;
        const anchor = palmAnchors[rng.int(0, palmAnchors.length - 1)];
        const angle = rng.range(0, Math.PI * 2);
        const offsetDist = rng.range(2.0, 3.6);
        const x = anchor.x + Math.cos(angle) * offsetDist;
        const z = anchor.z + Math.sin(angle) * offsetDist;
        const y = Math.max(terrain.sampleHeight(x, z) + 3.5, anchor.y + rng.range(-0.4, 1.4));

        if (Math.hypot(x, z) > maxRadius) {
          continue;
        }
        if (this.isTooCloseToExistingFruit(bananas, x, z, 24)) {
          continue;
        }

        bananas.push({ x, y, z, yaw: rng.range(0, Math.PI * 2) });
      }
    }

    return bananas;
  }

  /**
   * Builds a procedural 3-banana curved bunch using TubeGeometry along
   * QuadraticBezierCurve3 arcs with vertex-colored sunny yellow body (#ffe135)
   * and dark brown stem/tips (#4a3219).
   */
  private buildBananaGeometry(): THREE.BufferGeometry {
    const yellow = new THREE.Color('#ffe135');
    const brown = new THREE.Color('#4a3219');

    const parts: THREE.BufferGeometry[] = [];
    const offsets = [
      { x: -0.22, yaw: -0.28, tilt: 0.08 },
      { x: 0.0, yaw: 0.0, tilt: 0.0 },
      { x: 0.22, yaw: 0.28, tilt: -0.08 },
    ];

    for (const off of offsets) {
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 0.72, 0.14),
        new THREE.Vector3(0, 0.02, -0.34),
        new THREE.Vector3(0, -0.68, 0.16),
      );
      const tube = new THREE.TubeGeometry(curve, 12, 0.16, 6, false);
      const nonIdx = tube.toNonIndexed();
      tube.dispose();

      const posAttr = nonIdx.getAttribute('position') as THREE.BufferAttribute;
      const colors = new Float32Array(posAttr.count * 3);
      for (let i = 0; i < posAttr.count; i++) {
        const y = posAttr.getY(i);
        // Color top stem and bottom tip dark brown, curved body bright sunny yellow.
        const isTip = y > 0.56 || y < -0.54;
        const c = isTip ? brown : yellow;
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
      nonIdx.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      nonIdx.rotateZ(off.tilt);
      nonIdx.rotateY(off.yaw);
      nonIdx.translate(off.x, 0, 0);
      nonIdx.computeVertexNormals();
      parts.push(nonIdx);
    }

    // Small brown stem crown joining the 3 bananas at the top.
    const stem = new THREE.CylinderGeometry(0.07, 0.11, 0.26, 6);
    stem.translate(0, 0.84, 0.14);
    const stemNonIdx = stem.toNonIndexed();
    stem.dispose();
    const stemPos = stemNonIdx.getAttribute('position') as THREE.BufferAttribute;
    const stemColors = new Float32Array(stemPos.count * 3);
    for (let i = 0; i < stemPos.count; i++) {
      stemColors[i * 3] = brown.r;
      stemColors[i * 3 + 1] = brown.g;
      stemColors[i * 3 + 2] = brown.b;
    }
    stemNonIdx.setAttribute('color', new THREE.BufferAttribute(stemColors, 3));
    stemNonIdx.computeVertexNormals();
    parts.push(stemNonIdx);

    let totalVerts = 0;
    for (const p of parts) {
      totalVerts += p.getAttribute('position').count;
    }

    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const colors = new Float32Array(totalVerts * 3);
    let offset = 0;

    for (const p of parts) {
      const pos = p.getAttribute('position') as THREE.BufferAttribute;
      const norm = p.getAttribute('normal') as THREE.BufferAttribute;
      const col = p.getAttribute('color') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const dst = (offset + i) * 3;
        positions[dst] = pos.getX(i);
        positions[dst + 1] = pos.getY(i);
        positions[dst + 2] = pos.getZ(i);
        normals[dst] = norm.getX(i);
        normals[dst + 1] = norm.getY(i);
        normals[dst + 2] = norm.getZ(i);
        colors[dst] = col.getX(i);
        colors[dst + 1] = col.getY(i);
        colors[dst + 2] = col.getZ(i);
      }
      offset += pos.count;
      p.dispose();
    }

    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    merged.computeBoundingSphere();
    return merged;
  }

  private isTooCloseToExistingFruit(
    fruits: ReadonlyArray<{ x: number; z: number }>,
    x: number,
    z: number,
    minDist: number,
  ): boolean {
    const minSq = minDist * minDist;
    for (let i = 0; i < fruits.length; i++) {
      const dx = fruits[i].x - x;
      const dz = fruits[i].z - z;
      if (dx * dx + dz * dz < minSq) {
        return true;
      }
    }
    return false;
  }

  private buildFruitLeafCrownGeometry(): THREE.BufferGeometry {
    const leafCount = 3;
    const converted: THREE.BufferGeometry[] = [];
    let totalVerts = 0;

    for (let i = 0; i < leafCount; i++) {
      const blade = new THREE.ConeGeometry(0.24, 0.62, 4);
      blade.scale(1.0, 1.0, 0.32);
      blade.rotateZ(0.68);
      blade.translate(-0.22, 0.92, 0);
      blade.rotateY((i / leafCount) * Math.PI * 2);
      const nonIdx = blade.toNonIndexed();
      nonIdx.computeVertexNormals();
      totalVerts += nonIdx.getAttribute('position').count;
      converted.push(nonIdx);
      blade.dispose();
    }

    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    let offset = 0;

    for (const geo of converted) {
      const pos = geo.getAttribute('position') as THREE.BufferAttribute;
      const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const dst = (offset + i) * 3;
        positions[dst] = pos.getX(i);
        positions[dst + 1] = pos.getY(i);
        positions[dst + 2] = pos.getZ(i);
        normals[dst] = norm.getX(i);
        normals[dst + 1] = norm.getY(i);
        normals[dst + 2] = norm.getZ(i);
      }
      offset += pos.count;
      geo.dispose();
    }

    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    return merged;
  }

  private spawnBurst(x: number, y: number, z: number, color: THREE.Color): void {
    const count = 10;
    for (let i = 0; i < count; i++) {
      const idx = this.burstCursor;
      this.burstCursor = (this.burstCursor + 1) % BURST_POOL_SIZE;

      const p = this.burstPool[idx];
      const angle = (i / count) * Math.PI * 2 + (idx % 3) * 0.2;
      const speed = 4.5 + (i % 3) * 1.8;

      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = Math.cos(angle) * speed;
      p.vy = 2.4 + (i % 4) * 1.2;
      p.vz = Math.sin(angle) * speed;
      p.age = 0;
      p.lifetime = 0.46;
      p.color.copy(color);
      this.burstMesh.setColorAt(idx, p.color);
    }
    if (this.burstMesh.instanceColor) {
      this.burstMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateBurstParticles(dt: number): void {
    let anyUpdated = false;

    for (let i = 0; i < BURST_POOL_SIZE; i++) {
      const p = this.burstPool[i];
      if (!p.active) {
        continue;
      }

      anyUpdated = true;
      p.age += dt;
      if (p.age >= p.lifetime) {
        p.active = false;
        this.pos.set(0, -100, 0);
        this.quat.identity();
        this.mat4.compose(this.pos, this.quat, this.zeroScale);
        this.burstMesh.setMatrixAt(i, this.mat4);
        continue;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy -= 9.5 * dt;

      const lifeLeft = 1 - p.age / p.lifetime;
      this.pos.set(p.x, p.y, p.z);
      this.euler.set(p.age * 6, p.age * 8, 0);
      this.quat.setFromEuler(this.euler);
      this.scale.setScalar(lifeLeft * 1.35);
      this.mat4.compose(this.pos, this.quat, this.scale);
      this.burstMesh.setMatrixAt(i, this.mat4);
    }

    if (anyUpdated) {
      this.burstMesh.instanceMatrix.needsUpdate = true;
    }
  }
}
