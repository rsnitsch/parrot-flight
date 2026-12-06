import * as THREE from 'three';

/**
 * Generates an in-memory procedural checkerboard CanvasTexture for spatial
 * orientation and speed perception without any external image assets.
 */
export function createCheckerboardTexture(
  tileColorA = '#3b6e4c',
  tileColorB = '#2f5a3e',
  gridLineColor = '#4f8a62',
  repeat = 40,
): THREE.CanvasTexture {
  const size = 256;
  const half = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = tileColorA;
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = tileColorB;
    ctx.fillRect(0, 0, half, half);
    ctx.fillRect(half, half, half, half);

    ctx.strokeStyle = gridLineColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, half, half);
    ctx.strokeRect(half, 0, half, half);
    ctx.strokeRect(0, half, half, half);
    ctx.strokeRect(half, half, half, half);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  return texture;
}

/**
 * Generates a tileable organic micro-detail DataTexture (around neutral white)
 * to multiply with vertex-colored jungle terrain for low-altitude speed perception.
 * Uses DataTexture so it works identically in browser and headless Node tests.
 */
export function createTerrainDetailTexture(repeat = 64): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const twoPi = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Seamless periodic multi-frequency dapple pattern.
      const waveA = Math.sin(u * twoPi * 3 + Math.cos(v * twoPi * 2) * 1.4);
      const waveB = Math.cos(v * twoPi * 5 - Math.sin(u * twoPi * 4) * 1.2);
      const hash =
        Math.sin((x * 12.9898 + y * 78.233) * 0.5) * 43758.5453;
      const grain = hash - Math.floor(hash);

      const shade = 0.9 + waveA * 0.04 + waveB * 0.035 + (grain - 0.5) * 0.07;
      const byte = Math.max(205, Math.min(255, Math.round(shade * 255)));
      const idx = (y * size + x) * 4;
      data[idx] = byte;
      data[idx + 1] = Math.min(255, byte + 2);
      data[idx + 2] = Math.max(195, byte - 4);
      data[idx + 3] = 255;
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.repeat.set(repeat, repeat);
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a seamless tangent-space normal DataTexture for animated river ripples
 * and warm tropical sun reflections.
 */
export function createWaterNormalTexture(repeatX = 3, repeatY = 26): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const twoPi = Math.PI * 2;

  const heightAt = (u: number, v: number): number => {
    const w1 = Math.sin(u * twoPi * 3 + v * twoPi * 4) * 0.45;
    const w2 = Math.cos(u * twoPi * 5 - v * twoPi * 3) * 0.35;
    const w3 = Math.sin((u + v) * twoPi * 7) * 0.2;
    return w1 + w2 + w3;
  };

  const step = 1 / size;
  const strength = 0.32;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const hL = heightAt(u - step, v);
      const hR = heightAt(u + step, v);
      const hD = heightAt(u, v - step);
      const hU = heightAt(u, v + step);

      let nx = (hL - hR) * strength;
      let ny = (hD - hU) * strength;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.repeat.set(repeatX, repeatY);
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a seamless turquoise current & foam-streak DataTexture for the river ribbon.
 */
export function createWaterSurfaceTexture(repeatX = 1, repeatY = 18): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const twoPi = Math.PI * 2;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Bank proximity darkening/foam at u near 0 or 1, bright turquoise in middle.
      const edgeDist = Math.min(u, 1 - u) * 2; // 0 at shore, 1 in center
      const currentStreak =
        0.5 +
        0.5 *
          Math.sin(
            u * twoPi * 4 + Math.sin(v * twoPi * 2) * 1.6 + v * twoPi * 1,
          );
      const shimmer = 0.5 + 0.5 * Math.cos(u * twoPi * 7 - v * twoPi * 5);
      const bankFoam = edgeDist < 0.16 ? (1 - edgeDist / 0.16) * 0.35 : 0;

      const r = Math.min(
        255,
        Math.round(22 + edgeDist * 14 + currentStreak * 26 + shimmer * 18 + bankFoam * 165),
      );
      const g = Math.min(
        255,
        Math.round(168 + edgeDist * 26 + currentStreak * 24 + shimmer * 14 + bankFoam * 65),
      );
      const b = Math.min(
        255,
        Math.round(166 + edgeDist * 28 + currentStreak * 20 + shimmer * 16 + bankFoam * 60),
      );

      const idx = (y * size + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.repeat.set(repeatX, repeatY);
  texture.needsUpdate = true;
  return texture;
}
