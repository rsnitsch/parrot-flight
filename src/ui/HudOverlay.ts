import type {
  CollectibleKind,
  CollectibleScoreState,
} from '../entities/CollectiblesManager.ts';
import type { LandingPromptKind, LocomotionMode } from '../flightPhysics/FlightState.ts';
import {
  DEFAULT_SURVIVAL_CONFIG,
  type SurvivalState,
} from '../flightPhysics/SurvivalSystem.ts';
import type { ActiveInputDevice } from '../input/InputTypes.ts';

const HUD_VITALS_STYLE_ID = 'hud-vitals-pulse-style';

export interface HudOverlayCallbacks {
  onToggleInvertY: () => void;
  onToggleHitboxes: () => void;
  onToggleMute: () => void;
  onOpenMenu: () => void;
}

/**
 * Kid-friendly tropical HUD displaying Golden Ring & Tropical Fruit counters,
 * Hunger, Thirst & Fitness vitals bars, animated pickup pop notifications, live
 * Sound / Y-axis / Hitbox / Menu badges, and concise controller/keyboard hints.
 * Avoids per-frame DOM writes when idle.
 */
export class HudOverlay {
  private readonly root: HTMLDivElement;
  private readonly ringPillEl: HTMLElement;
  private readonly ringCountEl: HTMLElement;
  private readonly fruitPillEl: HTMLElement;
  private readonly fruitCountEl: HTMLElement;
  private readonly bananaPillEl: HTMLElement;
  private readonly bananaCountEl: HTMLElement;
  private readonly hungerRowEl: HTMLElement;
  private readonly hungerFillEl: HTMLElement;
  private readonly hungerPctEl: HTMLElement;
  private readonly thirstRowEl: HTMLElement;
  private readonly thirstFillEl: HTMLElement;
  private readonly thirstPctEl: HTMLElement;
  private readonly fitnessTrackEl: HTMLElement;
  private readonly fitnessFillEl: HTMLElement;
  private readonly fitnessPctEl: HTMLElement;
  private readonly invertBadgeBtn: HTMLButtonElement;
  private readonly hitboxBadgeBtn: HTMLButtonElement;
  private readonly muteBadgeBtn: HTMLButtonElement;
  private readonly menuBadgeBtn: HTMLButtonElement;
  private readonly toastEl: HTMLElement;
  private readonly actionPromptEl: HTMLElement;
  private readonly controlsHintEl: HTMLElement;
  private readonly exhaustedVignetteEl: HTMLElement;
  private readonly canvasEl: HTMLCanvasElement | null;

  private lastRings = -1;
  private lastFruits = -1;
  private lastBananas = -1;
  private lastHungerPct = -1;
  private lastThirstPct = -1;
  private lastFitnessPct = -1;
  private lastFitnessZero: boolean | null = null;
  private lastHungerLow: boolean | null = null;
  private lastThirstLow: boolean | null = null;
  private lastInvertY: boolean | null = null;
  private lastHitboxes: boolean | null = null;
  private lastMuted: boolean | null = null;
  private lastDevice: ActiveInputDevice | null = null;
  private lastPromptText = '';

  private ringPopTimer = 0;
  private fruitPopTimer = 0;
  private bananaPopTimer = 0;
  private toastTimer = 0;
  private exhaustedPulseTimer = 0;

