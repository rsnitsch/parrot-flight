import * as THREE from 'three';

interface ColoredGeometryPart {
  geometry: THREE.BufferGeometry;
  color: THREE.ColorRepresentation;
}

export interface WingedBirdGeometries {
  body: THREE.BufferGeometry;
  leftWing: THREE.BufferGeometry;
  rightWing: THREE.BufferGeometry;
}

/**
 * Merges multiple BufferGeometries with per-part RGB vertex colors into a single
 * non-indexed BufferGeometry so multi-toned procedural wildlife renders in 1 draw call.
 */
function mergeColoredParts(parts: ColoredGeometryPart[]): THREE.BufferGeometry {
  const converted: Array<{ geo: THREE.BufferGeometry; color: THREE.Color }> = [];
  let totalVertices = 0;

  for (const part of parts) {
    const nonIndexed = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
    nonIndexed.computeVertexNormals();
    const pos = nonIndexed.getAttribute('position');
    totalVertices += pos.count;
    converted.push({ geo: nonIndexed, color: new THREE.Color(part.color) });
  }

  const positions = new Float32Array(totalVertices * 3);
  const normals = new Float32Array(totalVertices * 3);
  const colors = new Float32Array(totalVertices * 3);

  let offset = 0;
  for (const { geo, color } of converted) {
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

      colors[dst] = color.r;
      colors[dst + 1] = color.g;
      colors[dst + 2] = color.b;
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
 * Streamlined low-poly tropical parrot/tanager facing local -Z.
 * Uses white/light neutral body tint so InstancedMesh.setColorAt() gives each bird vibrant plumage.
 */
export function createFlockBirdGeometries(): WingedBirdGeometries {
  const bodyParts: ColoredGeometryPart[] = [];

  // Torso
  const torso = new THREE.IcosahedronGeometry(0.32, 0);
  torso.scale(0.88, 0.78, 1.85);
  bodyParts.push({ geometry: torso, color: '#ffffff' });

  // Head
  const head = new THREE.IcosahedronGeometry(0.22, 0);
  head.scale(0.95, 0.95, 1.05);
  head.translate(0, 0.14, -0.58);
  bodyParts.push({ geometry: head, color: '#f4f4f4' });

  // Curved beak
  const beak = new THREE.ConeGeometry(0.085, 0.28, 5);
  beak.rotateX(-Math.PI * 0.54);
  beak.translate(0, 0.11, -0.84);
  bodyParts.push({ geometry: beak, color: '#ffd166' });

  // Fanned tail
  const tail = new THREE.BoxGeometry(0.34, 0.05, 0.92);
  tail.rotateX(0.08);
  tail.translate(0, 0.02, 0.92);
  bodyParts.push({ geometry: tail, color: '#d8d8d8' });

  const body = mergeColoredParts(bodyParts);

  const buildWing = (side: -1 | 1): THREE.BufferGeometry => {
    const parts: ColoredGeometryPart[] = [];
    const inner = new THREE.BoxGeometry(0.82, 0.06, 0.44);
    inner.translate(side * 0.41, 0, 0.04);
    parts.push({ geometry: inner, color: '#ffffff' });

    const outer = new THREE.BoxGeometry(0.68, 0.045, 0.28);
    outer.rotateY(side * -0.22);
    outer.translate(side * 1.08, -0.01, 0.16);
    parts.push({ geometry: outer, color: '#c8c8c8' });

    return mergeColoredParts(parts);
  };

  return {
    body,
    leftWing: buildWing(-1),
    rightWing: buildWing(1),
  };
}

/**
 * Compact jewel-like hummingbird facing local -Z with long slender needle beak & forked tail.
 */
export function createHummingbirdGeometries(): WingedBirdGeometries {
  const bodyParts: ColoredGeometryPart[] = [];

  // Compact teardrop torso (stylized scale for clear readability from the air)
  const torso = new THREE.IcosahedronGeometry(0.26, 0);
  torso.scale(0.84, 0.8, 1.6);
  bodyParts.push({ geometry: torso, color: '#ffffff' });

  // Head
  const head = new THREE.IcosahedronGeometry(0.18, 0);
  head.translate(0, 0.13, -0.42);
  bodyParts.push({ geometry: head, color: '#f8fafc' });

  // Long slender needle beak
  const beak = new THREE.ConeGeometry(0.04, 0.62, 4);
  beak.rotateX(-Math.PI * 0.5);
  beak.translate(0, 0.11, -0.82);
  bodyParts.push({ geometry: beak, color: '#1e293b' });

  // Forked tail
  const tailL = new THREE.BoxGeometry(0.1, 0.035, 0.52);
  tailL.rotateY(0.2);
  tailL.translate(-0.085, -0.02, 0.56);
  bodyParts.push({ geometry: tailL, color: '#e2e8f0' });

  const tailR = new THREE.BoxGeometry(0.1, 0.035, 0.52);
  tailR.rotateY(-0.2);
  tailR.translate(0.085, -0.02, 0.56);
  bodyParts.push({ geometry: tailR, color: '#e2e8f0' });

  const body = mergeColoredParts(bodyParts);

  const buildWing = (side: -1 | 1): THREE.BufferGeometry => {
    const blade = new THREE.BoxGeometry(0.88, 0.04, 0.26);
    blade.rotateY(side * -0.18);
    blade.translate(side * 0.44, 0, 0.05);
    return mergeColoredParts([{ geometry: blade, color: '#f0fdfa' }]);
  };

  return {
    body,
    leftWing: buildWing(-1),
    rightWing: buildWing(1),
  };
}

/**
 * Low-poly River Turtle facing local -Z: domed hexagonal carapace, rim, extended head & 4 flippers.
 */
export function createRiverTurtleGeometry(): THREE.BufferGeometry {
  const parts: ColoredGeometryPart[] = [];

  // Domed hexagonal carapace
  const shellDome = new THREE.CylinderGeometry(0.24, 0.42, 0.22, 6);
  shellDome.scale(0.95, 1.0, 1.24);
  shellDome.translate(0, 0.16, 0);
  parts.push({ geometry: shellDome, color: '#4d6b3c' });

  // Shell rim
  const shellRim = new THREE.CylinderGeometry(0.44, 0.46, 0.06, 6);
  shellRim.scale(0.96, 1.0, 1.25);
  shellRim.translate(0, 0.07, 0);
  parts.push({ geometry: shellRim, color: '#3b4f2b' });

  // Extended head
  const head = new THREE.IcosahedronGeometry(0.11, 0);
  head.scale(0.9, 0.8, 1.25);
  head.translate(0, 0.12, -0.62);
  parts.push({ geometry: head, color: '#6b8e4e' });

  // Eyes
  for (const side of [-1, 1] as const) {
    const eye = new THREE.BoxGeometry(0.03, 0.03, 0.03);
    eye.translate(side * 0.075, 0.15, -0.68);
    parts.push({ geometry: eye, color: '#111827' });
  }

  // 4 angled flippers/legs
  const flipperSpecs = [
    { x: -0.38, z: -0.28, yaw: 0.45 },
    { x: 0.38, z: -0.28, yaw: -0.45 },
    { x: -0.34, z: 0.32, yaw: -0.35 },
    { x: 0.34, z: 0.32, yaw: 0.35 },
  ];
  for (const f of flipperSpecs) {
    const flipper = new THREE.BoxGeometry(0.24, 0.06, 0.14);
    flipper.rotateY(f.yaw);
    flipper.translate(f.x, 0.05, f.z);
    parts.push({ geometry: flipper, color: '#5d7c42' });
  }

  return mergeColoredParts(parts);
}

/**
 * Low-poly Jungle Capybara facing local -Z: rounded torso, blunt rectangular snout, tiny ears & 4 legs.
 */
export function createCapybaraGeometry(): THREE.BufferGeometry {
  const parts: ColoredGeometryPart[] = [];

  // Rounded barrel torso
  const torso = new THREE.BoxGeometry(0.62, 0.56, 1.12);
  torso.translate(0, 0.48, 0.05);
  parts.push({ geometry: torso, color: '#8d5b3a' });

  // Back haunch rounding
  const rump = new THREE.IcosahedronGeometry(0.32, 0);
  rump.scale(0.95, 0.85, 0.95);
  rump.translate(0, 0.46, 0.54);
  parts.push({ geometry: rump, color: '#7e5033' });

  // Characteristic blunt rectangular head & snout
  const head = new THREE.BoxGeometry(0.38, 0.34, 0.48);
  head.translate(0, 0.66, -0.64);
  parts.push({ geometry: head, color: '#845435' });

  const snout = new THREE.BoxGeometry(0.32, 0.24, 0.16);
  snout.translate(0, 0.61, -0.9);
  parts.push({ geometry: snout, color: '#4a2e1d' });

  // Tiny ears & dark eyes
  for (const side of [-1, 1] as const) {
    const ear = new THREE.BoxGeometry(0.08, 0.1, 0.06);
    ear.translate(side * 0.16, 0.86, -0.5);
    parts.push({ geometry: ear, color: '#5c3a24' });

    const eye = new THREE.BoxGeometry(0.045, 0.045, 0.045);
    eye.translate(side * 0.19, 0.72, -0.72);
    parts.push({ geometry: eye, color: '#111827' });
  }

  // 4 short legs
  const legOffsets = [
    { x: -0.2, z: -0.34 },
    { x: 0.2, z: -0.34 },
    { x: -0.2, z: 0.42 },
    { x: 0.2, z: 0.42 },
  ];
  for (const leg of legOffsets) {
    const limb = new THREE.BoxGeometry(0.14, 0.3, 0.14);
    limb.translate(leg.x, 0.15, leg.z);
    parts.push({ geometry: limb, color: '#6b432a' });
  }

  return mergeColoredParts(parts);
}

/**
 * Low-poly Riverbank Frog facing local -Z: crouched emerald body, raised eye bumps & folded hind legs.
 */
export function createFrogGeometry(): THREE.BufferGeometry {
  const parts: ColoredGeometryPart[] = [];

  // Crouched emerald body
  const body = new THREE.IcosahedronGeometry(0.22, 0);
  body.scale(1.05, 0.68, 1.25);
  body.translate(0, 0.16, 0);
  parts.push({ geometry: body, color: '#2ea44f' });

  // Pale belly
  const belly = new THREE.BoxGeometry(0.24, 0.08, 0.32);
  belly.translate(0, 0.06, -0.02);
  parts.push({ geometry: belly, color: '#d9f99d' });

  // Raised eye bumps & pupils
  for (const side of [-1, 1] as const) {
    const bump = new THREE.BoxGeometry(0.09, 0.09, 0.09);
    bump.translate(side * 0.11, 0.27, -0.15);
    parts.push({ geometry: bump, color: '#4ade80' });

    const pupil = new THREE.BoxGeometry(0.04, 0.04, 0.04);
    pupil.translate(side * 0.11, 0.28, -0.19);
    parts.push({ geometry: pupil, color: '#111827' });

    // Folded hind leg
    const hind = new THREE.BoxGeometry(0.1, 0.12, 0.24);
    hind.rotateY(side * -0.25);
    hind.translate(side * 0.21, 0.09, 0.12);
    parts.push({ geometry: hind, color: '#228b3b' });

    // Small front leg
    const front = new THREE.BoxGeometry(0.06, 0.1, 0.08);
    front.translate(side * 0.15, 0.06, -0.16);
    parts.push({ geometry: front, color: '#2ea44f' });
  }

  return mergeColoredParts(parts);
}
