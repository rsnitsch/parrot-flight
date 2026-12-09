import * as THREE from 'three';
import type { FlightConfig } from '../flightPhysics/FlightConfig.ts';
import type { FlightState } from '../flightPhysics/FlightState.ts';

export interface FollowCameraConfig {
  /** Base trailing distance behind the bird in meters. */
  followDistance: number;
  /** Default elevation angle above the bird in radians. */
  baseElevationRad: number;
  /** Vertical offset of the look-at target relative to bird center. */
  lookAtHeightOffset: number;
  /** Forward look-ahead distance along the bird's heading (meters). */
  lookAheadDistance: number;
  /** Position exponential damping rate. */
  positionDamping: number;
  /** Look-at target exponential damping rate. */
  lookAtDamping: number;
  /** Right-stick horizontal orbit speed (rad/s). */
  orbitYawSpeed: number;
  /** Right-stick vertical orbit speed (rad/s). */
  orbitPitchSpeed: number;
  /** Maximum right-stick azimuth offset (rad). */
  maxOrbitYawRad: number;
  /** Minimum right-stick pitch offset (rad). */
  minOrbitPitchRad: number;
  /** Maximum right-stick pitch offset (rad). */
  maxOrbitPitchRad: number;
  /** Delay in seconds after releasing the right stick before recentering begins. */
  recenterDelay: number;
  /** Exponential damping rate when recentering the orbit offsets to zero. */
  recenterDamping: number;
  /** Minimum height clearance above groundHeight (meters). */
  minGroundClearance: number;
  /** FOV (degrees) at minimum airspeed. */
  minFov: number;
  /** FOV (degrees) at maximum airspeed. */
  maxFov: number;
  /** Exponential damping rate for FOV transitions. */
  fovDamping: number;
}

const DEFAULT_FOLLOW_CAMERA_CONFIG: Readonly<FollowCameraConfig> = {
  followDistance: 8.6,
  baseElevationRad: THREE.MathUtils.degToRad(15),
  lookAtHeightOffset: 0.55,
  lookAheadDistance: 2.2,
  positionDamping: 7.2,
  lookAtDamping: 10.5,
  orbitYawSpeed: 2.25,
  orbitPitchSpeed: 1.65,
  maxOrbitYawRad: THREE.MathUtils.degToRad(135),
  minOrbitPitchRad: THREE.MathUtils.degToRad(-25),
  maxOrbitPitchRad: THREE.MathUtils.degToRad(50),
  recenterDelay: 0.5,
  recenterDamping: 3.6,
  minGroundClearance: 1.2,
  minFov: 58,
  maxFov: 70,
  fovDamping: 4.5,
};

/**
 * Smoothly damped 3rd-person chase camera with right-stick free orbit,
 * automatic gentle recentering, subtle speed-based FOV feedback, and ground clearance.
 */
export class FollowCamera {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly config: FollowCameraConfig;

  private orbitYawOffset = 0;
  private orbitPitchOffset = 0;
  private orbitIdleTimer = 0;
  private closeBlend = 0;
  private initialized = false;
  private currentFov: number;

  // Pre-allocated scratch vectors to keep the render hot path allocation-free.
  private readonly birdPos = new THREE.Vector3();
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLookAt = new THREE.Vector3();
  private readonly smoothedLookAt = new THREE.Vector3();

  constructor(
    camera: THREE.PerspectiveCamera,
    overrides?: Partial<FollowCameraConfig>,
  ) {
    this.camera = camera;
    this.config = { ...DEFAULT_FOLLOW_CAMERA_CONFIG, ...overrides };
    this.currentFov = camera.fov;
  }

