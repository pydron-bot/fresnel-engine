import { cues, type Pulse, type Travel } from './graph';
import { nodes, type Layout } from '../shell/document';

export type Stages = Record<string, { name: string; layout: Layout }>;
export interface Route {
  first?: string;
  stages?: Stages;
  trace?: (ref: string, p: Pulse) => void;
  entered?: (name: string, layout: Layout) => void;
}
export function targets(layout: Layout) {
  const result = new Set<string>();
  for (const n of nodes(layout))
    for (const b of n.behavior?.program.graph?.blocks ?? [])
      if (b.kind === 'scene' || b.kind === 'level') result.add(b.target);
  return result;
}
export function allItems(layout: Layout, stages?: Stages) {
  return nodes(layout).concat(...Object.values(stages ?? {}).map((s) => nodes(s.layout)));
}
/** One audio context per run, no requests for samples, no queued sounds while muted. */
export function chimes() {
  let ctx: AudioContext | undefined;
  let last = -1;
  try {
    ctx = new AudioContext();
    void ctx.resume().catch(() => {});
  } catch {
    /* The visual part still plays without an audio device. */
  }
  return {
    sound(cue: keyof typeof cues) {
      if (!ctx || ctx.state !== 'running' || ctx.currentTime - last < 0.06) return;
      const t = (last = ctx.currentTime);
      const osc = ctx.createOscillator(),
        gain = ctx.createGain();
      osc.frequency.value = cues[cue];
      osc.type = cue === 'bell' ? 'sine' : 'triangle';
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.15, t + 0.009);
      const end = t + (cue === 'click' ? 0.08 : 0.46);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(end);
    },
    close() {
      void ctx?.close().catch(() => {});
      ctx = undefined;
    },
  };
}
export type Channel = {
  keys: Set<string>;
  travel: (t: Travel) => void;
  sound: (cue: keyof typeof cues) => void;
  trace?: Route['trace'];
};
export function journey(route: Route, initial: Layout) {
  const keys = new Set<string>();
  const audio = allItems(initial, route.stages).some((n) =>
    n.prize || n.opensAt || n.winText || n.behavior?.program.graph?.blocks.some((b) => b.kind === 'sound'),
  )
    ? chimes()
    : undefined;
  let ringing = false;
  let count = 0;
  return {
    keys,
    win() {
      ringing = true;
      audio?.sound('bell');
    },
    trace: route.trace,
    sound(cue: keyof typeof cues) {
      audio?.sound(cue);
    },
    next(t: Travel) {
      const stage = t.target === route.first ? { layout: initial, name: 'Start' } : route.stages?.[t.target];
      if (!stage) throw Error('Choose a scene included in this game.');
      if (++count > 64) throw Error('Too many scene changes. Check for a loop between Start blocks.');
      if (t.kind === 'level') keys.clear();
      route.entered?.(stage.name, stage.layout);
      return stage;
    },
    close() {
      if (ringing) setTimeout(() => audio?.close(), 500);
      else audio?.close();
    },
  };
}
