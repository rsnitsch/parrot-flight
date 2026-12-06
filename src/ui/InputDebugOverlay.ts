import type { LoopStats } from '../engine/GameLoop.ts';
import type { RenderStats } from '../engine/Renderer.ts';
import type { FlightInputState } from '../input/InputTypes.ts';

export interface DebugOverlayCallbacks {
  onToggleInvertY: () => void;
  initialVisible?: boolean;
}

const STICK_CANVAS_SIZE = 96;

/**
 * Compact real-time debug overlay for Milestone 1 controller verification:
 * - 2D Left & Right Stick crosshairs with drawn 0.15 radial deadzone
 * - Raw vs. filtered axis readouts
 * - A button, Space key, and analog RT trigger bar (with 0.25 threshold marker)
 * - Active input device, gamepad connection info, Y-invert status
 * - Live FPS, frame time, draw calls, and triangle count
 */
export class InputDebugOverlay {
  private readonly root: HTMLDivElement;
  private readonly leftCanvas: HTMLCanvasElement;
  private readonly rightCanvas: HTMLCanvasElement;
  private readonly leftCtx: CanvasRenderingContext2D | null;
  private readonly rightCtx: CanvasRenderingContext2D | null;

  private readonly leftValuesEl: HTMLElement;
  private readonly rightValuesEl: HTMLElement;
  private readonly deviceBadgeEl: HTMLElement;
  private readonly gamepadInfoEl: HTMLElement;
  private readonly buttonAEl: HTMLElement;
  private readonly spaceKeyEl: HTMLElement;
  private readonly rtFillEl: HTMLElement;
  private readonly rtValueEl: HTMLElement;
  private readonly invertBtnEl: HTMLButtonElement;
  private readonly perfEl: HTMLElement;

  private visible: boolean;

