import * as THREE from 'three';
import type {
  CollectibleKind,
  CollectiblesManager,
} from '../entities/CollectiblesManager.ts';
import type { TreeCollider } from '../flightPhysics/CollisionResolver.ts';
import type { FlightState, PerchSpot } from '../flightPhysics/FlightState.ts';

export interface HitboxDebugConfig {
  birdRadius: number;
  softBoundaryStart: number;
  playableHalfExtent: number;
}

/**
 * Instanced wireframe visualizer for all active collision & pickup volumes:
 * - Cyan sphere on the bird's body (flashes coral-red on bounce)
 * - Neon-green oblate ellipsoids on rainforest/palm canopies and large boulders
 * - Amber cylinders on tree/palm trunks
 * - Gold/pink pickup spheres on active rings & fruits
 * - Yellow/red perimeter lines at softBoundaryStart and playableHalfExtent
 *
 * Hidden by default (0 draw calls when off); toggled via H / F4 or Xbox X button.
 */
export class HitboxDebugRenderer {
  public readonly group = new THREE.Group();

  private readonly birdSphere: THREE.Mesh;
  private readonly birdMat: THREE.MeshBasicMaterial;
  private readonly pickupMesh: THREE.InstancedMesh;
  private readonly softBoundaryLoop: THREE.LineLoop;
  private readonly hardBoundaryLoop: THREE.LineLoop;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private visible = false;
  private bounceFlashTimer = 0;

  // Scratch objects for zero-allocation updates when visible.
  private readonly mat4 = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private readonly zeroScale = new THREE.Vector3(0, 0, 0);
  private readonly scratchPickup: {
    x: number;
    y: number;
    z: number;
    radius: number;
    kind: CollectibleKind;
  } = {
    x: 0,
    y: 0,
    z: 0,
    radius: 1,
    kind: 'ring',
  };

