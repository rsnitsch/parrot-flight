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
