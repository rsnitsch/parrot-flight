import {
  BIRD_SPECIES_LIST,
  type BirdSpeciesConfig,
  type BirdSpeciesId,
} from '../entities/birds/BirdSpecies.ts';
import type { ActiveInputDevice, FlightInputState } from '../input/InputTypes.ts';
import type { BiomeDefinition } from '../world/BiomeDefinition.ts';

export type BirdSelectMenuMode = 'start' | 'pause';

export interface BirdSelectMenuCallbacks {
  onSelectSpecies: (speciesId: BirdSpeciesId) => void;
  onConfirm: () => void;
  onToggleInvertY: () => void;
  onToggleMute: () => void;
}

/**
 * Kid-friendly Start & Pause Bird Selection overlay with full Xbox Controller,
 * keyboard, and mouse navigation. Leaves the upper center viewport open so the
 * selected 3D bird can be inspected live in the jungle before taking off.
 */
export class BirdSelectMenu {
  private readonly root: HTMLDivElement;
  private readonly subtitleEl: HTMLElement;
  private readonly confirmBtn: HTMLButtonElement;
  private readonly invertBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly footerHintEl: HTMLElement;
  private readonly cardButtons = new Map<BirdSpeciesId, HTMLButtonElement>();
  private readonly callbacks: BirdSelectMenuCallbacks;

  private visible = true;
  private mode: BirdSelectMenuMode = 'start';
  private selectedSpeciesId: BirdSpeciesId;
  private lastInvertY: boolean | null = null;
  private lastMuted: boolean | null = null;
  private lastDevice: ActiveInputDevice | null = null;

