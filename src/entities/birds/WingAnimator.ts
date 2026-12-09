import * as THREE from 'three';
import type { FlightState } from '../../flightPhysics/FlightState.ts';
import type { BirdWingAnimationParams } from './BirdSpecies.ts';

/**
 * Joint references exposed by ProceduralBird for articulation by WingAnimator.
 */
export interface BirdRigJoints {
  bodyRoot: THREE.Group;
  headGroup: THREE.Group;
  leftShoulderPivot: THREE.Group;
  leftOuterWingPivot: THREE.Group;
  rightShoulderPivot: THREE.Group;
  rightOuterWingPivot: THREE.Group;
  tailPivot: THREE.Group;
  tailFeathers: THREE.Object3D[];
  tailBaseYawOffsets: number[];
  /** Left and right foot meshes for subtle ground walking animation. */
  feet?: [THREE.Mesh, THREE.Mesh];
  /** Optional head crest pivot (used by Cockatoo to flare its yellow crest on flaps). */
  crestPivot?: THREE.Group;
  crestFeathers?: THREE.Object3D[];
  crestBasePitchOffsets?: number[];
}

/**
 * Drives two-joint wing articulation (shoulder + outer wing with phase lag),
 * cruise maintenance beats, manual flap impulses, dive-glide dihedral pose,
 * folded-wing ground/perch pose, playful ground hop/waddle, tail spread/banking,
 * subtle buoyant body bobbing, and Cockatoo crest flaring.
 */
export class WingAnimator {
  private readonly joints: BirdRigJoints;
  private params: BirdWingAnimationParams;

  private cruisePhase = 0;
  private flapPhase = 0;
  private flapActive = false;
  private flapStrength = 1;

  /** Smooth blend weights in [0, 1] for seamless transitions between poses. */
  private glideBlend = 0;
  private flapBlend = 0;
  private foldBlend = 0;
  private idleTime = 0;
  private hopPhase = 0;
  private idleHeadYaw = 0;
  private idleHeadPitch = 0;

  private currentTailSpread = 1;
  private currentTailPitch = 0;
  private currentTailRoll = 0;
  private currentCrestRaise = 0.2;

  constructor(joints: BirdRigJoints, params: BirdWingAnimationParams) {
    this.joints = joints;
    this.params = { ...params };
  }

  public setParams(params: BirdWingAnimationParams): void {
    this.params = { ...params };
  }

