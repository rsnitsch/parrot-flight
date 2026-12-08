import type {
  CollectibleKind,
  CollectibleScoreState,
} from '../entities/CollectiblesManager.ts';
import type { ActiveInputDevice } from '../input/InputTypes.ts';

export interface HudOverlayCallbacks {
  onToggleInvertY: () => void;
  onToggleHitboxes: () => void;
  onToggleMute: () => void;
  onOpenMenu: () => void;
}

/**
 * Kid-friendly tropical HUD displaying Golden Ring & Tropical Fruit counters,
 * animated pickup pop notifications, live Sound / Y-axis / Hitbox / Menu badges,
 * and concise controller/keyboard hints. Avoids per-frame DOM writes when idle.
 */
export class HudOverlay {
  private readonly root: HTMLDivElement;
  private readonly ringPillEl: HTMLElement;
  private readonly ringCountEl: HTMLElement;
  private readonly fruitPillEl: HTMLElement;
  private readonly fruitCountEl: HTMLElement;
  private readonly bananaPillEl: HTMLElement;
  private readonly bananaCountEl: HTMLElement;
  private readonly invertBadgeBtn: HTMLButtonElement;
  private readonly hitboxBadgeBtn: HTMLButtonElement;
  private readonly muteBadgeBtn: HTMLButtonElement;
  private readonly menuBadgeBtn: HTMLButtonElement;
  private readonly toastEl: HTMLElement;
  private readonly controlsHintEl: HTMLElement;

  private lastRings = -1;
  private lastTotalRings = -1;
  private lastFruits = -1;
  private lastTotalFruits = -1;
  private lastBananas = -1;
  private lastTotalBananas = -1;
  private lastInvertY: boolean | null = null;
  private lastHitboxes: boolean | null = null;
  private lastMuted: boolean | null = null;
  private lastDevice: ActiveInputDevice | null = null;

  private ringPopTimer = 0;
  private fruitPopTimer = 0;
  private bananaPopTimer = 0;
  private toastTimer = 0;