  /**
   * Updates right-stick free orbit offsets and auto-recenter timer during the fixed step.
   * When autoRecenter is false (perched), allows full unrestricted horizontal orbit.
   */
  public updateOrbit(
    orbitX: number,
    orbitY: number,
    dt: number,
    autoRecenter = true,
  ): void {
    const cfg = this.config;
    const orbitActive = Math.abs(orbitX) > 0.001 || Math.abs(orbitY) > 0.001;

    if (orbitActive) {
      const nextYaw = this.orbitYawOffset - orbitX * cfg.orbitYawSpeed * dt;
      this.orbitYawOffset = autoRecenter
        ? THREE.MathUtils.clamp(nextYaw, -cfg.maxOrbitYawRad, cfg.maxOrbitYawRad)
        : nextYaw;
      this.orbitPitchOffset = THREE.MathUtils.clamp(
        this.orbitPitchOffset + orbitY * cfg.orbitPitchSpeed * dt,
        cfg.minOrbitPitchRad,
        cfg.maxOrbitPitchRad,
      );
      this.orbitIdleTimer = 0;
    } else if (autoRecenter) {
      // Wrap arbitrary perched orbit angles into [-PI, PI] so recentering takes the shortest arc.
      if (Math.abs(this.orbitYawOffset) > Math.PI) {
        let wrapped = (this.orbitYawOffset + Math.PI) % (Math.PI * 2);
        if (wrapped < 0) wrapped += Math.PI * 2;
        this.orbitYawOffset = wrapped - Math.PI;
      }

      this.orbitIdleTimer += dt;
      if (this.orbitIdleTimer >= cfg.recenterDelay) {
        const recenterAlpha = 1 - Math.exp(-cfg.recenterDamping * dt);
        this.orbitYawOffset = THREE.MathUtils.lerp(this.orbitYawOffset, 0, recenterAlpha);
        this.orbitPitchOffset = THREE.MathUtils.lerp(this.orbitPitchOffset, 0, recenterAlpha);
        if (Math.abs(this.orbitYawOffset) < 0.0005) {
          this.orbitYawOffset = 0;
        }
        if (Math.abs(this.orbitPitchOffset) < 0.0005) {
          this.orbitPitchOffset = 0;
        }
      }
    }
  }

  /**
   * Immediately snaps the camera behind the bird without damping (used at startup).
   */
  public snapToTarget(
    state: FlightState,
    flightConfig: Readonly<FlightConfig>,
    groundHeight = 0,
  ): void {
    this.initialized = false;
    this.update(state, flightConfig, 1, 1 / 60, groundHeight);
  }

  /**
   * Smoothly updates camera position, look-at target, and speed-based FOV.
   */
  public update(
    state: FlightState,
    flightConfig: Readonly<FlightConfig>,
    alpha: number,
    frameDt: number,
    groundHeight = 0,
  ): void {
    const cfg = this.config;
    const t = THREE.MathUtils.clamp(alpha, 0, 1);
    const safeDt = Math.max(frameDt, 1 / 240);

    // Smoothly pull camera closer when walking or perched.
    const targetClose = state.mode === 'flying' ? 0 : 1;
    const closeAlpha = 1 - Math.exp(-4.5 * safeDt);
    this.closeBlend = THREE.MathUtils.lerp(this.closeBlend, targetClose, closeAlpha);

    // Interpolated bird transform.
    this.birdPos.set(
      THREE.MathUtils.lerp(state.previousPosition.x, state.position.x, t),
      THREE.MathUtils.lerp(state.previousPosition.y, state.position.y, t),
      THREE.MathUtils.lerp(state.previousPosition.z, state.position.z, t),
    );
    const yaw = THREE.MathUtils.lerp(state.previousYaw, state.yaw, t);
    const pitch = THREE.MathUtils.lerp(state.previousPitch, state.pitch, t);

    // Pull camera slightly further back at high dive/boost speeds; closer when grounded/perched.
    const speedSpan = Math.max(0.01, flightConfig.maxSpeed - flightConfig.minSpeed);
    const speedNorm =
      state.mode === 'flying'
        ? THREE.MathUtils.clamp((state.speed - flightConfig.minSpeed) / speedSpan, 0, 1)
        : 0;
    const flyingDistance = cfg.followDistance + speedNorm * 1.15;
    const closeDistance = state.mode === 'perched' ? 4.8 : 5.4;
    const dynamicDistance = THREE.MathUtils.lerp(flyingDistance, closeDistance, this.closeBlend);

    // Combine bird heading + subtle pitch follow + right-stick orbit offset.
    const totalYaw = yaw + this.orbitYawOffset;
    const pitchFollow = -pitch * 0.25;
    const totalPitch = THREE.MathUtils.clamp(
      cfg.baseElevationRad + pitchFollow + this.orbitPitchOffset,
      THREE.MathUtils.degToRad(-20),
      THREE.MathUtils.degToRad(68),
    );

    const horizDist = Math.cos(totalPitch) * dynamicDistance;
    const desiredY = Math.max(
      groundHeight + cfg.minGroundClearance,
      this.birdPos.y + Math.sin(totalPitch) * dynamicDistance,
    );

    this.desiredPos.set(
      this.birdPos.x + Math.sin(totalYaw) * horizDist,
      desiredY,
      this.birdPos.z + Math.cos(totalYaw) * horizDist,
    );

    // Reduce forward look-ahead while orbiting manually, walking, or perched.
    const orbitMagnitude = Math.min(
      1,
      Math.hypot(this.orbitYawOffset, this.orbitPitchOffset) / 0.6,
    );
    const closeLookAhead = state.mode === 'perched' ? 0 : 0.7;
    const modeLookAhead = THREE.MathUtils.lerp(
      cfg.lookAheadDistance,
      closeLookAhead,
      this.closeBlend,
    );
    const lookAhead = modeLookAhead * (1 - orbitMagnitude * 0.85);
    const forwardX = -Math.sin(yaw);
    const forwardZ = -Math.cos(yaw);

    this.desiredLookAt.set(
      this.birdPos.x + forwardX * lookAhead,
      this.birdPos.y + cfg.lookAtHeightOffset,
      this.birdPos.z + forwardZ * lookAhead,
    );

    if (!this.initialized) {
      this.camera.position.copy(this.desiredPos);
      this.smoothedLookAt.copy(this.desiredLookAt);
      this.initialized = true;
    } else {
      const posAlpha = 1 - Math.exp(-cfg.positionDamping * safeDt);
      const lookAlpha = 1 - Math.exp(-cfg.lookAtDamping * safeDt);
      this.camera.position.lerp(this.desiredPos, posAlpha);
      this.smoothedLookAt.lerp(this.desiredLookAt, lookAlpha);
    }

    // Enforce ground clearance even during fast downward transitions.
    const minCamY = groundHeight + cfg.minGroundClearance;
    if (this.camera.position.y < minCamY) {
      this.camera.position.y = minCamY;
    }

    this.camera.lookAt(this.smoothedLookAt);

    // Subtle speed-dependent FOV feedback.
    const targetFov = THREE.MathUtils.lerp(cfg.minFov, cfg.maxFov, speedNorm);
    const fovAlpha = 1 - Math.exp(-cfg.fovDamping * safeDt);
    const nextFov = THREE.MathUtils.lerp(this.currentFov, targetFov, fovAlpha);
    if (Math.abs(nextFov - this.currentFov) > 0.01) {
      this.currentFov = nextFov;
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }
  }

