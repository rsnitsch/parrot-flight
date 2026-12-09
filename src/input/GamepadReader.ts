import type { RawGamepadSnapshot } from './InputTypes.ts';

/**
 * Standard Xbox Wireless Controller button and axis indices under the
 * W3C Gamepad API "standard" mapping.
 */
const XBOX_MAPPING = {
  LEFT_STICK_X: 0,
  LEFT_STICK_Y: 1,
  RIGHT_STICK_X: 2,
  RIGHT_STICK_Y: 3,
  BUTTON_A: 0,
  BUTTON_B: 1,
  BUTTON_X: 2,
  BUTTON_Y: 3,
  BUTTON_LB: 4,
  BUTTON_RB: 5,
  TRIGGER_LT: 6,
  TRIGGER_RT: 7,
  BUTTON_VIEW: 8,
  BUTTON_MENU: 9,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
} as const;

/**
 * Polls the HTML5 Gamepad API and tracks active controller connection state.
 * Uses a pre-allocated snapshot object to avoid per-frame allocations.
 */
export class GamepadReader {
  private activeGamepadIndex: number | null = null;
  private readonly snapshot: RawGamepadSnapshot = {
    connected: false,
    id: '',
    index: -1,
    mapping: '',
    leftRawX: 0,
    leftRawY: 0,
    rightRawX: 0,
    rightRawY: 0,
    buttonA: false,
    buttonB: false,
    triggerLT: 0,
    triggerRT: 0,
    buttonX: false,
    buttonY: false,
    buttonLB: false,
    buttonRB: false,
    buttonView: false,
    buttonMenu: false,
    dpadUp: false,
    dpadDown: false,
    dpadLeft: false,
    dpadRight: false,
  };

  private readonly onConnected = (event: GamepadEvent): void => {
    // Prefer standard-mapped controllers when multiple gamepads are attached.
    if (this.activeGamepadIndex === null || event.gamepad.mapping === 'standard') {
      this.activeGamepadIndex = event.gamepad.index;
    }
  };

  private readonly onDisconnected = (event: GamepadEvent): void => {
    if (this.activeGamepadIndex === event.gamepad.index) {
      this.activeGamepadIndex = null;
    }
  };

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('gamepadconnected', this.onConnected);
      window.addEventListener('gamepaddisconnected', this.onDisconnected);
    }
  }

  /**
   * Polls connected gamepads and returns the latest raw snapshot.
   */
  public poll(): RawGamepadSnapshot {
    const gamepad = this.findActiveGamepad();

    if (!gamepad) {
      this.resetSnapshot();
      return this.snapshot;
    }

    const axes = gamepad.axes;
    const buttons = gamepad.buttons;

    this.snapshot.connected = true;
    this.snapshot.id = gamepad.id;
    this.snapshot.index = gamepad.index;
    this.snapshot.mapping = gamepad.mapping || 'unknown';
    this.snapshot.leftRawX = axes[XBOX_MAPPING.LEFT_STICK_X] ?? 0;
    this.snapshot.leftRawY = axes[XBOX_MAPPING.LEFT_STICK_Y] ?? 0;
    this.snapshot.rightRawX = axes[XBOX_MAPPING.RIGHT_STICK_X] ?? 0;
    this.snapshot.rightRawY = axes[XBOX_MAPPING.RIGHT_STICK_Y] ?? 0;
    this.snapshot.buttonA = Boolean(buttons[XBOX_MAPPING.BUTTON_A]?.pressed);
    this.snapshot.buttonB = Boolean(buttons[XBOX_MAPPING.BUTTON_B]?.pressed);
    this.snapshot.triggerLT = buttons[XBOX_MAPPING.TRIGGER_LT]?.value ?? 0;
    this.snapshot.triggerRT = buttons[XBOX_MAPPING.TRIGGER_RT]?.value ?? 0;
    this.snapshot.buttonX = Boolean(buttons[XBOX_MAPPING.BUTTON_X]?.pressed);
    this.snapshot.buttonY = Boolean(buttons[XBOX_MAPPING.BUTTON_Y]?.pressed);
    this.snapshot.buttonLB = Boolean(buttons[XBOX_MAPPING.BUTTON_LB]?.pressed);
    this.snapshot.buttonRB = Boolean(buttons[XBOX_MAPPING.BUTTON_RB]?.pressed);
    this.snapshot.buttonView = Boolean(buttons[XBOX_MAPPING.BUTTON_VIEW]?.pressed);
    this.snapshot.buttonMenu = Boolean(buttons[XBOX_MAPPING.BUTTON_MENU]?.pressed);
    this.snapshot.dpadUp = Boolean(buttons[XBOX_MAPPING.DPAD_UP]?.pressed);
    this.snapshot.dpadDown = Boolean(buttons[XBOX_MAPPING.DPAD_DOWN]?.pressed);
    this.snapshot.dpadLeft = Boolean(buttons[XBOX_MAPPING.DPAD_LEFT]?.pressed);
    this.snapshot.dpadRight = Boolean(buttons[XBOX_MAPPING.DPAD_RIGHT]?.pressed);

    return this.snapshot;
  }

  public dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('gamepadconnected', this.onConnected);
      window.removeEventListener('gamepaddisconnected', this.onDisconnected);
    }
  }

  private findActiveGamepad(): Gamepad | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return null;
    }

    const pads = navigator.getGamepads();

    if (this.activeGamepadIndex !== null) {
      const candidate = pads[this.activeGamepadIndex];
      if (candidate && candidate.connected) {
        return candidate;
      }
      this.activeGamepadIndex = null;
    }

    // Fallback scan: prefer a "standard" mapped gamepad, otherwise take the first connected one.
    let fallback: Gamepad | null = null;
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (!pad || !pad.connected) {
        continue;
      }
      if (pad.mapping === 'standard') {
        this.activeGamepadIndex = pad.index;
        return pad;
      }
      if (!fallback) {
        fallback = pad;
      }
    }

    if (fallback) {
      this.activeGamepadIndex = fallback.index;
    }
    return fallback;
  }

  private resetSnapshot(): void {
    this.snapshot.connected = false;
    this.snapshot.id = '';
    this.snapshot.index = -1;
    this.snapshot.mapping = '';
    this.snapshot.leftRawX = 0;
    this.snapshot.leftRawY = 0;
    this.snapshot.rightRawX = 0;
    this.snapshot.rightRawY = 0;
    this.snapshot.buttonA = false;
    this.snapshot.buttonB = false;
    this.snapshot.triggerLT = 0;
    this.snapshot.triggerRT = 0;
    this.snapshot.buttonX = false;
    this.snapshot.buttonY = false;
    this.snapshot.buttonLB = false;
    this.snapshot.buttonRB = false;
    this.snapshot.buttonView = false;
    this.snapshot.buttonMenu = false;
    this.snapshot.dpadUp = false;
    this.snapshot.dpadDown = false;
    this.snapshot.dpadLeft = false;
    this.snapshot.dpadRight = false;
  }
}