  constructor(container: HTMLElement, callbacks: DebugOverlayCallbacks) {
    this.visible = callbacks.initialVisible ?? true;
    this.root = document.createElement('div');
    this.root.style.cssText = [
      `display: ${this.visible ? 'block' : 'none'}`,
      'position: fixed',
      'top: 12px',
      'left: 12px',
      'z-index: 100',
      'width: 312px',
      'padding: 12px 14px',
      'border-radius: 10px',
      'background: rgba(11, 22, 34, 0.84)',
      'backdrop-filter: blur(8px)',
      'border: 1px solid rgba(255, 255, 255, 0.14)',
      'color: #e9f1f7',
      'font-size: 12px',
      'line-height: 1.4',
      'box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35)',
    ].join(';');

    this.root.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <strong style="font-size:13px;letter-spacing:0.3px;">Parrot Flight · Input Debug</strong>
        <span data-role="device-badge" style="padding:2px 7px;border-radius:999px;font-size:11px;font-weight:600;background:#1f4e79;color:#d6eeff;">KEYBOARD</span>
      </div>

      <div data-role="gamepad-info" style="font-size:11px;color:#9bb6cc;margin-bottom:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
        Gamepad: Not connected (press any button)
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
        <div style="text-align:center;">
          <div style="font-size:11px;color:#b8cde0;margin-bottom:4px;">Left Stick (Steer/Pitch)</div>
          <canvas data-role="left-stick" width="${STICK_CANVAS_SIZE}" height="${STICK_CANVAS_SIZE}" style="display:block;margin:0 auto;border-radius:8px;background:rgba(255,255,255,0.04);"></canvas>
          <div data-role="left-values" style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10.5px;margin-top:4px;color:#cfe2f2;"></div>
        </div>
        <div style="text-align:center;">
          <div style="font-size:11px;color:#b8cde0;margin-bottom:4px;">Right Stick (Camera)</div>
          <canvas data-role="right-stick" width="${STICK_CANVAS_SIZE}" height="${STICK_CANVAS_SIZE}" style="display:block;margin:0 auto;border-radius:8px;background:rgba(255,255,255,0.04);"></canvas>
          <div data-role="right-values" style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10.5px;margin-top:4px;color:#cfe2f2;"></div>
        </div>
      </div>

      <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">
        <span data-role="btn-a" style="padding:2px 8px;border-radius:6px;font-weight:700;font-size:11px;background:rgba(255,255,255,0.08);color:#8fa6ba;">A</span>
        <span data-role="btn-space" style="padding:2px 8px;border-radius:6px;font-weight:700;font-size:11px;background:rgba(255,255,255,0.08);color:#8fa6ba;">SPACE</span>
        <div style="flex:1;position:relative;height:16px;border-radius:6px;background:rgba(255,255,255,0.08);overflow:hidden;">
          <div data-role="rt-fill" style="height:100%;width:0%;background:#06d6a0;transition:width 30ms linear;"></div>
          <div style="position:absolute;left:25%;top:0;bottom:0;width:1px;background:rgba(255,209,102,0.8);" title="RT threshold 0.25"></div>
          <span data-role="rt-value" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;color:#ffffff;">RT 0.00</span>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.1);">
        <span>Y-Axis (Stick Up):</span>
        <button data-role="invert-btn" type="button" style="cursor:pointer;border:1px solid rgba(255,255,255,0.22);background:rgba(255,255,255,0.08);color:#fff;padding:2px 8px;border-radius:6px;font-size:11px;font-weight:600;">
          Direct (Climb)
        </button>
      </div>

      <div data-role="perf" style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:#a8e6cf;padding-top:6px;border-top:1px solid rgba(255,255,255,0.1);">
        60 FPS · 16.7 ms · 0 calls
      </div>

      <div style="margin-top:6px;font-size:10.5px;color:#8aa4ba;">
        WASD/Arrows: Fly · Space/A/RT: Flap · IJKL/QE/R-Stick: Cam · V/Y: Invert Y · H/X: Hitboxes · F3/View: Hide
      </div>
    `;

    container.appendChild(this.root);

    this.leftCanvas = this.query<HTMLCanvasElement>('[data-role="left-stick"]');
    this.rightCanvas = this.query<HTMLCanvasElement>('[data-role="right-stick"]');
    this.leftCtx = this.leftCanvas.getContext('2d');
    this.rightCtx = this.rightCanvas.getContext('2d');
    this.leftValuesEl = this.query('[data-role="left-values"]');
    this.rightValuesEl = this.query('[data-role="right-values"]');
    this.deviceBadgeEl = this.query('[data-role="device-badge"]');
    this.gamepadInfoEl = this.query('[data-role="gamepad-info"]');
    this.buttonAEl = this.query('[data-role="btn-a"]');
    this.spaceKeyEl = this.query('[data-role="btn-space"]');
    this.rtFillEl = this.query('[data-role="rt-fill"]');
    this.rtValueEl = this.query('[data-role="rt-value"]');
    this.invertBtnEl = this.query<HTMLButtonElement>('[data-role="invert-btn"]');
    this.perfEl = this.query('[data-role="perf"]');

    this.invertBtnEl.addEventListener('click', () => {
      callbacks.onToggleInvertY();
    });
  }

  public toggleVisible(): void {
    this.visible = !this.visible;
    this.root.style.display = this.visible ? 'block' : 'none';
  }

  public update(
    input: FlightInputState,
    loopStats: LoopStats,
    renderStats: RenderStats,
  ): void {
    if (!this.visible) {
      return;
    }

    const { debug } = input;

    // Active device badge.
    if (input.activeDevice === 'gamepad') {
      this.deviceBadgeEl.textContent = 'GAMEPAD';
      this.deviceBadgeEl.style.background = '#1b7a58';
      this.deviceBadgeEl.style.color = '#dcffef';
    } else {
      this.deviceBadgeEl.textContent = 'KEYBOARD';
      this.deviceBadgeEl.style.background = '#1f4e79';
      this.deviceBadgeEl.style.color = '#d6eeff';
    }

    // Connected controller summary.
    if (debug.gamepadConnected) {
      this.gamepadInfoEl.textContent = `Pad: ${debug.gamepadId} (${debug.gamepadMapping})`;
      this.gamepadInfoEl.style.color = '#9de8c7';
    } else {
      this.gamepadInfoEl.textContent = 'Pad: Not connected (press any button to wake)';
      this.gamepadInfoEl.style.color = '#9bb6cc';
    }

    // Draw 2D stick reticles with deadzone rings.
    this.drawStick(
      this.leftCtx,
      debug.leftRaw.x,
      debug.leftRaw.y,
      debug.leftFiltered.x,
      debug.leftFiltered.y,
      input.deadzone,
    );
    this.drawStick(
      this.rightCtx,
      debug.rightRaw.x,
      debug.rightRaw.y,
      debug.rightFiltered.x,
      debug.rightFiltered.y,
      input.deadzone,
    );

    this.leftValuesEl.innerHTML =
      `raw ${this.fmt(debug.leftRaw.x)}, ${this.fmt(debug.leftRaw.y)}<br>` +
      `out ${this.fmt(debug.leftFiltered.x)}, ${this.fmt(debug.leftFiltered.y)}`;
    this.rightValuesEl.innerHTML =
      `raw ${this.fmt(debug.rightRaw.x)}, ${this.fmt(debug.rightRaw.y)}<br>` +
      `out ${this.fmt(debug.rightFiltered.x)}, ${this.fmt(debug.rightFiltered.y)}`;

    // Button A, Space, and analog RT bar.
    this.setPillActive(this.buttonAEl, debug.buttonA, '#06d6a0');
    this.setPillActive(this.spaceKeyEl, debug.spaceKey, '#4cc9f0');

    const rtPct = Math.round(Math.max(0, Math.min(1, debug.triggerRT)) * 100);
    this.rtFillEl.style.width = `${rtPct}%`;
    this.rtFillEl.style.background = debug.triggerRT >= 0.25 ? '#06d6a0' : '#ffd166';
    this.rtValueEl.textContent = `RT ${debug.triggerRT.toFixed(2)}`;

    // Y-axis inversion status.
    this.invertBtnEl.textContent = input.invertY ? 'Inverted (Dive)' : 'Direct (Climb)';
    this.invertBtnEl.style.background = input.invertY
      ? 'rgba(239, 71, 111, 0.32)'
      : 'rgba(6, 214, 160, 0.24)';

    // Performance metrics.
    this.perfEl.textContent =
      `${Math.round(loopStats.fps)} FPS · ${loopStats.frameTimeMs.toFixed(1)} ms · ` +
      `${renderStats.calls} calls · ${renderStats.triangles} tris`;
  }

  public dispose(): void {
    this.root.remove();
  }

  private drawStick(
    ctx: CanvasRenderingContext2D | null,
    rawX: number,
    rawY: number,
    filteredX: number,
    filteredY: number,
    deadzone: number,
  ): void {
    if (!ctx) {
      return;
    }

    const size = STICK_CANVAS_SIZE;
    const center = size / 2;
    const radius = size / 2 - 8;

    ctx.clearRect(0, 0, size, size);

    // Outer unit circle.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(center, center, radius, 0, Math.PI * 2);
    ctx.stroke();

    // Crosshair lines.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.beginPath();
    ctx.moveTo(center - radius, center);
    ctx.lineTo(center + radius, center);
    ctx.moveTo(center, center - radius);
    ctx.lineTo(center, center + radius);
    ctx.stroke();

    // Deadzone circle (default 0.15).
    const dzRadius = radius * deadzone;
    ctx.fillStyle = 'rgba(255, 209, 102, 0.14)';
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.75)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(center, center, dzRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Raw stick position (amber dot).
    const rawPxX = center + Math.max(-1, Math.min(1, rawX)) * radius;
    const rawPxY = center + Math.max(-1, Math.min(1, rawY)) * radius;
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(rawPxX, rawPxY, 3, 0, Math.PI * 2);
    ctx.fill();

    // Filtered stick vector + dot (mint green).
    const filtPxX = center + Math.max(-1, Math.min(1, filteredX)) * radius;
    const filtPxY = center + Math.max(-1, Math.min(1, filteredY)) * radius;
    ctx.strokeStyle = '#06d6a0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(center, center);
    ctx.lineTo(filtPxX, filtPxY);
    ctx.stroke();

    ctx.fillStyle = '#06d6a0';
    ctx.beginPath();
    ctx.arc(filtPxX, filtPxY, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  private setPillActive(el: HTMLElement, active: boolean, activeColor: string): void {
    el.style.background = active ? activeColor : 'rgba(255,255,255,0.08)';
    el.style.color = active ? '#071923' : '#8fa6ba';
  }

  private fmt(value: number): string {
    const fixed = value.toFixed(2);
    return value >= 0 ? `+${fixed}` : fixed;
  }

  private query<T extends HTMLElement>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`Missing overlay element: ${selector}`);
    }
    return el;
  }
}
