import type { CollectibleKind } from '../entities/CollectiblesManager.ts';
import type { WildlifeAudioProximity } from '../entities/wildlife/AmbientWildlifeManager.ts';
import type { CollisionSurfaceType } from '../flightPhysics/CollisionResolver.ts';

const MUTE_STORAGE_KEY = 'parrot-flight.muted';
const MASTER_DEFAULT_VOLUME = 0.72;
const BOUNCE_COOLDOWN_SEC = 0.26;
const WATER_SIP_COOLDOWN_SEC = 0.32;
const EXHAUSTED_FLAP_COOLDOWN_SEC = 0.28;
const TIRED_WARNING_MIN_COOLDOWN_SEC = 5.5;
const TIRED_WARNING_MAX_COOLDOWN_SEC = 7.5;

/**
 * 100% procedural Web Audio synthesizer for Parrot Flight.
 * Generates all sound effects and tropical ambience in real time without
 * external audio files:
 * - Organic wing-flap whoosh coupled to flap strength
 * - Cheerful chimes for Golden Rings, Tropical Fruits, and full completion
 * - Soft bounce / water splash / leafy rustle SFX with anti-spam cooldown
 * - Subtle water-sip / droplet cue while skimming low over the river
 * - Occasional tired "ugh" cue when hunger or thirst is critically low
 * - Speed-modulated flight airflow & subtle jungle ambience with distant bird chirps
 * - Proximity-reactive wildlife audio (hummingbird wing hum, flock chirps, frog croaks)
 * - Crisp UI navigation ticks for the controller-driven Bird Select menu
 */
export class AudioSystem {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private frogGlottalWave: PeriodicWave | null = null;

  // Continuous ambient bed nodes (created lazily once AudioContext unlocks).
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private breezeGain: GainNode | null = null;
  private hummingbirdHumOsc: OscillatorNode | null = null;
  private hummingbirdHumHarmonic: OscillatorNode | null = null;
  private hummingbirdHumGain: GainNode | null = null;
  private ambienceStarted = false;

  private muted: boolean;
  private volume = MASTER_DEFAULT_VOLUME;
  private bounceCooldown = 0;
  private waterSipCooldown = 0;
  private tiredWarningCooldown = 0;
  private exhaustedFlapCooldown = 0;
  private flockCallCooldown = 1.4;
  private frogCroakCooldown = 1.8;
  private humModPhase = 0;
  private nextChirpTimer = 3.2;
  private disposed = false;

  private readonly onUserGesture = (): void => {
    this.unlock();
  };

