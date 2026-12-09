import * as THREE from 'three';
import type { Vec3 } from '../../flightPhysics/FlightState.ts';
import type { BiomeDefinition } from '../../world/BiomeDefinition.ts';
import type { InstancedFoliage } from '../../world/InstancedFoliage.ts';
import type { JungleTerrain } from '../../world/JungleTerrain.ts';
import {
  createCapybaraGeometry,
  createFlockBirdGeometries,
  createFrogGeometry,
  createHummingbirdGeometries,
  createRiverTurtleGeometry,
} from './WildlifeGeometry.ts';
import {
  createWildlifeSimulation,
  DEFAULT_WILDLIFE_CONFIG,
  stepWildlifeSimulation,
  type WildlifeSimulationState,
  type WildlifeWorldQuery,
} from './WildlifeSimulation.ts';

export interface WildlifeAudioProximity {
  nearestHummingbirdDist: number;
  nearestFlockDist: number;
  nearestFrogDist: number;
}

/**
 * Renders all ambient wildlife (flock birds, hummingbirds, turtles, capybaras, frogs)
 * using 9 THREE.InstancedMesh draw calls and a strictly allocation-free update loop.
 */
export class AmbientWildlifeManager {
  public readonly group = new THREE.Group();

  private readonly sim: WildlifeSimulationState;
  private readonly worldQuery: WildlifeWorldQuery;
  private readonly audioProximity: WildlifeAudioProximity = {
    nearestHummingbirdDist: Infinity,
    nearestFlockDist: Infinity,
    nearestFrogDist: Infinity,
  };

  private readonly flockBodyMesh: THREE.InstancedMesh;
  private readonly flockLeftWingMesh: THREE.InstancedMesh;
  private readonly flockRightWingMesh: THREE.InstancedMesh;

  private readonly hummingbirdBodyMesh: THREE.InstancedMesh;
  private readonly hummingbirdLeftWingMesh: THREE.InstancedMesh;
  private readonly hummingbirdRightWingMesh: THREE.InstancedMesh;

  private readonly turtleMesh: THREE.InstancedMesh;
  private readonly capybaraMesh: THREE.InstancedMesh;
  private readonly frogMesh: THREE.InstancedMesh;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  // Pre-allocated scratch math objects for zero-allocation 60 Hz updates.
  private readonly mat4 = new THREE.Matrix4();
  private readonly wingMat = new THREE.Matrix4();
  private readonly localMat = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly tiltQuat = new THREE.Quaternion();
  private readonly wingQuat = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly normalVec = new THREE.Vector3(0, 1, 0);
  private readonly wingOffset = new THREE.Vector3();
  private readonly unitScale = new THREE.Vector3(1, 1, 1);

