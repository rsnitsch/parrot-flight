import type { RawKeyboardSnapshot } from './InputTypes.ts';

/**
 * Keys whose default browser scrolling/action behavior should be suppressed
 * while the game is focused.
 */
const PREVENT_DEFAULT_CODES = new Set<string>([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'F3',
  'F4',
]);

/**
 * Tracks keyboard state for full flight, camera, menu, and audio fallback control:
 * - WASD / Arrow keys: left stick equivalent (W/Up = stick up, S/Down = stick down)
 * - Space: wing flap (also confirms in menus)
 * - Enter: confirm in menus
 * - Escape: open/close Bird Select & Pause menu
 * - J/L/I/K or Q/E: right stick camera orbit equivalent
 * - V: toggle Y-axis inversion
 * - M: toggle audio mute
 * - H / F4: toggle hitbox visualization
 * - F3: toggle debug overlay
 */
export class KeyboardReader {
  private readonly pressedCodes = new Set<string>();
  private readonly snapshot: RawKeyboardSnapshot = {
    leftX: 0,
    leftY: 0,
    rightX: 0,
    rightY: 0,
    flapHeld: false,
    brakeHeld: false,
    landHeld: false,
    invertYHeld: false,
    debugToggleHeld: false,
    hitboxToggleHeld: false,
    menuToggleHeld: false,
    confirmHeld: false,
    cancelHeld: false,
    muteToggleHeld: false,
    anyActive: false,
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (PREVENT_DEFAULT_CODES.has(event.code)) {
      event.preventDefault();
    }
    this.pressedCodes.add(event.code);
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.pressedCodes.delete(event.code);
  };

  private readonly onBlur = (): void => {
    // Clear stuck keys when the browser tab loses focus.
    this.pressedCodes.clear();
  };

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.onKeyDown);
      window.addEventListener('keyup', this.onKeyUp);
      window.addEventListener('blur', this.onBlur);
    }
  }

  /**
   * Samples currently pressed keys into a normalized stick/button snapshot.
   */
  public poll(): RawKeyboardSnapshot {
    const left = this.isDown('KeyA') || this.isDown('ArrowLeft');
    const right = this.isDown('KeyD') || this.isDown('ArrowRight');
    const up = this.isDown('KeyW') || this.isDown('ArrowUp');
    const down = this.isDown('KeyS') || this.isDown('ArrowDown');

    const camLeft = this.isDown('KeyJ') || this.isDown('KeyQ');
    const camRight = this.isDown('KeyL') || this.isDown('KeyE');
    const camUp = this.isDown('KeyI');
    const camDown = this.isDown('KeyK');

    let leftX = (right ? 1 : 0) - (left ? 1 : 0);
    // Match gamepad stick convention: up = -1, down = +1.
    let leftY = (down ? 1 : 0) - (up ? 1 : 0);

    // Normalize diagonal keyboard input so it never exceeds unit circle magnitude.
    const leftLen = Math.hypot(leftX, leftY);
    if (leftLen > 1) {
      leftX /= leftLen;
      leftY /= leftLen;
    }

    let rightX = (camRight ? 1 : 0) - (camLeft ? 1 : 0);
    let rightY = (camDown ? 1 : 0) - (camUp ? 1 : 0);
    const rightLen = Math.hypot(rightX, rightY);
    if (rightLen > 1) {
      rightX /= rightLen;
      rightY /= rightLen;
    }

    const flapHeld = this.isDown('Space');
    const brakeHeld = this.isDown('ShiftLeft') || this.isDown('ShiftRight');
    const landHeld = this.isDown('KeyC');
    const invertYHeld = this.isDown('KeyV');
    const debugToggleHeld = this.isDown('F3');
    const hitboxToggleHeld = this.isDown('KeyH') || this.isDown('F4');
    const menuToggleHeld = this.isDown('Escape');
    const confirmHeld = this.isDown('Enter') || this.isDown('Space');
    const cancelHeld = this.isDown('Backspace');
    const muteToggleHeld = this.isDown('KeyM');

    this.snapshot.leftX = leftX;
    this.snapshot.leftY = leftY;
    this.snapshot.rightX = rightX;
    this.snapshot.rightY = rightY;
    this.snapshot.flapHeld = flapHeld;
    this.snapshot.brakeHeld = brakeHeld;
    this.snapshot.landHeld = landHeld;
    this.snapshot.invertYHeld = invertYHeld;
    this.snapshot.debugToggleHeld = debugToggleHeld;
    this.snapshot.hitboxToggleHeld = hitboxToggleHeld;
    this.snapshot.menuToggleHeld = menuToggleHeld;
    this.snapshot.confirmHeld = confirmHeld;
    this.snapshot.cancelHeld = cancelHeld;
    this.snapshot.muteToggleHeld = muteToggleHeld;
    this.snapshot.anyActive =
      leftX !== 0 ||
      leftY !== 0 ||
      rightX !== 0 ||
      rightY !== 0 ||
      flapHeld ||
      brakeHeld ||
      landHeld ||
      invertYHeld ||
      debugToggleHeld ||
      hitboxToggleHeld ||
      menuToggleHeld ||
      confirmHeld ||
      cancelHeld ||
      muteToggleHeld;

    return this.snapshot;
  }

  public dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.onKeyDown);
      window.removeEventListener('keyup', this.onKeyUp);
      window.removeEventListener('blur', this.onBlur);
    }
  }

  private isDown(code: string): boolean {
    return this.pressedCodes.has(code);
  }
}