  constructor(container: HTMLElement, callbacks: HudOverlayCallbacks) {
    this.root = document.createElement('div');
    this.root.style.cssText = [
      'position: fixed',
      'inset: 0',
      'pointer-events: none',
      'z-index: 80',
      'font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    ].join(';');

    this.root.innerHTML = `
      <div style="position:absolute;top:14px;right:16px;display:flex;flex-direction:column;align-items:flex-end;gap:8px;">
        <div style="display:flex;align-items:center;gap:10px;">
          <div data-role="ring-pill" style="display:flex;align-items:center;gap:9px;padding:8px 14px;border-radius:999px;background:rgba(10,28,36,0.72);backdrop-filter:blur(8px);border:1.5px solid rgba(255,212,71,0.55);box-shadow:0 6px 20px rgba(0,0,0,0.28);color:#fff9e6;transition:transform 90ms ease-out, box-shadow 140ms ease-out;">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="8.2" stroke="#ffd447" stroke-width="3.4"/>
              <circle cx="9.5" cy="9.2" r="1.4" fill="#fff7cc"/>
            </svg>
            <div style="display:flex;flex-direction:column;line-height:1.1;">
              <span style="font-size:10px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;color:#ffe28a;">Rings</span>
              <strong data-role="ring-count" style="font-size:16px;font-weight:800;font-variant-numeric:tabular-nums;">0 / 0</strong>
            </div>
          </div>

          <div data-role="fruit-pill" style="display:flex;align-items:center;gap:9px;padding:8px 14px;border-radius:999px;background:rgba(10,28,36,0.72);backdrop-filter:blur(8px);border:1.5px solid rgba(255,140,36,0.55);box-shadow:0 6px 20px rgba(0,0,0,0.28);color:#fff5ee;transition:transform 90ms ease-out, box-shadow 140ms ease-out;">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <ellipse cx="12" cy="13.5" rx="6.5" ry="7.2" fill="#ff8c24"/>
              <ellipse cx="10" cy="11.2" rx="2" ry="2.8" fill="#ffb86c" opacity="0.7"/>
              <path d="M12 6.2 C12 3.2, 16.5 2.5, 17.5 5.2 C15.2 6.5, 13.4 6.6, 12 6.2 Z" fill="#46d652"/>
              <path d="M12 6.4 C10.8 3.6, 7.2 3.6, 6.8 5.8 C8.8 6.8, 10.6 6.8, 12 6.4 Z" fill="#32b840"/>
            </svg>
            <div style="display:flex;flex-direction:column;line-height:1.1;">
              <span style="font-size:10px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;color:#ffb478;">Fruits</span>
              <strong data-role="fruit-count" style="font-size:16px;font-weight:800;font-variant-numeric:tabular-nums;">0 / 0</strong>
            </div>
          </div>

          <div data-role="banana-pill" style="display:flex;align-items:center;gap:9px;padding:8px 14px;border-radius:999px;background:rgba(10,28,36,0.72);backdrop-filter:blur(8px);border:1.5px solid rgba(255,225,53,0.6);box-shadow:0 6px 20px rgba(0,0,0,0.28);color:#fffce6;transition:transform 90ms ease-out, box-shadow 140ms ease-out;">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M17.5 4.2 C19.2 9.4, 15.6 16.5, 6.2 18.6 C5.2 18.8, 4.7 17.8, 5.4 17.1 C10.8 14.8, 14.3 10.6, 15.2 5.1 C15.4 4.1, 17.1 3.4, 17.5 4.2 Z" fill="#ffe135"/>
              <path d="M16.1 4.4 C16.6 3.2, 17.9 3.0, 18.3 4.0 L17.3 4.8 Z" fill="#4a3219"/>
              <circle cx="5.4" cy="17.8" r="0.9" fill="#4a3219"/>
            </svg>
            <div style="display:flex;flex-direction:column;line-height:1.1;">
              <span style="font-size:10px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;color:#fef08a;">Bananas</span>
              <strong data-role="banana-count" style="font-size:16px;font-weight:800;font-variant-numeric:tabular-nums;">0 / 0</strong>
            </div>
          </div>
        </div>

        <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;justify-content:flex-end;">
          <button data-role="menu-badge" type="button" style="pointer-events:auto;cursor:pointer;padding:4px 11px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.2px;border:1px solid rgba(253,224,71,0.5);background:rgba(10,28,36,0.72);backdrop-filter:blur(6px);color:#fef08a;box-shadow:0 4px 12px rgba(0,0,0,0.22);">
            Birds (Esc)
          </button>
          <button data-role="mute-badge" type="button" style="pointer-events:auto;cursor:pointer;padding:4px 11px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.2px;border:1px solid rgba(110,231,183,0.45);background:rgba(10,28,36,0.68);backdrop-filter:blur(6px);color:#dcffef;box-shadow:0 4px 12px rgba(0,0,0,0.22);">
            Sound: ON (M)
          </button>
          <button data-role="hitbox-badge" type="button" style="pointer-events:auto;cursor:pointer;padding:4px 11px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.2px;border:1px solid rgba(255,255,255,0.22);background:rgba(10,28,36,0.68);backdrop-filter:blur(6px);color:#b8d4e3;box-shadow:0 4px 12px rgba(0,0,0,0.22);">
            Hitboxes: OFF (H)
          </button>
          <button data-role="invert-badge" type="button" style="pointer-events:auto;cursor:pointer;padding:4px 11px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.2px;border:1px solid rgba(255,255,255,0.24);background:rgba(10,28,36,0.68);backdrop-filter:blur(6px);color:#dcffef;box-shadow:0 4px 12px rgba(0,0,0,0.22);">
            Y-Axis: Direct (Climb)
          </button>
        </div>
      </div>

      <div style="position:absolute;top:98px;right:18px;display:flex;justify-content:flex-end;">
        <div data-role="pickup-toast" style="opacity:0;transform:translateY(8px) scale(0.92);padding:6px 14px;border-radius:999px;font-size:13px;font-weight:800;letter-spacing:0.3px;background:rgba(12,34,42,0.82);border:1.5px solid rgba(255,212,71,0.7);color:#ffe999;box-shadow:0 6px 18px rgba(0,0,0,0.3);transition:opacity 150ms ease, transform 150ms ease;">
          +1 Golden Ring!
        </div>
      </div>

      <div style="position:absolute;bottom:14px;left:50%;transform:translateX(-50%);">
        <div data-role="controls-hint" style="padding:6px 16px;border-radius:999px;background:rgba(10,26,34,0.62);backdrop-filter:blur(6px);border:1px solid rgba(255,255,255,0.16);color:#e4f4f1;font-size:11.5px;font-weight:500;white-space:nowrap;box-shadow:0 4px 14px rgba(0,0,0,0.22);">
          L-Stick / WASD: Fly &nbsp;·&nbsp; A / RT / Space: Flap &nbsp;·&nbsp; R-Stick: Camera &nbsp;·&nbsp; Menu / Esc: Birds &nbsp;·&nbsp; M: Sound
        </div>
      </div>
    `;

    container.appendChild(this.root);

    this.ringPillEl = this.query('[data-role="ring-pill"]');
    this.ringCountEl = this.query('[data-role="ring-count"]');
    this.fruitPillEl = this.query('[data-role="fruit-pill"]');
    this.fruitCountEl = this.query('[data-role="fruit-count"]');
    this.bananaPillEl = this.query('[data-role="banana-pill"]');
    this.bananaCountEl = this.query('[data-role="banana-count"]');
    this.invertBadgeBtn = this.query<HTMLButtonElement>('[data-role="invert-badge"]');
    this.hitboxBadgeBtn = this.query<HTMLButtonElement>('[data-role="hitbox-badge"]');
    this.muteBadgeBtn = this.query<HTMLButtonElement>('[data-role="mute-badge"]');
    this.menuBadgeBtn = this.query<HTMLButtonElement>('[data-role="menu-badge"]');
    this.toastEl = this.query('[data-role="pickup-toast"]');
    this.controlsHintEl = this.query('[data-role="controls-hint"]');

    this.invertBadgeBtn.addEventListener('click', () => {
      callbacks.onToggleInvertY();
    });
    this.hitboxBadgeBtn.addEventListener('click', () => {
      callbacks.onToggleHitboxes();
    });
    this.muteBadgeBtn.addEventListener('click', () => {
      callbacks.onToggleMute();
    });
    this.menuBadgeBtn.addEventListener('click', () => {
      callbacks.onOpenMenu();
    });
  }

  public setVisible(visible: boolean): void {
    this.root.style.display = visible ? 'block' : 'none';
  }

  /**
   * Triggers a celebratory counter pop and toast notification when an item is collected.
   */
  public notifyPickup(kind: CollectibleKind, score: Readonly<CollectibleScoreState>): void {
    const allDone =
      score.ringsCollected >= score.totalRings &&
      score.fruitsCollected >= score.totalFruits &&
      score.bananasCollected >= score.totalBananas &&
      score.totalRings + score.totalFruits + score.totalBananas > 0;

    if (kind === 'ring') {
      this.ringPopTimer = 0.26;
      this.ringPillEl.style.transform = 'scale(1.13)';
      this.ringPillEl.style.boxShadow = '0 0 22px rgba(255, 212, 71, 0.65)';
    } else if (kind === 'banana') {
      this.bananaPopTimer = 0.26;
      this.bananaPillEl.style.transform = 'scale(1.13)';
      this.bananaPillEl.style.boxShadow = '0 0 22px rgba(255, 225, 53, 0.7)';
    } else {
      this.fruitPopTimer = 0.26;
      this.fruitPillEl.style.transform = 'scale(1.13)';
      this.fruitPillEl.style.boxShadow = '0 0 22px rgba(255, 140, 36, 0.65)';
    }

    if (allDone) {
      this.toastEl.textContent = 'Jungle Explorer! All Treasures Found!';
      this.toastEl.style.borderColor = 'rgba(70, 230, 140, 0.9)';
      this.toastEl.style.color = '#b8ffda';
      this.toastTimer = 3.2;
    } else if (kind === 'ring') {
      this.toastEl.textContent = '+1 Golden Ring!';
      this.toastEl.style.borderColor = 'rgba(255, 212, 71, 0.8)';
      this.toastEl.style.color = '#ffe999';
      this.toastTimer = 1.15;
    } else if (kind === 'banana') {
      this.toastEl.textContent = '+1 Jungle Banana!';
      this.toastEl.style.borderColor = 'rgba(255, 225, 53, 0.85)';
      this.toastEl.style.color = '#fef08a';
      this.toastTimer = 1.15;
    } else {
      this.toastEl.textContent = '+1 Tropical Fruit!';
      this.toastEl.style.borderColor = 'rgba(255, 140, 36, 0.85)';
      this.toastEl.style.color = '#ffc999';
      this.toastTimer = 1.15;
    }

    this.toastEl.style.opacity = '1';
    this.toastEl.style.transform = 'translateY(0) scale(1)';
  }

  /**
   * Synchronizes HUD readouts and decays active pop animations.
   */
  public update(
    score: Readonly<CollectibleScoreState>,
    invertY: boolean,
    hitboxesVisible: boolean,
    muted: boolean,
    activeDevice: ActiveInputDevice,
    dt: number,
  ): void {
    if (
      score.ringsCollected !== this.lastRings ||
      score.totalRings !== this.lastTotalRings
    ) {
      this.lastRings = score.ringsCollected;
      this.lastTotalRings = score.totalRings;
      this.ringCountEl.textContent = `${score.ringsCollected} / ${score.totalRings}`;
    }

    if (
      score.fruitsCollected !== this.lastFruits ||
      score.totalFruits !== this.lastTotalFruits
    ) {
      this.lastFruits = score.fruitsCollected;
      this.lastTotalFruits = score.totalFruits;
      this.fruitCountEl.textContent = `${score.fruitsCollected} / ${score.totalFruits}`;
    }

    if (
      score.bananasCollected !== this.lastBananas ||
      score.totalBananas !== this.lastTotalBananas
    ) {
      this.lastBananas = score.bananasCollected;
      this.lastTotalBananas = score.totalBananas;
      this.bananaCountEl.textContent = `${score.bananasCollected} / ${score.totalBananas}`;
    }

    if (invertY !== this.lastInvertY) {
      this.lastInvertY = invertY;
      this.invertBadgeBtn.textContent = invertY
        ? 'Y-Axis: Inverted (Dive)'
        : 'Y-Axis: Direct (Climb)';
      this.invertBadgeBtn.style.borderColor = invertY
        ? 'rgba(255, 112, 140, 0.65)'
        : 'rgba(6, 214, 160, 0.55)';
      this.invertBadgeBtn.style.color = invertY ? '#ffd6df' : '#dcffef';
    }

    if (muted !== this.lastMuted) {
      this.lastMuted = muted;
      this.muteBadgeBtn.textContent = muted ? 'Sound: MUTED (M)' : 'Sound: ON (M)';
      this.muteBadgeBtn.style.borderColor = muted
        ? 'rgba(248, 113, 113, 0.65)'
        : 'rgba(110, 231, 183, 0.45)';
      this.muteBadgeBtn.style.color = muted ? '#fecaca' : '#dcffef';
    }

    if (hitboxesVisible !== this.lastHitboxes || activeDevice !== this.lastDevice) {
      this.lastHitboxes = hitboxesVisible;
      const keyLabel = activeDevice === 'gamepad' ? 'X / H' : 'H';
      this.hitboxBadgeBtn.textContent = hitboxesVisible
        ? `Hitboxes: ON (${keyLabel})`
        : `Hitboxes: OFF (${keyLabel})`;
      this.hitboxBadgeBtn.style.borderColor = hitboxesVisible
        ? 'rgba(77, 255, 77, 0.75)'
        : 'rgba(255, 255, 255, 0.22)';
      this.hitboxBadgeBtn.style.color = hitboxesVisible ? '#b8ffbf' : '#b8d4e3';
    }

    if (activeDevice !== this.lastDevice) {
      this.lastDevice = activeDevice;
      this.menuBadgeBtn.textContent =
        activeDevice === 'gamepad' ? 'Birds (Menu)' : 'Birds (Esc)';
      this.controlsHintEl.innerHTML =
        activeDevice === 'gamepad'
          ? '<strong>Xbox:</strong> L-Stick Fly &nbsp;·&nbsp; A / RT Flap &nbsp;·&nbsp; R-Stick Camera &nbsp;·&nbsp; Menu Birds &nbsp;·&nbsp; Y Invert Y &nbsp;·&nbsp; X Hitboxes &nbsp;·&nbsp; View Debug'
          : '<strong>Controls:</strong> WASD / Arrows Fly &nbsp;·&nbsp; Space Flap &nbsp;·&nbsp; IJKL / QE Camera &nbsp;·&nbsp; Esc Birds &nbsp;·&nbsp; M Sound &nbsp;·&nbsp; V Invert Y &nbsp;·&nbsp; F3 Debug';
    }

    if (this.ringPopTimer > 0) {
      this.ringPopTimer -= dt;
      if (this.ringPopTimer <= 0) {
        this.ringPillEl.style.transform = 'scale(1)';
        this.ringPillEl.style.boxShadow = '0 6px 20px rgba(0,0,0,0.28)';
      }
    }

    if (this.fruitPopTimer > 0) {
      this.fruitPopTimer -= dt;
      if (this.fruitPopTimer <= 0) {
        this.fruitPillEl.style.transform = 'scale(1)';
        this.fruitPillEl.style.boxShadow = '0 6px 20px rgba(0,0,0,0.28)';
      }
    }

    if (this.bananaPopTimer > 0) {
      this.bananaPopTimer -= dt;
      if (this.bananaPopTimer <= 0) {
        this.bananaPillEl.style.transform = 'scale(1)';
        this.bananaPillEl.style.boxShadow = '0 6px 20px rgba(0,0,0,0.28)';
      }
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastEl.style.opacity = '0';
        this.toastEl.style.transform = 'translateY(8px) scale(0.92)';
      }
    }
  }

  public dispose(): void {
    this.root.remove();
  }

  private query<T extends HTMLElement>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`Missing HUD element: ${selector}`);
    }
    return el;
  }
}