  constructor(
    container: HTMLElement,
    initialSpeciesId: BirdSpeciesId,
    biomes: ReadonlyArray<Readonly<BiomeDefinition>>,
    callbacks: BirdSelectMenuCallbacks,
  ) {
    this.selectedSpeciesId = initialSpeciesId;
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.style.cssText = [
      'position: fixed',
      'inset: 0',
      'z-index: 120',
      'display: flex',
      'flex-direction: column',
      'justify-content: space-between',
      'padding: 18px 22px 20px',
      'background: linear-gradient(180deg, rgba(6,24,32,0.56) 0%, rgba(6,24,32,0.06) 30%, rgba(6,24,32,0.12) 55%, rgba(6,22,30,0.78) 100%)',
      'font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      'color: #f0fdf9',
      'transition: opacity 180ms ease',
    ].join(';');

    const cardsHtml = BIRD_SPECIES_LIST.map((sp) => this.renderSpeciesCardHtml(sp)).join('');
    const biomesHtml = biomes.map((b) => this.renderBiomeChipHtml(b)).join('');

    this.root.innerHTML = `
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:16px;">
        <div style="display:flex;flex-direction:column;gap:4px;text-shadow:0 3px 14px rgba(0,0,0,0.45);">
          <div style="display:flex;align-items:center;gap:10px;">
            <span style="display:inline-block;width:12px;height:12px;border-radius:999px;background:linear-gradient(135deg,#facc15,#22d3ee);box-shadow:0 0 12px rgba(250,204,21,0.7);"></span>
            <h1 style="margin:0;font-size:28px;font-weight:900;letter-spacing:0.6px;color:#fffdf5;">PARROT FLIGHT</h1>
          </div>
          <p data-role="menu-subtitle" style="margin:0;font-size:14px;font-weight:600;color:#d6f5ec;">
            Choose your bird and soar over the tropical jungle
          </p>
        </div>

        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
          <button data-role="menu-mute-btn" type="button" style="cursor:pointer;padding:7px 13px;border-radius:999px;font-size:12px;font-weight:700;border:1.5px solid rgba(110,231,183,0.55);background:rgba(10,30,38,0.78);backdrop-filter:blur(8px);color:#dcffef;box-shadow:0 4px 14px rgba(0,0,0,0.28);">
            Sound: ON (M)
          </button>
          <button data-role="menu-invert-btn" type="button" style="cursor:pointer;padding:7px 13px;border-radius:999px;font-size:12px;font-weight:700;border:1.5px solid rgba(56,189,248,0.55);background:rgba(10,30,38,0.78);backdrop-filter:blur(8px);color:#e0f7ff;box-shadow:0 4px 14px rgba(0,0,0,0.28);">
            Y-Axis: Direct (Y / V)
          </button>
        </div>
      </div>

      <div style="width:100%;max-width:1180px;margin:0 auto;display:flex;flex-direction:column;gap:12px;">
        <div data-role="species-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:12px;">
          ${cardsHtml}
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 14px;border-radius:16px;background:rgba(8,26,34,0.82);backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,0.16);box-shadow:0 10px 28px rgba(0,0,0,0.34);">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-size:11px;font-weight:800;letter-spacing:0.6px;text-transform:uppercase;color:#93c5d4;">World:</span>
            ${biomesHtml}
          </div>

          <button data-role="menu-confirm-btn" type="button" style="cursor:pointer;padding:10px 26px;border-radius:999px;border:none;font-size:15px;font-weight:900;letter-spacing:0.4px;color:#062320;background:linear-gradient(135deg,#fde047 0%,#34d399 100%);box-shadow:0 6px 22px rgba(52,211,153,0.45);transition:transform 100ms ease, filter 100ms ease;">
            Start Flight (A)
          </button>
        </div>

        <div data-role="menu-footer-hint" style="text-align:center;font-size:12px;font-weight:600;color:#d6f0ea;text-shadow:0 2px 8px rgba(0,0,0,0.6);">
          D-Pad / L-Stick: Choose Bird &nbsp;·&nbsp; A / Enter: Start &nbsp;·&nbsp; Y / V: Invert Y &nbsp;·&nbsp; X / M: Sound
        </div>
      </div>
    `;

    container.appendChild(this.root);

    this.subtitleEl = this.query('[data-role="menu-subtitle"]');
    this.confirmBtn = this.query<HTMLButtonElement>('[data-role="menu-confirm-btn"]');
    this.invertBtn = this.query<HTMLButtonElement>('[data-role="menu-invert-btn"]');
    this.muteBtn = this.query<HTMLButtonElement>('[data-role="menu-mute-btn"]');
    this.footerHintEl = this.query('[data-role="menu-footer-hint"]');

    for (const sp of BIRD_SPECIES_LIST) {
      const btn = this.query<HTMLButtonElement>(`[data-species-id="${sp.id}"]`);
      this.cardButtons.set(sp.id, btn);
      btn.addEventListener('click', () => {
        if (this.selectedSpeciesId !== sp.id) {
          this.setSelectedSpecies(sp.id);
          this.callbacks.onSelectSpecies(sp.id);
        }
      });
      btn.addEventListener('dblclick', () => {
        this.callbacks.onConfirm();
      });
    }

    this.confirmBtn.addEventListener('click', () => {
      this.callbacks.onConfirm();
    });
    this.invertBtn.addEventListener('click', () => {
      this.callbacks.onToggleInvertY();
    });
    this.muteBtn.addEventListener('click', () => {
      this.callbacks.onToggleMute();
    });

    this.refreshSelectionStyles();
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public getMode(): BirdSelectMenuMode {
    return this.mode;
  }

  public open(mode: BirdSelectMenuMode, currentSpeciesId: BirdSpeciesId): void {
    this.mode = mode;
    this.selectedSpeciesId = currentSpeciesId;
    this.visible = true;
    this.root.style.display = 'flex';
    this.root.style.opacity = '1';
    this.root.style.pointerEvents = 'auto';

    this.subtitleEl.textContent =
      mode === 'start'
        ? 'Choose your bird and soar over the tropical jungle'
        : 'Flight paused — switch birds anytime or resume your adventure';

    this.updateConfirmLabel();
    this.refreshSelectionStyles();
  }

  public close(): void {
    this.visible = false;
    this.root.style.opacity = '0';
    this.root.style.pointerEvents = 'none';
    this.root.style.display = 'none';
  }

  public setSelectedSpecies(speciesId: BirdSpeciesId): void {
    this.selectedSpeciesId = speciesId;
    this.refreshSelectionStyles();
  }

  /**
   * Processes controller and keyboard navigation while the menu is open.
   */
  public handleInput(input: FlightInputState): void {
    if (!this.visible) {
      return;
    }

    if (input.menuNavX !== 0) {
      const currentIdx = BIRD_SPECIES_LIST.findIndex((s) => s.id === this.selectedSpeciesId);
      const count = BIRD_SPECIES_LIST.length;
      const nextIdx = (currentIdx + input.menuNavX + count) % count;
      const nextSpecies = BIRD_SPECIES_LIST[nextIdx];
      this.setSelectedSpecies(nextSpecies.id);
      this.callbacks.onSelectSpecies(nextSpecies.id);
    }

    // In menu mode, Xbox X or Keyboard M toggles sound mute.
    if (input.toggleMuteJustPressed || (input.activeDevice === 'gamepad' && input.toggleHitboxesJustPressed)) {
      this.callbacks.onToggleMute();
    }

    if (input.menuConfirmJustPressed) {
      this.callbacks.onConfirm();
      return;
    }

    if (this.mode === 'pause' && (input.menuCancelJustPressed || input.toggleMenuJustPressed)) {
      this.callbacks.onConfirm();
    }
  }

  /**
   * Synchronizes dynamic toggle badges and active device hints without redundant DOM writes.
   */
  public syncState(
    invertY: boolean,
    muted: boolean,
    activeDevice: ActiveInputDevice,
  ): void {
    if (invertY !== this.lastInvertY || activeDevice !== this.lastDevice) {
      this.lastInvertY = invertY;
      const key = activeDevice === 'gamepad' ? 'Y' : 'V';
      this.invertBtn.textContent = invertY
        ? `Y-Axis: Inverted (${key})`
        : `Y-Axis: Direct (${key})`;
      this.invertBtn.style.borderColor = invertY
        ? 'rgba(255, 112, 140, 0.7)'
        : 'rgba(56, 189, 248, 0.6)';
      this.invertBtn.style.color = invertY ? '#ffd6df' : '#e0f7ff';
    }

    if (muted !== this.lastMuted || activeDevice !== this.lastDevice) {
      this.lastMuted = muted;
      const key = activeDevice === 'gamepad' ? 'X' : 'M';
      this.muteBtn.textContent = muted
        ? `Sound: MUTED (${key})`
        : `Sound: ON (${key})`;
      this.muteBtn.style.borderColor = muted
        ? 'rgba(248, 113, 113, 0.7)'
        : 'rgba(110, 231, 183, 0.6)';
      this.muteBtn.style.color = muted ? '#fecaca' : '#dcffef';
    }

    if (activeDevice !== this.lastDevice) {
      this.lastDevice = activeDevice;
      this.updateConfirmLabel();
      this.footerHintEl.innerHTML =
        activeDevice === 'gamepad'
          ? '<strong>Xbox Controller:</strong> D-Pad / L-Stick / LB·RB Choose Bird &nbsp;·&nbsp; A Confirm &nbsp;·&nbsp; B Back &nbsp;·&nbsp; Y Invert Y &nbsp;·&nbsp; X Mute Sound'
          : '<strong>Keyboard / Mouse:</strong> ← / → or A / D Choose Bird &nbsp;·&nbsp; Enter / Space Start &nbsp;·&nbsp; V Invert Y &nbsp;·&nbsp; M Mute Sound';
    }
  }

  public dispose(): void {
    this.root.remove();
  }

  private updateConfirmLabel(): void {
    const isGamepad = this.lastDevice === 'gamepad';
    if (this.mode === 'start') {
      this.confirmBtn.textContent = isGamepad ? 'Start Flight (A)' : 'Start Flight (Enter)';
    } else {
      this.confirmBtn.textContent = isGamepad ? 'Resume Flight (A / B)' : 'Resume Flight (Esc)';
    }
  }

  private refreshSelectionStyles(): void {
    for (const [id, btn] of this.cardButtons) {
      const selected = id === this.selectedSpeciesId;
      btn.style.borderColor = selected
        ? 'rgba(253, 224, 71, 0.95)'
        : 'rgba(255, 255, 255, 0.16)';
      btn.style.background = selected
        ? 'rgba(13, 44, 56, 0.92)'
        : 'rgba(8, 25, 33, 0.76)';
      btn.style.transform = selected ? 'translateY(-4px) scale(1.015)' : 'translateY(0) scale(1)';
      btn.style.boxShadow = selected
        ? '0 10px 26px rgba(0,0,0,0.42), 0 0 0 2px rgba(253,224,71,0.38)'
        : '0 6px 16px rgba(0,0,0,0.28)';
      btn.setAttribute('aria-pressed', String(selected));
    }
  }

  private renderSpeciesCardHtml(sp: Readonly<BirdSpeciesConfig>): string {
    const swatchesHtml = sp.swatches
      .map(
        (hex) =>
          `<span style="display:inline-block;width:13px;height:13px;border-radius:999px;background:${hex};border:1.5px solid rgba(255,255,255,0.55);"></span>`,
      )
      .join('');

    return `
      <button
        data-species-id="${sp.id}"
        type="button"
        style="cursor:pointer;text-align:left;display:flex;flex-direction:column;gap:7px;padding:10px 11px;border-radius:16px;border:2px solid rgba(255,255,255,0.16);background:rgba(8,25,33,0.76);backdrop-filter:blur(10px);color:#f0fdf9;transition:transform 120ms ease, border-color 120ms ease, background 120ms ease, box-shadow 120ms ease;"
      >
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
          <strong style="font-size:14.5px;font-weight:800;color:#fffdf5;">${sp.displayName}</strong>
          <div style="display:flex;align-items:center;gap:4px;">${swatchesHtml}</div>
        </div>
        <div style="font-size:11px;font-weight:700;letter-spacing:0.3px;text-transform:uppercase;color:#6ee7b7;">
          ${sp.tagline}
        </div>
        <p style="margin:0;font-size:11.5px;line-height:1.35;color:#cde4e0;min-height:46px;">
          ${sp.description}
        </p>
        <div style="display:flex;flex-direction:column;gap:4px;margin-top:2px;">
          ${this.renderStatBarHtml('Speed', sp.stats.speed, '#38bdf8')}
          ${this.renderStatBarHtml('Agility', sp.stats.agility, '#facc15')}
          ${this.renderStatBarHtml('Glide', sp.stats.glide, '#34d399')}
        </div>
      </button>
    `;
  }

  private renderStatBarHtml(label: string, value: number, color: string): string {
    const pct = Math.max(0, Math.min(100, (value / 5) * 100));
    return `
      <div style="display:flex;align-items:center;gap:6px;font-size:10.5px;font-weight:700;color:#b8d7d3;">
        <span style="width:42px;">${label}</span>
        <div style="flex:1;height:5px;border-radius:999px;background:rgba(255,255,255,0.14);overflow:hidden;">
          <div style="width:${pct}%;height:100%;border-radius:999px;background:${color};"></div>
        </div>
      </div>
    `;
  }

  private renderBiomeChipHtml(biome: Readonly<BiomeDefinition>): string {
    const isAvailable = biome.available !== false;
    const dotColor = biome.themeColor ?? '#2ea84e';
    if (isAvailable) {
      return `
        <span style="display:inline-flex;align-items:center;gap:6px;padding:4px 11px;border-radius:999px;font-size:11.5px;font-weight:800;background:rgba(46,168,78,0.28);border:1.5px solid rgba(110,231,183,0.75);color:#ecfdf5;">
          <span style="width:8px;height:8px;border-radius:999px;background:${dotColor};"></span>
          ${biome.name}
        </span>
      `;
    }
    return `
      <span title="${biome.description ?? ''}" style="display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;background:rgba(255,255,255,0.06);border:1px dashed rgba(255,255,255,0.22);color:#94b8c4;">
        <span style="width:7px;height:7px;border-radius:999px;background:${dotColor};opacity:0.55;"></span>
        ${biome.name} <em style="font-style:normal;opacity:0.75;font-size:10px;">(Soon)</em>
      </span>
    `;
  }

  private query<T extends HTMLElement>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) {
      throw new Error(`Missing BirdSelectMenu element: ${selector}`);
    }
    return el;
  }
}