  constructor(
    biome: Readonly<BiomeDefinition>,
    terrain: JungleTerrain,
    foliage: InstancedFoliage,
  ) {
    const config = biome.wildlife ?? DEFAULT_WILDLIFE_CONFIG;

    this.worldQuery = {
      sampleTerrainHeight: (x, z) => terrain.sampleHeight(x, z),
      sampleTerrainNormal: (x, z, out) => terrain.sampleNormal(x, z, out),
      getRiverCenterX: (z) => terrain.getRiverCenterX(z),
      getRiverHalfWidth: (z) => terrain.getRiverHalfWidth(z),
      getSignedShoreDistance: (x, z) => terrain.getSignedShoreDistance(x, z),
      getWaterLevel: () => terrain.getWaterLevel(),
      playableHalfExtent: biome.terrain.playableHalfExtent,
      spawnPosition: biome.spawnPosition,
      giantTreeCanopyAnchors: foliage.giantTreeCanopyAnchors,
      floweringBushAnchors: foliage.floweringBushAnchors,
      queryObstacles: (x, z, radius, out) => foliage.queryObstacles(x, z, radius, out),
    };

    this.sim = createWildlifeSimulation(config, this.worldQuery, biome.seed);

    // 1. Flock Birds (3 draw calls: body + left wing + right wing).
    const flockGeos = createFlockBirdGeometries();
    this.geometries.push(flockGeos.body, flockGeos.leftWing, flockGeos.rightWing);
    const flockMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.64,
      metalness: 0.04,
      flatShading: true,
    });
    this.materials.push(flockMat);

    const flockCount = Math.max(1, this.sim.flockBirds.length);
    this.flockBodyMesh = this.createInstancedMesh(flockGeos.body, flockMat, flockCount);
    this.flockLeftWingMesh = this.createInstancedMesh(flockGeos.leftWing, flockMat, flockCount);
    this.flockRightWingMesh = this.createInstancedMesh(flockGeos.rightWing, flockMat, flockCount);

    const color = new THREE.Color();
    const flockPalette =
      config.flockColors.length > 0 ? config.flockColors : DEFAULT_WILDLIFE_CONFIG.flockColors;
    for (let i = 0; i < this.sim.flockBirds.length; i++) {
      const bird = this.sim.flockBirds[i];
      color.set(flockPalette[bird.colorIndex % flockPalette.length]);
      this.flockBodyMesh.setColorAt(i, color);
      this.flockLeftWingMesh.setColorAt(i, color);
      this.flockRightWingMesh.setColorAt(i, color);
    }
    this.flagColorsUpdated(this.flockBodyMesh);
    this.flagColorsUpdated(this.flockLeftWingMesh);
    this.flagColorsUpdated(this.flockRightWingMesh);

    // 2. Hummingbirds (3 draw calls: body + left wing + right wing).
    const humGeos = createHummingbirdGeometries();
    this.geometries.push(humGeos.body, humGeos.leftWing, humGeos.rightWing);
    const humMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      emissive: '#1e3a4c',
      emissiveIntensity: 0.25,
      roughness: 0.28,
      metalness: 0.28,
      flatShading: true,
    });
    this.materials.push(humMat);

    const humCount = Math.max(1, this.sim.hummingbirds.length);
    this.hummingbirdBodyMesh = this.createInstancedMesh(humGeos.body, humMat, humCount);
    this.hummingbirdLeftWingMesh = this.createInstancedMesh(humGeos.leftWing, humMat, humCount);
    this.hummingbirdRightWingMesh = this.createInstancedMesh(humGeos.rightWing, humMat, humCount);

    const humPalette =
      config.hummingbirdColors.length > 0
        ? config.hummingbirdColors
        : DEFAULT_WILDLIFE_CONFIG.hummingbirdColors;
    for (let i = 0; i < this.sim.hummingbirds.length; i++) {
      const bird = this.sim.hummingbirds[i];
      color.set(humPalette[bird.colorIndex % humPalette.length]);
      this.hummingbirdBodyMesh.setColorAt(i, color);
      this.hummingbirdLeftWingMesh.setColorAt(i, color);
      this.hummingbirdRightWingMesh.setColorAt(i, color);
    }
    this.flagColorsUpdated(this.hummingbirdBodyMesh);
    this.flagColorsUpdated(this.hummingbirdLeftWingMesh);
    this.flagColorsUpdated(this.hummingbirdRightWingMesh);

    // 3. Ground & Riverbank Animals (3 draw calls: turtles, capybaras, frogs).
    const turtleGeo = createRiverTurtleGeometry();
    const capybaraGeo = createCapybaraGeometry();
    const frogGeo = createFrogGeometry();
    this.geometries.push(turtleGeo, capybaraGeo, frogGeo);

    const animalMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.02,
      flatShading: true,
    });
    this.materials.push(animalMat);

    let turtleCount = 0;
    let capybaraCount = 0;
    let frogCount = 0;
    for (let i = 0; i < this.sim.groundAnimals.length; i++) {
      const kind = this.sim.groundAnimals[i].kind;
      if (kind === 'turtle_bank' || kind === 'turtle_swim') {
        turtleCount++;
      } else if (kind === 'capybara') {
        capybaraCount++;
      } else {
        frogCount++;
      }
    }

    this.turtleMesh = this.createInstancedMesh(turtleGeo, animalMat, Math.max(1, turtleCount));
    this.capybaraMesh = this.createInstancedMesh(
      capybaraGeo,
      animalMat,
      Math.max(1, capybaraCount),
    );
    this.frogMesh = this.createInstancedMesh(frogGeo, animalMat, Math.max(1, frogCount));

    this.group.add(
      this.flockBodyMesh,
      this.flockLeftWingMesh,
      this.flockRightWingMesh,
      this.hummingbirdBodyMesh,
      this.hummingbirdLeftWingMesh,
      this.hummingbirdRightWingMesh,
      this.turtleMesh,
      this.capybaraMesh,
      this.frogMesh,
    );

    this.syncTransforms();
  }

  public update(dt: number, playerPos?: Vec3): void {
    const clampedDt = Math.min(Math.max(dt, 0), 0.05);
    stepWildlifeSimulation(this.sim, this.worldQuery, clampedDt, playerPos);
    this.syncTransforms();
  }

  /**
   * Computes nearest 3D distances from the listener to hummingbirds, flock birds,
   * and riverbank frogs without heap allocations.
   */
  public sampleAudioProximity(listenerPos: Vec3): Readonly<WildlifeAudioProximity> {
    let minHumSq = Infinity;
    for (let i = 0; i < this.sim.hummingbirds.length; i++) {
      const h = this.sim.hummingbirds[i];
      const dx = h.x - listenerPos.x;
      const dy = h.y - listenerPos.y;
      const dz = h.z - listenerPos.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < minHumSq) {
        minHumSq = dSq;
      }
    }

    let minFlockSq = Infinity;
    for (let i = 0; i < this.sim.flockBirds.length; i++) {
      const b = this.sim.flockBirds[i];
      const dx = b.x - listenerPos.x;
      const dy = b.y - listenerPos.y;
      const dz = b.z - listenerPos.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < minFlockSq) {
        minFlockSq = dSq;
      }
    }

    let minFrogSq = Infinity;
    for (let i = 0; i < this.sim.groundAnimals.length; i++) {
      const a = this.sim.groundAnimals[i];
      if (a.kind !== 'frog') {
        continue;
      }
      const dx = a.x - listenerPos.x;
      const dy = a.y - listenerPos.y;
      const dz = a.z - listenerPos.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < minFrogSq) {
        minFrogSq = dSq;
      }
    }

    this.audioProximity.nearestHummingbirdDist =
      minHumSq < Infinity ? Math.sqrt(minHumSq) : Infinity;
    this.audioProximity.nearestFlockDist =
      minFlockSq < Infinity ? Math.sqrt(minFlockSq) : Infinity;
    this.audioProximity.nearestFrogDist =
      minFrogSq < Infinity ? Math.sqrt(minFrogSq) : Infinity;
    return this.audioProximity;
  }

  public dispose(): void {
    for (let i = 0; i < this.geometries.length; i++) {
      this.geometries[i].dispose();
    }
    for (let i = 0; i < this.materials.length; i++) {
      this.materials[i].dispose();
    }
  }

  private createInstancedMesh(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    count: number,
  ): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    return mesh;
  }

  private flagColorsUpdated(mesh: THREE.InstancedMesh): void {
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
  }

  private syncTransforms(): void {
    // 1. Flock birds.
    for (let i = 0; i < this.sim.flockBirds.length; i++) {
      const b = this.sim.flockBirds[i];
      this.pos.set(b.x, b.y, b.z);
      this.euler.set(b.pitch, b.yaw, b.roll, 'YXZ');
      this.quat.setFromEuler(this.euler);
      this.scale.set(b.scale, b.scale, b.scale);
      this.mat4.compose(this.pos, this.quat, this.scale);
      this.flockBodyMesh.setMatrixAt(i, this.mat4);

      // Left wing attached at (-0.18, 0.05, -0.05) in body space.
      this.wingOffset.set(-0.18, 0.05, -0.05);
      this.euler.set(0, 0, -b.wingAngle, 'YXZ');
      this.wingQuat.setFromEuler(this.euler);
      this.localMat.compose(this.wingOffset, this.wingQuat, this.unitScale);
      this.wingMat.multiplyMatrices(this.mat4, this.localMat);
      this.flockLeftWingMesh.setMatrixAt(i, this.wingMat);

      // Right wing attached at (+0.18, 0.05, -0.05) in body space.
      this.wingOffset.set(0.18, 0.05, -0.05);
      this.euler.set(0, 0, b.wingAngle, 'YXZ');
      this.wingQuat.setFromEuler(this.euler);
      this.localMat.compose(this.wingOffset, this.wingQuat, this.unitScale);
      this.wingMat.multiplyMatrices(this.mat4, this.localMat);
      this.flockRightWingMesh.setMatrixAt(i, this.wingMat);
    }
    this.flockBodyMesh.instanceMatrix.needsUpdate = true;
    this.flockLeftWingMesh.instanceMatrix.needsUpdate = true;
    this.flockRightWingMesh.instanceMatrix.needsUpdate = true;

    // 2. Hummingbirds.
    for (let i = 0; i < this.sim.hummingbirds.length; i++) {
      const h = this.sim.hummingbirds[i];
      this.pos.set(h.x, h.y, h.z);
      this.euler.set(h.pitch, h.yaw, h.roll, 'YXZ');
      this.quat.setFromEuler(this.euler);
      this.scale.set(h.scale, h.scale, h.scale);
      this.mat4.compose(this.pos, this.quat, this.scale);
      this.hummingbirdBodyMesh.setMatrixAt(i, this.mat4);

      this.wingOffset.set(-0.15, 0.05, -0.04);
      this.euler.set(0, 0, -h.wingAngle, 'YXZ');
      this.wingQuat.setFromEuler(this.euler);
      this.localMat.compose(this.wingOffset, this.wingQuat, this.unitScale);
      this.wingMat.multiplyMatrices(this.mat4, this.localMat);
      this.hummingbirdLeftWingMesh.setMatrixAt(i, this.wingMat);

      this.wingOffset.set(0.15, 0.05, -0.04);
      this.euler.set(0, 0, h.wingAngle, 'YXZ');
      this.wingQuat.setFromEuler(this.euler);
      this.localMat.compose(this.wingOffset, this.wingQuat, this.unitScale);
      this.wingMat.multiplyMatrices(this.mat4, this.localMat);
      this.hummingbirdRightWingMesh.setMatrixAt(i, this.wingMat);
    }
    this.hummingbirdBodyMesh.instanceMatrix.needsUpdate = true;
    this.hummingbirdLeftWingMesh.instanceMatrix.needsUpdate = true;
    this.hummingbirdRightWingMesh.instanceMatrix.needsUpdate = true;

    // 3. Ground & riverbank animals.
    let turtleIdx = 0;
    let capybaraIdx = 0;
    let frogIdx = 0;

    for (let i = 0; i < this.sim.groundAnimals.length; i++) {
      const a = this.sim.groundAnimals[i];
      this.pos.set(a.x, a.y, a.z);
      this.normalVec.set(a.normalX, a.normalY, a.normalZ).normalize();
      this.tiltQuat.setFromUnitVectors(this.upVec, this.normalVec);
      this.euler.set(a.pitch, a.yaw, a.roll, 'YXZ');
      this.quat.setFromEuler(this.euler);
      this.quat.premultiply(this.tiltQuat);
      this.scale.set(a.scale, a.scale, a.scale);
      this.mat4.compose(this.pos, this.quat, this.scale);

      if (a.kind === 'turtle_bank' || a.kind === 'turtle_swim') {
        this.turtleMesh.setMatrixAt(turtleIdx++, this.mat4);
      } else if (a.kind === 'capybara') {
        this.capybaraMesh.setMatrixAt(capybaraIdx++, this.mat4);
      } else {
        this.frogMesh.setMatrixAt(frogIdx++, this.mat4);
      }
    }

    this.turtleMesh.instanceMatrix.needsUpdate = true;
    this.capybaraMesh.instanceMatrix.needsUpdate = true;
    this.frogMesh.instanceMatrix.needsUpdate = true;
  }
}