  /**
   * Gently orbits the camera around a front-3/4 showcase angle while the
   * Bird Select Menu is open so players can inspect each species up close.
   */
  public updateMenuPreview(
    state: FlightState,
    previewTime: number,
    frameDt: number,
    groundHeight = 0,
  ): void {
    const safeDt = Math.max(frameDt, 1 / 240);
    const birdX = state.position.x;
    const birdY = state.position.y;
    const birdZ = state.position.z;

    // Showcase the bird from the front-left / front-right 3/4 view so beak,
    // eye rings, chest, and crest are clearly visible above the bottom menu dock.
    const orbitAngle = state.yaw + Math.PI + Math.sin(previewTime * 0.42) * 0.62;
    const distance = 4.35;
    const elevation = 0.24 + Math.sin(previewTime * 0.65) * 0.06;

    const horizDist = Math.cos(elevation) * distance;
    const desiredY = Math.max(
      groundHeight + this.config.minGroundClearance,
      birdY + Math.sin(elevation) * distance + 0.15,
    );

    this.desiredPos.set(
      birdX + Math.sin(orbitAngle) * horizDist,
      desiredY,
      birdZ + Math.cos(orbitAngle) * horizDist,
    );

    // Offset look-at slightly downward so the bird sits comfortably in the upper half of the frame.
    this.desiredLookAt.set(birdX, birdY - 0.42, birdZ);

    if (!this.initialized) {
      this.camera.position.copy(this.desiredPos);
      this.smoothedLookAt.copy(this.desiredLookAt);
      this.initialized = true;
    } else {
      const alpha = 1 - Math.exp(-5.5 * safeDt);
      this.camera.position.lerp(this.desiredPos, alpha);
      this.smoothedLookAt.lerp(this.desiredLookAt, alpha);
    }

    this.camera.lookAt(this.smoothedLookAt);

    // Gently settle FOV to a flattering portrait lens angle.
    const targetFov = 54;
    const fovAlpha = 1 - Math.exp(-4.5 * safeDt);
    const nextFov = THREE.MathUtils.lerp(this.currentFov, targetFov, fovAlpha);
    if (Math.abs(nextFov - this.currentFov) > 0.01) {
      this.currentFov = nextFov;
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }
  }
}
