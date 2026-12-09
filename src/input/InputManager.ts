import { GamepadReader } from './GamepadReader.ts';
import { KeyboardReader } from './KeyboardReader.ts';
import type { ActiveInputDevice, FlightInputState, InputConfig } from './InputTypes.ts';
import {
  applyRadialDeadzone,
  applyTriggerThreshold,
  mapPitchAxis,
} from './deadzone.ts';

const INVERT_Y_STORAGE_KEY = 'parrot-flight.invertY';

const DEFAULT_CONFIG: InputConfig = {
  leftDeadzone: 0.15,
  rightDeadzone: 0.15,
  triggerThreshold: 0.25,
  invertY: false,
};

/**
 * Merges gamepad and keyboard inputs, applies radial deadzones, handles
 * automatic active-device switching, Y-axis inversion persistence, and
 * rising-edge detection for discrete actions.
 */
export class InputManager {
  private readonly gamepadReader: GamepadReader;
  private readonly keyboardReader: KeyboardReader;
  private readonly config: InputConfig;

  private activeDevice: ActiveInputDevice = 'keyboard';
  private prevFlapPressed = false;
  private prevLandPressed = false;
  private prevInvertYHeld = false;
  private prevDebugHeld = false;
  private prevHitboxHeld = false;
  private prevMenuHeld = false;
  private prevMuteHeld = false;
  private prevConfirmHeld = false;
  private prevCancelHeld = false;

  // Menu navigation repeat state for smooth D-Pad / Left-Stick / Keyboard browsing.
  private prevNavX: -1 | 0 | 1 = 0;
  private prevNavY: -1 | 0 | 1 = 0;
  private nextNavXRepeatMs = 0;
  private nextNavYRepeatMs = 0;

  private readonly state: FlightInputState;

