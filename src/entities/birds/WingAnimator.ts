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
}

/**
 * Drives two-joint wing articulation (shoulder + outer wing with phase lag),
 * cruise maintenance beats, manual flap impulses, dive-glide dihedral pose,
 * tail spread/banking, and subtle buoyant body bobbing.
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

    // 2. Glide pose angles: slight upward V-dihedral + subtle air shimmer + sleek sweep in dives.
    const shimmer = Math.sin(this.cruisePhase * 0.5) * 0.025;
    const diveFactor = state.isDiving ? THREE.MathUtils.clamp(-state.pitch / 0.65, 0, 1) : 0;
    const glideShoulder = p.glideDihedralRad + shimmer;
    const glideOuter = -0.06 - diveFactor * 0.14 + shimmer * 0.5;
    const glideSweepY = diveFactor * 0.22;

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
    const finalTwistX = flapTwistX * this.flapBlend;

    // Left wing extends along -X: positive rotation.z lifts wingtip downward?
    // Check right-hand rule around +Z: rotating (-1, 0, 0) by +theta yields (-cos, -sin, 0) -> DOWN.
    // Therefore, to lift the left wing UP (+Y), leftShoulderPivot.rotation.z must be NEGATIVE.
    // Symmetrically, to lift the right wing UP (+Y), rightShoulderPivot.rotation.z must be POSITIVE.
    this.joints.leftShoulderPivot.rotation.set(finalTwistX, -finalSweepY, -finalShoulderZ);
    this.joints.leftOuterWingPivot.rotation.set(0, -finalSweepY * 0.5, -finalOuterZ);

    this.joints.rightShoulderPivot.rotation.set(finalTwistX, finalSweepY, finalShoulderZ);
    this.joints.rightOuterWingPivot.rotation.set(0, finalSweepY * 0.5, finalOuterZ);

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
  }
}
