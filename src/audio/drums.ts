/**
 * 15 Synthesized Web Audio Percussion Instruments + Step Sequencer Parser (`src/audio/drums.ts`),
 * ported from Exo Genesis. Zero audio files; self-disconnects all nodes on `onended`.
 */
import { envelope, getNoiseBuffer } from './noise';

export const DRUMS = [
  'kick', 'thud', 'tom', 'snare', 'rim', 'hat', 'shaker',
  'clank', 'taiko', 'hand', 'clap', 'block', 'zap', 'crash', 'swell',
] as const;
export type Drum = (typeof DRUMS)[number];

/** Parse a step pattern (`x` = hit, `o` = ghost/open hit, `.` or `-` = rest; spaces & `|` ignored). */
export function parseSteps(s: string | undefined): { steps: number[]; bad: string[] } {
  const steps: number[] = [];
  const bad: string[] = [];
  for (const ch of (s ?? '').replace(/[\s|]/g, '')) {
    if (ch === 'x' || ch === 'X') steps.push(1);
    else if (ch === 'o' || ch === 'O') steps.push(0.45);
    else if (ch === '.' || ch === '-') steps.push(0);
    else bad.push(ch);
  }
  return { steps, bad };
}

type Hit = (c: BaseAudioContext, out: AudioNode, t: number, v: number, step?: number, bar?: number) => number;

