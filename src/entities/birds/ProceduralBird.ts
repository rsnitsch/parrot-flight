import * as THREE from 'three';
import type { FlightState } from '../../flightPhysics/FlightState.ts';
import type { BirdSpeciesConfig } from './BirdSpecies.ts';
import type { BirdRigJoints } from './WingAnimator.ts';

/**
 * Procedurally constructed colorful parrot (Scarlet Macaw in Milestone 2)
 * built entirely from Three.js primitives with articulated two-joint wings
 * and a fanned graduated tail. Faces local -Z.
 */
export class ProceduralBird {
  public readonly group = new THREE.Group();
  public readonly joints: BirdRigJoints;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  // Pre-allocated scratch objects for zero-allocation transform syncing.
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(species: Readonly<BirdSpeciesConfig>) {
    const bodyRoot = new THREE.Group();
    const leftShoulderPivot = new THREE.Group();
    const leftOuterWingPivot = new THREE.Group();
    const rightShoulderPivot = new THREE.Group();
    const rightOuterWingPivot = new THREE.Group();
    const tailPivot = new THREE.Group();

    this.joints = {
      bodyRoot,
      leftShoulderPivot,
      leftOuterWingPivot,
      rightShoulderPivot,
      rightOuterWingPivot,
      tailPivot,
      tailFeathers: [],
      tailBaseYawOffsets: [],
    };

    this.group.add(bodyRoot);
    this.group.scale.setScalar(species.scale);

    this.buildMacawMesh(species);
  }

  /**
   * Synchronizes the bird's world transform with the interpolated FlightState.
   * Uses zero heap allocations in the render hot path.
   */
  public syncTransform(state: FlightState, alpha = 1): void {
    const t = THREE.MathUtils.clamp(alpha, 0, 1);
    const x = THREE.MathUtils.lerp(state.previousPosition.x, state.position.x, t);
    const y = THREE.MathUtils.lerp(state.previousPosition.y, state.position.y, t);
    const z = THREE.MathUtils.lerp(state.previousPosition.z, state.position.z, t);

    const yaw = THREE.MathUtils.lerp(state.previousYaw, state.yaw, t);
    const pitch = THREE.MathUtils.lerp(state.previousPitch, state.pitch, t);
    const roll = THREE.MathUtils.lerp(state.previousRoll, state.roll, t);

    this.group.position.set(x, y, z);
    this.euler.set(pitch, yaw, roll, 'YXZ');
    this.group.quaternion.setFromEuler(this.euler);
  }

