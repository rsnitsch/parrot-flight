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
  private prevInvertYHeld = false;
  private prevDebugHeld = false;
  private prevHitboxHeld = false;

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
      cameraOrbitX: 0,
      cameraOrbitY: 0,
      flapPressed: false,
      flapJustPressed: false,
      flapStrength: 0,
      toggleInvertYJustPressed: false,
      toggleDebugJustPressed: false,
      toggleHitboxesJustPressed: false,
      activeDevice: this.activeDevice,
      invertY: this.config.invertY,
      deadzone: this.config.leftDeadzone,
      debug: {
        leftRaw: { x: 0, y: 0 },
        leftFiltered: { x: 0, y: 0, magnitude: 0 },
        rightRaw: { x: 0, y: 0 },
        rightFiltered: { x: 0, y: 0, magnitude: 0 },
        buttonA: false,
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
    const rtResult = applyTriggerThreshold(gp.triggerRT, this.config.triggerThreshold);

    const gamepadHasActivity =
      gp.connected &&
      (gpLeftFiltered.magnitude > 0 ||
        gpRightFiltered.magnitude > 0 ||
        gp.buttonA ||
        rtResult.pressed ||
        gp.buttonX ||
        gp.buttonY ||
        gp.buttonView);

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

    this.state.steer = leftFiltered.x;
    this.state.pitch = mapPitchAxis(leftFiltered.y, this.config.invertY);
    this.state.cameraOrbitX = rightFiltered.x;
    this.state.cameraOrbitY = rightFiltered.y;
    this.state.flapPressed = flapPressed;
    this.state.flapJustPressed = flapJustPressed;
    this.state.flapStrength = flapStrength;
    this.state.toggleInvertYJustPressed = toggleInvertYJustPressed;
    this.state.toggleDebugJustPressed = toggleDebugJustPressed;
    this.state.toggleHitboxesJustPressed = toggleHitboxesJustPressed;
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
    debug.triggerRT = gp.triggerRT;
    debug.spaceKey = kb.flapHeld;
    debug.gamepadConnected = gp.connected;
    debug.gamepadId = gp.id;
    debug.gamepadMapping = gp.mapping;

    return this.state;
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