  constructor() {
    this.muted = this.loadMutePreference();

    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.onUserGesture, { passive: true });
      window.addEventListener('keydown', this.onUserGesture, { passive: true });
    }
  }

  /**
   * Unlocks or resumes the Web Audio context after a user gesture or gamepad press.
   * Safe to call repeatedly; no-ops in non-browser environments.
   */
  public unlock(): void {
    if (this.disposed || typeof window === 'undefined') {
      return;
    }

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        return;
      }

      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : this.volume;
        this.masterGain.connect(this.ctx.destination);
        this.noiseBuffer = this.createWhiteNoiseBuffer(this.ctx, 2.0);
        this.frogGlottalWave = this.createFrogGlottalWave(this.ctx);
        this.startAmbientBeds();
      } catch {
        this.ctx = null;
        return;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Ignore autoplay rejection until the next direct user gesture.
      });
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.saveMutePreference(muted);
    this.applyMasterGain();
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.applyMasterGain();
  }

  public getVolume(): number {
    return this.volume;
  }

  /**
   * Updates continuous flight airflow, jungle breeze, distant bird chirps,
   * and bounce SFX debounce timers. Called once per fixed tick.
   */
  public updateFlightAmbience(
    speedNorm: number,
    isPaused: boolean,
    dt: number,
  ): void {
    if (this.bounceCooldown > 0) {
      this.bounceCooldown = Math.max(0, this.bounceCooldown - dt);
    }
    if (this.waterSipCooldown > 0) {
      this.waterSipCooldown = Math.max(0, this.waterSipCooldown - dt);
    }
    if (this.tiredWarningCooldown > 0) {
      this.tiredWarningCooldown = Math.max(0, this.tiredWarningCooldown - dt);
    }
    if (this.exhaustedFlapCooldown > 0) {
      this.exhaustedFlapCooldown = Math.max(0, this.exhaustedFlapCooldown - dt);
    }

    if (!this.ctx || this.ctx.state !== 'running' || !this.ambienceStarted) {
      return;
    }

    const now = this.ctx.currentTime;
    const clampedSpeed = Math.max(0, Math.min(1, speedNorm));

    // Airflow wind: near-silent when grounded/perched, gentle whisper at cruise, airier rush in dives.
    if (this.windFilter && this.windGain) {
      const isGrounded = clampedSpeed <= 0.001;
      const targetFreq = isPaused ? 220 : isGrounded ? 200 : 280 + clampedSpeed * 680;
      const targetGain = isPaused ? 0.008 : isGrounded ? 0.004 : 0.02 + clampedSpeed * 0.075;
      this.windFilter.frequency.setTargetAtTime(targetFreq, now, 0.08);
      this.windGain.gain.setTargetAtTime(targetGain, now, 0.08);
    }

    // Subtle warm tropical jungle breeze.
    if (this.breezeGain) {
      const targetBreeze = isPaused ? 0.018 : 0.026;
      this.breezeGain.gain.setTargetAtTime(targetBreeze, now, 0.15);
    }

    // Occasional distant tropical bird chirps for living jungle atmosphere.
    if (!this.muted) {
      this.nextChirpTimer -= dt;
      if (this.nextChirpTimer <= 0) {
        this.nextChirpTimer = 3.8 + Math.random() * 4.8;
        this.playDistantJungleChirp();
      }
    }
  }

  /**
   * Updates proximity-reactive ambient wildlife audio:
   * - Continuous soft wing-hum when near a hummingbird
   * - Cheerful flock bird chirps/trills when flying near a flock
   * - Resonant riverbank frog croaks when near the shore
   */
  public updateWildlifeAmbience(
    proximity: Readonly<WildlifeAudioProximity> | null,
    isPaused: boolean,
    dt: number,
  ): void {
    if (this.flockCallCooldown > 0) {
      this.flockCallCooldown = Math.max(0, this.flockCallCooldown - dt);
    }
    if (this.frogCroakCooldown > 0) {
      this.frogCroakCooldown = Math.max(0, this.frogCroakCooldown - dt);
    }

    if (!this.ctx || this.ctx.state !== 'running' || !this.ambienceStarted) {
      return;
    }

    const now = this.ctx.currentTime;

    // 1. Continuous hummingbird wing-hum bed (smooth quadratic proximity falloff within 18m).
    if (this.hummingbirdHumGain && this.hummingbirdHumOsc && this.hummingbirdHumHarmonic) {
      let targetHumGain = 0;
      if (!isPaused && !this.muted && proximity && proximity.nearestHummingbirdDist < 18) {
        const t = 1 - proximity.nearestHummingbirdDist / 18;
        targetHumGain = t * t * 0.12;
        this.humModPhase += dt * 7.5;
        const baseFreq = 62 + Math.sin(this.humModPhase) * 5.5;
        this.hummingbirdHumOsc.frequency.setTargetAtTime(baseFreq, now, 0.05);
        this.hummingbirdHumHarmonic.frequency.setTargetAtTime(baseFreq * 2.02, now, 0.05);
      }
      this.hummingbirdHumGain.gain.setTargetAtTime(targetHumGain, now, 0.08);
    }

    if (isPaused || this.muted || !proximity) {
      return;
    }

    // 2. Flock bird chirps / tropical calls when within 68m of a flock.
    if (proximity.nearestFlockDist < 68 && this.flockCallCooldown <= 0) {
      const prox01 = Math.max(0.18, 1 - proximity.nearestFlockDist / 68);
      this.flockCallCooldown = 1.6 + Math.random() * 2.1;
      this.playFlockCall(prox01);
    }

    // 3. Riverbank frog croaks when within 52m of a frog.
    if (proximity.nearestFrogDist < 52 && this.frogCroakCooldown <= 0) {
      const prox01 = Math.max(0.28, 1 - proximity.nearestFrogDist / 52);
      this.frogCroakCooldown = 1.4 + Math.random() * 1.6;
      this.playFrogCroak(prox01);
    }
  }

  /**
   * Plays a soft organic wing-flap whoosh scaled by flap strength [0.45..1.0].
   */
  public playFlap(strength = 1): void {
    if (!this.canPlay()) {
      return;
    }
    const ctx = this.ctx!;
    const master = this.masterGain!;
    const now = ctx.currentTime;
    const s = Math.max(0.4, Math.min(1, strength));

    // 1. Filtered noise air-whoosh sweeping downward as feathers push air.
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.4;
      filter.frequency.setValueAtTime(520 + s * 180, now);
      filter.frequency.exponentialRampToValueAtTime(165, now + 0.16);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.22 * s, now + 0.032);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(master);

      const offset = Math.random() * 1.2;
      noise.start(now, offset, 0.2);
    }

    // 2. Subtle warm air-displacement thump.
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(105 + s * 22, now);
    osc.frequency.exponentialRampToValueAtTime(54, now + 0.11);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.linearRampToValueAtTime(0.09 * s, now + 0.02);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(oscGain);
    oscGain.connect(master);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  /**
   * Plays a gentle procedural touchdown cue when landing on ground or perching on a branch.
   */
  public playLand(kind: 'ground' | 'perch'): void {
    if (!this.canPlay()) {
      return;
    }
    const ctx = this.ctx!;
    const master = this.masterGain!;
    const now = ctx.currentTime;

    if (kind === 'perch') {
      // Crisp light wooden twig tap.
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.065);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

      osc.connect(gain);
      gain.connect(master);
      osc.start(now);
      osc.stop(now + 0.08);
    } else {
      // Soft cushioned grass/sand pat.
      if (this.noiseBuffer) {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(420, now);
        filter.frequency.exponentialRampToValueAtTime(140, now + 0.09);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.16, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

        noise.connect(filter);
        filter.connect(gain);
        gain.connect(master);
        noise.start(now, Math.random() * 1.2, 0.11);
      }
    }
  }

  /**
   * Plays a joyful procedural chord when collecting a Golden Ring or Tropical Fruit.
   */
  public playPickup(kind: CollectibleKind, allDone = false): void {
    if (!this.canPlay()) {
      return;
    }
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    if (allDone) {
      // Celebratory 5-note major fanfare when every treasure in the biome is found.
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
      notes.forEach((freq, idx) => {
        this.scheduleTone(freq, now + idx * 0.075, 0.34, 'triangle', 0.16);
      });
      return;
    }

    if (kind === 'ring') {
      // Shimmering ascending golden chime (C5 -> E5 -> G5 -> C6).
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.048;
        this.scheduleTone(freq, start, 0.24, 'triangle', 0.14);
        this.scheduleTone(freq * 2, start, 0.14, 'sine', 0.045);
      });
    } else {
      // Playful warm tropical fruit pop (F5 -> A5 -> C6).
      const notes = [698.46, 880.0, 1046.5];
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.045;
        this.scheduleTone(freq, start, 0.18, 'sine', 0.16);
      });
    }
  }

  /**
   * Plays a gentle, kid-friendly bounce sound tailored to water, foliage, or ground.
   */
  public playBounce(surface: CollisionSurfaceType): void {
    if (!this.canPlay() || this.bounceCooldown > 0) {
      return;
    }
    this.bounceCooldown = BOUNCE_COOLDOWN_SEC;

    const ctx = this.ctx!;
    const master = this.masterGain!;
    const now = ctx.currentTime;

    if (surface === 'water') {
      // Gentle bright water splash + bubbly shimmer.
      if (this.noiseBuffer) {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = 1.1;
        filter.frequency.setValueAtTime(1400, now);
        filter.frequency.exponentialRampToValueAtTime(420, now + 0.24);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.2, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

        noise.connect(filter);
        filter.connect(gain);
        gain.connect(master);
        noise.start(now, Math.random() * 1.0, 0.28);
      }

      const bloop = ctx.createOscillator();
      bloop.type = 'sine';
      bloop.frequency.setValueAtTime(260, now);
      bloop.frequency.exponentialRampToValueAtTime(490, now + 0.11);

      const bloopGain = ctx.createGain();
      bloopGain.gain.setValueAtTime(0.001, now);
      bloopGain.gain.linearRampToValueAtTime(0.11, now + 0.015);
      bloopGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

      bloop.connect(bloopGain);
      bloopGain.connect(master);
      bloop.start(now);
      bloop.stop(now + 0.15);
      return;
    }

    if (surface === 'tree') {
      // Soft leafy rustle + playful cushioned boing.
      if (this.noiseBuffer) {
        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = 1.8;
        filter.frequency.setValueAtTime(1900, now);
        filter.frequency.exponentialRampToValueAtTime(850, now + 0.15);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.13, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

        noise.connect(filter);
        filter.connect(gain);
        gain.connect(master);
        noise.start(now, Math.random() * 1.0, 0.19);
      }

      const cushion = ctx.createOscillator();
      cushion.type = 'sine';
      cushion.frequency.setValueAtTime(175, now);
      cushion.frequency.exponentialRampToValueAtTime(250, now + 0.09);

      const cGain = ctx.createGain();
      cGain.gain.setValueAtTime(0.001, now);
      cGain.gain.linearRampToValueAtTime(0.09, now + 0.015);
      cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

      cushion.connect(cGain);
      cGain.connect(master);
      cushion.start(now);
      cushion.stop(now + 0.13);
      return;
    }

    // Terrain: warm, soft springy thump.
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(145, now);
    thump.frequency.exponentialRampToValueAtTime(76, now + 0.14);

    const tGain = ctx.createGain();
    tGain.gain.setValueAtTime(0.001, now);
    tGain.gain.linearRampToValueAtTime(0.16, now + 0.018);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    thump.connect(tGain);
    tGain.connect(master);
    thump.start(now);
    thump.stop(now + 0.17);
  }

  /**
   * Plays a subtle, pleasant water-sip / droplet cue while skimming low over the river.
   */
  public playWaterSip(): void {
    if (!this.canPlay() || this.waterSipCooldown > 0) {
      return;
    }
    this.waterSipCooldown = WATER_SIP_COOLDOWN_SEC;

    const ctx = this.ctx!;
    const master = this.masterGain!;
    const now = ctx.currentTime;

    // 1. Soft rising sine droplet bloop.
    const bloop = ctx.createOscillator();
    bloop.type = 'sine';
    const startFreq = 460 + Math.random() * 90;
    bloop.frequency.setValueAtTime(startFreq, now);
    bloop.frequency.exponentialRampToValueAtTime(startFreq * 1.65, now + 0.085);

    const bloopGain = ctx.createGain();
    bloopGain.gain.setValueAtTime(0.0008, now);
    bloopGain.gain.linearRampToValueAtTime(0.075, now + 0.014);
    bloopGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.11);

    bloop.connect(bloopGain);
    bloopGain.connect(master);
    bloop.start(now);
    bloop.stop(now + 0.12);

    // 2. Light high-passed splash shimmer.
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(2400, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0008, now);
      nGain.gain.linearRampToValueAtTime(0.032, now + 0.018);
      nGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(master);
      noise.start(now, Math.random() * 1.2, 0.14);
    }
  }

  /**
   * Plays an occasional gentle, tired "ugh" sigh/groan cue when hunger or thirst
   * is critically low (< 25%), with a relaxed anti-spam cooldown.
   */
  public playTiredWarning(): boolean {
    if (this.tiredWarningCooldown > 0) {
      return false;
    }
    this.tiredWarningCooldown =
      TIRED_WARNING_MIN_COOLDOWN_SEC +
      Math.random() * (TIRED_WARNING_MAX_COOLDOWN_SEC - TIRED_WARNING_MIN_COOLDOWN_SEC);

    if (!this.canPlay()) {
      return true;
    }

    const ctx = this.ctx!;
    const master = this.masterGain!;
    const now = ctx.currentTime;

    // 1. Warm downward vocal-like "ugh" glide through a formant bandpass filter.
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const startFreq = 250 + Math.random() * 25;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 0.62, now + 0.28);

    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.Q.value = 2.6;
    formant.frequency.setValueAtTime(640, now);
    formant.frequency.exponentialRampToValueAtTime(360, now + 0.28);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0008, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.045);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.3);

    osc.connect(formant);
    formant.connect(gain);
    gain.connect(master);
    osc.start(now);
    osc.stop(now + 0.32);

    // 2. Soft breathy exhale puff layered underneath.
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.4;
      filter.frequency.setValueAtTime(900, now);
      filter.frequency.exponentialRampToValueAtTime(420, now + 0.24);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0008, now);
      nGain.gain.linearRampToValueAtTime(0.028, now + 0.04);
      nGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.25);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(master);
      noise.start(now, Math.random() * 1.2, 0.27);
    }

    return true;
  }

  /**
   * Plays a short, breathy exhaustion puff when the player tries to flap
   * during the low-fitness forced cooldown.
   */
  public playExhaustedFlap(): void {
    if (!this.canPlay() || this.exhaustedFlapCooldown > 0) {
      return;
    }
    this.exhaustedFlapCooldown = EXHAUSTED_FLAP_COOLDOWN_SEC;

    const ctx = this.ctx!;
    const master = this.masterGain!;
    const now = ctx.currentTime;

    // 1. Short muffled low puff/thud.
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.14);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0008, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);

    osc.connect(gain);
    gain.connect(master);
    osc.start(now);
    osc.stop(now + 0.17);

    // 2. Quick strained breathy huff.
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.6;
      filter.frequency.setValueAtTime(720, now);
      filter.frequency.exponentialRampToValueAtTime(300, now + 0.15);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0008, now);
      nGain.gain.linearRampToValueAtTime(0.075, now + 0.02);
      nGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.16);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(master);
      noise.start(now, Math.random() * 1.2, 0.18);
    }
  }

  /**
   * Subtle wooden marimba tick when cycling birds in the menu.
   */
  public playUiMove(): void {
    if (!this.canPlay()) {
      return;
    }
    this.scheduleTone(587.33, this.ctx!.currentTime, 0.08, 'sine', 0.11);
  }

  /**
   * Cheerful two-note chime when starting or resuming flight from the menu.
   */
  public playUiConfirm(): void {
    if (!this.canPlay()) {
      return;
    }
    const now = this.ctx!.currentTime;
    this.scheduleTone(523.25, now, 0.14, 'triangle', 0.12);
    this.scheduleTone(783.99, now + 0.055, 0.2, 'triangle', 0.14);
  }

  public dispose(): void {
    this.disposed = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.onUserGesture);
      window.removeEventListener('keydown', this.onUserGesture);
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {
        // Ignore close errors on already-closed contexts.
      });
      this.ctx = null;
    }
    this.masterGain = null;
    this.windFilter = null;
    this.windGain = null;
    this.breezeGain = null;
    this.hummingbirdHumOsc = null;
    this.hummingbirdHumHarmonic = null;
    this.hummingbirdHumGain = null;
    this.noiseBuffer = null;
    this.frogGlottalWave = null;
  }

  private canPlay(): boolean {
    return !this.muted && this.ctx !== null && this.masterGain !== null && this.ctx.state === 'running';
  }

  private applyMasterGain(): void {
    if (!this.ctx || !this.masterGain) {
      return;
    }
    const target = this.muted ? 0 : this.volume;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
  }

  private startAmbientBeds(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.ambienceStarted) {
      return;
    }

    // 1. Speed-reactive airflow wind bed.
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;

    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 360;
    windFilter.Q.value = 0.85;

    const windGain = this.ctx.createGain();
    windGain.gain.value = 0.015;

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(this.masterGain);
    windSrc.start();

    // 2. Soft low-passed tropical canopy breeze.
    const breezeSrc = this.ctx.createBufferSource();
    breezeSrc.buffer = this.noiseBuffer;
    breezeSrc.loop = true;

    const breezeFilter = this.ctx.createBiquadFilter();
    breezeFilter.type = 'lowpass';
    breezeFilter.frequency.value = 340;

    const breezeGain = this.ctx.createGain();
    breezeGain.gain.value = 0.022;

    breezeSrc.connect(breezeFilter);
    breezeFilter.connect(breezeGain);
    breezeGain.connect(this.masterGain);
    breezeSrc.start(0, 0.7);

    // 3. Continuous proximity-gated hummingbird wing-hum bed (~62 Hz + soft 2nd harmonic).
    const humOsc = this.ctx.createOscillator();
    humOsc.type = 'triangle';
    humOsc.frequency.value = 62;

    const humHarmonic = this.ctx.createOscillator();
    humHarmonic.type = 'sine';
    humHarmonic.frequency.value = 125;

    const humHarmonicGain = this.ctx.createGain();
    humHarmonicGain.gain.value = 0.42;

    const humFilter = this.ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 280;

    const humGain = this.ctx.createGain();
    humGain.gain.value = 0;

    humOsc.connect(humFilter);
    humHarmonic.connect(humHarmonicGain);
    humHarmonicGain.connect(humFilter);
    humFilter.connect(humGain);
    humGain.connect(this.masterGain);
    humOsc.start();
    humHarmonic.start();

    this.windFilter = windFilter;
    this.windGain = windGain;
    this.breezeGain = breezeGain;
    this.hummingbirdHumOsc = humOsc;
    this.hummingbirdHumHarmonic = humHarmonic;
    this.hummingbirdHumGain = humGain;
    this.ambienceStarted = true;
  }

  private playFlockCall(proximity01: number): void {
    if (!this.canPlay()) {
      return;
    }
    const ctx = this.ctx!;
    const master = this.masterGain!;
    const now = ctx.currentTime;

    const baseFreq = 1950 + Math.random() * 950;
    const notes = Math.random() > 0.4 ? 3 : 2;
    const peakGain = (0.028 + proximity01 * 0.055);

    for (let i = 0; i < notes; i++) {
      const t0 = now + i * (0.085 + Math.random() * 0.025);
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      const fStart = baseFreq * (1 + i * 0.14);
      const fEnd = i % 2 === 0 ? fStart * 1.24 : fStart * 0.86;
      osc.frequency.setValueAtTime(fStart, t0);
      osc.frequency.exponentialRampToValueAtTime(fEnd, t0 + 0.068);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0006, t0);
      gain.gain.linearRampToValueAtTime(peakGain, t0 + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0006, t0 + 0.085);

      osc.connect(gain);
      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.value = (Math.random() - 0.5) * 1.2;
        gain.connect(panner);
        panner.connect(master);
      } else {
        gain.connect(master);
      }

      osc.start(t0);
      osc.stop(t0 + 0.095);
    }
  }

  private playFrogCroak(proximity01: number): void {
    if (!this.canPlay()) {
      return;
    }
    const ctx = this.ctx!;
    const master = this.masterGain!;
    const now = ctx.currentTime;

    const r = Math.random();
    const croaks = r > 0.72 ? 3 : r > 0.2 ? 2 : 1;
    // True amphibian glottal pulse rate (46–57 distinct clicks/sec, not a sung musical pitch).
    const pulseHz = 46 + Math.random() * 11;
    const peakGain = 0.28 + proximity01 * 0.36;

    for (let i = 0; i < croaks; i++) {
      const t0 = now + i * 0.23;
      const dur = 0.165;

      // 1. Sharp glottal impulse train ("kr-kr-kr-kr" wooden-guiro / vocal-sac snaps).
      const glottis = ctx.createOscillator();
      if (this.frogGlottalWave) {
        glottis.setPeriodicWave(this.frogGlottalWave);
      } else {
        glottis.type = 'sawtooth';
      }
      glottis.frequency.setValueAtTime(pulseHz * 0.92, t0);
      glottis.frequency.linearRampToValueAtTime(pulseHz * 1.14, t0 + 0.045);
      glottis.frequency.linearRampToValueAtTime(pulseHz * 0.78, t0 + dur);

      // 2. "kw-AA-k" mouth-opening vowel formants (avoids the ~320 Hz "uuu" pigeon coo region).
      // F1: rapid jaw/sac opening into open "AA" (~780–840 Hz).
      const f1 = ctx.createBiquadFilter();
      f1.type = 'bandpass';
      f1.Q.value = 2.4;
      f1.frequency.setValueAtTime(420, t0);
      f1.frequency.linearRampToValueAtTime(830, t0 + 0.032);
      f1.frequency.linearRampToValueAtTime(720, t0 + dur * 0.8);
      f1.frequency.linearRampToValueAtTime(520, t0 + dur);

      // F2: bright nasal "QUAK" resonance (~1750–1920 Hz).
      const f2 = ctx.createBiquadFilter();
      f2.type = 'bandpass';
      f2.Q.value = 2.8;
      f2.frequency.setValueAtTime(980, t0);
      f2.frequency.linearRampToValueAtTime(1880, t0 + 0.032);
      f2.frequency.linearRampToValueAtTime(1640, t0 + dur * 0.8);
      f2.frequency.linearRampToValueAtTime(1220, t0 + dur);

      // F3: reedy amphibian buzz edge (~2480 Hz).
      const f3 = ctx.createBiquadFilter();
      f3.type = 'bandpass';
      f3.Q.value = 3.4;
      f3.frequency.setValueAtTime(2480, t0);

      const f3Gain = ctx.createGain();
      f3Gain.gain.value = 0.55;

      const envGain = ctx.createGain();
      envGain.gain.setValueAtTime(0.001, t0);
      envGain.gain.linearRampToValueAtTime(peakGain, t0 + 0.012);
      envGain.gain.setValueAtTime(peakGain * 0.92, t0 + dur * 0.72);
      envGain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);

      glottis.connect(f1);
      glottis.connect(f2);
      glottis.connect(f3);
      f3.connect(f3Gain);

      f1.connect(envGain);
      f2.connect(envGain);
      f3Gain.connect(envGain);

      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.value = (Math.random() - 0.5) * 0.9;
        envGain.connect(panner);
        panner.connect(master);
      } else {
        envGain.connect(master);
      }

      glottis.start(t0);
      glottis.stop(t0 + dur + 0.015);
    }
  }

  private playDistantJungleChirp(): void {
    if (!this.canPlay()) {
      return;
    }
    const ctx = this.ctx!;
    const master = this.masterGain!;
    const now = ctx.currentTime;

    const baseFreq = 1650 + Math.random() * 950;
    const notes = Math.random() > 0.45 ? 2 : 3;

    for (let i = 0; i < notes; i++) {
      const t0 = now + i * 0.11;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq * (1 + i * 0.12), t0);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * (1.28 + i * 0.1), t0 + 0.065);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0005, t0);
      gain.gain.linearRampToValueAtTime(0.024, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.085);

      osc.connect(gain);
      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.value = (Math.random() - 0.5) * 1.4;
        gain.connect(panner);
        panner.connect(master);
      } else {
        gain.connect(master);
      }

      osc.start(t0);
      osc.stop(t0 + 0.095);
    }
  }

  private scheduleTone(
    freq: number,
    startTime: number,
    duration: number,
    type: OscillatorType,
    peakGain: number,
  ): void {
    if (!this.ctx || !this.masterGain) {
      return;
    }
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0008, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private createFrogGlottalWave(ctx: AudioContext): PeriodicWave {
    const harmonics = 36;
    const real = new Float32Array(harmonics + 1);
    const imag = new Float32Array(harmonics + 1);
    real[0] = 0;
    for (let n = 1; n <= harmonics; n++) {
      // Phase-aligned cosine harmonics constructive-interfere into a crisp glottal snap per cycle.
      real[n] = 1 / Math.pow(n, 0.22);
    }
    return ctx.createPeriodicWave(real, imag);
  }

  private createWhiteNoiseBuffer(ctx: AudioContext, durationSeconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSeconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private loadMutePreference(): boolean {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
      }
    } catch {
      // Ignore storage restrictions.
    }
    return false;
  }

  private saveMutePreference(muted: boolean): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(MUTE_STORAGE_KEY, String(muted));
      }
    } catch {
      // Ignore storage restrictions.
    }
  }
}
