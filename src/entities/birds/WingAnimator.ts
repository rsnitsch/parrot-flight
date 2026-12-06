import * as THREE from 'three';
import type { FlightState } from '../../flightPhysics/FlightState.ts';
import type { BirdWingAnimationParams } from './BirdSpecies.ts';

/**
 * Joint references exposed by ProceduralBird for articulation by WingAnimator.
 */
export interface BirdRigJoints {
  bodyRoot: THREE.Group;
  leftShoulderPivot: THREE.Group;
  leftOuterWingPivot: THREE.Group;
  rightShoulderPivot: THREE.Group;
  rightOuterWingPivot: THREE.Group;
  tailPivot: THREE.Group;
  tailFeathers: THREE.Object3D[];
  tailBaseYawOffsets: number[];
  /** Optional head crest pivot (used by Cockatoo to flare its yellow crest on flaps). */
  crestPivot?: THREE.Group;
  crestFeathers?: THREE.Object3D[];
  crestBasePitchOffsets?: number[];
}

/**
 * Drives two-joint wing articulation (shoulder + outer wing with phase lag),
 * cruise maintenance beats, manual flap impulses, dive-glide dihedral pose,
 * tail spread/banking, subtle buoyant body bobbing, and Cockatoo crest flaring.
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
   * Advances wing, tail, and body animation for one simulation step.
   */
  public update(state: FlightState, dt: number): void {
    const p = this.params;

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

    // Smooth blend factors for glide pose and active flap stroke.
    const targetFlapBlend = this.flapActive ? 1 : 0;
    const flapLerp = 1 - Math.exp(-16 * dt);
    this.flapBlend = THREE.MathUtils.lerp(this.flapBlend, targetFlapBlend, flapLerp);

    const wantsGlide = !this.flapActive && state.isGliding;
    const targetGlideBlend = wantsGlide ? 1 : 0;
    const glideLerp = 1 - Math.exp(-(wantsGlide ? 6.5 : 9.5) * dt);
    this.glideBlend = THREE.MathUtils.lerp(this.glideBlend, targetGlideBlend, glideLerp);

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
    // Using -sin(phase) so the initial half-cycle pushes wings strongly downward for immediate lift feel.
    const flapShoulder =
      -Math.sin(this.flapPhase) * p.flapShoulderAmplitude * this.flapStrength + 0.08;
    const flapOuter =
      -Math.sin(this.flapPhase - p.outerPhaseLag) * p.flapOuterAmplitude * this.flapStrength - 0.08;
    const flapTwistX = Math.cos(this.flapPhase) * 0.22 * this.flapStrength;

    // Blend: Cruise -> Glide -> Flap override.
    const baseShoulder = THREE.MathUtils.lerp(cruiseShoulder, glideShoulder, this.glideBlend);
    const baseOuter = THREE.MathUtils.lerp(cruiseOuter, glideOuter, this.glideBlend);

    const finalShoulderZ = THREE.MathUtils.lerp(baseShoulder, flapShoulder, this.flapBlend);
    const finalOuterZ = THREE.MathUtils.lerp(baseOuter, flapOuter, this.flapBlend);
    const finalSweepY = THREE.MathUtils.lerp(glideSweepY * this.glideBlend, 0.04, this.flapBlend);
    const finalTwistX = THREE.MathUtils.lerp(
      -diveFactor * 0.12 * this.glideBlend,
      flapTwistX,
      this.flapBlend,
    );

    // Right-hand rule:
    // - Lifting left wing (-X) UP (+Y) requires NEGATIVE rotation.z; sweeping it BACK (+Z) requires POSITIVE rotation.y.
    // - Lifting right wing (+X) UP (+Y) requires POSITIVE rotation.z; sweeping it BACK (+Z) requires NEGATIVE rotation.y.
    this.joints.leftShoulderPivot.rotation.set(finalTwistX, finalSweepY, -finalShoulderZ);
    this.joints.leftOuterWingPivot.rotation.set(0, finalSweepY * 0.6, -finalOuterZ);

    this.joints.rightShoulderPivot.rotation.set(finalTwistX, -finalSweepY, finalShoulderZ);
    this.joints.rightOuterWingPivot.rotation.set(0, -finalSweepY * 0.6, finalOuterZ);

    // 4. Subtle buoyant counter-bob on body root during wingbeats.
    const bobAmount =
      THREE.MathUtils.lerp(
        -Math.sin(this.cruisePhase) * 0.045 * (1 - this.glideBlend),
        Math.sin(this.flapPhase) * 0.11 * this.flapStrength,
        this.flapBlend,
      );
    this.joints.bodyRoot.position.y = bobAmount;

    // 5. Tail stabilizer pitch, roll into turns, and feather fan spread.
    const tailLerp = 1 - Math.exp(-8 * dt);
    const targetTailPitch = THREE.MathUtils.clamp(-state.pitch * 0.35 + this.flapBlend * 0.12, -0.3, 0.35);
    const targetTailRoll = THREE.MathUtils.clamp(state.roll * 0.28, -0.25, 0.25);
    const turnIntensity = Math.min(1, Math.abs(state.roll) / 0.6);
    const targetTailSpread = 1 + turnIntensity * 0.35 + this.flapBlend * 0.25 - diveFactor * 0.25;

    this.currentTailPitch = THREE.MathUtils.lerp(this.currentTailPitch, targetTailPitch, tailLerp);
    this.currentTailRoll = THREE.MathUtils.lerp(this.currentTailRoll, targetTailRoll, tailLerp);
    this.currentTailSpread = THREE.MathUtils.lerp(this.currentTailSpread, targetTailSpread, tailLerp);

    this.joints.tailPivot.rotation.set(this.currentTailPitch, 0, this.currentTailRoll);

    const feathers = this.joints.tailFeathers;
    const baseOffsets = this.joints.tailBaseYawOffsets;
    for (let i = 0; i < feathers.length; i++) {
      feathers[i].rotation.y = baseOffsets[i] * this.currentTailSpread;
    }

    // 6. Optional head crest articulation (Cockatoo crest flares proudly on wing flaps & climbs).
    if (this.joints.crestPivot) {
      const climbFactor = THREE.MathUtils.clamp(state.pitch / 0.5, 0, 1);
      const targetCrestRaise = THREE.MathUtils.clamp(
        0.18 + this.flapBlend * 0.82 + turnIntensity * 0.25 + climbFactor * 0.25 - diveFactor * 0.16,
        0,
        1,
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