  constructor(
    colliders: readonly TreeCollider[],
    collectibles: CollectiblesManager,
    config: HitboxDebugConfig,
    perchSpots: readonly PerchSpot[] = [],
  ) {
    this.group.visible = false;

    // 1. Bird collision sphere.
    const birdGeo = new THREE.SphereGeometry(config.birdRadius, 14, 10);
    this.geometries.push(birdGeo);
    this.birdMat = new THREE.MeshBasicMaterial({
      color: '#00f5ff',
      wireframe: true,
      transparent: true,
      opacity: 0.9,
      fog: false,
    });
    this.materials.push(this.birdMat);
    this.birdSphere = new THREE.Mesh(birdGeo, this.birdMat);
    this.birdSphere.frustumCulled = false;
    this.group.add(this.birdSphere);

    // 2. Static obstacle crown ellipsoids + trunk cylinders via 2 InstancedMeshes.
    this.buildObstacleMeshes(colliders);

    // 2b. Perch detection volumes via 1 InstancedMesh (magenta wireframe spheres).
    this.buildPerchMeshes(perchSpots);

    // 3. Collectible pickup radius spheres via 1 InstancedMesh.
    const pickupCount = Math.max(1, collectibles.getItemCount());
    const pickupGeo = new THREE.SphereGeometry(1, 12, 8);
    this.geometries.push(pickupGeo);
    const pickupMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      wireframe: true,
      transparent: true,
      opacity: 0.45,
    });
    this.materials.push(pickupMat);

    this.pickupMesh = new THREE.InstancedMesh(pickupGeo, pickupMat, pickupCount);
    this.pickupMesh.frustumCulled = false;
    const ringCol = new THREE.Color('#ffd447');
    const fruitCol = new THREE.Color('#ff4da6');
    const bananaCol = new THREE.Color('#ffe135');

    for (let i = 0; i < collectibles.getItemCount(); i++) {
      if (collectibles.readDebugHitbox(i, this.scratchPickup)) {
        this.pos.set(this.scratchPickup.x, this.scratchPickup.y, this.scratchPickup.z);
        this.scale.setScalar(this.scratchPickup.radius);
        this.mat4.compose(this.pos, this.quat, this.scale);
        this.pickupMesh.setMatrixAt(i, this.mat4);
        this.pickupMesh.setColorAt(
          i,
          this.scratchPickup.kind === 'ring'
            ? ringCol
            : this.scratchPickup.kind === 'banana'
              ? bananaCol
              : fruitCol,
        );
      } else {
        this.mat4.compose(this.pos.set(0, -200, 0), this.quat, this.zeroScale);
        this.pickupMesh.setMatrixAt(i, this.mat4);
      }
    }
    this.pickupMesh.instanceMatrix.needsUpdate = true;
    if (this.pickupMesh.instanceColor) {
      this.pickupMesh.instanceColor.needsUpdate = true;
    }
    this.group.add(this.pickupMesh);

    // 4. Outer world soft turn-back & hard boundary perimeter lines.
    this.softBoundaryLoop = this.buildPerimeterLoop(config.softBoundaryStart, '#ffd166');
    this.hardBoundaryLoop = this.buildPerimeterLoop(config.playableHalfExtent, '#ff4d6d');
    this.group.add(this.softBoundaryLoop, this.hardBoundaryLoop);
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public toggleVisible(): boolean {
    this.visible = !this.visible;
    this.group.visible = this.visible;
    return this.visible;
  }

  public update(
    state: FlightState,
    collectibles: CollectiblesManager,
    alpha: number,
    frameDt: number,
  ): void {
    if (state.bouncedThisStep) {
      this.bounceFlashTimer = 0.22;
    } else if (this.bounceFlashTimer > 0) {
      this.bounceFlashTimer = Math.max(0, this.bounceFlashTimer - frameDt);
    }

    if (!this.visible) {
      return;
    }

    const t = THREE.MathUtils.clamp(alpha, 0, 1);
    const bx = THREE.MathUtils.lerp(state.previousPosition.x, state.position.x, t);
    const by = THREE.MathUtils.lerp(state.previousPosition.y, state.position.y, t);
    const bz = THREE.MathUtils.lerp(state.previousPosition.z, state.position.z, t);

    this.birdSphere.position.set(bx, by, bz);
    this.birdMat.color.setHex(this.bounceFlashTimer > 0 ? 0xff2e63 : 0x00f5ff);

    // Keep boundary guide loops at the bird's current altitude for clear visual reference.
    this.softBoundaryLoop.position.y = by;
    this.hardBoundaryLoop.position.y = by;

    // Sync bobbing & collected state of collectible pickup spheres.
    const itemCount = collectibles.getItemCount();
    for (let i = 0; i < itemCount; i++) {
      if (collectibles.readDebugHitbox(i, this.scratchPickup)) {
        this.pos.set(this.scratchPickup.x, this.scratchPickup.y, this.scratchPickup.z);
        this.scale.setScalar(this.scratchPickup.radius);
        this.mat4.compose(this.pos, this.quat, this.scale);
      } else {
        this.pos.set(0, -200, 0);
        this.mat4.compose(this.pos, this.quat, this.zeroScale);
      }
      this.pickupMesh.setMatrixAt(i, this.mat4);
    }
    this.pickupMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    for (const geo of this.geometries) {
      geo.dispose();
    }
    for (const mat of this.materials) {
      mat.dispose();
    }
  }

  private buildObstacleMeshes(colliders: readonly TreeCollider[]): void {
    const crowns: TreeCollider[] = [];
    const trunks: TreeCollider[] = [];

    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.crownRadius > 0) {
        crowns.push(c);
      }
      if (c.trunkRadius > 0 && c.trunkHeight > 0) {
        trunks.push(c);
      }
    }

    if (crowns.length > 0) {
      const crownGeo = new THREE.SphereGeometry(1, 12, 8);
      this.geometries.push(crownGeo);
      const crownMat = new THREE.MeshBasicMaterial({
        color: '#4dff4d',
        wireframe: true,
        transparent: true,
        opacity: 0.55,
      });
      this.materials.push(crownMat);

      const crownMesh = new THREE.InstancedMesh(crownGeo, crownMat, crowns.length);
      crownMesh.frustumCulled = false;

      for (let i = 0; i < crowns.length; i++) {
        const c = crowns[i];
        const cx = c.crownX ?? c.x;
        const cz = c.crownZ ?? c.z;
        const ry = c.crownRadiusY ?? c.crownRadius;
        this.pos.set(cx, c.crownY, cz);
        this.scale.set(c.crownRadius, ry, c.crownRadius);
        this.mat4.compose(this.pos, this.quat, this.scale);
        crownMesh.setMatrixAt(i, this.mat4);
      }
      crownMesh.instanceMatrix.needsUpdate = true;
      this.group.add(crownMesh);
    }

    if (trunks.length > 0) {
      const trunkGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1);
      trunkGeo.translate(0, 0.5, 0);
      this.geometries.push(trunkGeo);
      const trunkMat = new THREE.MeshBasicMaterial({
        color: '#ff9f1c',
        wireframe: true,
        transparent: true,
        opacity: 0.65,
      });
      this.materials.push(trunkMat);

      const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, trunks.length);
      trunkMesh.frustumCulled = false;

      for (let i = 0; i < trunks.length; i++) {
        const c = trunks[i];
        this.pos.set(c.x, c.baseY, c.z);
        this.scale.set(c.trunkRadius, c.trunkHeight, c.trunkRadius);
        this.mat4.compose(this.pos, this.quat, this.scale);
        trunkMesh.setMatrixAt(i, this.mat4);
      }
      trunkMesh.instanceMatrix.needsUpdate = true;
      this.group.add(trunkMesh);
    }
  }

  private buildPerchMeshes(perchSpots: readonly PerchSpot[]): void {
    if (perchSpots.length === 0) {
      return;
    }

    const perchGeo = new THREE.SphereGeometry(1, 10, 8);
    this.geometries.push(perchGeo);
    const perchMat = new THREE.MeshBasicMaterial({
      color: '#d946ef',
      wireframe: true,
      transparent: true,
      opacity: 0.45,
    });
    this.materials.push(perchMat);

    const perchMesh = new THREE.InstancedMesh(perchGeo, perchMat, perchSpots.length);
    perchMesh.frustumCulled = false;

    for (let i = 0; i < perchSpots.length; i++) {
      const spot = perchSpots[i];
      this.pos.set(spot.x, spot.y, spot.z);
      this.scale.setScalar(spot.radius);
      this.mat4.compose(this.pos, this.quat, this.scale);
      perchMesh.setMatrixAt(i, this.mat4);
    }
    perchMesh.instanceMatrix.needsUpdate = true;
    this.group.add(perchMesh);
  }

  private buildPerimeterLoop(halfExtent: number, colorHex: string): THREE.LineLoop {
    const pts = new Float32Array([
      -halfExtent, 0, -halfExtent,
      halfExtent, 0, -halfExtent,
      halfExtent, 0, halfExtent,
      -halfExtent, 0, halfExtent,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    this.geometries.push(geo);

    const mat = new THREE.LineBasicMaterial({
      color: colorHex,
      fog: false,
    });
    this.materials.push(mat);

    const loop = new THREE.LineLoop(geo, mat);
    loop.frustumCulled = false;
    return loop;
  }
}