function env(c: BaseAudioContext, out: AudioNode, t: number, peak: number, attack: number, dur: number): GainNode {
  const g = envelope(c);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(Math.max(0.0001, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(out);
  return g;
}

function osc(
  c: BaseAudioContext,
  out: AudioNode,
  t: number,
  type: OscillatorType,
  f0: number,
  f1: number,
  glide: number,
  peak: number,
  dur: number,
  attack = 0.002,
): OscillatorNode {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + glide);
  const g = env(c, out, t, peak, attack, dur);
  o.connect(g);
  o.start(t);
  o.stop(t + dur + 0.02);
  o.onended = () => { o.disconnect(); g.disconnect(); };
  return o;
}

function hiss(
  c: BaseAudioContext,
  out: AudioNode,
  t: number,
  type: BiquadFilterType,
  f: number,
  q: number,
  peak: number,
  dur: number,
  attack = 0.001,
): void {
  const s = c.createBufferSource();
  s.buffer = getNoiseBuffer(c);
  const flt = c.createBiquadFilter();
  flt.type = type;
  flt.frequency.value = f;
  flt.Q.value = q;
  const g = env(c, out, t, peak, attack, dur);
  s.connect(flt).connect(g);
  s.loop = true;
  s.start(t, Math.random() * 0.8);
  s.stop(t + dur + 0.02);
  s.onended = () => { s.disconnect(); flt.disconnect(); g.disconnect(); };
}

export const DRUM_HITS: Record<Drum, Hit> = {
  kick: (c, out, t, v) => {
    osc(c, out, t, 'sine', 120, 42, 0.13, v, 0.5);
    hiss(c, out, t, 'highpass', 2500, 0.7, v * 0.12, 0.012);
    return 0.5;
  },
  thud: (c, out, t, v) => {
    osc(c, out, t, 'sine', 75, 38, 0.35, v * 0.9, 1.1, 0.01);
    hiss(c, out, t, 'lowpass', 180, 0.7, v * 0.5, 0.35, 0.008);
    return 1.1;
  },
  tom: (c, out, t, v) => {
    osc(c, out, t, 'triangle', 170, 112, 0.22, v * 0.8, 0.6);
    osc(c, out, t, 'sine', 340, 226, 0.15, v * 0.15, 0.25);
    hiss(c, out, t, 'bandpass', 900, 1, v * 0.08, 0.06);
    return 0.6;
  },
  snare: (c, out, t, v) => {
    hiss(c, out, t, 'bandpass', 1900, 0.8, v * 0.55, 0.24, 0.002);
    osc(c, out, t, 'triangle', 200, 160, 0.08, v * 0.35, 0.12);
    return 0.25;
  },
  rim: (c, out, t, v) => {
    osc(c, out, t, 'triangle', 1750, 1600, 0.03, v * 0.35, 0.05);
    hiss(c, out, t, 'bandpass', 3200, 2, v * 0.25, 0.03);
    return 0.06;
  },
  hat: (c, out, t, v) => {
    hiss(c, out, t, 'highpass', 7500, 0.7, v * 0.35, 0.05);
    return 0.06;
  },
  shaker: (c, out, t, v) => {
    hiss(c, out, t, 'bandpass', 5200, 1.4, v * 0.4, 0.09, 0.018);
    return 0.1;
  },
  clank: (c, out, t, v) => {
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2300;
    bp.Q.value = 0.9;
    bp.connect(out);
    let left = 4;
    for (const [f, lvl] of [[317, 0.5], [487, 0.4], [781, 0.35], [1129, 0.25]]) {
      osc(c, bp, t, 'square', f, f * 0.995, 0.4, v * lvl * 0.35, 0.45, 0.001)
        .addEventListener('ended', () => { if (--left === 0) bp.disconnect(); });
    }
    hiss(c, out, t, 'highpass', 4000, 0.7, v * 0.12, 0.03);
    return 0.45;
  },
  taiko: (c, out, t, v) => {
    osc(c, out, t, 'sine', 95, 48, 0.4, v * 1.1, 1.6, 0.004);
    osc(c, out, t, 'triangle', 150, 82, 0.25, v * 0.35, 0.7, 0.003);
    hiss(c, out, t, 'lowpass', 900, 0.8, v * 0.45, 0.12, 0.002);
    hiss(c, out, t, 'bandpass', 2400, 1.2, v * 0.12, 0.04);
    return 1.6;
  },
  hand: (c, out, t, v, step = 1) => {
    const open = step < 1;
    osc(c, out, t, 'sine', open ? 230 : 260, open ? 205 : 215, 0.08, v * (open ? 1.6 : 0.6), open ? 0.35 : 0.18);
    hiss(c, out, t, 'bandpass', open ? 900 : 1700, open ? 1.5 : 1, v * (open ? 0.15 : 0.6), open ? 0.05 : 0.09, 0.001);
    return 0.35;
  },
  clap: (c, out, t, v) => {
    for (const dt of [0, 0.011, 0.023]) hiss(c, out, t + dt, 'bandpass', 1300, 1.1, v * 0.5, 0.025, 0.001);
    hiss(c, out, t + 0.03, 'bandpass', 1200, 0.9, v * 0.4, 0.2, 0.002);
    return 0.25;
  },
  block: (c, out, t, v) => {
    osc(c, out, t, 'sine', 980, 960, 0.02, v * 0.55, 0.09, 0.001);
    osc(c, out, t, 'sine', 1610, 1590, 0.02, v * 0.2, 0.05, 0.001);
    hiss(c, out, t, 'bandpass', 2500, 3, v * 0.1, 0.015);
    return 0.1;
  },
  zap: (c, out, t, v) => {
    osc(c, out, t, 'square', 2200, 160, 0.13, v * 0.16, 0.16, 0.001);
    osc(c, out, t, 'sine', 1100, 90, 0.16, v * 0.3, 0.2, 0.001);
    return 0.2;
  },
  crash: (c, out, t, v) => {
    hiss(c, out, t, 'highpass', 5200, 0.6, v * 0.5, 3.6, 0.003);
    hiss(c, out, t, 'bandpass', 3400, 1.6, v * 0.3, 1.2, 0.002);
    hiss(c, out, t, 'bandpass', 8800, 2, v * 0.2, 2.2, 0.002);
    return 3.6;
  },
  swell: (c, out, t, v, _step, bar = 3.4) => {
    const s = c.createBufferSource();
    s.buffer = getNoiseBuffer(c);
    s.loop = true;
    const flt = c.createBiquadFilter();
    flt.type = 'highpass';
    flt.Q.value = 0.7;
    flt.frequency.setValueAtTime(9000, t);
    flt.frequency.exponentialRampToValueAtTime(3800, t + bar);
    const g = envelope(c);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, v * 0.55), t + bar - 0.01);
    g.gain.linearRampToValueAtTime(0, t + bar);
    s.connect(flt).connect(g).connect(out);
    s.start(t, Math.random() * 0.8);
    s.stop(t + bar + 0.02);
    s.onended = () => { s.disconnect(); flt.disconnect(); g.disconnect(); };
    return bar;
  },
};