  constructor(container: HTMLElement, callbacks: HudOverlayCallbacks) {
    if (typeof document !== 'undefined' && !document.getElementById(HUD_VITALS_STYLE_ID)) {
      const style = document.createElement('style');
      style.id = HUD_VITALS_STYLE_ID;
      style.textContent = `
        @keyframes hud-vitals-pulse {
          0%, 100% { transform: scale(1); box-shadow: 0 0 0 rgba(255, 110, 90, 0); }
          50% { transform: scale(1.03); box-shadow: 0 0 14px rgba(255, 110, 90, 0.72); }
        }
        @keyframes hud-fitness-empty-blink {
          0%, 100% { background-color: rgba(255, 255, 255, 0.14); }
          50% { background-color: rgba(239, 68, 68, 0.88); }
        }
      `;
      document.head.appendChild(style);
    }

    this.root = document.createElement('div');
    this.root.style.cssText = [
      'position: fixed',
      'inset: 0',
      'pointer-events: none',
      'z-index: 80',
      'font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    ].join(';');

    this.root.innerHTML = `
      <div data-role="exhausted-vignette" style="position:fixed;inset:0;pointer-events:none;opacity:0;background:radial-gradient(circle at center, rgba(220,38,38,0) 45%, rgba(220,38,38,0.34) 100%);transition:opacity 120ms ease-out;"></div>

      <div style="position:absolute;top:14px;left:16px;display:flex;flex-direction:column;gap:8px;min-width:196px;padding:10px 13px;border-radius:16px;background:rgba(10,28,36,0.72);backdrop-filter:blur(8px);border:1.5px solid rgba(255,255,255,0.18);box-shadow:0 6px 20px rgba(0,0,0,0.28);color:#f3faf8;">
        <div data-role="hunger-row" style="display:flex;align-items:center;gap:9px;padding:3px 5px;border-radius:10px;border:1px solid transparent;transition:border-color 180ms ease;">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" style="flex-shrink:0;">
            <ellipse cx="12" cy="13.5" rx="6.2" ry="6.8" fill="#ff8c24"/>
            <ellipse cx="10.2" cy="11.2" rx="1.8" ry="2.5" fill="#ffb86c" opacity="0.72"/>
            <path d="M12 6.5 C12 3.6, 16.2 2.9, 17.2 5.4 C15.0 6.6, 13.3 6.8, 12 6.5 Z" fill="#46d652"/>
          </svg>
          <div style="flex:1;display:flex;flex-direction:column;gap:3px;">
            <div style="display:flex;justify-content:space-between;align-items:baseline;line-height:1;">
              <span style="font-size:10px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;color:#ffd099;">Food</span>
              <strong data-role="hunger-pct" style="font-size:11px;font-weight:800;font-variant-numeric:tabular-nums;color:#fff7ed;">100%</strong>
            </div>
            <div style="height:8px;width:100%;border-radius:999px;background:rgba(255,255,255,0.14);overflow:hidden;">
              <div data-role="hunger-fill" style="height:100%;width:100%;border-radius:999px;background:linear-gradient(90deg, #ff7a18 0%, #ffb703 48%, #7ae582 100%);transition:width 140ms linear;"></div>
            </div>
          </div>
        </div>

        <div data-role="thirst-row" style="display:flex;align-items:center;gap:9px;padding:3px 5px;border-radius:10px;border:1px solid transparent;transition:border-color 180ms ease;">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" style="flex-shrink:0;">
            <path d="M12 3.2 C12 3.2, 6 10.6, 6 14.6 C6 18.0, 8.7 20.8, 12 20.8 C15.3 20.8, 18 18.0, 18 14.6 C18 10.6, 12 3.2, 12 3.2 Z" fill="#38bdf8"/>
            <path d="M9.6 13.6 C9.6 15.8, 10.6 17.2, 12.2 17.6" stroke="#e0f7ff" stroke-width="1.8" stroke-linecap="round" opacity="0.8"/>
          </svg>
          <div style="flex:1;display:flex;flex-direction:column;gap:3px;">
            <div style="display:flex;justify-content:space-between;align-items:baseline;line-height:1;">
              <span style="font-size:10px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;color:#a5f3fc;">Water</span>
              <strong data-role="thirst-pct" style="font-size:11px;font-weight:800;font-variant-numeric:tabular-nums;color:#ecfeff;">100%</strong>
            </div>
            <div style="height:8px;width:100%;border-radius:999px;background:rgba(255,255,255,0.14);overflow:hidden;">
              <div data-role="thirst-fill" style="height:100%;width:100%;border-radius:999px;background:linear-gradient(90deg, #0ea5e9 0%, #22d3ee 55%, #5eead4 100%);transition:width 140ms linear;"></div>
            </div>
          </div>
        </div>

        <div style="height:1px;background:rgba(255,255,255,0.12);margin:0 4px;"></div>

        <div data-role="fitness-row" style="display:flex;align-items:center;gap:9px;padding:3px 5px;border-radius:10px;">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" style="flex-shrink:0;">
            <path d="M13.4 2.8 L5.6 13.2 H11.5 L10.2 21.2 L18.4 10.6 H12.4 L13.4 2.8 Z" fill="#a3e635" stroke="#ecfccb" stroke-width="0.8" stroke-linejoin="round"/>
          </svg>
          <div style="flex:1;display:flex;flex-direction:column;gap:3px;">
            <div style="display:flex;justify-content:space-between;align-items:baseline;line-height:1;">
              <span style="font-size:10px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;color:#d9f99d;">Fitness</span>
              <strong data-role="fitness-pct" style="font-size:11px;font-weight:800;font-variant-numeric:tabular-nums;color:#f7fee7;">100%</strong>
            </div>
            <div data-role="fitness-track" style="height:8px;width:100%;border-radius:999px;background-color:rgba(255,255,255,0.14);overflow:hidden;">
              <div data-role="fitness-fill" style="height:100%;width:100%;border-radius:999px;background-color:hsl(125, 82%, 52%);transition:width 140ms linear, background-color 140ms linear;"></div>
            </div>
          </div>
        </div>
      </div>

      <div style="position:absolute;top:14px;right:16px;display:flex;flex-direction:column;align-items:flex-end;gap:8px;">
        <div style="display:flex;align-items:center;gap:10px;">
          <div data-role="ring-pill" style="display:flex;align-items:center;gap:9px;padding:8px 14px;border-radius:999px;background:rgba(10,28,36,0.72);backdrop-filter:blur(8px);border:1.5px solid rgba(255,212,71,0.55);box-shadow:0 6px 20px rgba(0,0,0,0.28);color:#fff9e6;transition:transform 90ms ease-out, box-shadow 140ms ease-out;">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="8.2" stroke="#ffd447" stroke-width="3.4"/>
              <circle cx="9.5" cy="9.2" r="1.4" fill="#fff7cc"/>
            </svg>
            <div style="display:flex;flex-direction:column;line-height:1.1;">
              <span style="font-size:10px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;color:#ffe28a;">Rings</span>
              <strong data-role="ring-count" style="font-size:16px;font-weight:800;font-variant-numeric:tabular-nums;">0</strong>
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
              <strong data-role="fruit-count" style="font-size:16px;font-weight:800;font-variant-numeric:tabular-nums;">0</strong>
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
              <strong data-role="banana-count" style="font-size:16px;font-weight:800;font-variant-numeric:tabular-nums;">0</strong>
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

      <div style="position:absolute;bottom:52px;left:50%;transform:translateX(-50%);">
        <div data-role="action-prompt" style="opacity:0;transform:translateY(4px);padding:6px 16px;border-radius:999px;background:rgba(10,32,42,0.82);backdrop-filter:blur(8px);border:1.5px solid rgba(110,231,183,0.65);color:#ecfdf5;font-size:12.5px;font-weight:700;letter-spacing:0.25px;white-space:nowrap;box-shadow:0 6px 18px rgba(0,0,0,0.3);transition:opacity 160ms ease, transform 160ms ease;">
        </div>
      </div>

      <div style="position:absolute;bottom:14px;left:50%;transform:translateX(-50%);">
        <div data-role="controls-hint" style="padding:6px 16px;border-radius:999px;background:rgba(10,26,34,0.62);backdrop-filter:blur(6px);border:1px solid rgba(255,255,255,0.16);color:#e4f4f1;font-size:11.5px;font-weight:500;white-space:nowrap;box-shadow:0 4px 14px rgba(0,0,0,0.22);">
          L-Stick / WASD: Fly &nbsp;·&nbsp; A / RT / Space: Flap &nbsp;·&nbsp; B / LT / C / Shift: Land &nbsp;·&nbsp; R-Stick: Camera &nbsp;·&nbsp; Menu / Esc: Birds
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
    this.hungerRowEl = this.query('[data-role="hunger-row"]');
    this.hungerFillEl = this.query('[data-role="hunger-fill"]');
    this.hungerPctEl = this.query('[data-role="hunger-pct"]');
    this.thirstRowEl = this.query('[data-role="thirst-row"]');
    this.thirstFillEl = this.query('[data-role="thirst-fill"]');
    this.thirstPctEl = this.query('[data-role="thirst-pct"]');
    this.fitnessTrackEl = this.query('[data-role="fitness-track"]');
    this.fitnessFillEl = this.query('[data-role="fitness-fill"]');
    this.fitnessPctEl = this.query('[data-role="fitness-pct"]');
    this.invertBadgeBtn = this.query<HTMLButtonElement>('[data-role="invert-badge"]');
    this.hitboxBadgeBtn = this.query<HTMLButtonElement>('[data-role="hitbox-badge"]');
    this.muteBadgeBtn = this.query<HTMLButtonElement>('[data-role="mute-badge"]');
    this.menuBadgeBtn = this.query<HTMLButtonElement>('[data-role="menu-badge"]');
    this.toastEl = this.query('[data-role="pickup-toast"]');
    this.actionPromptEl = this.query('[data-role="action-prompt"]');
    this.controlsHintEl = this.query('[data-role="controls-hint"]');
    this.exhaustedVignetteEl = this.query('[data-role="exhausted-vignette"]');
    this.canvasEl = container.querySelector('canvas');
    if (this.canvasEl) {
      this.canvasEl.style.transition = 'transform 140ms ease-out';
    }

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
   * Triggers a brief, subtle red vignette flash and screen zoom pulse when a
   * flap attempt is blocked by the low-fitness forced cooldown.
   */
  public triggerExhaustedPulse(): void {
    this.exhaustedPulseTimer = 0.2;
    this.exhaustedVignetteEl.style.opacity = '1';
    if (this.canvasEl) {
      this.canvasEl.style.transform = 'scale(1.022)';
    }
  }

  /**
   * Triggers a celebratory counter pop and toast notification when an item is collected.
   */
  public notifyPickup(kind: CollectibleKind): void {
    if (kind === 'ring') {
      this.ringPopTimer = 0.26;
      this.ringPillEl.style.transform = 'scale(1.13)';
      this.ringPillEl.style.boxShadow = '0 0 22px rgba(255, 212, 71, 0.65)';
      this.toastEl.textContent = '+1 Golden Ring!';
      this.toastEl.style.borderColor = 'rgba(255, 212, 71, 0.8)';
      this.toastEl.style.color = '#ffe999';
      this.toastTimer = 1.15;
    } else if (kind === 'banana') {
      this.bananaPopTimer = 0.26;
      this.bananaPillEl.style.transform = 'scale(1.13)';
      this.bananaPillEl.style.boxShadow = '0 0 22px rgba(255, 225, 53, 0.7)';
      this.toastEl.textContent = '+1 Jungle Banana!';
      this.toastEl.style.borderColor = 'rgba(255, 225, 53, 0.85)';
      this.toastEl.style.color = '#fef08a';
      this.toastTimer = 1.15;
    } else {
      this.fruitPopTimer = 0.26;
      this.fruitPillEl.style.transform = 'scale(1.13)';
      this.fruitPillEl.style.boxShadow = '0 0 22px rgba(255, 140, 36, 0.65)';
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
    survival: Readonly<SurvivalState>,
    invertY: boolean,
    hitboxesVisible: boolean,
    muted: boolean,
    activeDevice: ActiveInputDevice,
    dt: number,
    locomotionMode: LocomotionMode = 'flying',
    nearbyPrompt: LandingPromptKind = 'none',
  ): void {
    if (score.ringsCollected !== this.lastRings) {
      this.lastRings = score.ringsCollected;
      this.ringCountEl.textContent = `${score.ringsCollected}`;
    }

    if (score.fruitsCollected !== this.lastFruits) {
      this.lastFruits = score.fruitsCollected;
      this.fruitCountEl.textContent = `${score.fruitsCollected}`;
    }

    if (score.bananasCollected !== this.lastBananas) {
      this.lastBananas = score.bananasCollected;
      this.bananaCountEl.textContent = `${score.bananasCollected}`;
    }

    const hungerPct = Math.round(Math.max(0, Math.min(100, survival.hunger)));
    if (hungerPct !== this.lastHungerPct) {
      this.lastHungerPct = hungerPct;
      this.hungerFillEl.style.width = `${hungerPct}%`;
      this.hungerPctEl.textContent = `${hungerPct}%`;
    }

    const hungerLow = survival.hunger < 25;
    if (hungerLow !== this.lastHungerLow) {
      this.lastHungerLow = hungerLow;
      this.hungerRowEl.style.animation = hungerLow
        ? 'hud-vitals-pulse 1.1s ease-in-out infinite'
        : 'none';
      this.hungerRowEl.style.borderColor = hungerLow
        ? 'rgba(255, 120, 90, 0.85)'
        : 'transparent';
    }

    const thirstPct = Math.round(Math.max(0, Math.min(100, survival.thirst)));
    if (thirstPct !== this.lastThirstPct) {
      this.lastThirstPct = thirstPct;
      this.thirstFillEl.style.width = `${thirstPct}%`;
      this.thirstPctEl.textContent = `${thirstPct}%`;
    }

    const thirstLow = survival.thirst < 25;
    if (thirstLow !== this.lastThirstLow) {
      this.lastThirstLow = thirstLow;
      this.thirstRowEl.style.animation = thirstLow
        ? 'hud-vitals-pulse 1.1s ease-in-out infinite'
        : 'none';
      this.thirstRowEl.style.borderColor = thirstLow
        ? 'rgba(255, 120, 90, 0.85)'
        : 'transparent';
    }

    const minScale = DEFAULT_SURVIVAL_CONFIG.minPerformanceScale;
    const fitnessNorm = Math.max(
      0,
      Math.min(1, (survival.performanceScale - minScale) / Math.max(0.001, 1 - minScale)),
    );
    const fitnessPct = Math.round(fitnessNorm * 100);
    if (fitnessPct !== this.lastFitnessPct) {
      this.lastFitnessPct = fitnessPct;
      const hue = Math.round(fitnessNorm * 125);
      this.fitnessFillEl.style.width = `${fitnessPct}%`;
      this.fitnessFillEl.style.backgroundColor = `hsl(${hue}, 82%, 52%)`;
      this.fitnessPctEl.textContent = `${fitnessPct}%`;
    }

    const fitnessZero = fitnessPct === 0;
    if (fitnessZero !== this.lastFitnessZero) {
      this.lastFitnessZero = fitnessZero;
      this.fitnessTrackEl.style.animation = fitnessZero
        ? 'hud-fitness-empty-blink 0.85s ease-in-out infinite'
        : 'none';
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
          ? '<strong>Xbox:</strong> L-Stick Fly &nbsp;·&nbsp; A / RT Flap &nbsp;·&nbsp; LT Brake &nbsp;·&nbsp; B Land &nbsp;·&nbsp; R-Stick Camera &nbsp;·&nbsp; Menu Birds &nbsp;·&nbsp; Y Invert Y &nbsp;·&nbsp; X Hitboxes'
          : '<strong>Controls:</strong> WASD / Arrows Fly &nbsp;·&nbsp; Space Flap &nbsp;·&nbsp; Shift Brake &nbsp;·&nbsp; C Land &nbsp;·&nbsp; IJKL / QE Camera &nbsp;·&nbsp; Esc Birds &nbsp;·&nbsp; M Sound &nbsp;·&nbsp; F3 Debug';
    }

    let promptText = '';
    if (locomotionMode === 'flying') {
      if (nearbyPrompt === 'perch') {
        promptText = activeDevice === 'gamepad' ? 'Press B to Perch' : 'Press C to Perch';
      } else if (nearbyPrompt === 'ground') {
        promptText = activeDevice === 'gamepad' ? 'Press B to Land' : 'Press C to Land';
      } else if (nearbyPrompt === 'brake_perch' || nearbyPrompt === 'brake_ground') {
        promptText =
          activeDevice === 'gamepad' ? 'Hold LT to Slow Down' : 'Hold Shift to Slow Down';
      }
    } else {
      promptText =
        activeDevice === 'gamepad' ? 'Press A / RT to Take Off' : 'Press Space to Take Off';
    }

    if (promptText !== this.lastPromptText) {
      this.lastPromptText = promptText;
      if (promptText) {
        this.actionPromptEl.textContent = promptText;
        this.actionPromptEl.style.opacity = '1';
        this.actionPromptEl.style.transform = 'translateY(0)';
      } else {
        this.actionPromptEl.style.opacity = '0';
        this.actionPromptEl.style.transform = 'translateY(4px)';
      }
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

    if (this.exhaustedPulseTimer > 0) {
      this.exhaustedPulseTimer -= dt;
      if (this.exhaustedPulseTimer <= 0) {
        this.exhaustedVignetteEl.style.opacity = '0';
        if (this.canvasEl) {
          this.canvasEl.style.transform = 'scale(1)';
        }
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
