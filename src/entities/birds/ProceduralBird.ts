import * as THREE from 'three';
import type { FlightState } from '../../flightPhysics/FlightState.ts';
import type { BirdSpeciesConfig, BirdSpeciesId } from './BirdSpecies.ts';
import type { BirdRigJoints } from './WingAnimator.ts';

/**
 * Procedurally constructed tropical birds built entirely from Three.js primitives
 * with articulated two-joint wings, animated fanned tails, and species-specific
 * silhouettes & landmarks:
 * - Hyacinth Macaw (Blauara): deep cobalt plumage, bright yellow eye rings & lower beak lappet
 * - Scarlet Macaw (Scharlach-Ara): vivid scarlet/gold/cobalt plumage & long graduated tail
 * - Toco Toucan (Tukan): glossy black plumage, crisp white chest bib & oversized orange-yellow beak
 * - Sulphur Cockatoo (Kakadu): snowy white plumage & animated erectable yellow feather crest
 * Faces local -Z.
 */
export class ProceduralBird {
  public readonly group = new THREE.Group();
  public readonly joints: BirdRigJoints;
  public readonly speciesId: BirdSpeciesId;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  // Pre-allocated scratch object for zero-allocation transform syncing.
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(species: Readonly<BirdSpeciesConfig>) {
    this.speciesId = species.id;

    const bodyRoot = new THREE.Group();
    const headGroup = new THREE.Group();
    const leftShoulderPivot = new THREE.Group();
    const leftOuterWingPivot = new THREE.Group();
    const rightShoulderPivot = new THREE.Group();
    const rightOuterWingPivot = new THREE.Group();
    const tailPivot = new THREE.Group();

    this.joints = {
      bodyRoot,
      headGroup,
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

    this.buildBirdMesh(species);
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

  private buildBirdMesh(species: Readonly<BirdSpeciesConfig>): void {
    const pal = species.palette;
    const { bodyRoot } = this.joints;

    const bodyPrimaryMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: pal.bodyPrimary,
        roughness: species.id === 'toucan' ? 0.36 : 0.52,
        metalness: species.id === 'toucan' ? 0.12 : 0.04,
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
        roughness: 0.52,
        metalness: 0.02,
      }),
    );
    const beakUpperMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: pal.beakUpper,
        roughness: 0.26,
        metalness: 0.08,
      }),
    );
    const beakLowerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: pal.beakLower,
        roughness: 0.32,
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
        roughness: 0.22,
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
        emissiveIntensity: 0.65,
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

    // 1. Torso: streamlined bird body tapering toward the tail.
    const torsoGeo = this.trackGeo(new THREE.SphereGeometry(0.46, 16, 12));
    if (species.id === 'cockatoo') {
      torsoGeo.scale(0.88, 0.82, 1.66);
    } else if (species.id === 'toucan') {
      torsoGeo.scale(0.88, 0.8, 1.78);
    } else {
      torsoGeo.scale(0.86, 0.78, 1.85);
    }
    const torsoMesh = new THREE.Mesh(torsoGeo, bodyPrimaryMat);
    torsoMesh.position.set(0, 0, 0.05);
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    bodyRoot.add(torsoMesh);

    // Front chest / bib section (prominent snowy white bib for Toucan, warm highlight for others).
    if (species.id === 'toucan') {
      const bibGeo = this.trackGeo(new THREE.SphereGeometry(0.39, 14, 12));
      bibGeo.scale(0.86, 0.82, 1.32);
      const bibMesh = new THREE.Mesh(bibGeo, bodySecondaryMat);
      bibMesh.position.set(0, -0.05, -0.38);
      bibMesh.castShadow = true;
      bodyRoot.add(bibMesh);

      // Subtle warm orange-red lower rim framing the Toucan's white chest bib.
      const bibRimMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#f97316',
          roughness: 0.48,
        }),
      );
      const bibRimGeo = this.trackGeo(new THREE.TorusGeometry(0.28, 0.042, 8, 16, Math.PI));
      const bibRim = new THREE.Mesh(bibRimGeo, bibRimMat);
      bibRim.position.set(0, -0.22, -0.18);
      bibRim.rotation.x = Math.PI * 0.58;
      bibRim.rotation.z = Math.PI;
      bodyRoot.add(bibRim);
    } else {
      const chestGeo = this.trackGeo(new THREE.SphereGeometry(0.36, 12, 10));
      chestGeo.scale(0.82, 0.75, 1.25);
      const chestMesh = new THREE.Mesh(chestGeo, bodySecondaryMat);
      chestMesh.position.set(0, -0.09, -0.35);
      chestMesh.castShadow = true;
      bodyRoot.add(chestMesh);
    }

    // Rump coverts bridging torso to tail.
    const rumpGeo = this.trackGeo(new THREE.ConeGeometry(0.28, 0.55, 8));
    rumpGeo.rotateX(Math.PI / 2);
    const rumpMesh = new THREE.Mesh(
      rumpGeo,
      species.id === 'toucan' ? tailAccentMat : species.id === 'cockatoo' ? bodyPrimaryMat : tailAccentMat,
    );
    rumpMesh.position.set(0, species.id === 'toucan' ? -0.04 : 0.08, 0.74);
    rumpMesh.castShadow = true;
    bodyRoot.add(rumpMesh);

    // 2. Neck & Head.
    const headMat = pal.headColor
      ? this.trackMat(
          new THREE.MeshStandardMaterial({
            color: pal.headColor,
            roughness: 0.52,
            metalness: 0.04,
          }),
        )
      : bodyPrimaryMat;

    const headGroup = this.joints.headGroup;
    headGroup.position.set(0, 0.17, species.id === 'cockatoo' ? -0.74 : -0.82);
    bodyRoot.add(headGroup);

    const neckGeo = this.trackGeo(new THREE.CylinderGeometry(0.24, 0.31, 0.36, 10));
    neckGeo.rotateX(Math.PI / 2.4);
    const neckMesh = new THREE.Mesh(
      neckGeo,
      species.id === 'toucan' ? bodySecondaryMat : headMat,
    );
    neckMesh.position.set(0, -0.07, 0.18);
    neckMesh.castShadow = true;
    headGroup.add(neckMesh);

    const headGeo = this.trackGeo(new THREE.SphereGeometry(0.31, 14, 12));
    headGeo.scale(0.92, 0.94, 1.12);
    const headMesh = new THREE.Mesh(headGeo, headMat);
    headMesh.castShadow = true;
    headGroup.add(headMesh);

    // Species-specific head crown / Cockatoo articulated yellow crest / Spix's Macaw head tuft.
    if (species.id === 'cockatoo') {
      this.buildCockatooCrest(headGroup, pal.crestColor ?? '#facc15');
    } else {
      const crownGeo = this.trackGeo(new THREE.SphereGeometry(0.18, 10, 8));
      crownGeo.scale(0.75, 0.55, 1.35);
      const crownMesh = new THREE.Mesh(crownGeo, pal.headColor ? headMat : bodySecondaryMat);
      crownMesh.position.set(0, 0.22, 0.04);
      headGroup.add(crownMesh);

      if (species.id === 'spix_macaw') {
        // Playful 3-feather "Rio" head tuft sweeping up and back from the crown.
        const tuftSpecs = [
          { x: -0.04, y: 0.34, z: 0.12, rx: -0.55, rz: 0.16, len: 0.28 },
          { x: 0.0, y: 0.37, z: 0.16, rx: -0.78, rz: 0.0, len: 0.34 },
          { x: 0.04, y: 0.33, z: 0.2, rx: -1.02, rz: -0.16, len: 0.25 },
        ];
        for (const t of tuftSpecs) {
          const tuftGeo = this.trackGeo(new THREE.ConeGeometry(0.045, t.len, 6));
          tuftGeo.scale(0.65, 1, 1.15);
          const tuft = new THREE.Mesh(tuftGeo, headMat);
          tuft.position.set(t.x, t.y, t.z);
          tuft.rotation.set(t.rx, 0, t.rz);
          tuft.castShadow = true;
          headGroup.add(tuft);
        }
      }
    }

    // Facial markings, eye rings, and eyes.
    this.buildFaceAndEyes(
      headGroup,
      species.id,
      cheekMat,
      eyeIrisMat,
      eyePupilMat,
      eyeHighlightMat,
    );

    // 3. Species-specific beak.
    if (species.id === 'toucan') {
      this.buildToucanBeak(headGroup, beakUpperMat, beakLowerMat);
    } else {
      this.buildParrotBeak(
        headGroup,
        species.id,
        beakUpperMat,
        beakLowerMat,
        cheekMat,
      );
    }

    // 4. Tucked feet under the belly (articulated for ground hop/waddle).
    const footGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.08, 0.22));
    const leftFoot = new THREE.Mesh(footGeo, feetMat);
    leftFoot.position.set(-0.14, -0.32, 0.18);
    leftFoot.rotation.x = 0.25;
    bodyRoot.add(leftFoot);

    const rightFoot = new THREE.Mesh(footGeo, feetMat);
    rightFoot.position.set(0.14, -0.32, 0.18);
    rightFoot.rotation.x = 0.25;
    bodyRoot.add(rightFoot);

    this.joints.feet = [leftFoot, rightFoot];

    // 5. Articulated two-joint wings (Left & Right).
    const wingSpanScale =
      species.id === 'toucan' ? 1.07 : species.id === 'cockatoo' ? 0.94 : 1.0;

    this.buildWingSide(
      -1,
      this.joints.leftShoulderPivot,
      this.joints.leftOuterWingPivot,
      wingInnerMat,
      wingBandMat,
      wingPrimaryMat,
      wingSpanScale,
    );
    this.buildWingSide(
      1,
      this.joints.rightShoulderPivot,
      this.joints.rightOuterWingPivot,
      wingInnerMat,
      wingBandMat,
      wingPrimaryMat,
      wingSpanScale,
    );

    bodyRoot.add(this.joints.leftShoulderPivot);
    bodyRoot.add(this.joints.rightShoulderPivot);

    // 6. Articulated fanned tail tailored to species silhouette.
    this.buildTailFan(species.id, tailPrimaryMat, tailAccentMat, wingBandMat);
    bodyRoot.add(this.joints.tailPivot);
  }

  private buildFaceAndEyes(
    headGroup: THREE.Group,
    speciesId: BirdSpeciesId,
    cheekMat: THREE.Material,
    eyeIrisMat: THREE.Material,
    eyePupilMat: THREE.Material,
    eyeHighlightMat: THREE.Material,
  ): void {
    const irisGeo = this.trackGeo(new THREE.SphereGeometry(0.062, 10, 8));
    const pupilGeo = this.trackGeo(new THREE.SphereGeometry(0.042, 8, 8));
    const highlightGeo = this.trackGeo(new THREE.SphereGeometry(0.016, 6, 6));

    if (speciesId === 'hyacinth_macaw') {
      // Iconic Hyacinth Macaw bright golden-yellow bare-skin ring encircling each eye.
      const eyeRingGeo = this.trackGeo(new THREE.TorusGeometry(0.084, 0.028, 10, 18));
      for (const side of [-1, 1] as const) {
        const ring = new THREE.Mesh(eyeRingGeo, cheekMat);
        ring.position.set(side * 0.252, 0.06, -0.1);
        ring.rotation.y = side * (Math.PI * 0.5 - 0.22);
        headGroup.add(ring);

        const iris = new THREE.Mesh(irisGeo, eyePupilMat);
        iris.position.set(side * 0.254, 0.06, -0.1);
        headGroup.add(iris);

        const highlight = new THREE.Mesh(highlightGeo, eyeHighlightMat);
        highlight.position.set(side * 0.302, 0.078, -0.128);
        headGroup.add(highlight);
      }
      return;
    }

    if (speciesId === 'toucan') {
      // Crisp white throat/cheek wrap + vibrant sky-blue eye rings.
      const cheekGeo = this.trackGeo(new THREE.SphereGeometry(0.18, 10, 8));
      cheekGeo.scale(0.45, 0.76, 0.96);
      const blueRingGeo = this.trackGeo(new THREE.TorusGeometry(0.074, 0.022, 8, 16));

      for (const side of [-1, 1] as const) {
        const cheek = new THREE.Mesh(cheekGeo, cheekMat);
        cheek.position.set(side * 0.2, -0.08, -0.02);
        cheek.rotation.y = side * 0.18;
        headGroup.add(cheek);

        const eyeRing = new THREE.Mesh(blueRingGeo, eyeIrisMat);
        eyeRing.position.set(side * 0.248, 0.065, -0.1);
        eyeRing.rotation.y = side * (Math.PI * 0.5 - 0.22);
        headGroup.add(eyeRing);

        const pupil = new THREE.Mesh(pupilGeo, eyePupilMat);
        pupil.position.set(side * 0.272, 0.065, -0.115);
        headGroup.add(pupil);

        const highlight = new THREE.Mesh(highlightGeo, eyeHighlightMat);
        highlight.position.set(side * 0.295, 0.082, -0.13);
        headGroup.add(highlight);
      }
      return;
    }

    if (speciesId === 'spix_macaw') {
      // Spix's Macaw pale grey bare facial skin patches around the eyes (no yellow rings).
      const barePatchGeo = this.trackGeo(new THREE.SphereGeometry(0.145, 10, 8));
      barePatchGeo.scale(0.34, 0.56, 1.08);
      for (const side of [-1, 1] as const) {
        const patch = new THREE.Mesh(barePatchGeo, cheekMat);
        patch.position.set(side * 0.238, 0.04, -0.11);
        patch.rotation.y = side * 0.24;
        headGroup.add(patch);

        const iris = new THREE.Mesh(irisGeo, eyeIrisMat);
        iris.position.set(side * 0.248, 0.06, -0.1);
        headGroup.add(iris);

        const pupil = new THREE.Mesh(pupilGeo, eyePupilMat);
        pupil.position.set(side * 0.274, 0.062, -0.115);
        headGroup.add(pupil);

        const highlight = new THREE.Mesh(highlightGeo, eyeHighlightMat);
        highlight.position.set(side * 0.296, 0.08, -0.13);
        headGroup.add(highlight);
      }
      return;
    }

    // Scarlet Macaw & Cockatoo facial cheek patches + expressive eyes.
    const cheekGeo = this.trackGeo(new THREE.SphereGeometry(0.16, 10, 8));
    cheekGeo.scale(0.36, 0.72, 1.05);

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
  }

  private buildParrotBeak(
    headGroup: THREE.Group,
    speciesId: BirdSpeciesId,
    beakUpperMat: THREE.Material,
    beakLowerMat: THREE.Material,
    yellowSkinMat: THREE.Material,
  ): void {
    const beakScale =
      speciesId === 'cockatoo'
        ? 0.84
        : speciesId === 'hyacinth_macaw'
          ? 1.08
          : speciesId === 'spix_macaw'
            ? 0.94
            : 1.0;

    const upperBeakBaseGeo = this.trackGeo(new THREE.ConeGeometry(0.16 * beakScale, 0.34 * beakScale, 8));
    upperBeakBaseGeo.rotateX(-Math.PI / 2 + 0.18);
    upperBeakBaseGeo.scale(0.82, 1.05, 1);
    const upperBeakBase = new THREE.Mesh(upperBeakBaseGeo, beakUpperMat);
    upperBeakBase.position.set(0, 0.02, -0.35);
    upperBeakBase.castShadow = true;
    headGroup.add(upperBeakBase);

    const upperBeakHookGeo = this.trackGeo(new THREE.ConeGeometry(0.095 * beakScale, 0.26 * beakScale, 8));
    upperBeakHookGeo.rotateX(-Math.PI / 2 - 0.72);
    upperBeakHookGeo.scale(0.75, 1, 1);
    const upperBeakHook = new THREE.Mesh(upperBeakHookGeo, beakUpperMat);
    upperBeakHook.position.set(0, -0.075, -0.49);
    upperBeakHook.castShadow = true;
    headGroup.add(upperBeakHook);

    const lowerBeakGeo = this.trackGeo(new THREE.ConeGeometry(0.11 * beakScale, 0.22 * beakScale, 8));
    lowerBeakGeo.rotateX(-Math.PI / 2 - 0.22);
    lowerBeakGeo.scale(0.85, 0.75, 1);
    const lowerBeak = new THREE.Mesh(lowerBeakGeo, beakLowerMat);
    lowerBeak.position.set(0, -0.1, -0.33);
    headGroup.add(lowerBeak);

    // Hyacinth Macaw signature bright golden-yellow bare-skin patch at the base of the lower mandible.
    if (speciesId === 'hyacinth_macaw') {
      const lappetGeo = this.trackGeo(new THREE.SphereGeometry(0.088, 10, 8));
      lappetGeo.scale(0.72, 0.65, 1.45);
      for (const side of [-1, 1] as const) {
        const lappet = new THREE.Mesh(lappetGeo, yellowSkinMat);
        lappet.position.set(side * 0.115, -0.105, -0.25);
        lappet.rotation.y = side * 0.34;
        lappet.rotation.x = 0.2;
        headGroup.add(lappet);
      }

      const chinBandGeo = this.trackGeo(new THREE.TorusGeometry(0.115, 0.032, 8, 14, Math.PI));
      const chinBand = new THREE.Mesh(chinBandGeo, yellowSkinMat);
      chinBand.position.set(0, -0.115, -0.24);
      chinBand.rotation.x = Math.PI * 0.6;
      chinBand.rotation.z = Math.PI;
      headGroup.add(chinBand);
    }
  }

  /**
   * Builds the Toco Toucan's unmistakable oversized bright orange-yellow curved beak
   * with a glossy black tip.
   */
  private buildToucanBeak(
    headGroup: THREE.Group,
    beakUpperMat: THREE.Material,
    beakLowerMat: THREE.Material,
  ): void {
    const beakTipMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#111827',
        roughness: 0.22,
        metalness: 0.14,
      }),
    );

    // Main oversized upper bill arching gracefully forward.
    const mainUpperGeo = this.trackGeo(new THREE.SphereGeometry(0.24, 14, 12));
    mainUpperGeo.scale(0.62, 0.88, 2.35);
    const mainUpper = new THREE.Mesh(mainUpperGeo, beakUpperMat);
    mainUpper.position.set(0, 0.01, -0.58);
    mainUpper.rotation.x = -0.06;
    mainUpper.castShadow = true;
    headGroup.add(mainUpper);

    // Lower golden-yellow bill section creating the two-tone tropical gradient.
    const lowerBillGeo = this.trackGeo(new THREE.SphereGeometry(0.2, 12, 10));
    lowerBillGeo.scale(0.56, 0.52, 2.15);
    const lowerBill = new THREE.Mesh(lowerBillGeo, beakLowerMat);
    lowerBill.position.set(0, -0.085, -0.55);
    lowerBill.rotation.x = -0.02;
    lowerBill.castShadow = true;
    headGroup.add(lowerBill);

    // Signature dark oval patch on the curved tip of the Toucan's beak.
    const tipGeo = this.trackGeo(new THREE.ConeGeometry(0.115, 0.28, 10));
    tipGeo.rotateX(-Math.PI / 2 - 0.34);
    tipGeo.scale(0.66, 0.95, 1);
    const tipMesh = new THREE.Mesh(tipGeo, beakTipMat);
    tipMesh.position.set(0, -0.04, -1.08);
    tipMesh.castShadow = true;
    headGroup.add(tipMesh);
  }

  /**
   * Builds the Sulphur-Crested Cockatoo's articulated 5-plume yellow feather crest
   * that fans upward dramatically during wing flaps.
   */
  private buildCockatooCrest(headGroup: THREE.Group, crestHex: string): void {
    const crestMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: crestHex,
        emissive: crestHex,
        emissiveIntensity: 0.1,
        roughness: 0.44,
        metalness: 0.04,
      }),
    );

    const crestPivot = new THREE.Group();
    crestPivot.position.set(0, 0.26, -0.02);
    headGroup.add(crestPivot);

    const crestFeathers: THREE.Object3D[] = [];
    const crestBasePitchOffsets: number[] = [];

    // Five graduated arched crest plumes arranged along the crown centerline.
    const plumeSpecs = [
      { z: -0.09, length: 0.44, width: 0.075, basePitch: 0.24 },
      { z: -0.045, length: 0.54, width: 0.082, basePitch: 0.06 },
      { z: 0.0, length: 0.6, width: 0.086, basePitch: -0.14 },
      { z: 0.045, length: 0.52, width: 0.078, basePitch: -0.34 },
      { z: 0.09, length: 0.4, width: 0.068, basePitch: -0.54 },
    ];

    for (let i = 0; i < plumeSpecs.length; i++) {
      const spec = plumeSpecs[i];
      const holder = new THREE.Group();
      holder.position.set(0, 0, spec.z);
      holder.rotation.x = spec.basePitch;

      const bladeGeo = this.trackGeo(new THREE.ConeGeometry(spec.width, spec.length, 6));
      bladeGeo.scale(0.45, 1, 1.15);
      const blade = new THREE.Mesh(bladeGeo, crestMat);
      blade.position.set(0, spec.length * 0.48, 0.03);
      blade.rotation.x = -0.22;
      blade.castShadow = true;
      holder.add(blade);

      crestPivot.add(holder);
      crestFeathers.push(holder);
      crestBasePitchOffsets.push(spec.basePitch);
    }

    this.joints.crestPivot = crestPivot;
    this.joints.crestFeathers = crestFeathers;
    this.joints.crestBasePitchOffsets = crestBasePitchOffsets;
  }

  private buildWingSide(
    side: -1 | 1,
    shoulderPivot: THREE.Group,
    outerPivot: THREE.Group,
    innerMat: THREE.Material,
    bandMat: THREE.Material,
    primaryMat: THREE.Material,
    spanScale: number,
  ): void {
    // Attach shoulder to upper side of torso.
    shoulderPivot.position.set(side * 0.34, 0.13, -0.14);

    // Inner wing leading covert panel.
    const innerSpan = 1.12 * spanScale;
    const innerCovertGeo = this.trackGeo(new THREE.BoxGeometry(innerSpan, 0.085, 0.46));
    const innerCovert = new THREE.Mesh(innerCovertGeo, innerMat);
    innerCovert.position.set(side * (innerSpan * 0.5), 0.015, -0.08);
    innerCovert.rotation.y = -side * 0.06;
    innerCovert.castShadow = true;
    shoulderPivot.add(innerCovert);

    // Mid-wing covert band.
    const bandGeo = this.trackGeo(new THREE.BoxGeometry(innerSpan * 0.96, 0.065, 0.36));
    const bandMesh = new THREE.Mesh(bandGeo, bandMat);
    bandMesh.position.set(side * (innerSpan * 0.52), 0.0, 0.22);
    bandMesh.rotation.y = -side * 0.08;
    bandMesh.castShadow = true;
    shoulderPivot.add(bandMesh);

    // Secondary trailing feathers along the back edge of the inner wing.
    const secondaryGeo = this.trackGeo(new THREE.BoxGeometry(0.28 * spanScale, 0.04, 0.44));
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

    // Leading wrist fairing on outer wing.
    const wristGeo = this.trackGeo(new THREE.BoxGeometry(0.46 * spanScale, 0.06, 0.28));
    const wristMesh = new THREE.Mesh(wristGeo, bandMat);
    wristMesh.position.set(side * 0.22 * spanScale, 0.01, -0.06);
    wristMesh.rotation.y = -side * 0.14;
    wristMesh.castShadow = true;
    outerPivot.add(wristMesh);

    // Fanned primary flight feathers tapering toward the wingtip.
    const primaryConfigs = [
      { length: 1.18 * spanScale, width: 0.24, zOffset: -0.04, yawSweep: 0.16 },
      { length: 1.12 * spanScale, width: 0.23, zOffset: 0.12, yawSweep: 0.24 },
      { length: 0.98 * spanScale, width: 0.21, zOffset: 0.26, yawSweep: 0.34 },
      { length: 0.8 * spanScale, width: 0.19, zOffset: 0.37, yawSweep: 0.45 },
    ];

    for (let i = 0; i < primaryConfigs.length; i++) {
      const cfg = primaryConfigs[i];
      const featherGeo = this.trackGeo(new THREE.BoxGeometry(cfg.length, 0.036, cfg.width));
      const feather = new THREE.Mesh(featherGeo, primaryMat);
      feather.position.set(side * (cfg.length * 0.5), -i * 0.005, cfg.zOffset);
      feather.rotation.y = -side * cfg.yawSweep;
      feather.castShadow = true;
      outerPivot.add(feather);
    }
  }

  private buildTailFan(
    speciesId: BirdSpeciesId,
    primaryMat: THREE.Material,
    accentMat: THREE.Material,
    bandMat: THREE.Material,
  ): void {
    const { tailPivot, tailFeathers, tailBaseYawOffsets } = this.joints;
    tailPivot.position.set(0, 0.03, speciesId === 'cockatoo' ? 0.74 : 0.82);

    let featherSpecs: Array<{
      yaw: number;
      length: number;
      width: number;
      yOffset: number;
      mat: THREE.Material;
    }>;

    if (speciesId === 'toucan') {
      // Shorter, wider squared-off Toucan tail.
      featherSpecs = [
        { yaw: -0.22, length: 0.92, width: 0.2, yOffset: -0.015, mat: primaryMat },
        { yaw: -0.11, length: 0.98, width: 0.21, yOffset: -0.005, mat: primaryMat },
        { yaw: 0.0, length: 1.0, width: 0.22, yOffset: 0.004, mat: primaryMat },
        { yaw: 0.11, length: 0.98, width: 0.21, yOffset: -0.005, mat: primaryMat },
        { yaw: 0.22, length: 0.92, width: 0.2, yOffset: -0.015, mat: primaryMat },
      ];
    } else if (speciesId === 'cockatoo') {
      // Medium-length rounded snowy white Cockatoo fan tail with pale-lemon inner accents.
      featherSpecs = [
        { yaw: -0.3, length: 0.84, width: 0.19, yOffset: -0.02, mat: primaryMat },
        { yaw: -0.15, length: 0.98, width: 0.2, yOffset: -0.006, mat: accentMat },
        { yaw: 0.0, length: 1.06, width: 0.21, yOffset: 0.005, mat: primaryMat },
        { yaw: 0.15, length: 0.98, width: 0.2, yOffset: -0.006, mat: accentMat },
        { yaw: 0.3, length: 0.84, width: 0.19, yOffset: -0.02, mat: primaryMat },
      ];
    } else {
      // Five long graduated Macaw tail feathers (Hyacinth & Scarlet Macaw).
      featherSpecs = [
        { yaw: -0.24, length: 1.25, width: 0.16, yOffset: -0.02, mat: accentMat },
        { yaw: -0.11, length: 1.58, width: 0.18, yOffset: -0.008, mat: primaryMat },
        { yaw: 0.0, length: 1.92, width: 0.2, yOffset: 0.005, mat: primaryMat },
        { yaw: 0.11, length: 1.58, width: 0.18, yOffset: -0.008, mat: primaryMat },
        { yaw: 0.24, length: 1.25, width: 0.16, yOffset: -0.02, mat: accentMat },
      ];
    }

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

      if (speciesId === 'macaw' || speciesId === 'hyacinth_macaw' || speciesId === 'spix_macaw') {
        const tipMat =
          speciesId === 'macaw' && (i === 1 || i === 3) ? bandMat : accentMat;
        const tipMesh = new THREE.Mesh(tipGeo, tipMat);
        tipMesh.position.set(0, 0, spec.length + 0.12);
        featherHolder.add(tipMesh);
      }

      tailPivot.add(featherHolder);
      tailFeathers.push(featherHolder);
      tailBaseYawOffsets.push(spec.yaw);
    }
  }
}
