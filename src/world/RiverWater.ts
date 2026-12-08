import * as THREE from 'three';
import {
  createWaterNormalTexture,
  createWaterSurfaceTexture,
} from '../engine/ProceduralTextures.ts';
import type { BiomeDefinition } from './BiomeDefinition.ts';
import type { JungleTerrain } from './JungleTerrain.ts';

/**
 * Procedural turquoise river ribbon that follows the carved valley centerline,
 * featuring animated downstream current streaks and normal-mapped sun reflections
 * in a single GPU-driven draw call (zero per-frame vertex buffer uploads).
 */
export class RiverWater {
  public readonly mesh: THREE.Mesh;
  public readonly geometry: THREE.BufferGeometry;
  public readonly material: THREE.MeshStandardMaterial;

  private readonly surfaceTexture: THREE.DataTexture;
  private readonly normalTexture: THREE.DataTexture;
  private readonly lengthSegments = 256;
  private readonly crossSegments = 4;

  private elapsed = 0;

  constructor(biome: Readonly<BiomeDefinition>, terrain: JungleTerrain) {
    const cfg = biome.terrain;
    const halfSize = cfg.worldSize * 0.5;
    const baseY = cfg.waterLevel;

    const rows = this.lengthSegments + 1;
    const cols = this.crossSegments + 1;
    const vertexCount = rows * cols;

    const positions = new Float32Array(vertexCount * 3);
    const uvs = new Float32Array(vertexCount * 2);

    // Extend slightly beneath the rising sandy banks to avoid shoreline seams.
    const shoreTuckMargin = 4.2;

    for (let rz = 0; rz < rows; rz++) {
      const tZ = rz / this.lengthSegments;
      const z = -halfSize + tZ * cfg.worldSize;
      const centerX = terrain.getRiverCenterX(z);
      const halfWidth = terrain.getRiverHalfWidth(z) + shoreTuckMargin;

      for (let cx = 0; cx < cols; cx++) {
        const u = cx / this.crossSegments; // 0 = west bank, 1 = east bank
        const x = centerX + (u * 2 - 1) * halfWidth;
        const idx = rz * cols + cx;

        const p3 = idx * 3;
        positions[p3] = x;
        positions[p3 + 1] = baseY;
        positions[p3 + 2] = z;

        const p2 = idx * 2;
        uvs[p2] = u;
        uvs[p2 + 1] = tZ;
      }
    }

    const quadCount = this.lengthSegments * this.crossSegments;
    const indices = new Uint16Array(quadCount * 6);
    let ptr = 0;
    for (let rz = 0; rz < this.lengthSegments; rz++) {
      for (let cx = 0; cx < this.crossSegments; cx++) {
        const a = rz * cols + cx;
        const b = a + 1;
        const c = (rz + 1) * cols + cx;
        const d = c + 1;

        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = b;

        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    this.geometry.computeVertexNormals();
    this.geometry.computeBoundingSphere();

    this.surfaceTexture = createWaterSurfaceTexture(1, 40);
    this.normalTexture = createWaterNormalTexture(3, 60);

    this.material = new THREE.MeshStandardMaterial({
      color: '#34d8cf',
      map: this.surfaceTexture,
      normalMap: this.normalTexture,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.14,
      metalness: 0.08,
      transparent: true,
      opacity: 0.88,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.receiveShadow = true;
  }

  /**
   * Animates downstream flow UVs and cross-wave normal glints entirely via uniforms.
   */
  public update(dt: number): void {
    this.elapsed += dt;
    this.surfaceTexture.offset.y = (this.elapsed * 0.055) % 1;
    this.normalTexture.offset.x = (this.elapsed * 0.032) % 1;
    this.normalTexture.offset.y = (this.elapsed * 0.095) % 1;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.surfaceTexture.dispose();
    this.normalTexture.dispose();
  }
}
