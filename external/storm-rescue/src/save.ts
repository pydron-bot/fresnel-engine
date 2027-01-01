/** Progress and settings, kept in the browser. */
import { SaveStore } from 'fresnel-engine';
import type { Ending } from './script';
import type { Checkpoint } from './story';

export const SAVE_KEY = 'storm-rescue';
/** Raise this when the shape below changes, and carry old saves over in `migrate`. */
export const SAVE_VERSION = 1;

export interface Settings {
  music: number;
  effects: number;
  /** 'auto' lets the device decide. */
  quality: 'auto' | 'phone' | 'medium' | 'high';
  leftHanded: boolean;
  haptics: boolean;
  shake: boolean;
  /** Optional HDR headroom output on capable WebGPU screens; default `'off'`. */
  hdr?: 'off' | 'soft' | 'full';
}
export interface Best {
  people: number;
  seconds: number;
}
export type SaveData = {
  settings: Settings;
  /** Empty, or the one checkpoint. */
  checkpoint: Checkpoint[];
  /** The last time the crew chose, so the other call can be tried from there. */
  choice: Checkpoint[];
  endings: Ending[];
  best: Partial<Record<Ending, Best>>;
};

export const DEFAULTS: SaveData = {
  settings: { music: 0.7, effects: 0.9, quality: 'auto', leftHanded: false, haptics: true, shake: true, hdr: 'off' },
  checkpoint: [],
  choice: [],
  endings: [],
  best: {},
};

const migrate = (_old: Record<string, unknown>, _from: number): Partial<SaveData> | null => null;

export class Saves {
  private readonly store = new SaveStore<SaveData>(SAVE_KEY, SAVE_VERSION, DEFAULTS, { migrate });

  get data(): SaveData {
    return this.store.data;
  }
  get settings(): Settings {
    return { ...DEFAULTS.settings, ...this.store.data.settings };
  }
  set(settings: Partial<Settings>): Settings {
    this.store.save({ settings: { ...this.settings, ...settings } });
    return this.settings;
  }
  get checkpoint(): Checkpoint | null {
    return this.store.data.checkpoint[0] ?? null;
  }
  get choice(): Checkpoint | null {
    return this.store.data.choice[0] ?? null;
  }
  keep(c: Checkpoint): void {
    this.store.save(c.stage === 'choice' ? { checkpoint: [c], choice: [c] } : { checkpoint: [c] });
  }
  /** Returns true when this beat the last time with this ending. */
  finish(ending: Ending, run: Best): boolean {
    const { endings, best } = this.store.data;
    const last = best[ending];
    const better = !last || run.people > last.people || (run.people === last.people && run.seconds < last.seconds);
    this.store.save({ checkpoint: [], endings: endings.includes(ending) ? endings : [...endings, ending], best: better ? { ...best, [ending]: run } : best });
    return better;
  }
}
