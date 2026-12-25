/**
 * Adaptive Music Director (`MusicDirector`) for Fresnel Engine — ported from Exo Genesis:
 *  - Manages smooth crossfading between procedural `MusicDef` moods across `'title' | 'day' | 'night' | 'tension'`
 *  - Daylight hysteresis (< 0.3 night, > 0.5 day) prevents twilight track thrashing
 *  - Combat detector (`reportCombat(simTime)`) automatically escalates to `'tension'` with fast 2.5 s entry
 *    and 20 s cooldown hold, plus manual `selectMood(id)` / `toggleMute()` / per-layer mute controls
 *  - Built-in Web Audio unlock & master bus compressor + optional muffle LPF (e.g. "Watch on TV" mode!)
 */
import { suspendWhenHidden } from './lifecycle';
import { ProceduralMusicEngine } from './musicEngine';
import type { MusicDef, MusicUse } from './musicTypes';

export class MusicDirector {
  private ctx: AudioContext | null = null;
  private unwatch: (() => void) | null = null;
  private masterGain: GainNode | null = null;
  private muffleFilter: BiquadFilterNode | null = null;
  private engine: ProceduralMusicEngine | null = null;

  private readonly moods = new Map<string, MusicDef>();
  private currentUse: MusicUse = 'day';
  private currentId: string | null = null;
  private heldId: string | null = null;
  private lastByUse = new Map<MusicUse, string>();
  private combatEvents: number[] = [];
  private tensionUntil = -1;
  private isNight = false;
  private _enabled = false;
  private _volume = 0.72;
  private _muffled = false;
  readonly mutedLayers = new Set<string>();

  /** Mood-rotation RNG (inject a seeded `() => number` for deterministic playlists; defaults to `Math.random`). */
  private readonly rng: () => number;

  constructor(initialMoods: Record<string, MusicDef> | readonly MusicDef[] = [], opts: { rng?: () => number } = {}) {
    this.rng = opts.rng ?? Math.random;
    if (Array.isArray(initialMoods)) {
      for (const m of initialMoods) this.register(m.id ?? m.name, m);
    } else {
      for (const [id, m] of Object.entries(initialMoods)) this.register(id, { ...m, id });
    }
  }

  register(id: string, mood: MusicDef): void {
    this.moods.set(id, { ...mood, id });
  }

  get allMoods(): MusicDef[] {
    return [...this.moods.values()];
  }

  get enabled(): boolean {
    return this._enabled;
  }

  get activeMoodId(): string | null {
    return this.currentId;
  }

  get activeMood(): MusicDef | null {
    return this.currentId ? (this.moods.get(this.currentId) ?? null) : null;
  }

  get activeUse(): MusicUse {
    return this.currentUse;
  }

  get audioContext(): AudioContext | null {
    return this.ctx;
  }

  get outputNode(): AudioNode | null {
    return this.muffleFilter ?? this.masterGain;
  }

