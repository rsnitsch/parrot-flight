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
  triggerRT: number;
  buttonX: boolean;
  buttonY: boolean;
  buttonView: boolean;
}

export interface RawKeyboardSnapshot {
  leftX: number;
  leftY: number;
  rightX: number;
  rightY: number;
  flapHeld: boolean;
  invertYHeld: boolean;
  debugToggleHeld: boolean;
  hitboxToggleHeld: boolean;
  anyActive: boolean;
}

export interface InputDebugData {
  leftRaw: { x: number; y: number };
  leftFiltered: StickVector;
  rightRaw: { x: number; y: number };
  rightFiltered: StickVector;
  buttonA: boolean;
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
  /** True on the frame Y-axis inversion was toggled. */
  toggleInvertYJustPressed: boolean;
  /** True on the frame debug overlay visibility was toggled. */
  toggleDebugJustPressed: boolean;
  /** True on the frame hitbox debug visualization was toggled (H / F4 / Xbox X). */
  toggleHitboxesJustPressed: boolean;
  /** Most recently used input device. */
  activeDevice: ActiveInputDevice;
  /** Current Y-axis inversion setting. */
  invertY: boolean;
  /** Active radial deadzone for the left stick. */
  deadzone: number;
  /** Detailed raw and filtered diagnostics for the debug overlay. */
  debug: InputDebugData;
}