  constructor(partialConfig?: Partial<InputConfig>) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...partialConfig,
    };

    if (partialConfig?.invertY === undefined) {
      this.config.invertY = this.loadInvertYPreference();
    }

    this.gamepadReader = new GamepadReader();
    this.keyboardReader = new KeyboardReader();

    this.state = {
      steer: 0,
      pitch: 0,
      moveForward: 0,
      cameraOrbitX: 0,
      cameraOrbitY: 0,
      flapPressed: false,
      flapJustPressed: false,
      flapStrength: 0,
      brakePressed: false,
      brakeStrength: 0,
      landPressed: false,
      landJustPressed: false,
      toggleInvertYJustPressed: false,
      toggleDebugJustPressed: false,
      toggleHitboxesJustPressed: false,
      toggleMenuJustPressed: false,
      toggleMuteJustPressed: false,
      menuConfirmJustPressed: false,
      menuCancelJustPressed: false,
      menuNavX: 0,
      menuNavY: 0,
      activeDevice: this.activeDevice,
      invertY: this.config.invertY,
      deadzone: this.config.leftDeadzone,
      debug: {
        leftRaw: { x: 0, y: 0 },
        leftFiltered: { x: 0, y: 0, magnitude: 0 },
        rightRaw: { x: 0, y: 0 },
        rightFiltered: { x: 0, y: 0, magnitude: 0 },
        buttonA: false,
        buttonB: false,
        triggerLT: 0,
        triggerRT: 0,
        spaceKey: false,
        gamepadConnected: false,
        gamepadId: '',
        gamepadMapping: '',
      },
    };
  }

  /**
   * Polls all connected input sources and updates the reusable FlightInputState.
   */
  public poll(): FlightInputState {
    const gp = this.gamepadReader.poll();
    const kb = this.keyboardReader.poll();

    const gpLeftFiltered = applyRadialDeadzone(
      gp.leftRawX,
      gp.leftRawY,
      this.config.leftDeadzone,
    );
    const gpRightFiltered = applyRadialDeadzone(
      gp.rightRawX,
      gp.rightRawY,
      this.config.rightDeadzone,
    );
    const ltResult = applyTriggerThreshold(gp.triggerLT, this.config.triggerThreshold);
    const rtResult = applyTriggerThreshold(gp.triggerRT, this.config.triggerThreshold);

    const gamepadHasActivity =
      gp.connected &&
      (gpLeftFiltered.magnitude > 0 ||
        gpRightFiltered.magnitude > 0 ||
        gp.buttonA ||
        gp.buttonB ||
        ltResult.pressed ||
        rtResult.pressed ||
        gp.buttonX ||
        gp.buttonY ||
        gp.buttonLB ||
        gp.buttonRB ||
        gp.buttonView ||
        gp.buttonMenu ||
        gp.dpadUp ||
        gp.dpadDown ||
        gp.dpadLeft ||
        gp.dpadRight);

    if (gamepadHasActivity) {
      this.activeDevice = 'gamepad';
    } else if (kb.anyActive) {
      this.activeDevice = 'keyboard';
    } else if (!gp.connected) {
      this.activeDevice = 'keyboard';
    }

    // Handle Y-axis invert toggle (Gamepad Y or Keyboard V).
    const invertYHeld = gp.buttonY || kb.invertYHeld;
    const toggleInvertYJustPressed = invertYHeld && !this.prevInvertYHeld;
    this.prevInvertYHeld = invertYHeld;
    if (toggleInvertYJustPressed) {
      this.setInvertY(!this.config.invertY);
    }

    // Handle debug overlay toggle (Gamepad View/Back or Keyboard F3).
    const debugHeld = gp.buttonView || kb.debugToggleHeld;
    const toggleDebugJustPressed = debugHeld && !this.prevDebugHeld;
    this.prevDebugHeld = debugHeld;

    // Handle hitbox visualization toggle (Gamepad X or Keyboard H / F4).
    const hitboxHeld = gp.buttonX || kb.hitboxToggleHeld;
    const toggleHitboxesJustPressed = hitboxHeld && !this.prevHitboxHeld;
    this.prevHitboxHeld = hitboxHeld;

    // Handle Bird Select / Pause menu toggle (Gamepad Menu/Start or Keyboard Escape).
    const menuHeld = gp.buttonMenu || kb.menuToggleHeld;
    const toggleMenuJustPressed = menuHeld && !this.prevMenuHeld;
    this.prevMenuHeld = menuHeld;

    // Handle audio mute toggle (Keyboard M).
    const muteHeld = kb.muteToggleHeld;
    const toggleMuteJustPressed = muteHeld && !this.prevMuteHeld;
    this.prevMuteHeld = muteHeld;

    // Handle menu confirm (Gamepad A or Keyboard Enter/Space) and cancel (Gamepad B or Backspace).
    const confirmHeld = gp.buttonA || kb.confirmHeld;
    const menuConfirmJustPressed = confirmHeld && !this.prevConfirmHeld;
    this.prevConfirmHeld = confirmHeld;

    const cancelHeld = gp.buttonB || kb.cancelHeld;
    const menuCancelJustPressed = cancelHeld && !this.prevCancelHeld;
    this.prevCancelHeld = cancelHeld;

    // Select stick vectors from active device (with seamless fallback if the other is active).
    const useGamepadSticks =
      this.activeDevice === 'gamepad' && gp.connected && !kb.anyActive;

    const leftFiltered = useGamepadSticks
      ? gpLeftFiltered
      : {
          x: kb.leftX,
          y: kb.leftY,
          magnitude: Math.min(1, Math.hypot(kb.leftX, kb.leftY)),
        };

    const rightFiltered = useGamepadSticks
      ? gpRightFiltered
      : {
          x: kb.rightX,
          y: kb.rightY,
          magnitude: Math.min(1, Math.hypot(kb.rightX, kb.rightY)),
        };

    // Discrete menu navigation from D-Pad, LB/RB, Left Stick (> 0.5), or Keyboard arrows/WASD.
    const rawNavX: -1 | 0 | 1 =
      gp.dpadLeft || gp.buttonLB || leftFiltered.x < -0.52
        ? -1
        : gp.dpadRight || gp.buttonRB || leftFiltered.x > 0.52
          ? 1
          : 0;
    const rawNavY: -1 | 0 | 1 =
      gp.dpadUp || leftFiltered.y < -0.52
        ? -1
        : gp.dpadDown || leftFiltered.y > 0.52
          ? 1
          : 0;

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const menuNavX = this.computeNavPulse(rawNavX, this.prevNavX, this.nextNavXRepeatMs, nowMs, true);
    const menuNavY = this.computeNavPulse(rawNavY, this.prevNavY, this.nextNavYRepeatMs, nowMs, false);

    // Merge flap controls across both devices so either controller or Space works immediately.
    const flapPressed = gp.buttonA || rtResult.pressed || kb.flapHeld;
    const flapJustPressed = flapPressed && !this.prevFlapPressed;
    this.prevFlapPressed = flapPressed;

    let flapStrength = 0;
    if (gp.buttonA || kb.flapHeld) {
      flapStrength = 1;
    } else if (rtResult.pressed) {
      flapStrength = rtResult.strength;
    }

    // Merge air-brake controls (Xbox LT analog trigger or Keyboard Shift).
    const brakePressed = ltResult.pressed || kb.brakeHeld;
    let brakeStrength = 0;
    if (kb.brakeHeld) {
      brakeStrength = 1;
    } else if (ltResult.pressed) {
      brakeStrength = ltResult.strength;
    }

    // Merge land/perch controls (Xbox B or Keyboard C).
    const landPressed = gp.buttonB || kb.landHeld;
    const landJustPressed = landPressed && !this.prevLandPressed;
    this.prevLandPressed = landPressed;

    this.state.steer = leftFiltered.x;
    this.state.pitch = mapPitchAxis(leftFiltered.y, this.config.invertY);
    this.state.moveForward = -leftFiltered.y;
    this.state.cameraOrbitX = rightFiltered.x;
    this.state.cameraOrbitY = rightFiltered.y;
    this.state.flapPressed = flapPressed;
    this.state.flapJustPressed = flapJustPressed;
    this.state.flapStrength = flapStrength;
    this.state.brakePressed = brakePressed;
    this.state.brakeStrength = brakeStrength;
    this.state.landPressed = landPressed;
    this.state.landJustPressed = landJustPressed;
    this.state.toggleInvertYJustPressed = toggleInvertYJustPressed;
    this.state.toggleDebugJustPressed = toggleDebugJustPressed;
    this.state.toggleHitboxesJustPressed = toggleHitboxesJustPressed;
    this.state.toggleMenuJustPressed = toggleMenuJustPressed;
    this.state.toggleMuteJustPressed = toggleMuteJustPressed;
    this.state.menuConfirmJustPressed = menuConfirmJustPressed;
    this.state.menuCancelJustPressed = menuCancelJustPressed;
    this.state.menuNavX = menuNavX;
    this.state.menuNavY = menuNavY;
    this.state.activeDevice = this.activeDevice;
    this.state.invertY = this.config.invertY;
    this.state.deadzone = this.config.leftDeadzone;

    // Populate diagnostics for the debug overlay (always reflects raw gamepad when connected).
    const debug = this.state.debug;
    debug.leftRaw.x = useGamepadSticks || gp.connected ? gp.leftRawX : kb.leftX;
    debug.leftRaw.y = useGamepadSticks || gp.connected ? gp.leftRawY : kb.leftY;
    debug.leftFiltered.x = leftFiltered.x;
    debug.leftFiltered.y = leftFiltered.y;
    debug.leftFiltered.magnitude = leftFiltered.magnitude;

    debug.rightRaw.x = useGamepadSticks || gp.connected ? gp.rightRawX : kb.rightX;
    debug.rightRaw.y = useGamepadSticks || gp.connected ? gp.rightRawY : kb.rightY;
    debug.rightFiltered.x = rightFiltered.x;
    debug.rightFiltered.y = rightFiltered.y;
    debug.rightFiltered.magnitude = rightFiltered.magnitude;

    debug.buttonA = gp.buttonA;
    debug.buttonB = gp.buttonB;
    debug.triggerLT = gp.triggerLT;
    debug.triggerRT = gp.triggerRT;
    debug.spaceKey = kb.flapHeld;
    debug.gamepadConnected = gp.connected;
    debug.gamepadId = gp.id;
    debug.gamepadMapping = gp.mapping;

    return this.state;
  }

  private computeNavPulse(
    rawDir: -1 | 0 | 1,
    prevDir: -1 | 0 | 1,
    nextRepeatMs: number,
    nowMs: number,
    isHorizontal: boolean,
  ): -1 | 0 | 1 {
    let pulse: -1 | 0 | 1 = 0;
    let updatedNextRepeat = nextRepeatMs;

    if (rawDir === 0) {
      updatedNextRepeat = 0;
    } else if (rawDir !== prevDir) {
      pulse = rawDir;
      updatedNextRepeat = nowMs + 340;
    } else if (nowMs >= nextRepeatMs) {
      pulse = rawDir;
      updatedNextRepeat = nowMs + 160;
    }

    if (isHorizontal) {
      this.prevNavX = rawDir;
      this.nextNavXRepeatMs = updatedNextRepeat;
    } else {
      this.prevNavY = rawDir;
      this.nextNavYRepeatMs = updatedNextRepeat;
    }

    return pulse;
  }

  public getInvertY(): boolean {
    return this.config.invertY;
  }

  public setInvertY(invert: boolean): void {
    this.config.invertY = invert;
    this.state.invertY = invert;
    this.saveInvertYPreference(invert);
  }

  public getDeadzone(): number {
    return this.config.leftDeadzone;
  }

  public setDeadzone(deadzone: number): void {
    const clamped = Math.max(0, Math.min(deadzone, 0.5));
    this.config.leftDeadzone = clamped;
    this.config.rightDeadzone = clamped;
    this.state.deadzone = clamped;
  }

  public dispose(): void {
    this.gamepadReader.dispose();
    this.keyboardReader.dispose();
  }

  private loadInvertYPreference(): boolean {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(INVERT_Y_STORAGE_KEY) === 'true';
      }
    } catch {
      // Ignore storage access errors in restricted environments.
    }
    return false;
  }

  private saveInvertYPreference(invert: boolean): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(INVERT_Y_STORAGE_KEY, String(invert));
      }
    } catch {
      // Ignore storage access errors in restricted environments.
    }
  }
}
