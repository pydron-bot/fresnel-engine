/**
 * `sound/`: what the night sounds like. The page needs one object: tell it once a frame what is going on. Sound starts
 * at the first touch or key, as browsers want it, and stops while the page is hidden.
 */
import { suspendWhenHidden } from '../../../src/audio/lifecycle';
import { clearest, reception } from '../../../src/audio/broadcast';
import type { MainWayId, RouteService } from '../contract';
import type { DriveEvent } from '../driving/index';
import { pavementOf, type Pavement } from './pavement';
import { SoundStage, type SoundFrame } from './stage';
import { NIGHT_STATIONS, type NightStation } from './stations';

export { SoundStage, pavementOf, NIGHT_STATIONS, type SoundFrame, type NightStation };

const KEEP = 'night-drive.sound';
interface Kept {
  on: boolean;
  volume: number;
  radio: boolean;
}

export class NightSound {
  on: boolean;
  volume: number;
  stage: SoundStage | null = null;
  /** Average milliseconds a frame of it takes. */
  ms = 0;
  readonly pavement: Readonly<Record<MainWayId, Pavement>>;
  private radioOn: boolean;
  private ctx: AudioContext | null = null;
  private unhide: (() => void) | null = null;
  private readonly box = document.createElement('div');
  private readonly soundBtn: HTMLButtonElement;
  private readonly line: HTMLElement;
  private shown = '';
  private s = 0;
  private nextLook = 0;
  private readonly listen: () => void;
  private readonly key: (e: KeyboardEvent) => void;

  constructor(private readonly route: RouteService, private readonly opts: { phone?: boolean; touch?: boolean; on?: boolean } = {}) {
    // Read once, while the page loads.
    this.pavement = { wb: pavementOf(route, 'wb'), eb: pavementOf(route, 'eb') };
    let kept: Partial<Kept> = {};
    try { kept = JSON.parse(localStorage.getItem(KEEP) ?? '{}') as Partial<Kept>; } catch { /* nothing kept */ }
    this.on = opts.on ?? kept.on ?? true;
    this.volume = typeof kept.volume === 'number' ? Math.max(0, Math.min(1, kept.volume)) : 0.8;
    this.radioOn = kept.radio ?? true;
    const { box } = this;
    box.className = 'panel';
    box.id = 'soundbox';
    box.style.cssText = `position:fixed;left:12px;${opts.touch ? 'top:190px;max-width:204px' : 'bottom:16px;max-width:340px'};z-index:10`;
    box.innerHTML = `<div class="controls" style="margin-top:0;align-items:center">
      <button data-s="on"></button><button data-s="down" title="Station before ([)">◀</button><button data-s="radio">Radio</button><button data-s="up" title="Next station (])">▶</button>
      <input type="range" min="0" max="100" aria-label="Volume" style="width:74px${opts.touch ? ';display:none' : ''}"></div><div data-s="line" style="color:#94a3b8;margin-top:4px;min-height:16px"></div>`;
    document.body.append(box);
    this.soundBtn = box.querySelector('[data-s=on]')!;
    this.line = box.querySelector('[data-s=line]')!;
    const slider = box.querySelector('input')!;
    slider.value = String(Math.round(this.volume * 100));
    slider.oninput = () => { this.volume = Number(slider.value) / 100; this.level(); };
    // The arrow keys drive: the slider must not keep them.
    slider.onchange = () => { this.keep(); slider.blur(); };
    this.soundBtn.onclick = () => this.toggle();
    box.querySelector<HTMLButtonElement>('[data-s=down]')!.onclick = () => this.scan(-1);
    box.querySelector<HTMLButtonElement>('[data-s=up]')!.onclick = () => this.scan(1);
    box.querySelector<HTMLButtonElement>('[data-s=radio]')!.onclick = () => this.setRadio(!this.radioOn);
    this.listen = () => {
      if (!this.on) return;
      this.prepare();
      if (this.ctx!.state !== 'running') void this.ctx!.resume().catch(() => {});
    };
    this.key = (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyM') this.toggle();
      else if (e.code === 'BracketLeft') this.scan(-1);
      else if (e.code === 'BracketRight') this.scan(1);
    };
    addEventListener('pointerup', this.listen);
    addEventListener('keydown', this.listen);
    addEventListener('keydown', this.key);
    if (this.on) this.prepare();
    this.say();
  }