  /** Unlock/start Web Audio context & master compressor bus (call inside user click/tap gesture). */
  enable(initialMoodId?: string): boolean {
    if (typeof window === 'undefined') return false;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      // 6.19: silence a hidden tab (the scheduler runs on setInterval and would keep the music going).
      this.unwatch = suspendWhenHidden(this.ctx, () => this._enabled);
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 10;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.2;

      this.muffleFilter = this.ctx.createBiquadFilter();
      this.muffleFilter.type = 'lowpass';
      this.muffleFilter.frequency.value = this._muffled ? 1700 : 20000;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this._volume;
      this.muffleFilter.connect(comp).connect(this.masterGain).connect(this.ctx.destination);
    }
    // 'interrupted' too: Safari's state while a phone call or Siri has the sound.
    if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') void this.ctx.resume().catch(() => {});
    this._enabled = true;
    const pick = initialMoodId ?? this.heldId ?? this.currentId ?? this.pickMoodForUse(this.currentUse);
    if (pick) this.switchToMood(pick, 1.8);
    return true;
  }

  disable(fade = 0.6): void {
    this._enabled = false;
    if (this.engine) {
      this.engine.stop(fade);
      this.engine = null;
    }
  }

  toggle(initialMoodId?: string): boolean {
    if (this._enabled) {
      this.disable();
      return false;
    }
    return this.enable(initialMoodId);
  }

  setVolume(vol: number): void {
    this._volume = Math.max(0, Math.min(1.5, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this._volume, this.ctx.currentTime, 0.08);
    }
  }

  /** Smoothly engage "TV across the room" 1.7 kHz low-pass muffle filter (Sign Off pattern!). */
  setMuffled(muffled: boolean): void {
    this._muffled = muffled;
    if (this.muffleFilter && this.ctx) {
      this.muffleFilter.frequency.setTargetAtTime(muffled ? 1700 : 20000, this.ctx.currentTime, 0.14);
    }
  }

  /** Toggle mute for any individual music layer (`pad`, `drums`, `arp`, `bells`, `bass`, `melody`, `choir`). */
  toggleLayer(layer: string): boolean {
    if (this.mutedLayers.has(layer)) this.mutedLayers.delete(layer);
    else this.mutedLayers.add(layer);
    if (this.engine) {
      this.engine.mutedLayers.clear();
      for (const l of this.mutedLayers) this.engine.mutedLayers.add(l);
    }
    return !this.mutedLayers.has(layer);
  }

  /** Turn one layer on or off, as {@link toggleLayer}, whatever it is now: safe to call every frame from game state. */
  setLayer(layer: string, on: boolean): void {
    if (this.mutedLayers.has(layer) === on) this.toggleLayer(layer);
  }

  /** Record a combat event at `simTime` (s); 3+ events within 8 s automatically trigger `'tension'` music! */
  reportCombat(simTime: number): void {
    this.combatEvents.push(simTime);
    while (this.combatEvents.length > 0 && simTime - this.combatEvents[0] > 8) {
      this.combatEvents.shift();
    }
    if (this.combatEvents.length >= 3) {
      this.tensionUntil = Math.max(this.tensionUntil, simTime + 20);
    }
  }

  /** The game's clock starts over (a new match): what was fought before it is over too. */
  resetCombat(): void {
    this.combatEvents.length = 0;
    this.tensionUntil = -1;
  }

  /** Lock onto a specific mood by ID (overrides automatic day/night/tension switching until released). */
  holdMood(id: string, fadeSec = 2.0): void {
    if (!this.moods.has(id)) return;
    this.heldId = id;
    if (this._enabled) this.switchToMood(id, fadeSec);
    else this.currentId = id;
  }

  releaseHold(): void {
    this.heldId = null;
  }

  /**
   * Pure state evaluation + adaptive crossfade step.
   * `daylight`: `0` (deep night) .. `1` (bright midday). Returns desired `MusicUse`.
   */
  updateAdaptive(simTime: number, daylight: number, onTitle = false): MusicUse {
    if (daylight < 0.30) this.isNight = true;
    else if (daylight > 0.50) this.isNight = false;

    const desiredUse: MusicUse = onTitle
      ? 'title'
      : simTime < this.tensionUntil
        ? 'tension'
        : this.isNight
          ? 'night'
          : 'day';

    const changed = desiredUse !== this.currentUse;
    this.currentUse = desiredUse;

    if (this.heldId) return desiredUse;

    if (changed || !this.currentId) {
      const nextId = this.pickMoodForUse(desiredUse);
      if (nextId && nextId !== this.currentId) {
        const fade = desiredUse === 'tension' ? 2.2 : 5.0;
        if (this._enabled) this.switchToMood(nextId, fade);
        else this.currentId = nextId;
      }
    }
    return desiredUse;
  }

  private pickMoodForUse(use: MusicUse): string | null {
    const candidates = [...this.moods.entries()].filter(([, m]) => m.use === use).map(([id]) => id);
    if (candidates.length === 0) {
      const first = this.moods.keys().next();
      return first.done ? null : first.value;
    }
    const last = this.lastByUse.get(use);
    const pool = candidates.length > 1 && last ? candidates.filter((id) => id !== last) : candidates;
    const pick = pool[Math.floor(this.rng() * pool.length)];
    this.lastByUse.set(use, pick);
    return pick;
  }

  private switchToMood(id: string, fadeSec: number): void {
    const def = this.moods.get(id);
    if (!def || !this.ctx || !this.muffleFilter) return;
    if (this.currentId === id && this.engine) return;
    if (this.engine) {
      this.engine.stop(fadeSec);
      this.engine = null;
    }
    this.currentId = id;
    this.engine = new ProceduralMusicEngine(
      this.ctx,
      this.muffleFilter,
      () => this.moods.get(id) ?? def,
      1.0,
      fadeSec,
      true,
    );
    for (const l of this.mutedLayers) this.engine.mutedLayers.add(l);
  }

  dispose(): void {
    if (this.engine) {
      this.engine.dispose();
      this.engine = null;
    }
    this.disable(0.1);
    this.unwatch?.();
    this.unwatch = null;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
