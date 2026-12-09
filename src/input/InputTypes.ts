export type ActiveInputDevice = 'gamepad' | 'keyboard';

export interface StickVector {
  x: number;
  y: number;
  magnitude: number;
}

export interface InputConfig {
  /** Radial deadzone threshold for the left steering stick (default 0.15). */
  leftDeadzone: number;
  /** Radial deadzone threshold for the right camera orbit stick (default 0.15). */
  rightDeadzone: number;
  /** Analog threshold for the RT trigger to count as a flap input (default 0.25). */
  triggerThreshold: number;
  /** When false (default), pushing the left stick up climbs; when true, it dives. */
  invertY: boolean;
}

export interface RawGamepadSnapshot {
  connected: boolean;
  id: string;
  index: number;
  mapping: string;
  leftRawX: number;
  leftRawY: number;
  rightRawX: number;
  rightRawY: number;
  buttonA: boolean;
  buttonB: boolean;
  triggerLT: number;
  triggerRT: number;
  buttonX: boolean;
  buttonY: boolean;
  buttonLB: boolean;
  buttonRB: boolean;
  buttonView: boolean;
  buttonMenu: boolean;
  dpadUp: boolean;
  dpadDown: boolean;
  dpadLeft: boolean;
  dpadRight: boolean;
}

export interface RawKeyboardSnapshot {
  leftX: number;
  leftY: number;
  rightX: number;
  rightY: number;
  flapHeld: boolean;
  brakeHeld: boolean;
  landHeld: boolean;
  invertYHeld: boolean;
  debugToggleHeld: boolean;
  hitboxToggleHeld: boolean;
  menuToggleHeld: boolean;
  confirmHeld: boolean;
  cancelHeld: boolean;
  muteToggleHeld: boolean;
  anyActive: boolean;
}

export interface InputDebugData {
  leftRaw: { x: number; y: number };
  leftFiltered: StickVector;
  rightRaw: { x: number; y: number };
  rightFiltered: StickVector;
  buttonA: boolean;
  buttonB: boolean;
  triggerLT: number;
  triggerRT: number;
  spaceKey: boolean;
  gamepadConnected: boolean;
  gamepadId: string;
  gamepadMapping: string;
}

export interface FlightInputState {
  /** Horizontal steering input: -1 (left) to +1 (right). */
  steer: number;
  /** Vertical pitch input: +1 (climb) to -1 (dive), after applying invertY. */
  pitch: number;
  /** Un-inverted vertical left-stick axis: +1 (up/W/ArrowUp) to -1 (down/S/ArrowDown) for ground walking. */
  moveForward: number;
  /** Right stick / camera orbit horizontal input: -1 (left) to +1 (right). */
  cameraOrbitX: number;
  /** Right stick / camera orbit vertical input: -1 (up) to +1 (down). */
  cameraOrbitY: number;
  /** True while any flap control (A, RT >= threshold, or Space) is held. */
  flapPressed: boolean;
  /** True only on the frame a flap control transitions from released to pressed. */
  flapJustPressed: boolean;
  /** Flap intensity in [0, 1] (1.0 for digital A/Space, analog strength for RT). */
  flapStrength: number;
  /** True while air-brake control (Xbox LT >= threshold or Keyboard Shift) is held. */
  brakePressed: boolean;
  /** Air-brake intensity in [0, 1] (1.0 for Shift, analog strength for LT). */
  brakeStrength: number;
  /** True while land/perch control (Xbox B or Keyboard C) is held. */
  landPressed: boolean;
  /** True only on the frame a land/perch control transitions from released to pressed. */
  landJustPressed: boolean;
  /** True on the frame Y-axis inversion was toggled. */
  toggleInvertYJustPressed: boolean;
  /** True on the frame debug overlay visibility was toggled. */
  toggleDebugJustPressed: boolean;
  /** True on the frame hitbox debug visualization was toggled (H / F4 / Xbox X). */
  toggleHitboxesJustPressed: boolean;
  /** True on the frame the Bird Select / Pause menu was toggled (Esc / Xbox Menu). */
  toggleMenuJustPressed: boolean;
  /** True on the frame audio mute was toggled (M). */
  toggleMuteJustPressed: boolean;
  /** True on the frame menu confirm was pressed (Xbox A / Enter / Space). */
  menuConfirmJustPressed: boolean;
  /** True on the frame menu cancel/back was pressed (Xbox B / Backspace). */
  menuCancelJustPressed: boolean;
  /** Discrete horizontal menu navigation pulse (-1 left, 0 none, +1 right). */
  menuNavX: -1 | 0 | 1;
  /** Discrete vertical menu navigation pulse (-1 up, 0 none, +1 down). */
  menuNavY: -1 | 0 | 1;
  /** Most recently used input device. */
  activeDevice: ActiveInputDevice;
  /** Current Y-axis inversion setting. */
  invertY: boolean;
  /** Active radial deadzone for the left stick. */
  deadzone: number;
  /** Detailed raw and filtered diagnostics for the debug overlay. */
  debug: InputDebugData;
}