  /** Makes every voice, silent until {@link listen}. Some tenths of a second: while the page loads, not in a drive. */
  private prepare(): void {
    if (this.ctx) return;
    const ctx = (this.ctx = new AudioContext());
    this.stage = new SoundStage(ctx, ctx.destination, this.route, this.pavement, { phone: this.opts.phone });
    this.unhide = suspendWhenHidden(ctx, () => this.on);
    this.level(0.8);
  }

  private level(fade = 0.05): void {
    const { stage } = this;
    if (stage) stage.mixer.bus.gain.setTargetAtTime(this.on ? this.volume ** 2 : 0, stage.ctx.currentTime, fade);
  }

  private keep(): void {
    try { localStorage.setItem(KEEP, JSON.stringify({ on: this.on, volume: this.volume, radio: this.radioOn } satisfies Kept)); } catch { /* private window */ }
  }

  toggle(): void {
    this.on = !this.on;
    if (this.on) {
      this.prepare();
      void this.ctx?.resume().catch(() => {});
    } else void this.ctx?.suspend().catch(() => {});
    this.level();
    this.keep();
    this.say();
  }

  setRadio(on: boolean): void {
    this.radioOn = on;
    this.stage?.tune(on ? this.best() : null);
    this.keep();
    this.say();
  }

  private best(): NightStation | null {
    return NIGHT_STATIONS[clearest(NIGHT_STATIONS, this.s)] ?? null;
  }

  /** To the next one up or down the dial that comes in at all. */
  scan(by: 1 | -1): void {
    const { stage } = this;
    if (!stage) return;
    this.radioOn = true;
    const dial = [...NIGHT_STATIONS].sort((a, b) => frequency(a) - frequency(b));
    const n = dial.length;
    const at = stage.station ? dial.indexOf(stage.station) : by > 0 ? -1 : n;
    for (let k = 1; k <= n; k++) {
      const next = dial[(((at + by * k) % n) + n) % n];
      if (reception(next, this.s) > 0.12) {
        stage.tune(next);
        break;
      }
    }
    this.keep();
    this.say();
  }

  onEvent(e: DriveEvent): void {
    if (e.kind === 'bump') this.stage?.cab.hit(0.15 + e.strength * 0.35);
    else if (e.kind === 'crash') this.stage?.cab.hit(1);
  }

  update(dt: number, now: number, f: SoundFrame): void {
    this.s = f.driver.s;
    const { stage, ctx } = this;
    if (stage && this.on && ctx?.state === 'running') {
      const from = performance.now();
      if (this.radioOn && !stage.station) stage.tune(this.best());
      stage.update(f, dt);
      this.ms += (performance.now() - from - this.ms) * 0.02;
    }
    if (now > this.nextLook) {
      this.nextLook = now + 400;
      this.say();
    }
  }

  private say(): void {
    const { stage } = this;
    const st = stage?.station;
    let text = '';
    if (!this.on) text = '';
    else if (!stage || this.ctx?.state !== 'running') text = 'Sound starts with the first key or touch';
    else if (!st || !this.radioOn) text = 'Radio off';
    else {
      const song = stage.radio.trackOn(st);
      text = stage.signal < 0.06 ? `${st.name} · out of range` : `${st.name}${song ? ` · ${song.title}, ${song.artist}` : ''}`;
    }
    const label = this.opts.touch ? `♪ ${this.on ? 'On' : 'Off'}` : `Sound: ${this.on ? 'On' : 'Off'} (M)`;
    if (this.shown === label + text) return;
    this.shown = label + text;
    this.soundBtn.textContent = label;
    this.line.textContent = text;
  }

  dispose(): void {
    removeEventListener('pointerup', this.listen);
    removeEventListener('keydown', this.listen);
    removeEventListener('keydown', this.key);
    this.unhide?.();
    this.stage?.dispose();
    void this.ctx?.close().catch(() => {});
    this.box.remove();
  }
}

const frequency = (s: NightStation): number => Number(/[\d.]+$/.exec(s.name)![0]);
