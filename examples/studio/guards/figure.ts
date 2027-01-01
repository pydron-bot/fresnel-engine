import { parseProjectRef } from '../../../src/experimental/projectManifest';

/** Index as well as name: GLBs allow duplicate and unnamed clips. */
export interface GuardFigure {
  model: string;
  stand: number;
  walk: number;
  height: number;
  /** Metres per loop at the chosen height. Omit to measure the walk. */
  stride?: number;
}

type Clip = { name: string; duration: number };
export const playable = (c: Clip | undefined) => !!c && Number.isFinite(c.duration) && c.duration > 0;

export function checkFigure(f: GuardFigure, clips?: readonly Clip[]) {
  if (!f || parseProjectRef(f.model)?.kind !== 'model' || !Number.isFinite(f.height) ||
      f.height < 1.5 || f.height > 2.1 || (f.stride !== undefined &&
        (!Number.isFinite(f.stride) || f.stride < .2 || f.stride > 6)))
    throw Error('Choose a project model and a guard height from 1.5 to 2.1 m.');
  if (f.stand === f.walk || [f.walk, f.stand].some(i => !Number.isSafeInteger(i) || i < 0 || (clips && !playable(clips[i]))))
    throw Error('Choose separate stand and walk clips for the guard.');
}

export function suggestFigure(model: string, clips: readonly Clip[]): GuardFigure {
  const valid = clips.map((c, i) => ({ i, name: c.name.replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase().split(/[^a-z]+/).filter(Boolean) })).filter(c => playable(clips[c.i]));
  if (valid.length < 2) throw Error('This figure needs a stand and a walk. Choose a GLB with at least two animations.');
  function best(words: string[]) {
    return valid.filter(c => c.name.some(w => words.includes(w)))
      .sort((a, b) => a.name.length - b.name.length)[0]?.i;
  }
  const walk = best(['walk', 'walking', 'stroll']);
  const idle = best(['idle', 'stand', 'standing', 'rest']);
  const stand = idle !== undefined && idle !== walk ? idle : valid.find(c => c.i !== walk)!.i;
  return { model, stand, walk: walk ?? valid.find(c => c.i !== stand)!.i, height: 1.78 };
}
