/**
 * Procedural Ambient, Cinematic & Electronic Music Engine (`ProceduralMusicEngine`),
 * ported cleanly from Exo Genesis into Fresnel Engine:
 *  - 100% live Web Audio synthesis (ZERO audio files): 9 pad/formant-choir tones, bass drone & sequenced
 *    bassline (synth & bowed strings), 9 bell/mallet/piano + Karplus-Strong harp tones, 5-mode arpeggiator,
 *    legato melodic phrases, 15 procedural percussion synths, alien calls, stereo chorus, ping-pong echo,
 *    synthetic hall reverb (WeakMap-cached), waveshaper grit & lo-fi wear, and sweeping air bed.
 *  - Lookahead audio-clock scheduler (1.2 s) supporting BOTH generative ambient drift and deterministic
 *    seeded written scores (`score` + `form`), plus live per-layer mute controls!
 *  - Written scores can also carry a bassline in notes, a rhythm instrument, a second melody and a beat of their own
 *    for each bar (`songSheet.ts` writes them), with a sidechain, swing on every part, and overlay layers a game fades
 *    in and out on the bar (`setLayer`); `MusicEngineOptions` starts one on a beat, caps its voices and trims it for a
 *    phone.
 */
import { DRUM_HITS, parseSteps } from './drums';
import { KICKS, KIT_DRUMS, KIT_RATE, COMP_TONES, renderComp, renderKitDrum, renderPicked, renderStringBass, type CompTone, type KitDrum, type StringBass } from './bandKit';
import { MUSIC_OVERLAYS, type LeadTone, type MusicBar, type MusicChord, type MusicDef, type MusicDrum, type MusicLayer, type MusicOverlay } from './musicTypes';
import type { Steps } from '../core/steps';
import { holdParamAt } from './lifecycle';
import { envelope, getNoiseBuffer } from './noise';
import { midiHz, noteMidi, parseNotes } from './notes';

