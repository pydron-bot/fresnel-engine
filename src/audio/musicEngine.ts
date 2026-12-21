/**
 * Procedural Ambient, Cinematic & Electronic Music Engine (`ProceduralMusicEngine`),
 * ported cleanly from Exo Genesis into Fresnel Engine:
 *  - 100% live Web Audio synthesis (ZERO audio files): 9 pad/formant-choir tones, bass drone & sequenced
 *    bassline (synth & bowed strings), 9 bell/mallet/piano + Karplus-Strong harp tones, 5-mode arpeggiator,
 *    legato melodic phrases, 15 procedural percussion synths, alien calls, stereo chorus, ping-pong echo,
 *    synthetic hall reverb (WeakMap-cached), waveshaper grit & lo-fi wear, and sweeping air bed.
 *  - Lookahead audio-clock scheduler (1.2 s) supporting BOTH generative ambient drift and deterministic
 *    seeded written scores (`score` + `form`), plus live per-layer mute controls!
 */
import { DRUM_HITS, parseSteps } from './drums';
import type { MusicChord, MusicDef } from './musicTypes';
import { holdParamAt } from './lifecycle';
import { getNoiseBuffer } from './noise';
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
interface Queued { t: number; c: Chord | null; i: number; on: Set<string> | null; section: number; gains: GainNode[] }
export interface ScoreBar { chord: Chord | null; bells?: string; melody?: string; section: number; on: Set<string> | null }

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
    for (const b of sec?.bars ?? []) {
      const chord = b?.chord?.trim() ? chordOf({ notes: b.chord, bass: b.bass ?? '', bells: '' }) : null;
      out.push({ chord: chord && chord.pad.length ? chord : null, bells: b?.bells, melody: b?.melody, section: i, on });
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

function hall(c: BaseAudioContext, secs: number): AudioBuffer {
  secs = Math.round(secs * 10) / 10;
  let cache = HALLS.get(c);
  if (!cache) HALLS.set(c, (cache = new Map()));
  const have = cache.get(secs);
  if (have) return have;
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
  cache.set(secs, b);
  return b;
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
  readonly played = { chords: 0, bells: 0, pulses: 0, hits: 0, arps: 0, leads: 0, calls: 0, chord: -1, section: -1, drift: false, at: 0 };

  constructor(
    private readonly c: BaseAudioContext,
    dest: AudioNode,
    private readonly mood: () => MusicDef,
    volume = 1,
    fadeIn = 4,
    autoTick = true,
  ) {
    if (scoreBars(mood())) {
      const seed = Math.round(fin(mood().seed, 1));
      this.rngs = Object.fromEntries(
        ['setup', 'chord', 'bell', 'pulse', 'drum', 'arp', 'call'].map((k, i) => [k, seeded(seed * 7919 + i * 104729)]),
      );
    }
    const prev = random;
    if (this.rngs) random = this.rngs.setup;

    const out = (this.out = c.createGain());
    out.gain.setValueAtTime(0, c.currentTime);
    out.gain.linearRampToValueAtTime(volume, c.currentTime + Math.max(0.05, fadeIn));
    out.connect(dest);

    const lvl = (this.lvl = c.createGain());
    this.shaper = c.createWaveShaper();
    this.shaper.oversample = '2x';
    this.wearLo = c.createBiquadFilter();
    this.wearLo.type = 'highpass';
    this.wearLo.frequency.value = 20;
    this.wearHi = c.createBiquadFilter();
    this.wearHi.type = 'lowpass';
    this.wearHi.frequency.value = 20000;
    this.wearHi.Q.value = 0.9;
    lvl.connect(this.shaper).connect(this.wearLo).connect(this.wearHi).connect(out);

    const verb = c.createBiquadFilter();
    verb.type = 'highpass';
    verb.frequency.value = 220;
    verb.Q.value = 0.7;
    const hallNode = c.createConvolver();
    hallNode.buffer = hall(c, clamp(fin(mood().room, 6.5), 0.4, 12));
    this.wet = c.createGain();
    verb.connect(hallNode).connect(this.wet).connect(lvl);

    this.pads = c.createGain();
    const padDry = c.createGain();
    padDry.gain.value = 0.95;
    this.pads.connect(padDry).connect(lvl);
    padDry.connect(verb);
    const cL = c.createDelay(0.1), cR = c.createDelay(0.1);
    cL.delayTime.value = 0.018;
    cR.delayTime.value = 0.024;
    const cLfoL = c.createOscillator(), cLfoR = c.createOscillator();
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
    cMerge.connect(cWet).connect(lvl);
    cWet.connect(verb);
    cLfoL.start();
    cLfoR.start();
    this.nodes.push(hallNode, padDry, cL, cR, cLfoL, cLfoR, cDepthL, cDepthR, cMerge, cWet);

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
    fb.gain.value = 0.42;
    const tone = c.createBiquadFilter();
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
      bus.connect(lvl);
      const r = c.createGain(), e = c.createGain();
      r.gain.value = rv;
      e.gain.value = ec;
      bus.connect(r).connect(verb);
      bus.connect(e).connect(dl);
      this.nodes.push(bus, r, e);
    }

    this.airGain = c.createGain();
    this.airGain.connect(lvl);
    this.nodes.push(
      this.shaper, this.wearLo, this.wearHi, out, lvl, verb, this.wet,
      this.pads, this.bellBus, dry, send, dl, dr, fb, tone, merge, this.echoSend, this.airGain,
    );
    this.air();
    this.levels(true);

    const t = c.currentTime + 0.1;
    this.nextChord = t;
    this.nextBell = t + rand(3, 5);
    this.nextPulse = t;
    this.nextStep = t;
    this.nextArp = t;
    this.nextCall = t + rand(4, 8);
    random = prev;

    this.tick();
    if (autoTick && typeof setInterval !== 'undefined') {
      this.timer = setInterval(() => this.tick(), 200);
    }
  }

  setVolume(volume: number, fadeSec = 0.4): void {
    const t = this.c.currentTime;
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
  }

  /** Manually advance lookahead scheduler (used by OfflineAudioContext & tests). */
  tick(): void {
    if (this.stopped) return;
    const now = this.c.currentTime, ahead = now + LOOKAHEAD;
    this.resync(now);
    this.levels();
    const m = this.mood(), bars = scoreBars(m);
    while (this.nextChord < ahead) {
      if (bars && !this.drifting && m.scoreThen === 'drift' && this.played.chords >= bars.length) {
        this.drifting = true;
        this.nextBell = this.nextChord + rand(2, 4);
      }
      this.nextChord += this.run('chord', () => (bars && !this.drifting ? this.playBar(this.nextChord, bars) : this.playChord(this.nextChord)));
    }
    this.played.drift = this.drifting;
    while (this.nextBell < ahead) this.nextBell += bars && !this.drifting ? 60 : this.run('bell', () => this.bells(this.nextBell));
    while (this.nextPulse < ahead) this.nextPulse += this.run('pulse', () => this.pulse(this.nextPulse));
    while (this.nextStep < ahead) this.nextStep += this.run('drum', () => this.drumStep(this.nextStep));
    while (this.nextArp < ahead) this.nextArp += this.run('arp', () => this.arpStep(this.nextArp));
    while (this.nextCall < ahead) this.nextCall += this.run('call', () => this.call(this.nextCall));
    while (this.queue.length > 2 && this.queue[1].t < now) this.queue.shift();
    const q = [...this.queue].reverse().find((x) => x.t <= now);
    if (q) { this.played.chord = q.i; this.played.section = q.section; this.played.at = q.t; }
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
    const m = this.mood(), t = this.c.currentTime, k = now ? 0.001 : 0.3;
    this.lvl.gain.setTargetAtTime(fin(m.level, 1), t, k);
    this.wet.gain.setTargetAtTime(1.2 * fin(m.space, 0.6), t, k);
    this.echoSend.gain.setTargetAtTime(fin(m.echo, 0.35), t, k);
    this.airGain.gain.setTargetAtTime(this.mutedLayers.has('air') ? 0 : AIR_PEAK * fin(m.air, 0), t, k);
    const beat = 60 / Math.max(20, fin(m.pulseRate, 70));
    const [l, r] = m.echoSync ? [Math.min(1.9, beat * 0.75), Math.min(1.9, beat * 0.75)] : [0.63, 0.95];
    this.dl.delayTime.setTargetAtTime(l, t, now ? 0.001 : 0.5);
    this.dr.delayTime.setTargetAtTime(r, t, now ? 0.001 : 0.5);
    const wear = clamp(fin(m.lofi, 0), 0, 1);
    this.wearHi.frequency.setTargetAtTime(20000 * (1700 / 20000) ** wear, t, k);
    this.wearLo.frequency.setTargetAtTime(20 * (380 / 20) ** wear, t, k);
    const grit = clamp(fin(m.grit, 0), 0, 1);
    if (grit !== this.gritNow) {
      this.gritNow = grit;
      this.shaper.curve = grit > 0 ? saturation(1 + grit * 9) : null;
    }
  }

  private at(t: number): Queued | null {
    return [...this.queue].reverse().find((q) => q.t <= t) ?? this.queue[0] ?? null;
  }

  private sounding(t: number): Chord | null {
    return this.at(t)?.c ?? null;
  }

  private on(layer: string, t: number): boolean {
    if (this.mutedLayers.has(layer)) return false;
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
      ch.pad.forEach((n, k) => gains.push(this.padVoice(midiHz(n), t + k * rand(0.2, 1) * stagger, end, release, swell, m, ch.pad.length > 1 ? (k / (ch.pad.length - 1)) * 1.2 - 0.6 : 0)));
    }
    if (fin(m.choir, 0) > 0 && on('choir')) {
      const top = ch.pad.slice(-3);
      const sing: MusicDef = { ...m, padTone: m.choirVowel === 'oo' ? 'choir-oo' : 'choir-ah', pad: m.choir!, vibrato: Math.max(0.3, fin(m.vibrato, 0)), glide: 0 };
      top.forEach((n, k) => gains.push(this.padVoice(midiHz(n), t + 0.3 + k * rand(0.2, 0.8) * stagger, end, release, swell * 1.2, sing, top.length > 1 ? (k / (top.length - 1)) * 0.9 - 0.45 : 0)));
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
    const ch = b.chord ?? this.held?.c ?? null;
    const on = (layer: string) => !this.mutedLayers.has(layer) && (!b.on || b.on.has(layer));
    const gains: GainNode[] = fresh ? [] : this.held!.gains;
    if (ch && fresh) {
      let n = 1;
      while (n < bars.length && !bars[(k + n) % bars.length].chord && !starts((k + n) % bars.length)) n++;
      const len = n * bar, end = t + len;
      const swell = Math.max(0.02, Math.min(fin(m.swell, 4), len)), release = Math.max(0.05, fin(m.release, 6));
      const stagger = Math.min(0.9, swell / 4);
      if (m.pad > 0 && on('pad')) ch.pad.forEach((nt, j) => gains.push(this.padVoice(midiHz(nt), t + j * rand(0.2, 1) * stagger, end, release, swell, m, ch.pad.length > 1 ? (j / (ch.pad.length - 1)) * 1.2 - 0.6 : 0)));
      if (fin(m.choir, 0) > 0 && on('choir')) {
        const top = ch.pad.slice(-3);
        const sing: MusicDef = { ...m, padTone: m.choirVowel === 'oo' ? 'choir-oo' : 'choir-ah', pad: m.choir!, vibrato: Math.max(0.3, fin(m.vibrato, 0)), glide: 0 };
        top.forEach((nt, j) => gains.push(this.padVoice(midiHz(nt), t + 0.3 + j * rand(0.2, 0.8) * stagger, end, release, swell * 1.2, sing, top.length > 1 ? (j / (top.length - 1)) * 0.9 - 0.45 : 0)));
      }
      if (m.bass > 0 && on('bass')) gains.push(this.bass(midiHz(ch.bass), t, end, release, swell, m.bass));
      this.held = { c: ch, gains };
    }
    this.queue.push({ t, c: ch, i: k, on: b.on, section: b.section, gains });
    this.played.chords++;
    if (b.bells && m.bells > 0 && on('bells')) this.scoreBells(b.bells, t, m);
    if (b.melody && fin(m.lead, 0) > 0 && on('melody')) this.phrase(b.melody, t + 0.02, m);
    const nx = bars[(k + 1) % bars.length];
    if (starts((k + 1) % bars.length) && nx.on?.has('crash') && fin(m.crash, 0) > 0 && !this.mutedLayers.has('drums')) {
      const v = DRUM_PEAK * fin(m.crash, 0);
      DRUM_HITS.swell(this.c, this.drumBus, t, v, 1, bar);
      DRUM_HITS.crash(this.c, this.drumBus, t + bar, v);
      this.played.hits += 2;
    }
    return bar;
  }

  private scoreBells(text: string, t: number, m: MusicDef): void {
    const step = 60 / Math.max(20, fin(m.pulseRate, 70)) / STEPS_PER_BEAT[m.bellStep ?? '8ths'];
    for (const nt of parsePhrase(text)) this.bell(midiHz(nt.midi), t + nt.at * step, rand(0.8, 1) * m.bells, rand(-0.6, 0.6), m);
  }

  private padVoice(f: number, t: number, end: number, release: number, swell: number, m: MusicDef, pan: number): GainNode {
    const c = this.c, tone = m.padTone ?? 'warm';
    const choir = tone === 'choir-ah' || tone === 'choir-oo';
    const peak = PAD_PEAK * m.pad * (choir ? CHOIR_GAIN : tone === 'strings' ? 1.5 : 1);
    const relAt = Math.max(t + swell, end);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + swell);
    g.gain.setValueAtTime(peak, relAt);
    g.gain.setTargetAtTime(0, relAt, Math.max(0.05, release / 3));
    const stopAt = relAt + Math.max(0.3, release * 2) + 0.1;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.6;
    const cut = Math.min(choir ? 2600 : tone === 'organ' ? 9000 : 6000, (380 + f * 0.9) * Math.max(0.1, fin(m.brightness, 1)) * (choir ? 2.2 : tone === 'organ' ? 2.5 : tone === 'brass' ? 1.8 : 1));
    lp.frequency.value = cut;
    if (tone === 'brass') {
      lp.Q.value = 1.2;
      lp.frequency.setValueAtTime(Math.max(60, f * 0.8), t);
      lp.frequency.exponentialRampToValueAtTime(cut, t + Math.max(0.08, swell * 0.8));
    }
    const lfo = c.createOscillator(), depth = c.createGain();
    lfo.frequency.value = rand(0.03, 0.09);
    depth.gain.value = cut * (choir || tone === 'organ' || tone === 'brass' ? 0.12 : 0.45);
    lfo.connect(depth).connect(lp.frequency);
    const p = c.createStereoPanner();
    p.pan.value = pan;
    const extra: AudioNode[] = [];
    if (choir) {
      for (const [ff, q, lv] of VOWELS[tone]) {
        const bp = c.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = ff * rand(0.97, 1.03);
        bp.Q.value = q;
        const bg = c.createGain();
        bg.gain.value = lv;
        lp.connect(bp).connect(bg).connect(g);
        extra.push(bp, bg);
      }
    } else if (tone === 'strings') {
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 140;
      lp.connect(hp).connect(g);
      extra.push(hp);
    } else lp.connect(g);
    g.connect(p).connect(this.pads);
    const oscs: OscillatorNode[] = [lfo];
    const voices: OscillatorNode[] = [];
    const mods: AudioNode[] = [];
    const vib = fin(m.vibrato, 0), wob = fin(m.warble, 0);
    const pitchMods: [number, number][] = [];
    if (vib > 0) pitchMods.push([rand(4.8, 5.8), vib * 22]);
    if (wob > 0) pitchMods.push([rand(0.15, 0.7), wob * 80]);
    const spread = fin(m.detune, 0), glide = fin(m.glide, 0);
    const from = glide > 0 ? 2 ** ((random() < 0.5 ? -1 : 1) * glide * rand(0.6, 1) / 1200) : 1;
    for (const [type, cents, lvl, oct] of PAD_TONES[tone] ?? PAD_TONES.warm) {
      const o = c.createOscillator();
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
      const l = c.createOscillator(), d = c.createGain();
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
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + swell * 1.3);
    g.gain.setValueAtTime(peak, relAt);
    g.gain.setTargetAtTime(0, relAt, Math.max(0.05, release / 3));
    g.connect(this.lvl);
    const stopAt = relAt + Math.max(0.3, release * 2) + 0.1;
    let left = 2;
    for (const [fr, lvl] of [[f, 1], [f * 2, 0.35]]) {
      const o = c.createOscillator();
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
    if (name === 'harp') this.pluck(f, t, BELL_PEAK * vel * 1.6, pan, this.bellBus, 99);
    else this.strike(f, t, BELL_PEAK * vel, Math.min(1, vel + 0.3), pan, this.bellBus, BELL_TONES[name] ?? BELL_TONES.glass);
    this.played.bells++;
  }

  private strike(f: number, t: number, peak: number, hard: number, pan: number, bus: AudioNode, tone: BellToneSpec, maxDur = 99): void {
    const c = this.c;
    const dur = Math.min(maxDur, rand(...tone.ring));
    const g = c.createGain();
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
      const idx = c.createGain();
      idx.gain.setValueAtTime(f * tone.index * hard, t);
      idx.gain.exponentialRampToValueAtTime(f * 0.02, t + tone.mellow);
      mod.connect(idx).connect(car.frequency);
      oscs.push(mod);
      nodes.push(mod, idx);
    }
    car.connect(g);
    for (const [ratio, lv, decay] of tone.partials ?? []) {
      if (f * ratio > 16000) continue;
      const o = c.createOscillator(), pg = c.createGain();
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
    if (!ch || !(m.pulse > 0) || !this.on('pulse', t)) return beat;
    const f = midiHz(ch.bass + 12);
    for (const [dt, v] of [[0, 1], [beat * 0.3, 0.55]]) {
      const at = t + dt, c = this.c;
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 3;
      lp.frequency.setValueAtTime(f * 6, at);
      lp.frequency.exponentialRampToValueAtTime(f * 1.2, at + 0.25);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(PULSE_PEAK * m.pulse * v, at + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
      o.connect(lp).connect(g).connect(this.pads);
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
    if (m.bassline && fin(m.basslineLevel, 0.7) > 0 && this.on('bassline', t)) this.basslineStep(t, n, dur, m);
    const level = fin(m.drums, 0);
    if (!(level > 0) || !m.drumTracks?.length || this.played.chords <= fin(m.drumsIn, 0) || !this.on('drums', t)) return dur;
    const at = t + (n % 2 ? dur * Math.min(0.5, fin(m.swing, 0)) : 0);
    m.drumTracks.forEach((tr, k) => {
      const hit = DRUM_HITS[tr?.sound];
      const steps = this.parsedSteps(tr?.steps);
      if (!hit || !steps.length) return;
      const v = steps[n % steps.length];
      if (!v) return;
      const peak = DRUM_PEAK * level * fin(tr.level, 0.7) * v * rand(0.88, 1.06);
      let out: AudioNode = this.drumBus;
      if (tr.pan) {
        let p = this.drumPans[k];
        if (!p) {
          p = this.drumPans[k] = this.c.createStereoPanner();
          p.connect(this.drumBus);
          this.nodes.push(p);
        }
        p.pan.setValueAtTime(clamp(tr.pan, -1, 1), at);
        out = p;
      }
      hit(this.c, out, at + rand(0, 0.006), peak, v, dur * clamp(Math.round(fin(m.barSteps, 16)), 4, 32));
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
      this.bowed(f, t, len, peak * 0.9, rand(-0.15, 0.15), this.drumBus, 0.01, 0, 0.8);
      this.bowed(f / 2, t, len, peak * 0.8, 0, this.drumBus, 0.014, 0, 0.6);
      return;
    }
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.006);
    g.gain.setTargetAtTime(peak * 0.6, t + 0.02, len * 0.4);
    g.gain.setTargetAtTime(0.0001, t + len, 0.03);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 4;
    lp.frequency.setValueAtTime(f * 9, t);
    lp.frequency.exponentialRampToValueAtTime(f * 2.2, t + Math.min(0.25, len));
    lp.connect(g).connect(this.drumBus);
    const os = [['sawtooth', 1, 0.6], ['square', 0.5, 0.45]].map(([type, mul, lv]) => {
      const o = c.createOscillator();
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
    const gate = dur * Math.max(0.1, Math.min(1, fin(m.arpGate, 0.5)));
    const accent = i % STEPS_PER_BEAT[m.arpRate ?? '16ths'] === 0 ? 1 : 0.75;
    for (const n of notes) this.arpNote(midiHz(n), t, gate, (ARP_PEAK * level * accent) / Math.sqrt(notes.length), m);
    this.played.arps++;
    return dur;
  }

  private arpNote(f: number, t: number, gate: number, peak: number, m: MusicDef): void {
    const c = this.c, tone = m.arpTone ?? 'pluck', bright = Math.max(0.2, fin(m.arpBright, 1));
    if (tone === 'string') return this.pluck(f, t, peak * 1.8, rand(-0.3, 0.3), this.arpBus, gate * 2 + 0.15);
    if (tone === 'marimba') return this.strike(f, t, peak * 1.1, Math.min(1, bright), rand(-0.3, 0.3), this.arpBus, BELL_TONES.marimba, Math.max(0.25, gate * 3));
    if (tone === 'piano') return this.strike(f, t, peak * 1.3, Math.min(1, 0.6 * bright), rand(-0.3, 0.3), this.arpBus, BELL_TONES.piano, Math.max(1.2, gate * 8));
    if (tone === 'bowed') return this.bowed(f, t, gate, peak * 1.6, rand(-0.35, 0.35), this.arpBus, 0.012, 0, bright);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.004);
    g.gain.setTargetAtTime(peak * (tone === 'pluck' ? 0.35 : 0.8), t + 0.01, 0.08);
    g.gain.setTargetAtTime(0.0001, t + gate, 0.04);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = tone === 'pluck' ? 9 : tone === 'saw' ? 4 : 1.5;
    const top = Math.min(16000, f * (tone === 'glass' ? 6 : 10) * bright);
    lp.frequency.setValueAtTime(top, t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(80, f * 1.6 * bright), t + (tone === 'pluck' ? 0.12 : 0.3));
    const p = c.createStereoPanner();
    p.pan.value = rand(-0.25, 0.25);
    lp.connect(g).connect(p).connect(this.arpBus);
    const shapes: [OscillatorType, number, number][] = tone === 'glass'
      ? [['sine', 0, 1], ['sine', 1200, 0.15]]
      : tone === 'square' ? [['square', 0, 0.5]]
        : tone === 'saw' ? [['sawtooth', -6, 0.45], ['sawtooth', 6, 0.45]]
          : [['sawtooth', 0, 0.6]];
    const os = shapes.map(([type, cents, lv]) => {
      const o = c.createOscillator();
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

  private phrase(text: string | undefined, t: number, m: MusicDef): void {
    const step = 60 / Math.max(20, fin(m.pulseRate, 70)) / STEPS_PER_BEAT[m.leadStep ?? '8ths'];
    const notes = parsePhrase(text);
    let prev: number | null = null, prevEnd = -1;
    for (const nt of notes) {
      const at = t + nt.at * step, len = nt.steps * step;
      const f = midiHz(nt.midi);
      this.leadNote(f, at, len, prev !== null && Math.abs(prevEnd - nt.at) < 0.01 ? prev : null, m);
      prev = f;
      prevEnd = nt.at + nt.steps;
    }
    if (notes.length) this.played.leads++;
  }

  private bowed(f: number, t: number, len: number, peak: number, pan: number, bus: AudioNode, attack: number, vib: number, bright: number): void {
    const c = this.c, end = t + Math.max(attack + 0.02, len), stop = end + 0.25;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setTargetAtTime(peak * 0.7, t + attack, 0.09);
    g.gain.setTargetAtTime(0.0001, end, 0.06);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.8;
    const top = Math.min(9000, f * 7 * bright);
    lp.frequency.setValueAtTime(top * 1.5, t);
    lp.frequency.exponentialRampToValueAtTime(top, t + 0.08);
    const body = c.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.value = Math.min(3000, Math.max(250, f * 2.5));
    body.Q.value = 1.1;
    body.gain.value = 5;
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = Math.max(30, f * 0.6);
    const p = c.createStereoPanner();
    p.pan.value = pan;
    lp.connect(body).connect(hp).connect(g).connect(p).connect(bus);
    const nodes: AudioNode[] = [g, lp, body, hp, p];
    const lfo = c.createOscillator(), vd = c.createGain();
    lfo.frequency.value = rand(5, 6);
    vd.gain.setValueAtTime(0, t);
    vd.gain.linearRampToValueAtTime(vib * 18, t + Math.min(len, 0.3) + 0.2);
    lfo.connect(vd);
    lfo.start(t);
    lfo.stop(stop);
    nodes.push(lfo, vd);
    const oscs = [-9, -3, 4, 10].map((cents) => {
      const o = c.createOscillator();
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
    const nb = c.createBiquadFilter();
    nb.type = 'bandpass';
    nb.frequency.value = Math.min(6000, f * 6);
    nb.Q.value = 1.5;
    const ng = c.createGain();
    ng.gain.setValueAtTime(peak * 0.25, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    n.connect(nb).connect(ng).connect(g);
    n.start(t, random() * 0.5);
    n.stop(t + 0.06);
    nodes.push(n, nb, ng);
    oscs[0].onended = () => { for (const x of nodes) x.disconnect(); };
  }

  private leadNote(f: number, t: number, len: number, from: number | null, m: MusicDef): void {
    const c = this.c, tone = m.leadTone ?? 'flute';
    const peak = LEAD_PEAK * fin(m.lead, 0) * rand(0.92, 1.03);
    if (tone === 'piano') return this.strike(f, t, peak, 0.6, rand(-0.12, 0.12), this.leadBus, BELL_TONES.piano, Math.max(1.5, len + 1.5));
    if (tone === 'violin') return this.bowed(f, t, len, peak * 1.2, rand(-0.15, 0.15), this.leadBus, 0.07, fin(m.leadVibrato, 0.3), 1.3);
    const attack = tone === 'flute' ? 0.07 : tone === 'glass' ? 0.005 : 0.035;
    const end = t + len, ring = tone === 'glass' ? Math.max(len, 0.6) + 0.8 : len + 0.18;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    if (tone === 'glass') g.gain.exponentialRampToValueAtTime(0.0001, t + ring);
    else {
      g.gain.setTargetAtTime(peak * 0.82, t + attack, 0.15);
      g.gain.setTargetAtTime(0.0001, end, 0.06);
    }
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.min(12000, f * (tone === 'saw' ? 5 : tone === 'soft' ? 3 : 8));
    lp.Q.value = tone === 'saw' ? 1.5 : 0.7;
    const p = c.createStereoPanner();
    p.pan.value = rand(-0.12, 0.12);
    lp.connect(g).connect(p).connect(this.leadBus);
    const shapes: [OscillatorType, number, number][] = tone === 'flute' ? [['sine', 1, 1], ['triangle', 2, 0.12]]
      : tone === 'soft' ? [['triangle', 1, 0.9], ['sine', 0.5, 0.3]]
        : tone === 'glass' ? [['sine', 1, 1], ['sine', 3, 0.08], ['sine', 4.01, 0.05]]
          : [['sawtooth', 1, 0.45], ['sawtooth', 1, 0.45]];
    const vib = fin(m.leadVibrato, 0.3), glide = fin(m.leadGlide, 0);
    const lfo = c.createOscillator(), vd = c.createGain();
    lfo.frequency.value = rand(4.8, 5.6);
    vd.gain.setValueAtTime(0, t);
    vd.gain.linearRampToValueAtTime(vib * 30, t + Math.min(len, 0.25) + 0.15);
    lfo.connect(vd);
    const os = shapes.map(([type, mul, lv], k) => {
      const o = c.createOscillator();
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
      const bp = c.createBiquadFilter();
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
      const g = c.createGain();
      const peak = CALL_PEAK * level * (k ? 0.7 : 1);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(peak, at + 0.08);
      g.gain.setTargetAtTime(peak * 0.6, at + 0.1, dur * 0.3);
      g.gain.setTargetAtTime(0.0001, at + dur * 0.8, 0.08);
      const p = c.createStereoPanner();
      p.pan.value = pan;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = f * 4;
      lp.connect(g).connect(p).connect(this.bellBus);
      const trill = c.createOscillator(), td = c.createGain();
      trill.frequency.value = shape === 2 ? rand(9, 16) : rand(5, 8);
      td.gain.value = shape === 2 ? rand(80, 200) : rand(15, 45);
      trill.connect(td);
      const os = [[1, 1], [1.5, 0.25], [2.01, 0.15]].map(([mul, lv]) => {
        const o = c.createOscillator();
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
    let b = AIRS.get(c);
    if (!b) {
      const n = Math.floor(c.sampleRate * 11);
      b = c.createBuffer(2, n, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = b.getChannelData(ch);
        for (let i = 0; i < n; i++) d[i] = random() * 2 - 1;
      }
      AIRS.set(c, b);
    }
    const src = c.createBufferSource();
    src.buffer = b;
    src.loop = true;
    const drift = c.createOscillator(), dd = c.createGain();
    drift.frequency.value = 0.013;
    dd.gain.value = 0.06;
    drift.connect(dd).connect(src.playbackRate);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3800;
    bp.Q.value = 0.7;
    const lfo = c.createOscillator(), depth = c.createGain();
    lfo.frequency.value = 0.021;
    depth.gain.value = 1200;
    lfo.connect(depth).connect(bp.frequency);
    const g = c.createGain();
    g.gain.value = 0.5;
    const swell = c.createOscillator(), sd = c.createGain();
    swell.frequency.value = 0.033;
    sd.gain.value = 0.33;
    swell.connect(sd).connect(g.gain);
    src.connect(bp).connect(g).connect(this.airGain);
    for (const s of [src, lfo, swell, drift]) s.start();
    this.nodes.push(src, bp, lfo, depth, g, swell, sd, drift, dd);
  }
}