  public dispose(): void {
    for (const geo of this.geometries) {
      geo.dispose();
    }
    for (const mat of this.materials) {
      mat.dispose();
    }
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private buildMacawMesh(species: Readonly<BirdSpeciesConfig>): void {
    const pal = species.palette;
    const { bodyRoot } = this.joints;

    const bodyPrimaryMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: pal.bodyPrimary,
        roughness: 0.52,
        metalness: 0.04,
      }),
    );
    const bodySecondaryMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: pal.bodySecondary,
        roughness: 0.55,
        metalness: 0.03,
      }),
    );
    const wingInnerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: pal.wingInner,
        roughness: 0.48,
        metalness: 0.04,
      }),
    );
    const wingBandMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: pal.wingBand,
        roughness: 0.44,
        metalness: 0.06,
      }),
    );
    const wingPrimaryMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: pal.wingPrimary,
        roughness: 0.42,
        metalness: 0.08,
      }),
    );
    const cheekMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: pal.cheekPatch,
        roughness: 0.65,
        metalness: 0.0,
      }),
    );
    const beakUpperMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: pal.beakUpper,
        roughness: 0.28,
        metalness: 0.08,
      }),
    );
    const beakLowerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: pal.beakLower,
        roughness: 0.35,
        metalness: 0.1,
      }),
    );
    const tailPrimaryMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: pal.tailPrimary,
        roughness: 0.46,
        metalness: 0.05,
      }),
    );
    const tailAccentMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: pal.tailAccent,
        roughness: 0.42,
        metalness: 0.08,
      }),
    );
    const eyeIrisMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: pal.eyeIris,
        roughness: 0.2,
        metalness: 0.05,
      }),
    );
    const eyePupilMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#111111',
        roughness: 0.1,
        metalness: 0.2,
      }),
    );
    const eyeHighlightMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        emissive: '#ffffff',
        emissiveIntensity: 0.6,
        roughness: 0.1,
      }),
    );
    const feetMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: pal.feet,
        roughness: 0.7,
        metalness: 0.05,
      }),
    );

    // 1. Torso: streamlined scarlet body tapering toward the tail.
    const torsoGeo = this.trackGeo(new THREE.SphereGeometry(0.46, 16, 12));
    torsoGeo.scale(0.86, 0.78, 1.85);
    const torsoMesh = new THREE.Mesh(torsoGeo, bodyPrimaryMat);
    torsoMesh.position.set(0, 0, 0.05);
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    bodyRoot.add(torsoMesh);

    // Warm breast highlight beneath the front chest.
    const chestGeo = this.trackGeo(new THREE.SphereGeometry(0.36, 12, 10));
    chestGeo.scale(0.82, 0.75, 1.25);
    const chestMesh = new THREE.Mesh(chestGeo, bodySecondaryMat);
    chestMesh.position.set(0, -0.09, -0.35);
    chestMesh.castShadow = true;
    bodyRoot.add(chestMesh);

    // Blue-accented rump coverts bridging torso to tail.
    const rumpGeo = this.trackGeo(new THREE.ConeGeometry(0.28, 0.55, 8));
    rumpGeo.rotateX(Math.PI / 2);
    const rumpMesh = new THREE.Mesh(rumpGeo, tailAccentMat);
    rumpMesh.position.set(0, 0.08, 0.78);
    rumpMesh.castShadow = true;
    bodyRoot.add(rumpMesh);

    // 2. Neck & Head.
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.17, -0.82);
    bodyRoot.add(headGroup);

    const neckGeo = this.trackGeo(new THREE.CylinderGeometry(0.24, 0.31, 0.36, 10));
    neckGeo.rotateX(Math.PI / 2.4);
    const neckMesh = new THREE.Mesh(neckGeo, bodyPrimaryMat);
    neckMesh.position.set(0, -0.07, 0.18);
    neckMesh.castShadow = true;
    headGroup.add(neckMesh);

    const headGeo = this.trackGeo(new THREE.SphereGeometry(0.31, 14, 12));
    headGeo.scale(0.92, 0.94, 1.12);
    const headMesh = new THREE.Mesh(headGeo, bodyPrimaryMat);
    headMesh.castShadow = true;
    headGroup.add(headMesh);

    // Subtle crest crown tuft on top of head.
    const crownGeo = this.trackGeo(new THREE.SphereGeometry(0.18, 10, 8));
    crownGeo.scale(0.75, 0.55, 1.35);
    const crownMesh = new THREE.Mesh(crownGeo, bodySecondaryMat);
    crownMesh.position.set(0, 0.22, 0.04);
    headGroup.add(crownMesh);

    // Cream-white macaw facial cheek patches + eyes on left and right sides.
    const cheekGeo = this.trackGeo(new THREE.SphereGeometry(0.16, 10, 8));
    cheekGeo.scale(0.36, 0.72, 1.05);
    const irisGeo = this.trackGeo(new THREE.SphereGeometry(0.062, 10, 8));
    const pupilGeo = this.trackGeo(new THREE.SphereGeometry(0.042, 8, 8));
    const highlightGeo = this.trackGeo(new THREE.SphereGeometry(0.016, 6, 6));

    for (const side of [-1, 1] as const) {
      const cheek = new THREE.Mesh(cheekGeo, cheekMat);
      cheek.position.set(side * 0.23, 0.01, -0.08);
      cheek.rotation.y = side * 0.22;
      headGroup.add(cheek);

      const iris = new THREE.Mesh(irisGeo, eyeIrisMat);
      iris.position.set(side * 0.245, 0.06, -0.1);
      headGroup.add(iris);

      const pupil = new THREE.Mesh(pupilGeo, eyePupilMat);
      pupil.position.set(side * 0.272, 0.062, -0.115);
      headGroup.add(pupil);

      const highlight = new THREE.Mesh(highlightGeo, eyeHighlightMat);
      highlight.position.set(side * 0.295, 0.08, -0.13);
      headGroup.add(highlight);
    }

    // 3. Curved two-tone macaw beak (ivory upper hook + dark charcoal lower mandible).
    const upperBeakBaseGeo = this.trackGeo(new THREE.ConeGeometry(0.16, 0.34, 8));
    upperBeakBaseGeo.rotateX(-Math.PI / 2 + 0.18);
    upperBeakBaseGeo.scale(0.82, 1.05, 1);
    const upperBeakBase = new THREE.Mesh(upperBeakBaseGeo, beakUpperMat);
    upperBeakBase.position.set(0, 0.02, -0.36);
    upperBeakBase.castShadow = true;
    headGroup.add(upperBeakBase);

    const upperBeakHookGeo = this.trackGeo(new THREE.ConeGeometry(0.095, 0.26, 8));
    upperBeakHookGeo.rotateX(-Math.PI / 2 - 0.72);
    upperBeakHookGeo.scale(0.75, 1, 1);
    const upperBeakHook = new THREE.Mesh(upperBeakHookGeo, beakUpperMat);
    upperBeakHook.position.set(0, -0.075, -0.5);
    upperBeakHook.castShadow = true;
    headGroup.add(upperBeakHook);

    const lowerBeakGeo = this.trackGeo(new THREE.ConeGeometry(0.11, 0.22, 8));
    lowerBeakGeo.rotateX(-Math.PI / 2 - 0.22);
    lowerBeakGeo.scale(0.85, 0.75, 1);
    const lowerBeak = new THREE.Mesh(lowerBeakGeo, beakLowerMat);
    lowerBeak.position.set(0, -0.1, -0.34);
    headGroup.add(lowerBeak);

    // 4. Tucked feet under the belly.
    const footGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.08, 0.22));
    for (const side of [-1, 1] as const) {
      const foot = new THREE.Mesh(footGeo, feetMat);
      foot.position.set(side * 0.14, -0.32, 0.18);
      foot.rotation.x = 0.25;
      bodyRoot.add(foot);
    }

    // 5. Articulated two-joint wings (Left & Right).
    this.buildWingSide(
      -1,
      this.joints.leftShoulderPivot,
      this.joints.leftOuterWingPivot,
      wingInnerMat,
      wingBandMat,
      wingPrimaryMat,
    );
    this.buildWingSide(
      1,
      this.joints.rightShoulderPivot,
      this.joints.rightOuterWingPivot,
      wingInnerMat,
      wingBandMat,
      wingPrimaryMat,
    );

    bodyRoot.add(this.joints.leftShoulderPivot);
    bodyRoot.add(this.joints.rightShoulderPivot);

    // 6. Articulated fanned graduated tail feathers.
    this.buildTailFan(tailPrimaryMat, tailAccentMat, wingBandMat);
    bodyRoot.add(this.joints.tailPivot);
  }

  private buildWingSide(
    side: -1 | 1,
    shoulderPivot: THREE.Group,
    outerPivot: THREE.Group,
    innerMat: THREE.Material,
    bandMat: THREE.Material,
    primaryMat: THREE.Material,
  ): void {
    // Attach shoulder to upper side of torso.
    shoulderPivot.position.set(side * 0.34, 0.13, -0.14);

    // Inner wing leading red covert panel.
    const innerSpan = 1.12;
    const innerCovertGeo = this.trackGeo(new THREE.BoxGeometry(innerSpan, 0.085, 0.46));
    const innerCovert = new THREE.Mesh(innerCovertGeo, innerMat);
    innerCovert.position.set(side * (innerSpan * 0.5), 0.015, -0.08);
    innerCovert.rotation.y = -side * 0.06;
    innerCovert.castShadow = true;
    shoulderPivot.add(innerCovert);

    // Bright golden-yellow mid-wing covert band (signature Scarlet Macaw stripe).
    const yellowBandGeo = this.trackGeo(new THREE.BoxGeometry(innerSpan * 0.96, 0.065, 0.36));
    const yellowBand = new THREE.Mesh(yellowBandGeo, bandMat);
    yellowBand.position.set(side * (innerSpan * 0.52), 0.0, 0.22);
    yellowBand.rotation.y = -side * 0.08;
    yellowBand.castShadow = true;
    shoulderPivot.add(yellowBand);

    // Cobalt-blue secondary trailing feathers along the back edge of the inner wing.
    const secondaryGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.04, 0.44));
    for (let i = 0; i < 4; i++) {
      const feather = new THREE.Mesh(secondaryGeo, primaryMat);
      const frac = (i + 0.5) / 4;
      feather.position.set(side * (0.16 + frac * (innerSpan - 0.14)), -0.015, 0.44 + i * 0.015);
      feather.rotation.y = -side * (0.06 + i * 0.04);
      feather.castShadow = true;
      shoulderPivot.add(feather);
    }

    // Outer wing joint (elbow/wrist) mounted at the outer end of the inner wing.
    outerPivot.position.set(side * innerSpan, 0, 0.02);
    shoulderPivot.add(outerPivot);

    // Golden-yellow leading wrist fairing on outer wing.
    const wristGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.06, 0.28));
    const wristMesh = new THREE.Mesh(wristGeo, bandMat);
    wristMesh.position.set(side * 0.22, 0.01, -0.06);
    wristMesh.rotation.y = -side * 0.14;
    wristMesh.castShadow = true;
    outerPivot.add(wristMesh);

    // Fanned cobalt-blue primary flight feathers tapering toward the wingtip.
    const primaryConfigs = [
      { length: 1.18, width: 0.24, zOffset: -0.04, yawSweep: 0.16 },
      { length: 1.12, width: 0.23, zOffset: 0.12, yawSweep: 0.24 },
      { length: 0.98, width: 0.21, zOffset: 0.26, yawSweep: 0.34 },
      { length: 0.8, width: 0.19, zOffset: 0.37, yawSweep: 0.45 },
    ];

    for (let i = 0; i < primaryConfigs.length; i++) {
      const cfg = primaryConfigs[i];
      const featherGeo = this.trackGeo(new THREE.BoxGeometry(cfg.length, 0.036, cfg.width));
      const feather = new THREE.Mesh(featherGeo, primaryMat);
      feather.position.set(
        side * (cfg.length * 0.5),
        -i * 0.005,
        cfg.zOffset,
      );
      feather.rotation.y = -side * cfg.yawSweep;
      feather.castShadow = true;
      outerPivot.add(feather);
    }
  }

  private buildTailFan(
    primaryMat: THREE.Material,
    accentMat: THREE.Material,
    goldMat: THREE.Material,
  ): void {
    const { tailPivot, tailFeathers, tailBaseYawOffsets } = this.joints;
    tailPivot.position.set(0, 0.03, 0.82);

    // Five graduated macaw tail feathers (longest in the center).
    const featherSpecs = [
      { yaw: -0.24, length: 1.25, width: 0.16, yOffset: -0.02, mat: accentMat },
      { yaw: -0.11, length: 1.58, width: 0.18, yOffset: -0.008, mat: primaryMat },
      { yaw: 0.0, length: 1.92, width: 0.2, yOffset: 0.005, mat: primaryMat },
      { yaw: 0.11, length: 1.58, width: 0.18, yOffset: -0.008, mat: primaryMat },
      { yaw: 0.24, length: 1.25, width: 0.16, yOffset: -0.02, mat: accentMat },
    ];

    const tipGeo = this.trackGeo(new THREE.ConeGeometry(0.095, 0.32, 4));
    tipGeo.rotateX(Math.PI / 2);
    tipGeo.scale(1, 0.28, 1);

    for (let i = 0; i < featherSpecs.length; i++) {
      const spec = featherSpecs[i];
      const featherHolder = new THREE.Group();
      featherHolder.rotation.y = spec.yaw;
      featherHolder.position.y = spec.yOffset;

      const shaftGeo = this.trackGeo(new THREE.BoxGeometry(spec.width, 0.035, spec.length));
      const shaftMesh = new THREE.Mesh(shaftGeo, spec.mat);
      shaftMesh.position.set(0, 0, spec.length * 0.5);
      shaftMesh.castShadow = true;
      featherHolder.add(shaftMesh);

      // Tapered cobalt-blue feather tip (golden highlight on inner flanking feathers).
      const tipMat = i === 1 || i === 3 ? goldMat : accentMat;
      const tipMesh = new THREE.Mesh(tipGeo, tipMat);
      tipMesh.position.set(0, 0, spec.length + 0.12);
      featherHolder.add(tipMesh);

      tailPivot.add(featherHolder);
      tailFeathers.push(featherHolder);
      tailBaseYawOffsets.push(spec.yaw);
    }
  }
}