let random: () => number = Math.random;
const rand = (a: number, b: number) => a + random() * (b - a);

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const fin = (v: number | undefined, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

const PAD_PEAK = 0.045;
const BASS_PEAK = 0.09;
const BELL_PEAK = 0.07;
const PULSE_PEAK = 0.11;
const DRUM_PEAK = 0.35;
const ARP_PEAK = 0.09;
const BASSLINE_PEAK = 0.18;
const LEAD_PEAK = 0.1;
const CALL_PEAK = 0.05;
const CHOIR_GAIN = 3.3;
const AIR_PEAK = 0.011;
const LOOKAHEAD = 1.2;
/** Lead time used when re-syncing the scheduler after a main-thread stall (never schedule in the past). */
const RESYNC_LEAD = 0.05;

const VOWELS: Record<'choir-ah' | 'choir-oo', [number, number, number][]> = {
  'choir-ah': [[780, 3.0, 1], [1180, 3.5, 0.55], [2600, 4.5, 0.18]],
  'choir-oo': [[320, 2.6, 1], [720, 3.2, 0.4], [2200, 4.5, 0.08]],
};
const STEPS_PER_BEAT = { '4ths': 1, '8ths': 2, triplets: 3, '16ths': 4 } as const;

interface Chord { pad: number[]; bass: number; bells: number[] }
interface Queued { t: number; c: Chord | null; i: number; on: Set<string> | null; section: number; gains: GainNode[]; plan?: BarPlan }
export interface ScoreBar {
  chord: Chord | null;
  bells?: string;
  melody?: string;
  section: number;
  on: Set<string> | null;
  /** The bar as written, and how many bars into its section it is. */
  bar: MusicBar;
  at: number;
}

interface StepNote { midi: number; steps: number }
/** What the sequencer plays in one bar, by step. */
interface BarPlan {
  line: (StepNote | undefined)[];
  comp: ({ hard: number; up: boolean; steps: number } | undefined)[];
  voicing: number[];
  beat: MusicDrum[] | null;
  drive: MusicDrum[] | null;
  /** Steps into the section at the bar's start. */
  from: number;
}

/** How an engine is started, for a game that joins pieces on the beat and has a budget. */
export interface MusicEngineOptions {
  /** Audio time of its first beat (now and a tenth), and which bar of a written score that is. */
  startAt?: number;
  startBar?: number;
  /** Play a written score once and end. */
  once?: boolean;
  /** Stay silent until `begin`: a piece can be prepared while another plays. */
  wait?: boolean;
  /** The mood object won't be edited while it plays: read it once instead of on every tick. */
  frozen?: boolean;
  /** For phones: fewer oscillators to a voice, no chorus, a shorter hall. */
  lite?: boolean;
  /** Oscillators and samples that may sound at once; past it the ornaments are left out first. */
  maxVoices?: number;
  /** No hall at all (a sting, a jingle). */
  dry?: boolean;
  /** Seconds scheduled ahead (1.2). */
  lookahead?: number;
  /** Layers' levels at the start (`setLayer`). */
  layers?: Readonly<Record<string, number>>;
}

type AnyLayer = MusicLayer | MusicOverlay;
interface Fader { node: GainNode; from: number; to: number; at: number; ramp: number }

const KIT: ReadonlySet<string> = new Set(KIT_DRUMS);
const PICKED: ReadonlySet<string> = new Set(COMP_TONES);
const STRING_BASS: ReadonlySet<string> = new Set(['finger', 'slap', 'double']);
const OVERLAY: ReadonlySet<string> = new Set(MUSIC_OVERLAYS);
const COMP_PEAK = 0.48;
const KIT_PEAK = 0.28;
/** The room a layer's times are compared with: the clocks add up in floating point. */
const EPS = 1e-4;

/** Kit drums are the same whatever the piece: one set for each context. */
const KIT_BUFFERS = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();
function bufferOf(c: BaseAudioContext, d: Float32Array): AudioBuffer {
  const b = c.createBuffer(1, d.length, KIT_RATE);
  b.copyToChannel(d as Float32Array<ArrayBuffer>, 0);
  return b;
}
function kitBuffer(c: BaseAudioContext, name: KitDrum): AudioBuffer {
  let kit = KIT_BUFFERS.get(c);
  if (!kit) KIT_BUFFERS.set(c, (kit = new Map()));
  let b = kit.get(name);
  if (!b) kit.set(name, (b = bufferOf(c, renderKitDrum(name))));
  return b;
}

/** The bass notes and chords of short pieces (`once`), kept for the next of a kind: a fanfare comes back within minutes. */
const SHORT_PIECES = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();
const KEPT = 48;
function shortPieces(c: BaseAudioContext): Map<string, AudioBuffer> {
  let kept = SHORT_PIECES.get(c);
  if (!kept) SHORT_PIECES.set(c, (kept = new Map()));
  return kept;
}

/**
 * Make drum sounds ahead of the first music that plays them, one a step: `await inSteps(musicDrumSteps(context), rest)`
 * behind a loading screen. What is missing when a bar starts is made on the spot, up to 14 ms for one drum on a desktop,
 * in the frame that asked for the music. Each is made once for a context (all of them: 0.1 s, 2 MB), so name the ones
 * that must be there at once, as a fanfare's; a longer piece makes its own while the one before still plays.
 */
export function* musicDrumSteps(context: BaseAudioContext, drums: Iterable<string> = KIT_DRUMS): Steps<void> {
  for (const name of drums) {
    if (!KIT.has(name)) continue;
    kitBuffer(context, name as KitDrum);
    yield `music: ${name}`;
  }
}

function chordOf(c: MusicChord): Chord | null {
  const pad = parseNotes(c.notes).notes.sort((a, b) => a - b);
  if (!pad.length) return null;
  const bass = parseNotes(c.bass).notes[0] ?? pad[0] - 12;
  const bells = parseNotes(c.bells).notes;
  return { pad, bass, bells: bells.length ? bells : pad.map((n) => n + 24) };
}

/** Flatten a mood's written score sections in form order, or return `null` for free generative moods. */
export function scoreBars(m: MusicDef): ScoreBar[] | null {
  const secs = m.score ?? [];
  if (!secs.length) return null;
  const byName = new Map(secs.map((sec, i) => [(sec?.name ?? '').trim().toLowerCase(), i]));
  const form = (m.form ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((w) => byName.get(w.toLowerCase()))
    .filter((i): i is number => i !== undefined);
  const out: ScoreBar[] = [];
  for (const i of form.length ? form : secs.map((_, k) => k)) {
    const sec = secs[i];
    const words = (sec?.layers ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean);
    const on = words.length ? new Set(words) : null;
    let at = 0;
    for (const b of sec?.bars ?? []) {
      const chord = b?.chord?.trim() ? chordOf({ notes: b.chord, bass: b.bass ?? '', bells: '' }) : null;
      out.push({ chord: chord && chord.pad.length ? chord : null, bells: b?.bells, melody: b?.melody, section: i, on, bar: b ?? {}, at: at++ });
    }
  }
  return out.length ? out : null;
}

/** Parse a written melodic/bell phrase ("E5 - D5 C5 | . . G4 -"). */
export function parsePhrase(text: string | undefined): { midi: number; at: number; steps: number }[] {
  const out: { midi: number; at: number; steps: number }[] = [];
  let i = 0;
  for (const tok of (text ?? '').split(/\s+/).filter((w) => w && w !== '|')) {
    if (tok === '-') {
      if (out.length && out[out.length - 1].at + out[out.length - 1].steps === i) out[out.length - 1].steps++;
    } else if (tok !== '.') {
      const n = noteMidi(tok);
      if (n !== null) out.push({ midi: n, at: i, steps: 1 });
    }
    i++;
  }
  return out;
}

const PAD_TONES: Record<MusicDef['padTone'], [OscillatorType, number, number, number][]> = {
  warm: [['sawtooth', -7, 0.5, 0], ['sawtooth', 6, 0.5, 0], ['triangle', 0, 0.9, 0]],
  soft: [['triangle', -4, 0.8, 0], ['triangle', 5, 0.8, 0], ['sine', 0, 0.5, -1]],
  hollow: [['square', -5, 0.3, 0], ['square', 4, 0.3, 0], ['triangle', 0, 0.7, 0]],
  glass: [['sine', -3, 0.9, 0], ['sine', 4, 0.9, 0], ['sine', 0, 0.2, 1]],
  strings: [
    ['sawtooth', -13, 0.3, 0], ['sawtooth', -6, 0.3, 0], ['sawtooth', 0, 0.3, 0],
    ['sawtooth', 7, 0.3, 0], ['sawtooth', 12, 0.3, 0], ['sawtooth', 3, 0.12, -1],
  ],
  'choir-ah': [['sawtooth', -9, 0.45, 0], ['sawtooth', 0, 0.45, 0], ['sawtooth', 8, 0.45, 0]],
  'choir-oo': [['sawtooth', -9, 0.45, 0], ['sawtooth', 0, 0.45, 0], ['sawtooth', 8, 0.45, 0]],
  organ: [['sine', 0, 0.75, 0], ['sine', 1, 0.45, 1], ['sine', -1, 0.3, Math.log2(3)], ['sine', 2, 0.16, 2]],
  brass: [['sawtooth', -6, 0.45, 0], ['sawtooth', 5, 0.45, 0], ['sawtooth', 0, 0.3, -1]],
};

interface BellToneSpec { ratio: number; index: number; mellow: number; ring: [number, number]; attack: number; partials?: [number, number, number][] }
const BELL_TONES: Record<MusicDef['bellTone'], BellToneSpec> = {
  glass: { ratio: 3.507, index: 1.6, mellow: 1.6, ring: [4, 6.5], attack: 0.012 },
  soft: { ratio: 1, index: 0.9, mellow: 1.2, ring: [3, 5], attack: 0.03 },
  metal: { ratio: 1.414, index: 2.6, mellow: 3, ring: [5, 7.5], attack: 0.006 },
  pluck: { ratio: 2, index: 1.3, mellow: 0.18, ring: [0.8, 1.6], attack: 0.004 },
  marimba: { ratio: 1, index: 0, mellow: 0.1, ring: [0.6, 1], attack: 0.002, partials: [[3.93, 0.4, 0.09], [9.8, 0.12, 0.03]] },
  kalimba: { ratio: 1, index: 0, mellow: 0.1, ring: [1.3, 2], attack: 0.002, partials: [[5.4, 0.3, 0.07], [2.01, 0.12, 0.4]] },
  keys: { ratio: 1, index: 1.1, mellow: 0.7, ring: [2.4, 3.6], attack: 0.003, partials: [[14.02, 0.14, 0.05], [3, 0.08, 0.4]] },
  harp: { ratio: 1, index: 0, mellow: 0.1, ring: [2, 3], attack: 0.002 },
  piano: { ratio: 1, index: 0.55, mellow: 0.25, ring: [3.2, 4.5], attack: 0.004, partials: [[2, 0.32, 1.4], [3, 0.14, 0.7], [4.01, 0.07, 0.35], [5.02, 0.035, 0.2]] },
};

const PLUCKS = new WeakMap<BaseAudioContext, Map<number, { buf: AudioBuffer; rate: number }>>();
const PLUCK_RATE = 24000;
function pluckBuffer(c: BaseAudioContext, midi: number): { buf: AudioBuffer; rate: number } {
  let cache = PLUCKS.get(c);
  if (!cache) PLUCKS.set(c, (cache = new Map()));
  const hit = cache.get(midi);
  if (hit) return hit;
  const f = midiHz(midi), SR = PLUCK_RATE;
  const N = Math.max(2, Math.floor(SR / f - 0.5)), fl = SR / (N + 0.5);
  const secs = midi < 55 ? 3 : midi < 72 ? 2.2 : 1.5;
  const len = Math.floor(SR * secs);
  const buf = c.createBuffer(1, len, SR);
  const d = buf.getChannelData(0);
  let y = 0, mean = 0;
  for (let i = 0; i <= N; i++) { y += 0.55 * ((random() * 2 - 1) - y); d[i] = y; mean += y; }
  mean /= N + 1;
  for (let i = 0; i <= N; i++) d[i] -= mean;
  const loss = Math.pow(0.001, 1 / (fl * secs * 1.4));
  for (let i = N + 1; i < len; i++) d[i] = loss * 0.5 * (d[i - N] + d[i - N - 1]);
  const tail = Math.floor(SR * 0.05);
  for (let i = 0; i < tail; i++) d[len - 1 - i] *= i / tail;
  const out = { buf, rate: f / fl };
  cache.set(midi, out);
  return out;
}

function saturation(drive: number): Float32Array<ArrayBuffer> {
  const n = 2048;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(drive * x) / drive;
  }
  return curve;
}

const HALLS = new WeakMap<BaseAudioContext, Map<number, AudioBuffer>>();
const AIRS = new WeakMap<BaseAudioContext, AudioBuffer>();
const HALL_PENDING = new WeakMap<BaseAudioContext, Map<number, Promise<AudioBuffer>>>();
const AIR_PENDING = new WeakMap<BaseAudioContext, Promise<AudioBuffer>>();

let bufWorker: Worker | null | undefined;
let bufSeq = 0;
const bufWaiters = new Map<number, { resolve: (ch: [Float32Array, Float32Array]) => void; reject: (err: unknown) => void }>();

const BUF_WORKER_SRC = `
function mkRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
self.onmessage = function (e) {
  const m = e.data;
  const rng = m.seed ? mkRng(m.seed) : Math.random;
  const n = m.n;
  const c0 = new Float32Array(n);
  const c1 = new Float32Array(n);
  const chans = [c0, c1];
  if (m.kind === 'hall') {
    const rate = m.rate;
    for (let ch = 0; ch < 2; ch++) {
      const d = chans[ch];
      let y = 0;
      for (let i = 0; i < n; i++) {
        const u = i / n;
        const a = 0.85 * (1 - u) + 0.04;
        y += a * ((rng() * 2 - 1) - y);
        d[i] = y * Math.min(1, i / (rate * 0.03)) * Math.pow(1 - u, 2.2) * Math.exp(-u * 2.5);
      }
    }
  } else {
    for (let ch = 0; ch < 2; ch++) {
      const d = chans[ch];
      for (let i = 0; i < n; i++) d[i] = rng() * 2 - 1;
    }
  }
  self.postMessage({ id: m.id, c0, c1 }, [c0.buffer, c1.buffer]);
};
`;

function getBufWorker(): Worker | null {
  if (bufWorker !== undefined) return bufWorker;
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return (bufWorker = null);
  }
  try {
    const url = URL.createObjectURL(new Blob([BUF_WORKER_SRC], { type: 'text/javascript' }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = (e: MessageEvent<{ id: number; c0: Float32Array; c1: Float32Array }>) => {
      const waiter = bufWaiters.get(e.data.id);
      if (!waiter) return;
      bufWaiters.delete(e.data.id);
      waiter.resolve([e.data.c0, e.data.c1]);
    };
    w.onerror = (err) => {
      for (const [, waiter] of bufWaiters) waiter.reject(err);
      bufWaiters.clear();
      w.terminate();
      bufWorker = null;
    };
    return (bufWorker = w);
  } catch {
    return (bufWorker = null);
  }
}

function isOfflineAudio(c: BaseAudioContext): boolean {
  return 'startRendering' in c;
}

function makeStereoFromChannels(c: BaseAudioContext, rate: number, ch0: Float32Array, ch1: Float32Array): AudioBuffer {
  const b = c.createBuffer(2, ch0.length, rate);
  b.getChannelData(0).set(ch0);
  b.getChannelData(1).set(ch1);
  return b;
}

function buildHallSync(c: BaseAudioContext, secs: number): AudioBuffer {
  const rate = c.sampleRate, n = Math.floor(rate * secs);
  const b = c.createBuffer(2, n, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let y = 0;
    for (let i = 0; i < n; i++) {
      const u = i / n;
      const a = 0.85 * (1 - u) + 0.04;
      y += a * ((random() * 2 - 1) - y);
      d[i] = y * Math.min(1, i / (rate * 0.03)) * Math.pow(1 - u, 2.2) * Math.exp(-u * 2.5);
    }
  }
  return b;
}

function buildAirSync(c: BaseAudioContext): AudioBuffer {
  const n = Math.floor(c.sampleRate * 11);
  const b = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = random() * 2 - 1;
  }
  return b;
}

function requestBufInWorker(kind: 'hall' | 'air', rate: number, n: number, seed: number): Promise<[Float32Array, Float32Array]> | null {
  const w = getBufWorker();
  if (!w) return null;
  const id = ++bufSeq;
  return new Promise((resolve, reject) => {
    bufWaiters.set(id, { resolve, reject });
    try {
      w.postMessage({ id, kind, rate, n, seed });
    } catch (err) {
      bufWaiters.delete(id);
      reject(err);
    }
  });
}

function hall(c: BaseAudioContext, secs: number, onReady?: (buf: AudioBuffer) => void, seed = 0): AudioBuffer | null {
  secs = Math.round(secs * 10) / 10;
  let cache = HALLS.get(c);
  if (!cache) HALLS.set(c, (cache = new Map()));
  const have = cache.get(secs);
  if (have) return have;
  if (!onReady || isOfflineAudio(c)) {
    const b = buildHallSync(c, secs);
    cache.set(secs, b);
    return b;
  }
  let pend = HALL_PENDING.get(c);
  if (!pend) HALL_PENDING.set(c, (pend = new Map()));
  let job = pend.get(secs);
  if (!job) {
    const rate = c.sampleRate, n = Math.floor(rate * secs);
    const req = requestBufInWorker('hall', rate, n, seed);
    if (!req) {
      const b = buildHallSync(c, secs);
      cache.set(secs, b);
      return b;
    }
    job = req.then(
      ([c0, c1]) => makeStereoFromChannels(c, rate, c0, c1),
      () => buildHallSync(c, secs),
    ).then((b) => {
      cache!.set(secs, b);
      pend!.delete(secs);
      return b;
    });
    pend.set(secs, job);
  }
  void job.then(onReady);
  return null;
}

function airBuffer(c: BaseAudioContext, onReady: (buf: AudioBuffer) => void, seed = 0): AudioBuffer | null {
  const have = AIRS.get(c);
  if (have) return have;
  if (isOfflineAudio(c)) {
    const b = buildAirSync(c);
    AIRS.set(c, b);
    return b;
  }
  let job = AIR_PENDING.get(c);
  if (!job) {
    const rate = c.sampleRate, n = Math.floor(rate * 11);
    const req = requestBufInWorker('air', rate, n, seed);
    if (!req) {
      const b = buildAirSync(c);
      AIRS.set(c, b);
      return b;
    }
    job = req.then(
      ([c0, c1]) => makeStereoFromChannels(c, rate, c0, c1),
      () => buildAirSync(c),
    ).then((b) => {
      AIRS.set(c, b);
      AIR_PENDING.delete(c);
      return b;
    });
    AIR_PENDING.set(c, job);
  }
  void job.then(onReady);
  return null;
}

/**
 * Filters and oscillators whose sweeps and vibratos move once a block (under 3 ms) and not once a sample: nobody hears
 * the difference, and it is most of what a held voice costs.
 */
function slowFilter(c: BaseAudioContext): BiquadFilterNode {
  const f = c.createBiquadFilter();
  for (const p of [f.frequency, f.Q, f.gain, f.detune]) if (p) p.automationRate = 'k-rate';
  return f;
}
function slowOscillator(c: BaseAudioContext): OscillatorNode {
  const o = c.createOscillator();
  o.frequency.automationRate = 'k-rate';
  if (o.detune) o.detune.automationRate = 'k-rate';
  return o;
}

type Shape = readonly [type: OscillatorType, octaves: number, cents: number, level: number];
/** Synth basses: their oscillators, and a filter that opens to `open` Hz and falls to `shut` over `fall`. */
const LINE_TONES: Record<'synth' | 'sub' | 'reese' | 'acid' | 'square' | 'fm', {
  shapes: readonly Shape[]; gain: number; hold: number; q: number; open: number; shut: number; fall: number; fm?: readonly [ratio: number, index: number];
}> = {
  synth: { shapes: [['sawtooth', 1, 0, 0.6], ['square', 1, 7, 0.3]], gain: 1, hold: 0.7, q: 3, open: 1500, shut: 260, fall: 0.07 },
  sub: { shapes: [['sine', 1, 0, 1], ['triangle', 2, 0, 0.36]], gain: 0.75, hold: 0.85, q: 0.5, open: 900, shut: 420, fall: 0.1 },
  reese: { shapes: [['sawtooth', 1, -16, 0.4], ['sawtooth', 1, 15, 0.4], ['sine', 1, 0, 0.5]], gain: 0.8, hold: 0.95, q: 2.2, open: 420, shut: 520, fall: 0.3 },
  acid: { shapes: [['sawtooth', 1, 0, 0.75]], gain: 0.9, hold: 0.6, q: 13, open: 2300, shut: 240, fall: 0.055 },
  square: { shapes: [['square', 1, 0, 0.5], ['triangle', 1, 0, 0.5]], gain: 0.85, hold: 0.8, q: 0.6, open: 4200, shut: 2600, fall: 0.2 },
  fm: { shapes: [['sine', 1, 0, 0.95]], gain: 0.75, hold: 0.62, q: 0.6, open: 4200, shut: 1500, fall: 0.12, fm: [1, 2.6] },
};

interface ReedSpec {
  shapes: readonly (readonly [type: OscillatorType | 'pulse', octaves: number, cents: number, level: number])[];
  gain: number; attack: number; hold: number; release: number; q: number;
  /** The filter: from × the pitch, to × the pitch, plus Hz. */
  open: readonly [number, number, number];
  vibrato: number; rate: number;
  /** Semitones it slides up from. */
  scoop?: number;
}
/** Held lead voices. */
const REEDS: Record<'square' | 'pulse' | 'trumpet' | 'sax' | 'fuzz' | 'organ' | 'whistle' | 'melodica' | 'harmonica' | 'super', ReedSpec> = {
  square: { shapes: [['square', 1, 0, 0.5]], gain: 0.8, attack: 0.002, hold: 0.8, release: 0.012, q: 0.5, open: [12, 12, 2000], vibrato: 0.6, rate: 6 },
  pulse: { shapes: [['pulse', 1, 0, 0.6]], gain: 0.85, attack: 0.002, hold: 0.75, release: 0.012, q: 0.5, open: [14, 14, 2000], vibrato: 0.6, rate: 6 },
  trumpet: { shapes: [['sawtooth', 1, -3, 0.5], ['sawtooth', 1, 4, 0.4]], gain: 1, attack: 0.022, hold: 0.8, release: 0.035, q: 1.1, open: [1.2, 5.5, 300], vibrato: 0.7, rate: 5.4, scoop: 0.6 },
  sax: { shapes: [['sawtooth', 1, 0, 0.55], ['square', 1, 5, 0.22]], gain: 0.95, attack: 0.03, hold: 0.85, release: 0.05, q: 2.4, open: [1.6, 3.6, 500], vibrato: 1.1, rate: 5, scoop: 1 },
  fuzz: { shapes: [['sawtooth', 1, -5, 0.5], ['square', 1, 6, 0.35], ['sawtooth', 2, 0, 0.12]], gain: 0.75, attack: 0.008, hold: 0.95, release: 0.04, q: 3, open: [3, 4.5, 900], vibrato: 1.2, rate: 5.6, scoop: 0.8 },
  organ: { shapes: [['sine', 1, 0, 0.6], ['sine', 2, 2, 0.35], ['sine', 3, -1, 0.22], ['triangle', 0.5, 0, 0.3]], gain: 0.9, attack: 0.008, hold: 1, release: 0.03, q: 0.5, open: [10, 10, 2000], vibrato: 0.8, rate: 6.4 },
  whistle: { shapes: [['sine', 1, 0, 1], ['sine', 2, 0, 0.05]], gain: 0.95, attack: 0.045, hold: 0.9, release: 0.05, q: 0.5, open: [6, 6, 1000], vibrato: 1, rate: 5.6, scoop: 0.7 },
  melodica: { shapes: [['square', 1, -4, 0.34], ['sawtooth', 1, 5, 0.3]], gain: 0.9, attack: 0.035, hold: 0.9, release: 0.045, q: 0.9, open: [2.5, 4, 500], vibrato: 0.7, rate: 5 },
  harmonica: { shapes: [['pulse', 1, -5, 0.4], ['sawtooth', 1, 6, 0.3]], gain: 0.85, attack: 0.05, hold: 0.9, release: 0.06, q: 1.6, open: [2, 4, 900], vibrato: 1.3, rate: 5.2, scoop: 1 },
  super: { shapes: [['sawtooth', 1, -14, 0.3], ['sawtooth', 1, -3, 0.3], ['sawtooth', 1, 6, 0.3], ['sawtooth', 1, 15, 0.3]], gain: 0.9, attack: 0.006, hold: 0.85, release: 0.05, q: 0.8, open: [6, 8, 1500], vibrato: 0.3, rate: 5.4 },
};
/** A quarter-wide pulse, the other sound an old console's chip had. */
const PULSE_WAVES = new WeakMap<BaseAudioContext, PeriodicWave>();
function pulseWave(c: BaseAudioContext): PeriodicWave {
  let w = PULSE_WAVES.get(c);
  if (!w) {
    const re = new Float32Array(48), im = new Float32Array(48);
    for (let n = 1; n < 48; n++) {
      re[n] = Math.sin(Math.PI * 2 * n * 0.25) / (n * Math.PI);
      im[n] = (1 - Math.cos(Math.PI * 2 * n * 0.25)) / (n * Math.PI);
    }
    PULSE_WAVES.set(c, (w = c.createPeriodicWave(re, im)));
  }
  return w;
}

export class ProceduralMusicEngine {
  private readonly out: GainNode;
  private readonly lvl: GainNode;
  private readonly pads: GainNode;
  private readonly bellBus: GainNode;
  private readonly wet: GainNode;
  private readonly echoSend: GainNode;
  private readonly airGain: GainNode;
  private readonly shaper: WaveShaperNode;
  private readonly wearLo: BiquadFilterNode;
  private readonly wearHi: BiquadFilterNode;
  private readonly dl: DelayNode;
  private readonly dr: DelayNode;
  private readonly drumBus: GainNode;
  private readonly arpBus: GainNode;
  private readonly leadBus: GainNode;
  private readonly nodes: AudioNode[] = [];
  private readonly drumPans: StereoPannerNode[] = [];
  /** What the sidechain pushes down: everything pitched but the melodies. */
  private readonly pump: GainNode;
  private readonly compBus: StereoPannerNode;
  private readonly verb: BiquadFilterNode;
  private readonly feedback: GainNode;
  private readonly faders = new Map<string, Fader>();
  private readonly samples: Map<string, AudioBuffer>;
  private pending: (() => void)[] | null = null;
  private readonly sounding_: { from: number; to: number; cost: number }[] = [];
  private bars: ScoreBar[] | null | undefined;
  private counterMood: { of: MusicDef; as: MusicDef } | null = null;
  private endsAt = Infinity;
  private tail = 3;
  private volume = 1;
  private readonly fadeIn: number;
  private readonly first: { bell: number; call: number };
  private firstBar = 0;
  /** How far ahead of the audio clock notes are written, seconds: raise it before something holds the page up. */
  lookahead: number;

  private gritNow = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private chord = -1;
  private nextChord = 0;
  private nextBell = 0;
  private nextPulse = 0;
  private nextStep = 0;
  private step = 0;
  // Ring of scheduled times so editors follow the audible beat, not the lookahead.
  private readonly stepTimes = new Float64Array(48);
  private nextArp = 0;
  private arpN = 0;
  private arpOn: Queued | null = null;
  private nextCall = 0;
  private queue: Queued[] = [];
  private rngs: Record<string, () => number> | null = null;
  private drifting = false;
  private held: { c: Chord; gains: GainNode[] } | null = null;
  private stopped = false;
  private disposed = false;
  private cleanupTimer: ReturnType<typeof setTimeout> | null = null;
  /** Parsed drum step grids keyed by their source string (re-parsing every 16th was pure garbage). */
  private readonly stepCache = new Map<string, number[]>();

  /** Live per-layer mute set (e.g. `engine.mutedLayers.add('drums')` for interactive music studio!). */
  readonly mutedLayers = new Set<string>();
  /** Telemetry counters & active chord/section index for HUD/inspector readouts. */
  readonly played = { chords: 0, bells: 0, pulses: 0, hits: 0, arps: 0, leads: 0, calls: 0, chord: -1, section: -1, drift: false, at: 0, dropped: 0 };

  constructor(
    private readonly c: BaseAudioContext,
    dest: AudioNode,
    private readonly mood: () => MusicDef,
    volume = 1,
    fadeIn = 4,
    autoTick = true,
    private readonly opts: MusicEngineOptions = {},
  ) {
    this.lookahead = opts.lookahead ?? LOOKAHEAD;
    this.samples = opts.once ? shortPieces(c) : new Map();
    if (opts.dry) this.tail = 1.5;
    if (this.written(mood())) {
      const seed = Math.round(fin(mood().seed, 1));
      this.rngs = Object.fromEntries(
        ['setup', 'chord', 'bell', 'pulse', 'drum', 'arp', 'call'].map((k, i) => [k, seeded(seed * 7919 + i * 104729)]),
      );
    }
    const prev = random;
    if (this.rngs) random = this.rngs.setup;

    const out = (this.out = envelope(c));
    this.fadeIn = fadeIn;
    out.gain.setValueAtTime(0, c.currentTime);
    out.connect(dest);

    const lvl = (this.lvl = c.createGain());
    this.shaper = c.createWaveShaper();
    this.shaper.oversample = '2x';
    this.wearLo = slowFilter(c);
    this.wearLo.type = 'highpass';
    this.wearLo.frequency.value = 20;
    this.wearHi = slowFilter(c);
    this.wearHi.type = 'lowpass';
    this.wearHi.frequency.value = 20000;
    this.wearHi.Q.value = 0.9;
    lvl.connect(this.shaper).connect(this.wearLo).connect(this.wearHi).connect(out);

    this.pump = c.createGain();
    this.pump.connect(lvl);
    const verb = (this.verb = slowFilter(c));
    verb.type = 'highpass';
    verb.frequency.value = 220;
    verb.Q.value = 0.7;
    this.wet = c.createGain();
    if (!opts.dry) {
      const hallNode = c.createConvolver();
      const hallSeed = this.rngs ? ((Math.round(fin(mood().seed, 1)) * 7919) >>> 0) || 1 : 0;
      const ready = hall(
        c,
        clamp(fin(mood().room, 6.5), 0.4, opts.lite ? 1.6 : 12),
        (b) => { if (!this.stopped) hallNode.buffer = b; },
        hallSeed,
      );
      if (ready) hallNode.buffer = ready;
      verb.connect(hallNode).connect(this.wet).connect(lvl);
      this.nodes.push(hallNode);
    }

    this.pads = c.createGain();
    const padDry = c.createGain();
    padDry.gain.value = 0.95;
    this.pads.connect(padDry).connect(this.pump);
    padDry.connect(verb);
    if (opts.lite) {
      // As loud as with the chorus the lighter version leaves out.
      padDry.gain.value = 1.2;
    } else this.chorus(verb);
    this.nodes.push(padDry);

    this.bellBus = c.createGain();
    const dry = c.createGain();
    dry.gain.value = 0.55;
    this.bellBus.connect(dry).connect(lvl);
    const send = c.createGain();
    send.gain.value = 1.1;
    this.bellBus.connect(send).connect(verb);
    const dl = (this.dl = c.createDelay(2)), dr = (this.dr = c.createDelay(2));
    dl.delayTime.value = 0.63;
    dr.delayTime.value = 0.95;
    const fb = c.createGain();
    this.feedback = fb;
    fb.gain.value = clamp(fin(mood().feedback, 0.42), 0, 0.85);
    const tone = slowFilter(c);
    tone.type = 'lowpass';
    tone.frequency.value = 2200;
    const merge = c.createChannelMerger(2);
    this.echoSend = c.createGain();
    this.bellBus.connect(this.echoSend).connect(dl);
    dl.connect(merge, 0, 0);
    dl.connect(dr);
    dr.connect(merge, 0, 1);
    dr.connect(tone).connect(fb).connect(dl);
    merge.connect(lvl);
    merge.connect(verb);

    this.drumBus = c.createGain();
    this.drumBus.connect(lvl);
    const drumVerb = c.createGain();
    drumVerb.gain.value = 0.3;
    this.drumBus.connect(drumVerb).connect(verb);
    this.nodes.push(this.drumBus, drumVerb);

    this.arpBus = c.createGain();
    this.leadBus = c.createGain();
    for (const [bus, rv, ec] of [[this.arpBus, 0.35, 0.5], [this.leadBus, 0.55, 0.45]] as const) {
      bus.connect(bus === this.arpBus ? this.pump : lvl);
      const r = c.createGain(), e = c.createGain();
      r.gain.value = rv;
      e.gain.value = ec;
      bus.connect(r).connect(verb);
      bus.connect(e).connect(dl);
      this.nodes.push(bus, r, e);
    }

    this.compBus = c.createStereoPanner();
    this.compBus.pan.value = clamp(fin(mood().compPan, 0), -1, 1);
    this.compBus.connect(this.pump);
    const compVerb = c.createGain();
    compVerb.gain.value = 0.25;
    this.compBus.connect(compVerb).connect(verb);
    this.nodes.push(this.compBus, compVerb, this.pump);

    this.airGain = c.createGain();
    this.airGain.connect(lvl);
    this.nodes.push(
      this.shaper, this.wearLo, this.wearHi, out, lvl, verb, this.wet,
      this.pads, this.bellBus, dry, send, dl, dr, fb, tone, merge, this.echoSend, this.airGain,
    );
    if (!opts.frozen || fin(mood().air, 0) > 0) this.air();
    this.levels(true);

    const bell = rand(3, 5), call = rand(4, 8);
    random = prev;
    this.nextChord = this.nextPulse = this.nextStep = this.nextArp = this.nextBell = this.nextCall = Infinity;
    this.first = { bell, call };
    this.volume = volume;
    if (!opts.wait) this.begin(opts.startAt, opts.startBar);
    this.tick();
    if (autoTick && typeof setInterval !== 'undefined') {
      this.timer = setInterval(() => this.tick(), 200);
    }
  }

  /**
   * Start (the constructor does it itself, except with `wait`): the first bar at audio time `at`, from bar `bar` of
   * the form, faded in over `fadeIn`. Prepare a piece first (`prepare`), then begin it on another one's `nextMeasure`.
   */
  begin(at?: number, bar = 0, fadeIn = this.fadeIn): void {
    if (this.stopped || this.nextChord < Infinity) return;
    const c = this.c, now = c.currentTime;
    const t = Math.max(now + 0.02, at ?? now + 0.1);
    const later = (at ?? 0) > now;
    const from = later ? at! - 0.02 : now;
    if (later) this.out.gain.setValueAtTime(0, from);
    this.out.gain.linearRampToValueAtTime(this.volume, from + Math.max(later ? 0.015 : 0.05, fadeIn));
    this.firstBar = this.played.chords = Math.max(0, Math.floor(bar));
    this.nextChord = this.nextPulse = this.nextStep = this.nextArp = t;
    this.nextBell = t + this.first.bell;
    this.nextCall = t + this.first.call;
  }

  /** Two slowly moving copies of the pads, left and right. */
  private chorus(verb: AudioNode): void {
    const c = this.c;
    const cL = c.createDelay(0.1), cR = c.createDelay(0.1);
    cL.delayTime.value = 0.018;
    cR.delayTime.value = 0.024;
    const cLfoL = slowOscillator(c), cLfoR = slowOscillator(c);
    cLfoL.frequency.value = 0.17;
    cLfoR.frequency.value = 0.23;
    const cDepthL = c.createGain(), cDepthR = c.createGain();
    cDepthL.gain.value = 0.004;
    cDepthR.gain.value = 0.004;
    cLfoL.connect(cDepthL).connect(cL.delayTime);
    cLfoR.connect(cDepthR).connect(cR.delayTime);
    const cMerge = c.createChannelMerger(2);
    const cWet = c.createGain();
    cWet.gain.value = 0.8;
    this.pads.connect(cL);
    this.pads.connect(cR);
    cL.connect(cMerge, 0, 0);
    cR.connect(cMerge, 0, 1);
    cMerge.connect(cWet).connect(this.pump);
    cWet.connect(verb);
    cLfoL.start();
    cLfoR.start();
    this.nodes.push(cL, cR, cLfoL, cLfoR, cDepthL, cDepthR, cMerge, cWet);
  }

  setVolume(volume: number, fadeSec = 0.4): void {
    const t = this.c.currentTime;
    this.volume = Math.max(0, volume);
    if (this.nextChord === Infinity) return;
    // 6.19: hold the value in flight (a plain cancel during the fade-in dropped back to its 0 start: a dropout).
    holdParamAt(this.out.gain, t);
    this.out.gain.setTargetAtTime(Math.max(0, volume), t, Math.max(0.02, fadeSec / 3));
  }

  stop(fade = 2.5): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    const t = this.c.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setValueAtTime(this.out.gain.value, t);
    this.out.gain.linearRampToValueAtTime(0, t + Math.max(0.05, fade));
    if (typeof setTimeout !== 'undefined') {
      this.cleanupTimer = setTimeout(() => {
        this.cleanupTimer = null;
        this.releaseNodes();
      }, (fade + 0.3) * 1000);
    } else {
      this.releaseNodes();
    }
  }

  /** Most recent sixteenth at the audio clock, or -1 outside the recent scheduling window. */
  stepAt(time: number): number {
    for (let n = this.step - 1; n >= Math.max(0, this.step - this.stepTimes.length); --n)
      if (this.stepTimes[n % this.stepTimes.length] <= time) return n;
    return -1;
  }

  /** Advance a free-running mood. Written scores stay on their bar clock. */
  skipChord(): void {
    if (this.stopped || scoreBars(this.mood())) return;
    const now = this.c.currentTime;
    const next = now + 0.05;
    const current = this.at(now);
    for (const q of this.queue) {
      if (q.t > now) {
        for (const g of q.gains) {
          g.gain.cancelScheduledValues(now);
          g.gain.setValueAtTime(0, now);
        }
        this.played.chords--;
      }
    }
    this.queue = this.queue.filter(q => q.t <= now);
    this.chord = current?.i ?? -1;
    for (const g of current?.gains ?? []) {
      holdParamAt(g.gain, now);
      g.gain.setTargetAtTime(0, now, 0.12);
    }
    this.nextChord = next;
    this.tick();
  }

  private releaseNodes(): void {
    for (const f of this.faders.values()) this.nodes.push(f.node);
    this.faders.clear();
    if (!this.opts.once) this.samples.clear();
    this.pending = [];
    for (const n of this.nodes) {
      try { (n as AudioScheduledSourceNode).stop?.(); } catch { /* already stopped */ }
      try { n.disconnect(); } catch { /* ignore */ }
    }
    this.nodes.length = 0;
    this.drumPans.length = 0;
  }

  /**
   * Hard teardown: stop the scheduler timer and any pending fade-out timer, stop all long-lived sources
   * (chorus LFOs, air bed) and disconnect every node right now (no fade). Idempotent; safe after `stop()`.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopped = true;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.cleanupTimer !== null) {
      clearTimeout(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.releaseNodes();
    this.queue = [];
    this.held = null;
    this.arpOn = null;
    this.stepCache.clear();
  }

  /**
   * After a main-thread stall the `next*` clocks can lag the audio clock by seconds; scheduling the
   * backlog would fire a burst of overlapping notes, many in the past. Shift every layer clock by the
   * same amount so the earliest lands at `now + RESYNC_LEAD`: missed steps are skipped (not replayed)
   * and relative bar/beat alignment between layers is preserved exactly.
   */
  private resync(now: number): void {
    const earliest = Math.min(this.nextChord, this.nextBell, this.nextPulse, this.nextStep, this.nextArp, this.nextCall);
    if (!(earliest < now)) return;
    const shift = now + RESYNC_LEAD - earliest;
    this.nextChord += shift;
    this.nextBell += shift;
    this.nextPulse += shift;
    this.nextStep += shift;
    this.nextArp += shift;
    this.nextCall += shift;
    // The bar under way moves too, or the rest of its steps would be read from the wrong place in it.
    for (const q of this.queue) q.t += shift;
  }

  /** Manually advance lookahead scheduler (used by OfflineAudioContext & tests). */
  tick(): void {
    if (this.stopped) return;
    const now = this.c.currentTime;
    if (now > this.endsAt) return this.stop(this.tail);
    const ahead = Math.min(now + this.lookahead, this.endsAt - EPS);
    this.resync(now);
    if (!this.opts.frozen) this.levels();
    for (let i = this.sounding_.length - 1; i >= 0; i--) if (this.sounding_[i].to < now) this.sounding_.splice(i, 1);
    const m = this.mood(), bars = this.written(m);
    while (this.nextChord < ahead) {
      if (bars && this.opts.once && this.played.chords - this.firstBar >= bars.length) {
        this.endsAt = this.nextChord;
        break;
      }
      if (bars && !this.drifting && m.scoreThen === 'drift' && this.played.chords >= bars.length) {
        this.drifting = true;
        this.nextBell = this.nextChord + rand(2, 4);
      }
      this.nextChord += this.run('chord', () => (bars && !this.drifting ? this.playBar(this.nextChord, bars) : this.playChord(this.nextChord)));
    }
    this.played.drift = this.drifting;
    while (this.nextBell < ahead) this.nextBell += bars && !this.drifting ? 60 : this.run('bell', () => this.bells(this.nextBell));
    if (this.endsAt < Infinity) return this.finish(Math.min(this.endsAt, this.nextChord) - EPS);
    while (this.nextPulse < ahead) this.nextPulse += this.run('pulse', () => this.pulse(this.nextPulse));
    while (this.nextStep < ahead) this.nextStep += this.run('drum', () => this.drumStep(this.nextStep));
    while (this.nextArp < ahead) this.nextArp += this.run('arp', () => this.arpStep(this.nextArp));
    while (this.nextCall < ahead) this.nextCall += this.run('call', () => this.call(this.nextCall));
    while (this.queue.length > 2 && this.queue[1].t < now) this.queue.shift();
    const q = this.latest(now);
    if (q) { this.played.chord = q.i; this.played.section = q.section; this.played.at = q.t; }
  }

  /**
   * Play up to audio time `time` (a bar line nothing is written past yet: `nextMeasure().time`), write nothing after
   * it, and let what is still ringing fade over `tail` seconds.
   */
  endAt(time: number, tail = 3): void {
    if (this.stopped || time >= this.endsAt) return;
    if (this.nextChord === Infinity) return this.stop(0.05);
    this.endsAt = Math.max(time, this.nextChord);
    this.tail = tail;
  }

  /** The last bar's steps, up to where the piece ends. */
  private finish(end: number): void {
    while (this.nextPulse < end) this.nextPulse += this.run('pulse', () => this.pulse(this.nextPulse));
    while (this.nextStep < end) this.nextStep += this.run('drum', () => this.drumStep(this.nextStep));
    while (this.nextArp < end) this.nextArp += this.run('arp', () => this.arpStep(this.nextArp));
  }

  /** Played `once` to the end, or stopped. */
  get done(): boolean {
    return this.stopped;
  }

  private written(m: MusicDef): ScoreBar[] | null {
    if (!this.opts.frozen) return scoreBars(m);
    return this.bars === undefined ? (this.bars = scoreBars(m)) : this.bars;
  }

  // ---- For a game that joins and layers music on the beat ----

  /** The next measure nothing is written for yet: its audio time, and its bar of the score. Changes from here on are heard whole. */
  nextMeasure(): { time: number; bar: number } {
    const m = this.mood(), len = this.barLen(m), n = Math.max(1, Math.round(fin(m.measure, 1)));
    const total = this.written(m)?.length ?? Infinity;
    const wait = (n - (this.played.chords % n)) % n;
    return { time: this.nextChord + wait * len, bar: (this.played.chords + wait) % total };
  }

  /** The first step of the grid at or after `time`, `every` sixteenths apart (4: the beat). */
  gridTime(time: number, every = 4): number {
    const step = 15 / Math.max(20, fin(this.mood().pulseRate, 70)) * every;
    // `nextStep` is step number `step`: whole beats from there.
    const origin = this.nextStep - (this.step % every) * (step / every);
    return origin + Math.ceil((time - origin) / step - EPS) * step;
  }

  /**
   * Fade one layer to `gain` over `ramp` seconds from audio time `at` (the next measure). A layer at 0 is not played
   * at all, so what is quiet costs nothing; one brought back enters with its next note.
   */
  setLayer(layer: AnyLayer, gain: number, ramp = 0.25, at = this.nextMeasure().time): void {
    const f = this.fader(layer);
    if (f.to === gain) return;
    const now = this.c.currentTime;
    const t = Math.max(now, at);
    const held = now >= f.at + f.ramp ? f.to : now <= f.at ? f.from : f.from + ((f.to - f.from) * (now - f.at)) / Math.max(EPS, f.ramp);
    holdParamAt(f.node.gain, now);
    f.node.gain.setValueAtTime(held, now);
    f.node.gain.setValueAtTime(held, t);
    f.node.gain.linearRampToValueAtTime(gain, t + Math.max(0.01, ramp));
    f.from = held;
    f.to = gain;
    f.at = t;
    f.ramp = Math.max(0.01, ramp);
  }

  /** What `setLayer` last asked of a layer. */
  layerGain(layer: AnyLayer): number {
    return this.faders.get(layer)?.to ?? this.firstGain(layer);
  }

  private firstGain(layer: string): number {
    return this.opts.layers?.[layer] ?? (OVERLAY.has(layer) && this.mood().overlays ? 0 : 1);
  }

  private fader(layer: AnyLayer): Fader {
    let f = this.faders.get(layer);
    if (f) return f;
    const node = this.c.createGain();
    const g = this.firstGain(layer);
    node.gain.value = g;
    const bus: AudioNode =
      layer === 'pad' || layer === 'choir' || layer === 'pulse' ? this.pads
      : layer === 'bells' || layer === 'calls' ? this.bellBus
      : layer === 'arp' || layer === 'ostinato' ? this.arpBus
      : layer === 'melody' || layer === 'counter' ? this.leadBus
      : layer === 'comp' ? this.compBus
      : layer === 'bass' || (layer === 'bassline' && this.mood().beats) ? this.pump
      : this.drumBus;
    node.connect(bus);
    const send = this.mood().sends?.[layer];
    if (send) {
      for (const [k, to] of [[send[0], this.verb], [send[1], this.dl]] as const) {
        if (!(k > 0)) continue;
        const g2 = this.c.createGain();
        g2.gain.value = k;
        node.connect(g2).connect(to);
        this.nodes.push(g2);
      }
    }
    f = { node, from: g, to: g, at: 0, ramp: 0 };
    this.faders.set(layer, f);
    return f;
  }

  private into(layer: AnyLayer): AudioNode {
    return this.fader(layer).node;
  }

  /** Is there room at `t` for `cost` more sources, up to `end`? What carries the tune (`keep`) always finds some. */
  private room(t: number, end: number, cost: number, keep = false): boolean {
    const cap = this.opts.maxVoices;
    if (!cap) return true;
    if (!keep) {
      let n = cost;
      for (const v of this.sounding_) if (v.from <= t && v.to > t) n += v.cost;
      if (n > cap) {
        this.played.dropped++;
        return false;
      }
    }
    this.sounding_.push({ from: t, to: end, cost });
    return true;
  }

  /** Sources sounding at audio time `t`, as `maxVoices` counts them. */
  voicesAt(t = this.c.currentTime): number {
    let n = 0;
    for (const v of this.sounding_) if (v.from <= t && v.to > t) n += v.cost;
    return n;
  }

  /**
   * Make the piece's samples (its drums, chords and plucked notes) for up to `ms` milliseconds; true once they all
   * exist. Anything still missing when it is needed is made on the spot.
   */
  prepare(ms = 4): boolean {
    if (!this.pending) {
      const m = this.mood();
      const jobs = new Map<string, () => void>();
      for (const beat of Object.values(m.beats ?? {})) for (const tr of beat) if (KIT.has(tr.sound)) jobs.set(tr.sound, () => void kitBuffer(this.c, tr.sound as KitDrum));
      for (const b of this.written(m) ?? []) {
        const plan = this.plan(b, m);
        for (const n of plan.line) if (n && STRING_BASS.has(m.basslineTone ?? '')) jobs.set('b' + n.midi, () => void this.bassSample(m.basslineTone as StringBass, n.midi));
        for (const x of plan.comp) if (x && m.compTone) jobs.set(plan.voicing.join() + x.up, () => void this.compSample(m.compTone!, plan.voicing, x.up));
        for (const [text, tone] of [[b.melody, m.leadTone], [b.bar.counter, m.counterTone]] as const) {
          if (tone && PICKED.has(tone)) for (const n of parsePhrase(text)) jobs.set(tone + n.midi, () => void this.pickSample(tone as CompTone, n.midi));
        }
      }
      this.pending = [...jobs.values()];
    }
    const from = performance.now();
    while (this.pending.length && performance.now() - from < ms) this.pending.shift()!();
    return this.pending.length === 0;
  }

  private sample(key: string, make: () => Float32Array): AudioBuffer {
    let b = this.samples.get(key);
    if (!b) {
      this.samples.set(key, (b = bufferOf(this.c, make())));
      if (this.opts.once && this.samples.size > KEPT) this.samples.delete(this.samples.keys().next().value!);
    }
    return b;
  }
  private bassSample(tone: StringBass, midi: number): AudioBuffer {
    return this.sample(`${tone}/${midi}`, () => renderStringBass(tone, midi));
  }
  private compSample(tone: CompTone, notes: number[], up: boolean): AudioBuffer {
    // An up-stroke catches the top strings.
    const played = up && notes.length > 3 ? notes.slice(1) : notes;
    return this.sample(`${tone}/${played.join()}/${up}`, () => renderComp(tone, played, !up));
  }
  private pickSample(tone: CompTone, midi: number): AudioBuffer {
    return this.sample(`pick/${tone}/${midi}`, () => renderPicked(tone, midi));
  }

  /** One sample, held for `len` and let go. */
  private hit(b: AudioBuffer, out: AudioNode, t: number, peak: number, len = Infinity, rate = 1, release = 0.05): void {
    const c = this.c;
    const src = c.createBufferSource();
    src.buffer = b;
    if (rate !== 1) src.playbackRate.value = rate;
    const g = envelope(c);
    g.gain.setValueAtTime(peak, t);
    const whole = b.duration / rate;
    if (len < whole) g.gain.setTargetAtTime(0, t + len, release / 3);
    src.connect(g).connect(out);
    src.start(t);
    if (len < whole) src.stop(t + Math.min(whole, len + release * 2));
    src.onended = () => { src.disconnect(); g.disconnect(); };
  }

  /** A bar's written parts by step. */
  private plan(b: ScoreBar, m: MusicDef): BarPlan {
    const n = clamp(Math.round(fin(m.barSteps, 16)), 4, 32);
    const { bar } = b;
    const line: BarPlan['line'] = [];
    for (const x of parsePhrase(bar.line)) line[x.at] = x;
    const comp: BarPlan['comp'] = [];
    const chars = (bar.comp ?? '').replace(/[\s|]/g, '');
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (ch !== 'x' && ch !== 'X' && ch !== 'o') continue;
      let k = 1;
      while (chars[i + k] === '-') k++;
      comp[i] = { hard: ch === 'X' ? 1 : ch === 'x' ? 0.72 : 0.42, up: ch === 'o', steps: k };
    }
    return {
      line, comp, voicing: parseNotes(bar.voicing ?? bar.chord).notes, from: b.at * n,
      beat: (bar.beat && m.beats?.[bar.beat]) || null,
      drive: (m.overlays?.drive && m.beats?.[m.overlays.drive]) || null,
    };
  }

  /** One sixteenth of a written bar: its drums, bass, rhythm chords, and the overlays. */
  private scoreStep(t: number, dur: number, m: MusicDef): void {
    const q = this.at(t), plan = q?.plan;
    if (!plan) return;
    const i = Math.round((t - q.t) / dur);
    const at = t + this.swung(i, dur, m);
    if (plan.beat && this.on('drums', t)) this.strikeAll(plan.beat, plan.from + i, at, fin(m.drums, 1), 'drums', m);
    if (plan.drive && this.on('drive', t)) this.strikeAll(plan.drive, plan.from + i, at, 0.6 * fin(m.overlays!.driveLevel, 0.8), 'drive', m);
    const note = plan.line[i];
    if (note && this.on('bassline', t)) this.lineNote(note.midi, at, note.steps * dur, m);
    const chop = plan.comp[i];
    if (chop && m.compTone && fin(m.comp, 0) > 0 && plan.voicing.length && this.on('comp', t) && this.room(at, at + chop.steps * dur, 1, chop.hard > 0.5)) {
      this.hit(this.compSample(m.compTone, plan.voicing, chop.up), this.into('comp'), at + rand(0, 0.004), COMP_PEAK * m.comp! * chop.hard * rand(0.92, 1.04), chop.steps * dur * 0.95, 1, 0.09);
    }
    const o = m.overlays?.ostinato, ch = q.c;
    if (o && ch && this.on('ostinato', t)) {
      const text = o.replace(/[\s|]/g, ''), d = Number(text[(plan.from + i) % text.length]);
      if (d > 0) {
        const n = ch.pad[(d - 1) % ch.pad.length] + 12 * (Math.floor((d - 1) / ch.pad.length) + fin(m.overlays!.ostinatoShift, 0));
        const accent = i % 4 === 0 ? 1 : 0.7;
        this.arpNote(midiHz(n), at, dur * 0.8, ARP_PEAK * fin(m.overlays!.ostinatoLevel, 0.6) * accent, { ...m, arpTone: m.overlays!.ostinatoTone ?? 'bowed' }, 'ostinato');
      }
    }
  }

  private swung(step: number, dur: number, m: MusicDef): number {
    return m.swingAll && step % 2 === 1 ? dur * Math.min(0.5, fin(m.swing, 0)) : 0;
  }

  private strikeAll(tracks: readonly MusicDrum[], n: number, at: number, level: number, layer: 'drums' | 'drive', m: MusicDef): void {
    tracks.forEach((tr, k) => {
      const steps = this.parsedSteps(tr.steps);
      const v = steps[n % steps.length];
      if (!v) return;
      const peak = level * fin(tr.level, 0.7) * v * rand(0.9, 1.05);
      let out = this.into(layer);
      if (tr.pan) {
        const key = (layer === 'drive' ? 16 : 0) + k;
        let p = this.drumPans[key];
        if (!p) {
          p = this.drumPans[key] = this.c.createStereoPanner();
          p.connect(out);
          this.nodes.push(p);
        }
        p.pan.setValueAtTime(clamp(tr.pan, -1, 1), at);
        out = p;
      }
      const when = at + rand(0, 0.004);
      if (KIT.has(tr.sound)) {
        if (this.room(when, when + 0.25, 1, v === 1)) this.hit(kitBuffer(this.c, tr.sound as KitDrum), out, when, KIT_PEAK * peak, Infinity, rand(0.985, 1.015));
      } else if (this.room(when, when + 0.3, 3, v === 1)) DRUM_HITS[tr.sound as keyof typeof DRUM_HITS](this.c, out, when, DRUM_PEAK * peak, v, this.barLen(m));
      this.played.hits++;
      const duck = clamp(fin(m.duck, 0), 0, 1);
      if (duck > 0 && v === 1 && KICKS.has(tr.sound)) {
        this.pump.gain.setTargetAtTime(1 - duck, at, 0.004);
        this.pump.gain.setTargetAtTime(1, at + 0.045, fin(m.duckRelease, 0.22) / 3);
      }
    });
  }

  /** One written bass note, on whichever bass the piece has. */
  private lineNote(midi: number, t: number, len: number, m: MusicDef): void {
    const tone = m.basslineTone ?? 'synth', c = this.c, f = midiHz(midi);
    const peak = BASSLINE_PEAK * fin(m.basslineLevel, 0.7) * rand(0.94, 1.04);
    const out = this.into('bassline');
    if (STRING_BASS.has(tone)) {
      this.room(t, t + len, 1, true);
      return this.hit(this.bassSample(tone as StringBass, midi), out, t, peak * (tone === 'double' ? 0.5 : 0.85), len * 0.96, 1, 0.07);
    }
    if (tone === 'strings') return this.bowed(f, t, len, peak, 0, out, 0.02, 0, 0.8);
    const spec = LINE_TONES[tone as keyof typeof LINE_TONES] ?? LINE_TONES.synth;
    this.room(t, t + len, spec.shapes.length + (spec.fm ? 1 : 0), true);
    const end = t + Math.max(0.05, len * 0.94);
    const g = envelope(c);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak * spec.gain, t + 0.005);
    g.gain.setTargetAtTime(peak * spec.gain * spec.hold, t + 0.02, 0.16);
    g.gain.setTargetAtTime(0.0001, end, 0.018);
    const lp = slowFilter(c);
    lp.type = 'lowpass';
    lp.Q.value = spec.q;
    const bright = fin(m.arpBright, 1);
    lp.frequency.setValueAtTime(Math.min(9000, spec.open * bright + f * 2), t);
    lp.frequency.setTargetAtTime(Math.min(6000, spec.shut + f * 1.5), t + 0.004, spec.fall);
    lp.connect(g).connect(out);
    const os: OscillatorNode[] = [], extra: AudioNode[] = [lp, g];
    for (const [type, mul, cents, lv] of spec.shapes) {
      const o = spec.fm ? c.createOscillator() : slowOscillator(c), og = c.createGain();
      o.type = type;
      o.frequency.value = f * mul;
      o.detune.value = cents;
      og.gain.value = lv;
      o.connect(og).connect(lp);
      os.push(o);
      extra.push(og);
    }
    if (spec.fm) {
      const o = slowOscillator(c), og = envelope(c);
      o.frequency.value = f * spec.fm[0];
      og.gain.setValueAtTime(f * spec.fm[1], t);
      og.gain.setTargetAtTime(f * spec.fm[1] * 0.18, t, 0.09);
      o.connect(og);
      for (const v of os.slice()) og.connect(v.frequency);
      os.push(o);
      extra.push(og);
    }
    for (const o of os) { o.start(t); o.stop(end + 0.12); }
    os[0].onended = () => { for (const n of [...os, ...extra]) n.disconnect(); };
  }

  private run<T>(part: string, f: () => T): T {
    const r = this.drifting ? undefined : this.rngs?.[part];
    if (!r) return f();
    const prev = random;
    random = r;
    try { return f(); } finally { random = prev; }
  }

  private chords(): Chord[] {
    const m = this.mood();
    if (m.chords?.length || !m.score?.length) return (m.chords ?? []).map(chordOf).filter((c): c is Chord => !!c);
    const seen = new Map<string, Chord>();
    for (const b of scoreBars(m) ?? []) {
      if (b.chord) {
        const key = `${b.chord.pad.join(' ')}/${b.chord.bass}`;
        if (!seen.has(key)) seen.set(key, b.chord);
      }
    }
    return [...seen.values()];
  }

  private driftOn(m: MusicDef): Set<string> {
    const words = (m.scoreThenLayers ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean);
    return new Set(words.length ? words : ['pad', 'choir', 'bass', 'bells']);
  }

  private levels(now = false): void {
    const m = this.mood(), t = this.c.currentTime;
    // tick() runs immediately. Anchor the initial values before it schedules any live ramps.
    const set = (param: AudioParam, value: number, time = 0.3) => {
      if (now) param.setValueAtTime(value, t);
      else param.setTargetAtTime(value, t, time);
    };
    this.feedback.gain.value = clamp(fin(m.feedback, 0.42), 0, 0.85);
    set(this.compBus.pan, clamp(fin(m.compPan, 0), -1, 1));
    set(this.lvl.gain, fin(m.level, 1));
    set(this.wet.gain, 1.2 * fin(m.space, 0.6));
    set(this.echoSend.gain, fin(m.echo, 0.35));
    set(this.airGain.gain, this.mutedLayers.has('air') ? 0 : AIR_PEAK * fin(m.air, 0));
    const beat = 60 / Math.max(20, fin(m.pulseRate, 70));
    const sync = Math.min(1.9, beat * fin(m.echoBeats, 0.75));
    const [l, r] = m.echoSync ? [sync, sync] : [0.63, 0.95];
    set(this.dl.delayTime, l, 0.5);
    set(this.dr.delayTime, r, 0.5);
    const wear = clamp(fin(m.lofi, 0), 0, 1);
    set(this.wearHi.frequency, 20000 * (1700 / 20000) ** wear);
    set(this.wearLo.frequency, 20 * (380 / 20) ** wear);
    const grit = clamp(fin(m.grit, 0), 0, 1);
    if (grit !== this.gritNow) {
      this.gritNow = grit;
      this.shaper.curve = grit > 0 ? saturation(1 + grit * 9) : null;
    }
  }

  private latest(t: number): Queued | null {
    for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].t <= t) return this.queue[i];
    return null;
  }

  private at(t: number): Queued | null {
    return this.latest(t + EPS) ?? this.queue[0] ?? null;
  }

  private sounding(t: number): Chord | null {
    return this.at(t)?.c ?? null;
  }

  private on(layer: string, t: number): boolean {
    if (this.mutedLayers.has(layer)) return false;
    const f = this.faders.get(layer);
    if (f ? !(t + EPS < f.at ? f.from > 0 : f.to > 0 || t < f.at + f.ramp) : !(this.firstGain(layer) > 0)) return false;
    if (OVERLAY.has(layer) && this.mood().overlays) return true;
    const q = this.at(t);
    return !q?.on || q.on.has(layer);
  }

  private section(n: number, m: MusicDef): { i: number; on: Set<string> } | null {
    const secs = (m.sections ?? []).map((s, i) => ({ i, len: Math.round(fin(s?.chords, 0)), layers: s?.layers ?? '' })).filter((s) => s.len >= 1);
    const total = secs.reduce((a, s) => a + s.len, 0);
    if (!total) return null;
    let k = n % total;
    for (const s of secs) {
      if (k < s.len) return { i: s.i, on: new Set(s.layers.toLowerCase().split(/[\s,]+/).filter(Boolean)) };
      k -= s.len;
    }
    return null;
  }

  private barLen(m: MusicDef): number {
    return (clamp(Math.round(fin(m.barSteps, 16)), 4, 32) / 4) * (60 / Math.max(20, fin(m.pulseRate, 70)));
  }

  private playChord(t: number): number {
    const m = this.mood(), all = this.chords();
    const lo = Math.max(1, fin(m.chordMin, 12));
    let len = rand(lo, Math.max(lo, fin(m.chordMax, lo)));
    const bar = this.barLen(m);
    if (fin(m.arp, 0) > 0 || m.bassline || fin(m.lead, 0) > 0 || (fin(m.drums, 0) > 0 && m.drumTracks?.length)) {
      len = Math.max(1, Math.round(len / bar)) * bar;
    }
    if (!all.length) return len;
    let i: number;
    if (this.chord < 0) i = 0;
    else if (m.order === 'cycle') i = (this.chord + 1) % all.length;
    else if (this.chord !== 0 && random() < fin(m.homePull, 0.3)) i = 0;
    else if (all.length === 1) i = 0;
    else { do i = Math.floor(random() * all.length); while (i === this.chord); }
    this.chord = i;
    const ch = all[i];
    const sec = this.drifting ? { i: -1, on: this.driftOn(m) } : this.section(this.played.chords, m);
    const on = (layer: string) => !this.mutedLayers.has(layer) && (!sec || sec.on.has(layer));
    const gains: GainNode[] = [];
    this.queue.push({ t, c: ch, i, on: sec?.on ?? null, section: sec?.i ?? -1, gains });
    this.played.chords++;
    const swell = Math.max(0.02, Math.min(fin(m.swell, 4), len)), release = Math.max(0.05, fin(m.release, 6));
    const end = t + len;
    const stagger = Math.min(0.9, swell / 4);
    if (m.pad > 0 && on('pad')) {
      ch.pad.forEach((n, k) => gains.push(this.padVoice(midiHz(n), t + k * rand(0.2, 1) * stagger, end, release, swell, m, ch.pad.length > 1 ? (k / (ch.pad.length - 1)) * 1.2 - 0.6 : 0, 'pad')));
    }
    if (fin(m.choir, 0) > 0 && on('choir')) {
      const top = ch.pad.slice(-3);
      const sing: MusicDef = { ...m, padTone: m.choirVowel === 'oo' ? 'choir-oo' : 'choir-ah', pad: m.choir!, vibrato: Math.max(0.3, fin(m.vibrato, 0)), glide: 0 };
      top.forEach((n, k) => gains.push(this.padVoice(midiHz(n), t + 0.3 + k * rand(0.2, 0.8) * stagger, end, release, swell * 1.2, sing, top.length > 1 ? (k / (top.length - 1)) * 0.9 - 0.45 : 0, 'choir')));
    }
    if (m.bass > 0 && on('bass')) gains.push(this.bass(midiHz(ch.bass), t, end, release, swell, m.bass));

    const next = this.drifting ? null : this.section(this.played.chords, m);
    if (next && next.i !== sec?.i && next.on.has('crash') && fin(m.crash, 0) > 0 && !this.mutedLayers.has('drums')) {
      const v = DRUM_PEAK * fin(m.crash, 0), at = t + len;
      DRUM_HITS.swell(this.c, this.drumBus, Math.max(t, at - bar), v, 1, Math.min(bar, len));
      DRUM_HITS.crash(this.c, this.drumBus, at, v);
      this.played.hits += 2;
    }
    const every = Math.max(1, fin(m.leadEvery, 2));
    if (fin(m.lead, 0) > 0 && m.melody?.length && this.played.chords >= 2 && (this.played.chords - 2) % every === 0 && on('melody')) {
      this.phrase(m.melody[Math.floor((this.played.chords - 2) / every) % m.melody.length]?.notes, t + 0.05, m);
    }
    return len;
  }

  private playBar(t: number, bars: ScoreBar[]): number {
    const m = this.mood(), bar = this.barLen(m);
    const k = this.played.chords % bars.length, b = bars[k];
    const starts = (j: number) => j === 0 || bars[j].section !== bars[j - 1].section;
    const fresh = !!b.chord || starts(k) || !this.held;
    // Joined part-way through a long chord: it is the last one written.
    let ch = b.chord ?? this.held?.c ?? null;
    for (let j = k; !ch && j-- > 0; ) ch = bars[j].chord;
    this.queue.push({ t, c: ch, i: k, on: b.on, section: b.section, gains: [], plan: this.plan(b, m) });
    const on = (layer: string) => this.on(layer, t);
    const gains: GainNode[] = fresh ? [] : this.held!.gains;
    if (ch && fresh) {
      let n = 1;
      while (n < bars.length && !bars[(k + n) % bars.length].chord && !starts((k + n) % bars.length)) n++;
      const len = n * bar, end = t + len;
      const swell = Math.max(0.02, Math.min(fin(m.swell, 4), len)), release = Math.max(0.05, fin(m.release, 6));
      const stagger = Math.min(0.9, swell / 4);
      if (m.pad > 0 && on('pad')) ch.pad.forEach((nt, j) => gains.push(this.padVoice(midiHz(nt), t + j * rand(0.2, 1) * stagger, end, release, swell, m, ch.pad.length > 1 ? (j / (ch.pad.length - 1)) * 1.2 - 0.6 : 0, 'pad')));
      if (fin(m.choir, 0) > 0 && on('choir')) {
        const top = ch.pad.slice(-3);
        const sing: MusicDef = { ...m, padTone: m.choirVowel === 'oo' ? 'choir-oo' : 'choir-ah', pad: m.choir!, vibrato: Math.max(0.3, fin(m.vibrato, 0)), glide: 0 };
        top.forEach((nt, j) => gains.push(this.padVoice(midiHz(nt), t + 0.3 + j * rand(0.2, 0.8) * stagger, end, release, swell * 1.2, sing, top.length > 1 ? (j / (top.length - 1)) * 0.9 - 0.45 : 0, 'choir')));
      }
      if (m.bass > 0 && on('bass')) gains.push(this.bass(midiHz(ch.bass), t, end, release, swell, m.bass));
      this.held = { c: ch, gains };
    }
    this.queue[this.queue.length - 1].gains = gains;
    this.played.chords++;
    if (b.bells && m.bells > 0 && on('bells')) this.scoreBells(b.bells, t, m);
    if (b.melody && fin(m.lead, 0) > 0 && on('melody')) this.phrase(b.melody, m.swingAll ? t : t + 0.02, m);
    if (b.bar.counter && fin(m.counter, 0) > 0 && on('counter')) this.phrase(b.bar.counter, t, this.asCounter(m), 'counter');
    const nx = bars[(k + 1) % bars.length];
    if (starts((k + 1) % bars.length) && nx.on?.has('crash') && fin(m.crash, 0) > 0 && !this.mutedLayers.has('drums')) {
      const v = DRUM_PEAK * fin(m.crash, 0);
      DRUM_HITS.swell(this.c, this.drumBus, t, v, 1, bar);
      DRUM_HITS.crash(this.c, this.drumBus, t + bar, v);
      this.played.hits += 2;
    }
    return bar;
  }

  /** The mood with its second melody's sound for a first one's. */
  private asCounter(m: MusicDef): MusicDef {
    if (this.counterMood?.of !== m || !this.opts.frozen) {
      this.counterMood = { of: m, as: { ...m, lead: m.counter, leadTone: m.counterTone ?? 'soft', leadStep: m.counterStep ?? m.leadStep } };
    }
    return this.counterMood.as;
  }

  private scoreBells(text: string, t: number, m: MusicDef): void {
    const step = 60 / Math.max(20, fin(m.pulseRate, 70)) / STEPS_PER_BEAT[m.bellStep ?? '8ths'];
    for (const nt of parsePhrase(text)) this.bell(midiHz(nt.midi), t + nt.at * step + (m.bellStep === '16ths' ? this.swung(nt.at, step, m) : 0), rand(0.8, 1) * m.bells, rand(-0.6, 0.6), m);
  }

  private padVoice(f: number, t: number, end: number, release: number, swell: number, m: MusicDef, pan: number, layer: 'pad' | 'choir'): GainNode {
    const c = this.c, tone = m.padTone ?? 'warm', lite = this.opts.lite;
    this.room(t, end + release * 0.6, lite ? 2 : 4, true);
    const choir = tone === 'choir-ah' || tone === 'choir-oo';
    const all = PAD_TONES[tone] ?? PAD_TONES.warm, shapes = lite ? all.slice(0, 2) : all;
    const power = (list: typeof all): number => list.reduce((n, [, , lv]) => n + lv * lv, 0);
    const peak = PAD_PEAK * m.pad * (choir ? CHOIR_GAIN : tone === 'strings' ? 1.5 : 1) * Math.sqrt(power(all) / power(shapes));
    const relAt = Math.max(t + swell, end);
    const g = envelope(c);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + swell);
    g.gain.setValueAtTime(peak, relAt);
    g.gain.setTargetAtTime(0, relAt, Math.max(0.05, release / 3));
    const stopAt = relAt + Math.max(0.3, release * 2) + 0.1;
    const lp = slowFilter(c);
    lp.type = 'lowpass';
    lp.Q.value = 0.6;
    const cut = Math.min(choir ? 2600 : tone === 'organ' ? 9000 : 6000, (380 + f * 0.9) * Math.max(0.1, fin(m.brightness, 1)) * (choir ? 2.2 : tone === 'organ' ? 2.5 : tone === 'brass' ? 1.8 : 1));
    lp.frequency.value = cut;
    if (tone === 'brass') {
      lp.Q.value = 1.2;
      lp.frequency.setValueAtTime(Math.max(60, f * 0.8), t);
      lp.frequency.exponentialRampToValueAtTime(cut, t + Math.max(0.08, swell * 0.8));
    }
    const lfo = slowOscillator(c), depth = c.createGain();
    lfo.frequency.value = rand(0.03, 0.09);
    depth.gain.value = cut * (choir || tone === 'organ' || tone === 'brass' ? 0.12 : 0.45);
    lfo.connect(depth).connect(lp.frequency);
    const p = c.createStereoPanner();
    p.pan.value = pan;
    const extra: AudioNode[] = [];
    if (choir) {
      for (const [ff, q, lv] of VOWELS[tone]) {
        const bp = slowFilter(c);
        bp.type = 'bandpass';
        bp.frequency.value = ff * rand(0.97, 1.03);
        bp.Q.value = q;
        const bg = c.createGain();
        bg.gain.value = lv;
        lp.connect(bp).connect(bg).connect(g);
        extra.push(bp, bg);
      }
    } else if (tone === 'strings') {
      const hp = slowFilter(c);
      hp.type = 'highpass';
      hp.frequency.value = 140;
      lp.connect(hp).connect(g);
      extra.push(hp);
    } else lp.connect(g);
    g.connect(p).connect(this.into(layer));
    const oscs: OscillatorNode[] = [lfo];
    const voices: OscillatorNode[] = [];
    const mods: AudioNode[] = [];
    const vib = fin(m.vibrato, 0), wob = fin(m.warble, 0);
    const pitchMods: [number, number][] = [];
    if (vib > 0) pitchMods.push([rand(4.8, 5.8), vib * 22]);
    if (wob > 0) pitchMods.push([rand(0.15, 0.7), wob * 80]);
    const spread = fin(m.detune, 0), glide = fin(m.glide, 0);
    const from = glide > 0 ? 2 ** ((random() < 0.5 ? -1 : 1) * glide * rand(0.6, 1) / 1200) : 1;
    for (const [type, cents, lvl, oct] of shapes) {
      const o = slowOscillator(c);
      o.type = type;
      const fo = f * 2 ** oct;
      if (from !== 1) {
        o.frequency.setValueAtTime(fo * from, t);
        o.frequency.exponentialRampToValueAtTime(fo, t + Math.max(0.1, swell * 0.9));
      } else o.frequency.value = fo;
      o.detune.value = cents + rand(-2, 2) + rand(-spread, spread);
      const og = c.createGain();
      og.gain.value = lvl;
      o.connect(og).connect(lp);
      oscs.push(o);
      voices.push(o);
      extra.push(og);
    }
    for (const [rate, cents] of pitchMods) {
      const l = slowOscillator(c), d = c.createGain();
      l.frequency.value = rate;
      d.gain.value = cents;
      l.connect(d);
      for (const o of voices) d.connect(o.detune);
      oscs.push(l);
      mods.push(d);
    }
    for (const o of oscs) { o.start(t); o.stop(stopAt); }
    oscs[1].onended = () => { for (const n of [lfo, depth, lp, g, p, ...oscs, ...mods, ...extra]) n.disconnect(); };
    return g;
  }

  private bass(f: number, t: number, end: number, release: number, swell: number, level: number): GainNode {
    const c = this.c, peak = BASS_PEAK * level;
    const relAt = Math.max(t + swell * 1.3, end);
    const g = envelope(c);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + swell * 1.3);
    g.gain.setValueAtTime(peak, relAt);
    g.gain.setTargetAtTime(0, relAt, Math.max(0.05, release / 3));
    g.connect(this.into('bass'));
    const stopAt = relAt + Math.max(0.3, release * 2) + 0.1;
    let left = 2;
    for (const [fr, lvl] of [[f, 1], [f * 2, 0.35]]) {
      const o = slowOscillator(c);
      o.frequency.value = fr;
      const og = c.createGain();
      og.gain.value = lvl;
      o.connect(og).connect(g);
      o.start(t);
      o.stop(stopAt);
      o.onended = () => { o.disconnect(); og.disconnect(); if (--left === 0) g.disconnect(); };
    }
    return g;
  }

  private bells(t: number): number {
    const m = this.mood();
    const lo = Math.max(0.2, fin(m.bellGapMin, 3));
    const gap = () => rand(lo, Math.max(lo, fin(m.bellGapMax, lo)));
    const ch = this.sounding(t);
    if (!ch || !(m.bells > 0) || !this.on('bells', t)) return gap();
    if (random() < 0.12) return gap() * 1.5;
    const ph = fin(m.phrases, 0.4);
    const n = random() < ph ? (random() < 0.7 ? 2 : 3) : 1;
    let i = Math.floor(random() * ch.bells.length), at = t;
    const dir = random() < 0.5 ? -1 : 1;
    for (let k = 0; k < n; k++) {
      const note = ch.bells[Math.max(0, Math.min(ch.bells.length - 1, i))];
      const low = random() < 0.15;
      this.bell(midiHz(low ? note - 12 : note), at, rand(0.5, 1) * (low ? 0.8 : 1) * (k ? 0.75 : 1) * m.bells, rand(-0.7, 0.7), m);
      i += dir * (1 + Math.floor(random() * 2));
      at += rand(0.35, 0.8);
    }
    return at - t + gap();
  }

  private bell(f: number, t: number, vel: number, pan: number, m: MusicDef): void {
    const name = m.bellTone ?? 'glass';
    if (!this.room(t, t + 1.5, 2)) return;
    const bus = this.into('bells');
    if (name === 'harp') this.pluck(f, t, BELL_PEAK * vel * 1.6, pan, bus, 99);
    else this.strike(f, t, BELL_PEAK * vel, Math.min(1, vel + 0.3), pan, bus, BELL_TONES[name] ?? BELL_TONES.glass);
    this.played.bells++;
  }

  private strike(f: number, t: number, peak: number, hard: number, pan: number, bus: AudioNode, tone: BellToneSpec, maxDur = 99): void {
    const c = this.c;
    const dur = Math.min(maxDur, rand(...tone.ring));
    const g = envelope(c);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0001, peak), t + tone.attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const p = c.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(bus);
    const car = c.createOscillator();
    car.frequency.value = f;
    const nodes: AudioNode[] = [car, g, p];
    const oscs: OscillatorNode[] = [car];
    if (tone.index > 0) {
      const mod = c.createOscillator();
      mod.frequency.value = f * tone.ratio;
      const idx = envelope(c);
      idx.gain.setValueAtTime(f * tone.index * hard, t);
      idx.gain.exponentialRampToValueAtTime(f * 0.02, t + tone.mellow);
      mod.connect(idx).connect(car.frequency);
      oscs.push(mod);
      nodes.push(mod, idx);
    }
    car.connect(g);
    for (const [ratio, lv, decay] of tone.partials ?? []) {
      if (f * ratio > 16000) continue;
      const o = slowOscillator(c), pg = envelope(c);
      o.frequency.value = f * ratio;
      pg.gain.setValueAtTime(0.0001, t);
      pg.gain.linearRampToValueAtTime(lv * hard, t + 0.001);
      pg.gain.exponentialRampToValueAtTime(0.0001, t + Math.min(dur, decay));
      o.connect(pg).connect(g);
      oscs.push(o);
      nodes.push(o, pg);
    }
    for (const o of oscs) { o.start(t); o.stop(t + dur + 0.05); }
    car.onended = () => { for (const n of nodes) n.disconnect(); };
  }

  private pluck(f: number, t: number, peak: number, pan: number, bus: AudioNode, damp: number): void {
    const c = this.c;
    const midi = Math.round(69 + 12 * Math.log2(f / 440));
    const { buf, rate } = pluckBuffer(c, midi);
    const src = c.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const len = buf.duration / rate;
    const g = c.createGain();
    g.gain.value = peak;
    const end = Math.min(len, damp);
    if (end < len) g.gain.setTargetAtTime(0, t + end, 0.06);
    const p = c.createStereoPanner();
    p.pan.value = pan;
    src.connect(g).connect(p).connect(bus);
    src.start(t);
    src.stop(t + Math.min(len, end + 0.4));
    src.onended = () => { for (const n of [src, g, p]) n.disconnect(); };
  }

  private pulse(t: number): number {
    const m = this.mood(), beat = 60 / Math.max(20, fin(m.pulseRate, 70));
    const ch = this.sounding(t);
    const level = fin(m.overlays?.pulse, m.pulse);
    if (!ch || !(level > 0) || !this.on('pulse', t)) return beat;
    const f = midiHz(ch.bass + 12);
    for (const [dt, v] of [[0, 1], [beat * 0.3, 0.55]]) {
      const at = t + dt, c = this.c;
      const o = slowOscillator(c);
      o.type = 'sawtooth';
      o.frequency.value = f;
      const lp = slowFilter(c);
      lp.type = 'lowpass';
      lp.Q.value = 3;
      lp.frequency.setValueAtTime(f * 6, at);
      lp.frequency.exponentialRampToValueAtTime(f * 1.2, at + 0.25);
      const g = envelope(c);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(PULSE_PEAK * level * v, at + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
      o.connect(lp).connect(g).connect(this.into('pulse'));
      o.start(at);
      o.stop(at + 0.5);
      o.onended = () => { o.disconnect(); lp.disconnect(); g.disconnect(); };
    }
    this.played.pulses++;
    return beat;
  }

  private drumStep(t: number): number {
    const m = this.mood(), dur = 60 / Math.max(20, fin(m.pulseRate, 70)) / 4;
    const n = this.step++;
    this.stepTimes[n % this.stepTimes.length] = t;
    if (this.bars !== null && m.score?.length && !this.drifting) this.scoreStep(t, dur, m);
    if (m.bassline && fin(m.basslineLevel, 0.7) > 0 && this.on('bassline', t)) this.basslineStep(t, n, dur, m);
    const level = fin(m.drums, 0);
    if (!(level > 0) || !m.drumTracks?.length || this.played.chords <= fin(m.drumsIn, 0) || !this.on('drums', t)) return dur;
    const at = t + (n % 2 ? dur * Math.min(0.5, fin(m.swing, 0)) : 0);
    m.drumTracks.forEach((tr, k) => {
      const kit = KIT.has(tr?.sound);
      const hit = DRUM_HITS[tr?.sound as keyof typeof DRUM_HITS];
      const steps = this.parsedSteps(tr?.steps);
      if ((!hit && !kit) || !steps.length) return;
      const v = steps[n % steps.length];
      if (!v) return;
      const peak = DRUM_PEAK * level * fin(tr.level, 0.7) * v * rand(0.88, 1.06);
      let out: AudioNode = this.into('drums');
      if (tr.pan) {
        let p = this.drumPans[k];
        if (!p) {
          p = this.drumPans[k] = this.c.createStereoPanner();
          p.connect(out);
          this.nodes.push(p);
        }
        p.pan.setValueAtTime(clamp(tr.pan, -1, 1), at);
        out = p;
      }
      if (kit) this.hit(kitBuffer(this.c, tr.sound as KitDrum), out, at + rand(0, 0.006), (peak * KIT_PEAK) / DRUM_PEAK);
      else hit(this.c, out, at + rand(0, 0.006), peak, v, dur * clamp(Math.round(fin(m.barSteps, 16)), 4, 32));
      this.played.hits++;
    });
    return dur;
  }

  private parsedSteps(text: string | undefined): number[] {
    const key = text ?? '';
    let steps = this.stepCache.get(key);
    if (!steps) {
      if (this.stepCache.size > 256) this.stepCache.clear();
      steps = parseSteps(key).steps;
      this.stepCache.set(key, steps);
    }
    return steps;
  }

  private basslineStep(t: number, n: number, dur: number, m: MusicDef): void {
    const pat = (m.bassline ?? '').replace(/[\s|]/g, '');
    const ch = this.sounding(t);
    if (!pat || !ch) return;
    const k = pat[n % pat.length];
    const off = k === 'x' || k === 'X' ? 0 : k === 'o' || k === 'O' ? 12 : k === '5' ? 7 : null;
    if (off === null) return;
    let root = ch.bass;
    while (root < 36) root += 12;
    const f = midiHz(root + off), c = this.c;
    const len = dur * 1.7;
    const peak = BASSLINE_PEAK * fin(m.basslineLevel, 0.7) * rand(0.9, 1.05);
    if (m.basslineTone === 'strings') {
      this.bowed(f, t, len, peak * 0.9, rand(-0.15, 0.15), this.into('bassline'), 0.01, 0, 0.8);
      this.bowed(f / 2, t, len, peak * 0.8, 0, this.into('bassline'), 0.014, 0, 0.6);
      return;
    }
    if (m.basslineTone && m.basslineTone !== 'synth') return this.lineNote(root + off, t, len, m);
    const g = envelope(c);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.006);
    g.gain.setTargetAtTime(peak * 0.6, t + 0.02, len * 0.4);
    g.gain.setTargetAtTime(0.0001, t + len, 0.03);
    const lp = slowFilter(c);
    lp.type = 'lowpass';
    lp.Q.value = 4;
    lp.frequency.setValueAtTime(f * 9, t);
    lp.frequency.exponentialRampToValueAtTime(f * 2.2, t + Math.min(0.25, len));
    lp.connect(g).connect(this.into('bassline'));
    const os = [['sawtooth', 1, 0.6], ['square', 0.5, 0.45]].map(([type, mul, lv]) => {
      const o = slowOscillator(c);
      o.type = type as OscillatorType;
      o.frequency.value = f * (mul as number);
      const og = c.createGain();
      og.gain.value = lv as number;
      o.connect(og).connect(lp);
      o.start(t);
      o.stop(t + len + 0.2);
      return [o, og] as const;
    });
    os[0][0].onended = () => { for (const [o, og] of os) { o.disconnect(); og.disconnect(); } lp.disconnect(); g.disconnect(); };
  }

  private arpStep(t: number): number {
    const m = this.mood();
    const dur = 60 / Math.max(20, fin(m.pulseRate, 70)) / STEPS_PER_BEAT[m.arpRate ?? '16ths'];
    const level = fin(m.arp, 0);
    const q = this.at(t), ch = q?.c;
    if (q?.c !== this.arpOn?.c) { this.arpOn = q; this.arpN = 0; }
    if (!(level > 0) || !ch || !this.on('arp', t)) return dur;
    const shift = 12 * fin(m.arpShift, 1), octs = Math.max(1, Math.min(3, fin(m.arpOctaves, 1)));
    const up: number[] = [];
    for (let o = 0; o < octs; o++) for (const n of ch.pad) up.push(n + shift + 12 * o);
    const mode = m.arpMode ?? 'up';
    const i = this.arpN++;
    let notes: number[];
    if (mode === 'chord') notes = ch.pad.map((n) => n + shift);
    else if (mode === 'random') notes = [up[Math.floor(random() * up.length)]];
    else {
      const seq = mode === 'down' ? [...up].reverse() : mode === 'updown' ? [...up, ...up.slice(1, -1).reverse()] : up;
      notes = [seq[i % seq.length]];
    }
    const swing = m.arpRate === '16ths' || !m.arpRate ? this.swung(Math.round((t - (q?.t ?? t)) / dur), dur, m) : 0;
    const gate = dur * Math.max(0.1, Math.min(1, fin(m.arpGate, 0.5)));
    const accent = i % STEPS_PER_BEAT[m.arpRate ?? '16ths'] === 0 ? 1 : 0.75;
    for (const n of notes) this.arpNote(midiHz(n), t + swing, gate, (ARP_PEAK * level * accent) / Math.sqrt(notes.length), m);
    this.played.arps++;
    return dur;
  }

  private arpNote(f: number, t: number, gate: number, peak: number, m: MusicDef, layer: 'arp' | 'ostinato' = 'arp'): void {
    const c = this.c, tone = m.arpTone ?? 'pluck', bright = Math.max(0.2, fin(m.arpBright, 1));
    if (!this.room(t, t + gate + 0.2, tone === 'bowed' ? 3 : 2, layer === 'ostinato')) return;
    const bus = this.into(layer);
    if (tone === 'string') return this.pluck(f, t, peak * 1.8, rand(-0.3, 0.3), bus, gate * 2 + 0.15);
    if (tone === 'marimba') return this.strike(f, t, peak * 1.1, Math.min(1, bright), rand(-0.3, 0.3), bus, BELL_TONES.marimba, Math.max(0.25, gate * 3));
    if (tone === 'piano') return this.strike(f, t, peak * 1.3, Math.min(1, 0.6 * bright), rand(-0.3, 0.3), bus, BELL_TONES.piano, Math.max(1.2, gate * 8));
    if (tone === 'bowed') return this.bowed(f, t, gate, peak * 1.6, rand(-0.35, 0.35), bus, 0.012, 0, bright);
    const g = envelope(c);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.004);
    g.gain.setTargetAtTime(peak * (tone === 'pluck' ? 0.35 : 0.8), t + 0.01, 0.08);
    g.gain.setTargetAtTime(0.0001, t + gate, 0.04);
    const lp = slowFilter(c);
    lp.type = 'lowpass';
    lp.Q.value = tone === 'pluck' ? 9 : tone === 'saw' ? 4 : 1.5;
    const top = Math.min(16000, f * (tone === 'glass' ? 6 : 10) * bright);
    lp.frequency.setValueAtTime(top, t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(80, f * 1.6 * bright), t + (tone === 'pluck' ? 0.12 : 0.3));
    const p = c.createStereoPanner();
    p.pan.value = rand(-0.25, 0.25);
    lp.connect(g).connect(p).connect(bus);
    const shapes: [OscillatorType, number, number][] = tone === 'glass'
      ? [['sine', 0, 1], ['sine', 1200, 0.15]]
      : tone === 'square' ? [['square', 0, 0.5]]
        : tone === 'saw' ? [['sawtooth', -6, 0.45], ['sawtooth', 6, 0.45]]
          : [['sawtooth', 0, 0.6]];
    const os = shapes.map(([type, cents, lv]) => {
      const o = slowOscillator(c);
      o.type = type;
      o.frequency.value = f;
      o.detune.value = cents;
      const og = c.createGain();
      og.gain.value = lv;
      o.connect(og).connect(lp);
      o.start(t);
      o.stop(t + gate + 0.3);
      return [o, og] as const;
    });
    os[0][0].onended = () => { for (const [o, og] of os) { o.disconnect(); og.disconnect(); } lp.disconnect(); g.disconnect(); p.disconnect(); };
  }

  private phrase(text: string | undefined, t: number, m: MusicDef, layer: 'melody' | 'counter' = 'melody'): void {
    const step = 60 / Math.max(20, fin(m.pulseRate, 70)) / STEPS_PER_BEAT[m.leadStep ?? '8ths'];
    const notes = parsePhrase(text);
    let prev: number | null = null, prevEnd = -1;
    for (const nt of notes) {
      const at = t + nt.at * step + (m.leadStep === '16ths' ? this.swung(nt.at, step, m) : 0), len = nt.steps * step;
      const f = midiHz(nt.midi);
      this.leadNote(f, at, len, prev !== null && Math.abs(prevEnd - nt.at) < 0.01 ? prev : null, m, layer);
      prev = f;
      prevEnd = nt.at + nt.steps;
    }
    if (notes.length) this.played.leads++;
  }

  private bowed(f: number, t: number, len: number, peak: number, pan: number, bus: AudioNode, attack: number, vib: number, bright: number): void {
    const c = this.c, end = t + Math.max(attack + 0.02, len), stop = end + 0.25;
    const g = envelope(c);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setTargetAtTime(peak * 0.7, t + attack, 0.09);
    g.gain.setTargetAtTime(0.0001, end, 0.06);
    const lp = slowFilter(c);
    lp.type = 'lowpass';
    lp.Q.value = 0.8;
    const top = Math.min(9000, f * 7 * bright);
    lp.frequency.setValueAtTime(top * 1.5, t);
    lp.frequency.exponentialRampToValueAtTime(top, t + 0.08);
    const body = slowFilter(c);
    body.type = 'peaking';
    body.frequency.value = Math.min(3000, Math.max(250, f * 2.5));
    body.Q.value = 1.1;
    body.gain.value = 5;
    const hp = slowFilter(c);
    hp.type = 'highpass';
    hp.frequency.value = Math.max(30, f * 0.6);
    const p = c.createStereoPanner();
    p.pan.value = pan;
    lp.connect(body).connect(hp).connect(g).connect(p).connect(bus);
    const nodes: AudioNode[] = [g, lp, body, hp, p];
    const lfo = slowOscillator(c), vd = envelope(c);
    lfo.frequency.value = rand(5, 6);
    vd.gain.setValueAtTime(0, t);
    vd.gain.linearRampToValueAtTime(vib * 18, t + Math.min(len, 0.3) + 0.2);
    lfo.connect(vd);
    lfo.start(t);
    lfo.stop(stop);
    nodes.push(lfo, vd);
    const oscs = [-9, -3, 4, 10].map((cents) => {
      const o = slowOscillator(c);
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = cents + rand(-2, 2);
      vd.connect(o.detune);
      const og = c.createGain();
      og.gain.value = 0.28;
      o.connect(og).connect(lp);
      o.start(t + rand(0, 0.008));
      o.stop(stop);
      nodes.push(o, og);
      return o;
    });
    const n = c.createBufferSource();
    n.buffer = getNoiseBuffer(c);
    const nb = slowFilter(c);
    nb.type = 'bandpass';
    nb.frequency.value = Math.min(6000, f * 6);
    nb.Q.value = 1.5;
    const ng = envelope(c);
    ng.gain.setValueAtTime(peak * 0.25, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    n.connect(nb).connect(ng).connect(g);
    n.start(t, random() * 0.5);
    n.stop(t + 0.06);
    nodes.push(n, nb, ng);
    oscs[0].onended = () => { for (const x of nodes) x.disconnect(); };
  }

  private leadNote(f: number, t: number, len: number, from: number | null, m: MusicDef, layer: 'melody' | 'counter'): void {
    const c = this.c, tone = m.leadTone ?? 'flute';
    const peak = LEAD_PEAK * fin(m.lead, 0) * rand(0.92, 1.03);
    if (!this.room(t, t + len + 0.2, tone === 'violin' ? 6 : 3, layer === 'melody')) return;
    const bus = this.into(layer);
    if (tone === 'piano') return this.strike(f, t, peak, 0.6, rand(-0.12, 0.12), bus, BELL_TONES.piano, Math.max(1.5, len + 1.5));
    if (tone === 'violin') return this.bowed(f, t, len, peak * 1.2, rand(-0.15, 0.15), bus, 0.07, fin(m.leadVibrato, 0.3), 1.3);
    if (tone in BELL_TONES || tone === 'bell') return this.strike(f, t, peak * 1.1, 0.7, rand(-0.12, 0.12), bus, BELL_TONES[tone === 'bell' ? 'glass' : (tone as 'marimba' | 'kalimba' | 'keys')], Math.max(0.6, len + 0.8));
    if (PICKED.has(tone)) {
      const midi = Math.round(69 + 12 * Math.log2(f / 440));
      return this.hit(this.pickSample(tone as CompTone, midi), bus, t, peak * 2.3, Math.max(0.12, len), 1, 0.12);
    }
    const reed = REEDS[tone as keyof typeof REEDS];
    if (reed) return this.reed(f, t, len, from, peak, reed, m, bus);
    const attack = tone === 'flute' ? 0.07 : tone === 'glass' ? 0.005 : 0.035;
    const end = t + len, ring = tone === 'glass' ? Math.max(len, 0.6) + 0.8 : len + 0.18;
    const g = envelope(c);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    if (tone === 'glass') g.gain.exponentialRampToValueAtTime(0.0001, t + ring);
    else {
      g.gain.setTargetAtTime(peak * 0.82, t + attack, 0.15);
      g.gain.setTargetAtTime(0.0001, end, 0.06);
    }
    const lp = slowFilter(c);
    lp.type = 'lowpass';
    lp.frequency.value = Math.min(12000, f * (tone === 'saw' ? 5 : tone === 'soft' ? 3 : 8));
    lp.Q.value = tone === 'saw' ? 1.5 : 0.7;
    const p = c.createStereoPanner();
    p.pan.value = rand(-0.12, 0.12);
    lp.connect(g).connect(p).connect(bus);
    const shapes: [OscillatorType, number, number][] = tone === 'flute' ? [['sine', 1, 1], ['triangle', 2, 0.12]]
      : tone === 'soft' ? [['triangle', 1, 0.9], ['sine', 0.5, 0.3]]
        : tone === 'glass' ? [['sine', 1, 1], ['sine', 3, 0.08], ['sine', 4.01, 0.05]]
          : [['sawtooth', 1, 0.45], ['sawtooth', 1, 0.45]];
    const vib = fin(m.leadVibrato, 0.3), glide = fin(m.leadGlide, 0);
    const lfo = slowOscillator(c), vd = envelope(c);
    lfo.frequency.value = rand(4.8, 5.6);
    vd.gain.setValueAtTime(0, t);
    vd.gain.linearRampToValueAtTime(vib * 30, t + Math.min(len, 0.25) + 0.15);
    lfo.connect(vd);
    const os = shapes.map(([type, mul, lv], k) => {
      const o = slowOscillator(c);
      o.type = type;
      if (from && glide > 0) {
        o.frequency.setValueAtTime(from * mul, t);
        o.frequency.exponentialRampToValueAtTime(f * mul, t + Math.min(glide, len * 0.8));
      } else o.frequency.value = f * mul;
      if (tone === 'saw') o.detune.value = k ? 6 : -6;
      vd.connect(o.detune);
      const og = c.createGain();
      og.gain.value = lv;
      o.connect(og).connect(lp);
      return [o, og] as const;
    });
    const nodes: AudioNode[] = [];
    if (tone === 'flute') {
      const nz = c.createBufferSource();
      nz.buffer = getNoiseBuffer(c);
      nz.loop = true;
      const bp = slowFilter(c);
      bp.type = 'bandpass';
      bp.frequency.value = f * 2;
      bp.Q.value = 2;
      const ng = c.createGain();
      ng.gain.value = 0.12;
      nz.connect(bp).connect(ng).connect(lp);
      nz.start(t, random() * 0.5);
      nz.stop(t + ring);
      nodes.push(nz, bp, ng);
    }
    for (const [o] of os) { o.start(t); o.stop(t + ring); }
    lfo.start(t);
    lfo.stop(t + ring);
    os[0][0].onended = () => { for (const n of [...os.flat(), lfo, vd, lp, g, p, ...nodes]) n.disconnect(); };
  }

  /** A held voice on one line: horns, reeds, organs, game-console squares (`REEDS`). */
  private reed(f: number, t: number, len: number, from: number | null, peak: number, r: ReedSpec, m: MusicDef, bus: AudioNode): void {
    const c = this.c, end = t + Math.max(0.05, len * 0.96), stop = end + r.release * 4;
    const g = envelope(c);
    const level = peak * r.gain;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(level, t + r.attack);
    g.gain.setTargetAtTime(level * r.hold, t + r.attack, 0.12);
    g.gain.setTargetAtTime(0.0001, end, r.release);
    const lp = slowFilter(c);
    lp.type = 'lowpass';
    lp.Q.value = r.q;
    const top = Math.min(11000, f * r.open[1] + r.open[2]);
    lp.frequency.setValueAtTime(Math.min(top, f * r.open[0] + r.open[2]), t);
    lp.frequency.setTargetAtTime(top, t, r.attack * 1.2 + 0.008);
    lp.connect(g).connect(bus);
    const vib = fin(m.leadVibrato, 0.3) * r.vibrato, glide = fin(m.leadGlide, 0);
    const nodes: AudioNode[] = [g, lp];
    const os: OscillatorNode[] = [];
    let vd: GainNode | null = null;
    // Short notes are over before a player would lean on them.
    if (vib > 0 && len > 0.28) {
      const lfo = slowOscillator(c);
      vd = envelope(c);
      lfo.frequency.value = r.rate * rand(0.95, 1.05);
      vd.gain.setValueAtTime(0, t + 0.12);
      vd.gain.linearRampToValueAtTime(vib * 34, t + 0.4);
      lfo.connect(vd);
      os.push(lfo);
      nodes.push(vd);
    }
    for (const [type, mul, cents, lv] of r.shapes) {
      const o = slowOscillator(c), og = c.createGain();
      if (type === 'pulse') o.setPeriodicWave(pulseWave(c));
      else o.type = type;
      if (from && glide > 0) {
        o.frequency.setValueAtTime(from * mul, t);
        o.frequency.exponentialRampToValueAtTime(f * mul, t + Math.min(glide, len * 0.6));
      } else if (r.scoop) {
        o.frequency.setValueAtTime(f * mul * 2 ** (-r.scoop / 12), t);
        o.frequency.exponentialRampToValueAtTime(f * mul, t + 0.05);
      } else o.frequency.value = f * mul;
      o.detune.value = cents;
      vd?.connect(o.detune);
      og.gain.value = lv;
      o.connect(og).connect(lp);
      os.push(o);
      nodes.push(og);
    }
    for (const o of os) { o.start(t); o.stop(stop); }
    os[os.length - 1].onended = () => { for (const n of [...os, ...nodes]) n.disconnect(); };
  }

  private call(t: number): number {
    const m = this.mood(), level = fin(m.calls, 0);
    const lo = Math.max(0.5, fin(m.callGapMin, 4)), gap = rand(lo, Math.max(lo, fin(m.callGapMax, 12)));
    const ch = this.sounding(t);
    if (!(level > 0) || !ch || !this.on('calls', t)) return gap;
    const c = this.c;
    const base = ch.bells[Math.floor(random() * ch.bells.length)] - 12 * Math.floor(rand(0, 2));
    const f = midiHz(base), bend = rand(2, 9) * (random() < 0.5 ? -1 : 1);
    const shape = Math.floor(random() * 3);
    const n = random() < 0.4 ? Math.floor(rand(2, 4)) : 1;
    const pan = rand(-0.85, 0.85);
    let at = t;
    for (let k = 0; k < n; k++) {
      const dur = rand(0.5, 1.6) * (k ? 0.7 : 1);
      const g = envelope(c);
      const peak = CALL_PEAK * level * (k ? 0.7 : 1);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(peak, at + 0.08);
      g.gain.setTargetAtTime(peak * 0.6, at + 0.1, dur * 0.3);
      g.gain.setTargetAtTime(0.0001, at + dur * 0.8, 0.08);
      const p = c.createStereoPanner();
      p.pan.value = pan;
      const lp = slowFilter(c);
      lp.type = 'lowpass';
      lp.frequency.value = f * 4;
      lp.connect(g).connect(p).connect(this.into('calls'));
      const trill = slowOscillator(c), td = c.createGain();
      trill.frequency.value = shape === 2 ? rand(9, 16) : rand(5, 8);
      td.gain.value = shape === 2 ? rand(80, 200) : rand(15, 45);
      trill.connect(td);
      const os = [[1, 1], [1.5, 0.25], [2.01, 0.15]].map(([mul, lv]) => {
        const o = slowOscillator(c);
        o.type = 'sine';
        const f1 = f * mul, f0 = f1 * 2 ** (bend / 12);
        if (shape === 0) { o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + dur * 0.5); }
        else if (shape === 1) { o.frequency.setValueAtTime(f1, at); o.frequency.exponentialRampToValueAtTime(f0, at + dur); }
        else o.frequency.value = f1;
        td.connect(o.detune);
        const og = c.createGain();
        og.gain.value = lv;
        o.connect(og).connect(lp);
        o.start(at);
        o.stop(at + dur + 0.3);
        return [o, og] as const;
      });
      trill.start(at);
      trill.stop(at + dur + 0.3);
      os[0][0].onended = () => { for (const nd of [...os.flat(), trill, td, lp, g, p]) nd.disconnect(); };
      at += dur * rand(0.6, 1.1);
    }
    this.played.calls++;
    return at - t + gap;
  }

  private air(): void {
    const c = this.c;
    const attach = (b: AudioBuffer): void => {
      if (this.stopped) return;
      const src = c.createBufferSource();
      src.buffer = b;
      src.loop = true;
      const drift = slowOscillator(c), dd = c.createGain();
      drift.frequency.value = 0.013;
      dd.gain.value = 0.06;
      drift.connect(dd).connect(src.playbackRate);
      const bp = slowFilter(c);
      bp.type = 'bandpass';
      bp.frequency.value = 3800;
      bp.Q.value = 0.7;
      const lfo = slowOscillator(c), depth = c.createGain();
      lfo.frequency.value = 0.021;
      depth.gain.value = 1200;
      lfo.connect(depth).connect(bp.frequency);
      const g = c.createGain();
      g.gain.value = 0.5;
      const swell = slowOscillator(c), sd = c.createGain();
      swell.frequency.value = 0.033;
      sd.gain.value = 0.33;
      swell.connect(sd).connect(g.gain);
      src.connect(bp).connect(g).connect(this.airGain);
      for (const s of [src, lfo, swell, drift]) s.start();
      this.nodes.push(src, bp, lfo, depth, g, swell, sd, drift, dd);
    };
    const airSeed = this.rngs ? (((Math.round(fin(this.mood().seed, 1)) * 7919) + 131071) >>> 0) || 2 : 0;
    const have = airBuffer(c, attach, airSeed);
    if (have) attach(have);
  }
}
