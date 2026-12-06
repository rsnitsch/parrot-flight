import * as THREE from 'three';
import { createCheckerboardTexture } from '../engine/ProceduralTextures.ts';

/**
 * Procedural Milestone 1 test environment: checkerboard ground plane,
 * instanced colored reference pillars for spatial perception, and tropical daylight.
 */
export class TestArena {
  public readonly group = new THREE.Group();
  public readonly sunLight: THREE.DirectionalLight;
  public readonly halfExtent = 190;

  private readonly groundTexture: THREE.CanvasTexture;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor(scene: THREE.Scene) {
    scene.background = new THREE.Color('#7ec8e3');
    scene.fog = new THREE.FogExp2('#9ad7ec', 0.0045);

    // Ambient sky/ground hemisphere light for soft, readable shading.
    const hemiLight = new THREE.HemisphereLight('#dff6ff', '#3a6b48', 0.85);
    this.group.add(hemiLight);

    // Directional sun light with a tight shadow frustum that follows the craft.
    this.sunLight = new THREE.DirectionalLight('#fff5db', 1.6);
    this.sunLight.position.set(35, 55, 25);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 160;
    const shadowBound = 45;
    this.sunLight.shadow.camera.left = -shadowBound;
    this.sunLight.shadow.camera.right = shadowBound;
    this.sunLight.shadow.camera.top = shadowBound;
    this.sunLight.shadow.camera.bottom = -shadowBound;
    this.sunLight.shadow.bias = -0.0005;
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    // Checkerboard ground plane (400m x 400m).
    this.groundTexture = createCheckerboardTexture('#458056', '#366845', '#5a9c6d', 50);
    const groundGeo = new THREE.PlaneGeometry(400, 400);
    const groundMat = new THREE.MeshStandardMaterial({
      map: this.groundTexture,
      roughness: 0.9,
      metalness: 0.0,
    });
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.receiveShadow = true;
    this.group.add(groundMesh);
    this.geometries.push(groundGeo);
    this.materials.push(groundMat);

    // Reference pillars rendered via a single InstancedMesh for minimal draw calls.
    this.buildReferencePillars();

    scene.add(this.group);
  }

  /**
   * Keeps the directional sun shadow frustum centered around the player craft.
   */
  public updateSunTarget(targetPos: THREE.Vector3): void {
    this.sunLight.position.set(targetPos.x + 35, targetPos.y + 55, targetPos.z + 25);
    this.sunLight.target.position.copy(targetPos);
    this.sunLight.target.updateMatrixWorld();
  }

  public dispose(): void {
    this.groundTexture.dispose();
    for (const geo of this.geometries) {
      geo.dispose();
    }
    for (const mat of this.materials) {
      mat.dispose();
    }
  }

  private buildReferencePillars(): void {
    const pillarConfigs: Array<{ x: number; z: number; height: number; color: string }> = [];

    // Four cardinal direction beacons around the spawn area.
    pillarConfigs.push(
      { x: 0, z: -45, height: 22, color: '#ef476f' }, // North (red-pink)
      { x: 45, z: 0, height: 18, color: '#ffd166' }, // East (yellow)
      { x: 0, z: 45, height: 18, color: '#118ab2' }, // South (blue)
      { x: -45, z: 0, height: 18, color: '#06d6a0' }, // West (mint)
    );

    // Outer rings of varied-height pillars for speed and depth perception.
    const palette = ['#ef476f', '#f78c6b', '#ffd166', '#06d6a0', '#118ab2', '#8338ec'];
    const rings = [
      { radius: 85, count: 16, minH: 10, maxH: 26 },
      { radius: 145, count: 24, minH: 14, maxH: 34 },
    ];

    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      for (let i = 0; i < ring.count; i++) {
        const angle = (i / ring.count) * Math.PI * 2 + r * 0.2;
        const height =
          ring.minH + ((i * 7 + r * 3) % 5) * ((ring.maxH - ring.minH) / 4);
        pillarConfigs.push({
          x: Math.cos(angle) * ring.radius,
          z: Math.sin(angle) * ring.radius,
          height,
          color: palette[(i + r * 2) % palette.length],
        });
      }
    }

    const pillarGeo = new THREE.CylinderGeometry(1.4, 1.8, 1, 8);
    // Shift origin to bottom of cylinder so Y-scaling grows upward from ground y=0.
    pillarGeo.translate(0, 0.5, 0);
    const pillarMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.55,
      metalness: 0.08,
    });

    const instancedPillars = new THREE.InstancedMesh(
      pillarGeo,
      pillarMat,
      pillarConfigs.length,
    );
    instancedPillars.castShadow = true;
    instancedPillars.receiveShadow = true;

    const capGeo = new THREE.OctahedronGeometry(2.1, 0);
    const capMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.3,
      metalness: 0.15,
    });
    const instancedCaps = new THREE.InstancedMesh(capGeo, capMat, pillarConfigs.length);
    instancedCaps.castShadow = true;

    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();

    for (let i = 0; i < pillarConfigs.length; i++) {
      const cfg = pillarConfigs[i];

      position.set(cfg.x, 0, cfg.z);
      scale.set(1, cfg.height, 1);
      matrix.compose(position, quaternion, scale);
      instancedPillars.setMatrixAt(i, matrix);

      color.set(cfg.color);
      instancedPillars.setColorAt(i, color);

      position.set(cfg.x, cfg.height + 1.8, cfg.z);
      scale.set(1, 1, 1);
      matrix.compose(position, quaternion, scale);
      instancedCaps.setMatrixAt(i, matrix);
      instancedCaps.setColorAt(i, color);
    }

    instancedPillars.instanceMatrix.needsUpdate = true;
    if (instancedPillars.instanceColor) {
      instancedPillars.instanceColor.needsUpdate = true;
    }
    instancedCaps.instanceMatrix.needsUpdate = true;
    if (instancedCaps.instanceColor) {
      instancedCaps.instanceColor.needsUpdate = true;
    }

    this.group.add(instancedPillars);
    this.group.add(instancedCaps);

    this.geometries.push(pillarGeo, capGeo);
    this.materials.push(pillarMat, capMat);
  }
}
