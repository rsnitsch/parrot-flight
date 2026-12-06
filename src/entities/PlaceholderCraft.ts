import * as THREE from 'three';
import type { FlightInputState } from '../input/InputTypes.ts';

/**
 * Oriented low-poly test glider used in Milestone 1 to validate steering,
 * pitch, flap impulses, and spatial orientation before the procedural parrot
 * replaces it in Milestone 2.
 */
export class PlaceholderCraft {
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3(0, 12, 0);

  public yaw = 0;
  public pitch = 0;
  public roll = 0;
  public speed = 14;

  private verticalBoost = 0;
  private flapCooldown = 0;
  private flapAnimPhase = 0;
  private flapAnimActive = false;

  private readonly leftWingPivot = new THREE.Group();
  private readonly rightWingPivot = new THREE.Group();

  // Pre-allocated scratch objects to avoid per-frame allocations in the fixed loop.
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly forward = new THREE.Vector3();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor() {
    this.buildGeometry();
    this.syncTransform();
  }

  /**
   * Advances the placeholder glider by one fixed simulation step.
   */
  public update(input: FlightInputState, dt: number, arenaHalfExtent = 185): void {
    const yawRate = 1.9;
    const maxPitch = THREE.MathUtils.degToRad(38);
    const maxRoll = THREE.MathUtils.degToRad(40);
    const cruiseSpeed = 14;
    const minSpeed = 10;
    const maxSpeed = 24;

    // Yaw turning from left stick X.
    this.yaw -= input.steer * yawRate * dt;

    // Smooth bank (roll) into turns, auto-leveling when stick is released.
    const targetRoll = -input.steer * maxRoll;
    this.roll = THREE.MathUtils.lerp(this.roll, targetRoll, 1 - Math.exp(-7 * dt));

    // Smooth pitch from left stick Y (already respects Y-invert), auto-leveling gently.
    const targetPitch = input.pitch * maxPitch;
    this.pitch = THREE.MathUtils.lerp(this.pitch, targetPitch, 1 - Math.exp(-5.5 * dt));

    // Flap impulse (A / RT / Space) adds lift and a short forward speed boost.
    if (this.flapCooldown > 0) {
      this.flapCooldown = Math.max(0, this.flapCooldown - dt);
    }

    if (input.flapJustPressed && this.flapCooldown <= 0) {
      const strength = Math.max(0.4, input.flapStrength);
      this.verticalBoost = Math.min(this.verticalBoost + 6.5 * strength, 10);
      this.speed = Math.min(this.speed + 4.5 * strength, maxSpeed);
      this.flapCooldown = 0.22;
      this.flapAnimActive = true;
      this.flapAnimPhase = 0;
    }

    // Relax speed toward cruise speed, slightly faster when diving.
    const diveBonus = Math.max(0, -Math.sin(this.pitch)) * 5;
    const desiredSpeed = THREE.MathUtils.clamp(cruiseSpeed + diveBonus, minSpeed, maxSpeed);
    this.speed = THREE.MathUtils.lerp(this.speed, desiredSpeed, 1 - Math.exp(-1.8 * dt));

    // Decay flap vertical lift smoothly.
    this.verticalBoost = THREE.MathUtils.lerp(this.verticalBoost, 0, 1 - Math.exp(-4.5 * dt));

    // Compute forward direction along local -Z rotated by yaw and pitch.
    this.euler.set(this.pitch, this.yaw, 0, 'YXZ');
    this.forward.set(0, 0, -1).applyEuler(this.euler);

    this.position.addScaledVector(this.forward, this.speed * dt);
    this.position.y += this.verticalBoost * dt;

    // Keep craft safely above the test floor with a gentle upward bounce.
    const minAltitude = 1.4;
    if (this.position.y < minAltitude) {
      this.position.y = minAltitude;
      if (this.pitch < 0.14) {
        this.pitch = 0.14;
      }
      this.verticalBoost = Math.max(this.verticalBoost, 3.2);
    }

    // Softly cap ceiling and arena bounds so the player stays inside the test area.
    this.position.y = Math.min(this.position.y, 75);
    this.position.x = THREE.MathUtils.clamp(
      this.position.x,
      -arenaHalfExtent,
      arenaHalfExtent,
    );
    this.position.z = THREE.MathUtils.clamp(
      this.position.z,
      -arenaHalfExtent,
      arenaHalfExtent,
    );

    this.updateWingAnimation(dt);
    this.syncTransform();
  }

