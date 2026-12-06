export interface LoopStats {
  fps: number;
  frameTimeMs: number;
}

export interface GameLoopCallbacks {
  /** Runs at a fixed 60 Hz simulation step (dt = 1 / 60). */
  onFixedUpdate: (fixedDt: number) => void;
  /** Runs once per animation frame with interpolation factor alpha in [0, 1]. */
  onRender: (alpha: number, frameDt: number, stats: LoopStats) => void;
}

const FIXED_TIMESTEP = 1 / 60;
const MAX_FRAME_DT = 0.1;

/**
 * Fixed-timestep simulation loop (60 Hz) with render interpolation and smoothed FPS metrics.
 */
export class GameLoop {
  private readonly callbacks: GameLoopCallbacks;
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private accumulator = 0;
  private running = false;

  private fpsSampleFrames = 0;
  private fpsSampleTime = 0;
  private readonly stats: LoopStats = {
    fps: 60,
    frameTimeMs: 16.67,
  };

  private readonly tick = (timestamp: number): void => {
    if (!this.running) {
      return;
    }

    if (this.lastTimestamp === 0) {
      this.lastTimestamp = timestamp;
    }

    const rawDt = (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;

    // Clamp large pauses (e.g. background tab) to prevent simulation spiral of death.
    const frameDt = Math.min(Math.max(rawDt, 0), MAX_FRAME_DT);
    this.accumulator += frameDt;

    while (this.accumulator >= FIXED_TIMESTEP) {
      this.callbacks.onFixedUpdate(FIXED_TIMESTEP);
      this.accumulator -= FIXED_TIMESTEP;
    }

    this.fpsSampleFrames += 1;
    this.fpsSampleTime += rawDt;
    if (this.fpsSampleTime >= 0.25) {
      this.stats.fps = this.fpsSampleFrames / this.fpsSampleTime;
      this.stats.frameTimeMs = (this.fpsSampleTime / this.fpsSampleFrames) * 1000;
      this.fpsSampleFrames = 0;
      this.fpsSampleTime = 0;
    }

    const alpha = this.accumulator / FIXED_TIMESTEP;
    this.callbacks.onRender(alpha, frameDt, this.stats);

    this.rafId = window.requestAnimationFrame(this.tick);
  };

  constructor(callbacks: GameLoopCallbacks) {
    this.callbacks = callbacks;
  }

  public start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.lastTimestamp = 0;
    this.accumulator = 0;
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  public stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
