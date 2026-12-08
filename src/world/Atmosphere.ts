import * as THREE from 'three';
import type { BiomeDefinition } from './BiomeDefinition.ts';

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Tropical sky dome, warm sunlight with bird-centered shadow frustum,
 * lush hemisphere fill light, and gentle exponential distance fog.
 */
export class Atmosphere {
  public readonly group = new THREE.Group();
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly skyDome: THREE.Mesh;

  private readonly sunOffset = new THREE.Vector3();
  private readonly shadowSnapSize: number;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor(scene: THREE.Scene, biome: Readonly<BiomeDefinition>) {
    const atm = biome.atmosphere;

    scene.background = new THREE.Color(atm.fogColor);
    scene.fog = new THREE.FogExp2(atm.fogColor, atm.fogDensity);

    // Soft tropical sky/jungle bounce fill so canopy undersides stay vibrant.
    this.hemiLight = new THREE.HemisphereLight(
      atm.hemiSkyColor,
      atm.hemiGroundColor,
      atm.hemiIntensity,
    );
    this.group.add(this.hemiLight);

    // Warm tropical sun with tight shadow frustum centered on the flying parrot.
    const sunDir = new THREE.Vector3(
      atm.sunDirection.x,
      atm.sunDirection.y,
      atm.sunDirection.z,
    ).normalize();
    this.sunOffset.copy(sunDir).multiplyScalar(95);

    this.sunLight = new THREE.DirectionalLight(atm.sunColor, atm.sunIntensity);
    this.sunLight.position.copy(this.sunOffset);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 8;
    this.sunLight.shadow.camera.far = 200;

    const shadowHalfExtent = 45;
    this.sunLight.shadow.camera.left = -shadowHalfExtent;
    this.sunLight.shadow.camera.right = shadowHalfExtent;
    this.sunLight.shadow.camera.top = shadowHalfExtent;
    this.sunLight.shadow.camera.bottom = -shadowHalfExtent;
    this.sunLight.shadow.bias = -0.0005;
    this.shadowSnapSize = (shadowHalfExtent * 2) / 1024;

    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    // Procedural vertex-colored tropical sky dome + glowing solar halo.
    this.skyDome = this.buildSkyDome(biome, sunDir);
    this.group.add(this.skyDome);

    scene.add(this.group);
  }

  /**
   * Keeps the sky dome and snapped directional shadow frustum centered around the bird.
   */
  public updateFocus(targetPos: THREE.Vector3): void {
    this.skyDome.position.set(targetPos.x, 0, targetPos.z);

    // Snap shadow target in world XZ increments to prevent canopy shadow swimming.
    const snap = this.shadowSnapSize;
    const snappedX = Math.round(targetPos.x / snap) * snap;
    const snappedZ = Math.round(targetPos.z / snap) * snap;

    this.sunLight.target.position.set(snappedX, targetPos.y * 0.5, snappedZ);
    this.sunLight.position.set(
      snappedX + this.sunOffset.x,
      targetPos.y * 0.5 + this.sunOffset.y,
      snappedZ + this.sunOffset.z,
    );
    this.sunLight.target.updateMatrixWorld();
  }

  public dispose(): void {
    for (const geo of this.geometries) {
      geo.dispose();
    }
    for (const mat of this.materials) {
      mat.dispose();
    }
  }

  private buildSkyDome(
    biome: Readonly<BiomeDefinition>,
    sunDir: THREE.Vector3,
  ): THREE.Mesh {
    const atm = biome.atmosphere;
    const radius = 1650;
    const skyGeo = new THREE.SphereGeometry(radius, 32, 20);
    this.geometries.push(skyGeo);

    const posAttr = skyGeo.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);

    const colZenith = new THREE.Color(atm.skyZenithColor);
    const colMid = new THREE.Color(atm.skyMidColor);
    const colHorizon = new THREE.Color(atm.skyHorizonColor);
    const colGround = new THREE.Color(atm.skyGroundColor);
    const colSunGlow = new THREE.Color(atm.sunColor);
    const dir = new THREE.Vector3();
    const working = new THREE.Color();

    for (let i = 0; i < posAttr.count; i++) {
      dir.fromBufferAttribute(posAttr, i).normalize();
      const y = dir.y;

      if (y < 0) {
        const t = clamp(-y * 3.5, 0, 1);
        working.copy(colHorizon).lerp(colGround, t);
      } else if (y < 0.34) {
        const t = Math.pow(y / 0.34, 0.75);
        working.copy(colHorizon).lerp(colMid, t);
      } else {
        const t = clamp((y - 0.34) / 0.66, 0, 1);
        working.copy(colMid).lerp(colZenith, t);
      }

      // Warm tropical solar halo & crisp sun disc baked into sky dome vertices.
      const sunDot = Math.max(0, dir.dot(sunDir));
      const halo = Math.pow(sunDot, 10) * 0.38 + Math.pow(sunDot, 96) * 0.65;
      if (halo > 0.001) {
        working.lerp(colSunGlow, clamp(halo, 0, 1));
      }

      colors[i * 3] = working.r;
      colors[i * 3 + 1] = working.g;
      colors[i * 3 + 2] = working.b;
    }

    skyGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const skyMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    this.materials.push(skyMat);

    const dome = new THREE.Mesh(skyGeo, skyMat);
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    return dome;
  }
}