  public dispose(): void {
    for (const geo of this.geometries) {
      geo.dispose();
    }
    for (const mat of this.materials) {
      mat.dispose();
    }
  }

  private updateWingAnimation(dt: number): void {
    let wingAngle = 0.08;

    if (this.flapAnimActive) {
      this.flapAnimPhase += dt * 15;
      wingAngle = Math.sin(this.flapAnimPhase) * 0.65;
      if (this.flapAnimPhase >= Math.PI * 2) {
        this.flapAnimActive = false;
        this.flapAnimPhase = 0;
        wingAngle = 0.08;
      }
    }

    this.leftWingPivot.rotation.z = wingAngle;
    this.rightWingPivot.rotation.z = -wingAngle;
  }

  private syncTransform(): void {
    this.group.position.copy(this.position);
    this.euler.set(this.pitch, this.yaw, this.roll, 'YXZ');
    this.group.quaternion.setFromEuler(this.euler);
  }

  private buildGeometry(): void {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#e63946',
      roughness: 0.45,
      metalness: 0.1,
    });
    const noseMat = new THREE.MeshStandardMaterial({
      color: '#ffb703',
      roughness: 0.35,
      metalness: 0.1,
    });
    const wingMat = new THREE.MeshStandardMaterial({
      color: '#219ebc',
      roughness: 0.45,
      metalness: 0.1,
    });
    const tailMat = new THREE.MeshStandardMaterial({
      color: '#ffd166',
      roughness: 0.45,
      metalness: 0.1,
    });
    this.materials.push(bodyMat, noseMat, wingMat, tailMat);

    // Fuselage aligned along Z (nose points to -Z).
    const bodyGeo = new THREE.BoxGeometry(0.75, 0.55, 2.2);
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.castShadow = true;
    this.group.add(bodyMesh);

    // Pointed nose cone at -Z so heading is unmistakable.
    const noseGeo = new THREE.ConeGeometry(0.45, 1.1, 6);
    noseGeo.rotateX(-Math.PI / 2);
    const noseMesh = new THREE.Mesh(noseGeo, noseMat);
    noseMesh.position.set(0, 0, -1.65);
    noseMesh.castShadow = true;
    this.group.add(noseMesh);

    // Left and right wings mounted on shoulder pivots for visible flap feedback.
    const wingGeo = new THREE.BoxGeometry(2.3, 0.12, 0.85);
    const leftWingMesh = new THREE.Mesh(wingGeo, wingMat);
    leftWingMesh.position.set(-1.15, 0, 0.05);
    leftWingMesh.castShadow = true;
    this.leftWingPivot.position.set(-0.35, 0.08, -0.1);
    this.leftWingPivot.add(leftWingMesh);
    this.group.add(this.leftWingPivot);

    const rightWingMesh = new THREE.Mesh(wingGeo, wingMat);
    rightWingMesh.position.set(1.15, 0, 0.05);
    rightWingMesh.castShadow = true;
    this.rightWingPivot.position.set(0.35, 0.08, -0.1);
    this.rightWingPivot.add(rightWingMesh);
    this.group.add(this.rightWingPivot);

    // Horizontal & vertical tail stabilizers at +Z.
    const tailFlatGeo = new THREE.BoxGeometry(1.3, 0.1, 0.55);
    const tailFlatMesh = new THREE.Mesh(tailFlatGeo, tailMat);
    tailFlatMesh.position.set(0, 0.05, 1.15);
    tailFlatMesh.castShadow = true;
    this.group.add(tailFlatMesh);

    const tailFinGeo = new THREE.BoxGeometry(0.12, 0.65, 0.55);
    const tailFinMesh = new THREE.Mesh(tailFinGeo, noseMat);
    tailFinMesh.position.set(0, 0.35, 1.15);
    tailFinMesh.castShadow = true;
    this.group.add(tailFinMesh);

    this.geometries.push(bodyGeo, noseGeo, wingGeo, tailFlatGeo, tailFinGeo);
  }
}