  /**
   * Advances wing, tail, head, feet, and body animation for one simulation step.
   */
  public update(state: FlightState, dt: number): void {
    const p = this.params;
    const isGroundedOrPerched = state.mode !== 'flying';
    this.idleTime += dt;

    // Trigger or re-energize manual flap stroke on a fresh flap impulse.
    if (state.flappedThisStep) {
      this.flapActive = true;
      this.flapPhase = 0;
      this.flapStrength = Math.max(0.55, state.lastFlapStrength);
    }

    // Advance manual flap stroke (one complete powerful downstroke + recovery cycle).
    if (this.flapActive) {
      this.flapPhase += dt * p.flapStrokeSpeed;
      if (this.flapPhase >= Math.PI * 2) {
        this.flapActive = false;
        this.flapPhase = 0;
      }
    }

    // Advance gentle cruise wingbeat (slightly faster while climbing).
    const climbSpeedBoost = Math.max(0, state.pitch) * 3.5;
    this.cruisePhase = (this.cruisePhase + dt * (p.cruiseBeatSpeed + climbSpeedBoost)) % (Math.PI * 2);

    // Smooth blend factors for glide pose, active flap stroke, and folded-wing ground/perch pose.
    const targetFlapBlend = this.flapActive && !isGroundedOrPerched ? 1 : 0;
    const flapLerp = 1 - Math.exp(-16 * dt);
    this.flapBlend = THREE.MathUtils.lerp(this.flapBlend, targetFlapBlend, flapLerp);

    const wantsGlide = !isGroundedOrPerched && !this.flapActive && state.isGliding;
    const targetGlideBlend = wantsGlide ? 1 : 0;
    const glideLerp = 1 - Math.exp(-(wantsGlide ? 6.5 : 9.5) * dt);
    this.glideBlend = THREE.MathUtils.lerp(this.glideBlend, targetGlideBlend, glideLerp);

    const targetFoldBlend = isGroundedOrPerched ? 1 : 0;
    const foldRate = isGroundedOrPerched ? 9.5 : 15.0;
    const foldLerp = 1 - Math.exp(-foldRate * dt);
    this.foldBlend = THREE.MathUtils.lerp(this.foldBlend, targetFoldBlend, foldLerp);

    // 1. Cruise maintenance beat angles (two-joint with phase lag).
    const cruiseShoulder = Math.sin(this.cruisePhase) * p.cruiseBeatAmplitude + 0.05;
    const cruiseOuter =
      Math.sin(this.cruisePhase - p.outerPhaseLag) * (p.cruiseBeatAmplitude * 0.72) - 0.04;

    // 2. Glide pose angles: pronounced upward V-dihedral + sleek backward sweep in dives.
    const shimmer = Math.sin(this.cruisePhase * 0.5) * 0.02;
    const diveFactor = state.isDiving ? THREE.MathUtils.clamp(-state.pitch / 0.55, 0, 1) : 0;
    const glideShoulder = p.glideDihedralRad + diveFactor * 0.2 + shimmer;
    const glideOuter = 0.12 + diveFactor * 0.16 + shimmer * 0.5;
    const glideSweepY = 0.08 + diveFactor * 0.32;

    // 3. Powerful manual flap stroke angles (starts with an energetic downstroke).
    const flapShoulder =
      -Math.sin(this.flapPhase) * p.flapShoulderAmplitude * this.flapStrength + 0.08;
    const flapOuter =
      -Math.sin(this.flapPhase - p.outerPhaseLag) * p.flapOuterAmplitude * this.flapStrength - 0.08;
    const flapTwistX = Math.cos(this.flapPhase) * 0.22 * this.flapStrength;

    // Blend: Cruise -> Glide -> Flap override -> Folded ground/perch tuck.
    const baseShoulder = THREE.MathUtils.lerp(cruiseShoulder, glideShoulder, this.glideBlend);
    const baseOuter = THREE.MathUtils.lerp(cruiseOuter, glideOuter, this.glideBlend);

    const flightShoulderZ = THREE.MathUtils.lerp(baseShoulder, flapShoulder, this.flapBlend);
    const flightOuterZ = THREE.MathUtils.lerp(baseOuter, flapOuter, this.flapBlend);
    const flightSweepY = THREE.MathUtils.lerp(glideSweepY * this.glideBlend, 0.04, this.flapBlend);
    const flightTwistX = THREE.MathUtils.lerp(
      -diveFactor * 0.12 * this.glideBlend,
      flapTwistX,
      this.flapBlend,
    );

    // Folded-wing pose: sweep shoulders neatly back along +Z and tuck close to torso flanks.
    const foldedShoulderZ = -0.34;
    const foldedOuterZ = -0.18;
    const foldedSweepY = 1.34;
    const foldedOuterSweepY = 0.42;
    const foldedTwistX = 0.14;

    const finalShoulderZ = THREE.MathUtils.lerp(flightShoulderZ, foldedShoulderZ, this.foldBlend);
    const finalOuterZ = THREE.MathUtils.lerp(flightOuterZ, foldedOuterZ, this.foldBlend);
    const finalSweepY = THREE.MathUtils.lerp(flightSweepY, foldedSweepY, this.foldBlend);
    const finalOuterSweepY = THREE.MathUtils.lerp(
      flightSweepY * 0.6,
      foldedOuterSweepY,
      this.foldBlend,
    );
    const finalTwistX = THREE.MathUtils.lerp(flightTwistX, foldedTwistX, this.foldBlend);

    // Compact outer wing span subtly when tucked so all 5 species fold cleanly against torso.
    const outerWingScaleX = THREE.MathUtils.lerp(1.0, 0.56, this.foldBlend);
    this.joints.leftOuterWingPivot.scale.set(outerWingScaleX, 1, 1);
    this.joints.rightOuterWingPivot.scale.set(outerWingScaleX, 1, 1);

    // Right-hand rule:
    // - Lifting left wing (-X) UP (+Y) requires NEGATIVE rotation.z; sweeping it BACK (+Z) requires POSITIVE rotation.y.
    // - Lifting right wing (+X) UP (+Y) requires POSITIVE rotation.z; sweeping it BACK (+Z) requires NEGATIVE rotation.y.
    this.joints.leftShoulderPivot.rotation.set(finalTwistX, finalSweepY, -finalShoulderZ);
    this.joints.leftOuterWingPivot.rotation.set(0, finalOuterSweepY, -finalOuterZ);

    this.joints.rightShoulderPivot.rotation.set(finalTwistX, -finalSweepY, finalShoulderZ);
    this.joints.rightOuterWingPivot.rotation.set(0, -finalOuterSweepY, finalOuterZ);

    // 4. Body root motion: buoyant flight counter-bob, idle breathing, and ground hop/waddle.
    const flightBob = THREE.MathUtils.lerp(
      -Math.sin(this.cruisePhase) * 0.045 * (1 - this.glideBlend),
      Math.sin(this.flapPhase) * 0.11 * this.flapStrength,
      this.flapBlend,
    );

    let hopArc = 0;
    let waddleRoll = 0;
    let waddlePitch = 0;
    const isWalkingMoving = state.mode === 'walking' && state.groundSpeed > 0.12;
    if (isWalkingMoving) {
      this.hopPhase = (this.hopPhase + dt * (4.5 + state.groundSpeed * 2.2)) % (Math.PI * 2);
      const moveIntensity = THREE.MathUtils.clamp(state.groundSpeed / 4.2, 0.25, 1);
      hopArc = Math.abs(Math.sin(this.hopPhase)) * 0.16 * moveIntensity;
      waddleRoll = Math.sin(this.hopPhase) * 0.11 * moveIntensity;
      waddlePitch = Math.sin(this.hopPhase * 2) * 0.06 * moveIntensity;
    }

    const breathingBob = Math.sin(this.idleTime * 2.6) * 0.018;
    const moveIntensity = isWalkingMoving
      ? THREE.MathUtils.clamp(state.groundSpeed / 4.2, 0.25, 1)
      : 0;

    // Upright parrot posture: proud ~35 deg pitch when perched, ~29 deg when standing/walking.
    const baseUprightPitch =
      state.mode === 'perched' ? 0.62 : 0.5 - moveIntensity * 0.08;
    const uprightPitch = baseUprightPitch * this.foldBlend;

    const groundBodyY = 0.12 + breathingBob + hopArc;
    this.joints.bodyRoot.position.y = THREE.MathUtils.lerp(flightBob, groundBodyY, this.foldBlend);
    this.joints.bodyRoot.rotation.set(
      uprightPitch + waddlePitch * this.foldBlend,
      0,
      waddleRoll * this.foldBlend,
    );

    // Alternating small foot steps while walking; counter-pitched so feet stay flat on ground/branch.
    if (this.joints.feet) {
      const [leftFoot, rightFoot] = this.joints.feet;
      const footLiftLeft = isWalkingMoving ? Math.max(0, Math.sin(this.hopPhase)) * 0.07 : 0;
      const footLiftRight = isWalkingMoving ? Math.max(0, -Math.sin(this.hopPhase)) * 0.07 : 0;
      const footStrideLeft = isWalkingMoving ? Math.sin(this.hopPhase) * 0.06 : 0;
      const footStrideRight = isWalkingMoving ? -Math.sin(this.hopPhase) * 0.06 : 0;
      const standFootY = THREE.MathUtils.lerp(-0.32, -0.4, this.foldBlend);
      const standFootZ = THREE.MathUtils.lerp(0.18, 0.04, this.foldBlend);
      const standFootPitch = THREE.MathUtils.lerp(0.25, -baseUprightPitch, this.foldBlend);

      leftFoot.position.set(-0.14, standFootY + footLiftLeft, standFootZ + footStrideLeft);
      leftFoot.rotation.x = standFootPitch - footLiftLeft * 2.5;
      rightFoot.position.set(0.14, standFootY + footLiftRight, standFootZ + footStrideRight);
      rightFoot.rotation.x = standFootPitch - footLiftRight * 2.5;
    }

    // 5. Organic idle head movement & perched look-around (counter-pitched to stay level).
    const idleHeadCycle = Math.sin(this.idleTime * 0.85) * Math.sin(this.idleTime * 0.37);
    const targetIdleHeadYaw = isGroundedOrPerched
      ? idleHeadCycle * 0.28 + state.headLookYaw
      : 0;
    const targetIdleHeadPitch = isGroundedOrPerched
      ? -baseUprightPitch * 0.78 + Math.sin(this.idleTime * 1.1) * 0.06 + state.headLookPitch
      : 0;
    const headLerp = 1 - Math.exp(-7 * dt);
    this.idleHeadYaw = THREE.MathUtils.lerp(this.idleHeadYaw, targetIdleHeadYaw, headLerp);
    this.idleHeadPitch = THREE.MathUtils.lerp(this.idleHeadPitch, targetIdleHeadPitch, headLerp);
    this.joints.headGroup.rotation.set(this.idleHeadPitch, this.idleHeadYaw, 0);

    // 6. Tail stabilizer pitch, roll into turns, and feather fan spread.
    const tailLerp = 1 - Math.exp(-8 * dt);
    const flightTailPitch = THREE.MathUtils.clamp(
      -state.pitch * 0.35 + this.flapBlend * 0.12,
      -0.3,
      0.35,
    );
    const idleTailPitch = -0.08 + Math.sin(this.idleTime * 1.7) * 0.04;
    const targetTailPitch = THREE.MathUtils.lerp(flightTailPitch, idleTailPitch, this.foldBlend);

    const flightTailRoll = THREE.MathUtils.clamp(state.roll * 0.28, -0.25, 0.25);
    const idleTailSway = Math.sin(this.idleTime * 1.3) * 0.05;
    const targetTailRoll = THREE.MathUtils.lerp(flightTailRoll, idleTailSway, this.foldBlend);

    const turnIntensity = Math.min(1, Math.abs(state.roll) / 0.6);
    const flightTailSpread =
      1 + turnIntensity * 0.35 + this.flapBlend * 0.25 - diveFactor * 0.25;
    const targetTailSpread = THREE.MathUtils.lerp(flightTailSpread, 0.62, this.foldBlend);

    this.currentTailPitch = THREE.MathUtils.lerp(this.currentTailPitch, targetTailPitch, tailLerp);
    this.currentTailRoll = THREE.MathUtils.lerp(this.currentTailRoll, targetTailRoll, tailLerp);
    this.currentTailSpread = THREE.MathUtils.lerp(
      this.currentTailSpread,
      targetTailSpread,
      tailLerp,
    );

    this.joints.tailPivot.rotation.set(this.currentTailPitch, 0, this.currentTailRoll);

    const feathers = this.joints.tailFeathers;
    const baseOffsets = this.joints.tailBaseYawOffsets;
    for (let i = 0; i < feathers.length; i++) {
      feathers[i].rotation.y = baseOffsets[i] * this.currentTailSpread;
    }

    // 7. Optional head crest articulation (Cockatoo crest flares proudly on wing flaps & climbs).
    if (this.joints.crestPivot) {
      const climbFactor = THREE.MathUtils.clamp(state.pitch / 0.5, 0, 1);
      const flightCrestRaise = THREE.MathUtils.clamp(
        0.18 + this.flapBlend * 0.82 + turnIntensity * 0.25 + climbFactor * 0.25 - diveFactor * 0.16,
        0,
        1,
      );
      const targetCrestRaise = THREE.MathUtils.lerp(
        flightCrestRaise,
        0.24 + Math.sin(this.idleTime * 1.4) * 0.06,
        this.foldBlend,
      );
      const crestRate = targetCrestRaise > this.currentCrestRaise ? 14 : 4.2;
      const crestAlpha = 1 - Math.exp(-crestRate * dt);
      this.currentCrestRaise = THREE.MathUtils.lerp(
        this.currentCrestRaise,
        targetCrestRaise,
        crestAlpha,
      );

      // Rotate crest pivot forward/upward around local X as it erects.
      this.joints.crestPivot.rotation.x = THREE.MathUtils.lerp(
        -0.55,
        0.22,
        this.currentCrestRaise,
      );

      const crestFeathers = this.joints.crestFeathers;
      const crestOffsets = this.joints.crestBasePitchOffsets;
      if (crestFeathers && crestOffsets) {
        const fanScale = THREE.MathUtils.lerp(0.55, 1.38, this.currentCrestRaise);
        for (let i = 0; i < crestFeathers.length; i++) {
          crestFeathers[i].rotation.x = crestOffsets[i] * fanScale;
        }
      }
    }
  }

  /**
   * Triggers a single expressive flap stroke (used for live Bird Select previews).
   */
  public triggerPreviewFlap(strength = 0.9): void {
    this.flapActive = true;
    this.flapPhase = 0;
    this.flapStrength = THREE.MathUtils.clamp(strength, 0.55, 1);
  }
}
