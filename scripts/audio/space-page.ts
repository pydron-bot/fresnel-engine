/** The page side of `scripts/sound-space.mjs`: plays the engine's 3D sound into an offline context and measures what comes out. */
import { sideOnly } from '../../external/storm-rescue/src/sound';
import { SoundKit, SoundSpace, WeatherSound, WideSound, suspendWhenHidden, type PlayOptions, type SoundSpaceOptions, type SoundSpec } from '../../src/index';
import { locate } from '../../src/audio/soundSpace';

const RATE = 48000;
const db = (a: number, b = 1): number => 20 * Math.log10(Math.max(1e-9, a) / Math.max(1e-9, b));
const round = (v: number, d = 2): number => Math.round(v * 10 ** d) / 10 ** d;

/** A clip as a pack holds one: a WAV file in memory. */
function clip(seconds: number, f: (t: number, i: number) => number): Uint8Array {
  const n = Math.round(seconds * RATE), bytes = new Uint8Array(44 + n * 2), v = new DataView(bytes.buffer);
  const text = (at: number, s: string): void => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
  text(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(32767 * f(i / RATE, i)), true);
  return bytes;
}
let seed = 1;
const hiss = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
/** Quiet enough for the kit's limiter to leave alone. The tones are whole numbers of waves long, so they loop without a seam. */
const CLIPS: Record<string, () => Uint8Array> = {
  tone: () => clip(1, (t) => 0.05 * Math.sin(2 * Math.PI * 400 * t)),
  siren: () => clip(1, (t) => 0.1 * Math.sin(2 * Math.PI * 800 * t)),
  low: () => clip(1, (t) => 0.1 * Math.sin(2 * Math.PI * 100 * t)),
  noise: () => clip(2, () => 0.08 * hiss()),
  silence: () => clip(0.5, () => 0),
  bang: () => clip(0.2, (t) => 0.3 * hiss() * (1 - t / 0.2)),
};
const FAR: SoundSpec = { near: 20, far: 400 };

interface Scene {
  kit: SoundKit;
  ctx: OfflineAudioContext;
  t: number;
}
/** Run `each` sixty times a second of `seconds`, and give back both channels. */
async function play(seconds: number, each: (s: Scene) => void, o: SoundSpaceOptions = {}, specs: Record<string, SoundSpec> = { tone: FAR, siren: FAR, low: FAR, noise: FAR, bang: { ...FAR, max: 99 } }, rate = RATE, step = 1 / 60) {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate), kit = new SoundKit(specs, () => 0.5, o);
  kit.add(new Map(Object.entries(CLIPS).map(([n, make]) => [n, [{ data: make(), loop: 0 }]])));
  kit.ear.y = 1.6;
  kit.step(ctx, ctx.destination, 0);
  await kit.prepare(Object.keys(CLIPS));
  const scene = { kit, ctx, t: 0 };
  let script = 0;
  const frame = (dt: number): void => {
    scene.t = ctx.currentTime;
    const from = performance.now();
    kit.step(ctx, ctx.destination, dt);
    each(scene);
    script += performance.now() - from;
  };
  frame(0);
  for (let t = step; t < seconds; t += step) {
    void ctx.suspend(t).then(() => {
      frame(step);
      void ctx.resume();
    });
  }
  const from = performance.now(), buffer = await ctx.startRendering(), took = performance.now() - from - script;
  return { left: buffer.getChannelData(0), right: buffer.getChannelData(1), kit, ctx, script: script / seconds, took: took / seconds };
}
const rms = (d: Float32Array, from: number, to: number, rate = RATE): number => {
  let s = 0;
  const a = Math.floor(from * rate), b = Math.min(d.length, Math.floor(to * rate));
  for (let i = a; i < b; i++) s += d[i] * d[i];
  return Math.sqrt(s / Math.max(1, b - a));
};
/** How strong one frequency is in a stretch, by a windowed Goertzel. */
const at = (d: Float32Array, hz: number, from: number, to: number): number => {
  const a = Math.floor(from * RATE), n = Math.floor((to - from) * RATE), w = (2 * Math.PI * hz) / RATE;
  let re = 0, im = 0;
  for (let i = 0; i < n; i++) {
    const v = d[a + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
    re += v * Math.cos(w * i);
    im += v * Math.sin(w * i);
  }
  return (4 * Math.hypot(re, im)) / n / Math.SQRT2;
};
/** The level round one frequency in noise. */
const band = (d: Float32Array, hz: number, from: number, to: number): number => {
  let s = 0;
  for (let k = -10; k <= 10; k++) s += at(d, hz * (1 + k * 0.015), from, to) ** 2;
  return Math.sqrt(s / 21);
};
/** Waves a second, by where it crosses zero upward. */
const pitch = (d: Float32Array, from: number, to: number): number => {
  let first = -1, last = 0, n = 0;
  for (let i = Math.floor(from * RATE) + 1; i < to * RATE; i++) {
    if (d[i - 1] >= 0 || d[i] < 0) continue;
    const x = i - d[i] / (d[i] - d[i - 1]);
    if (first < 0) first = x;
    else n++;
    last = x;
  }
  return (n * RATE) / (last - first);
};
/** The loudest click: what a high-pass far above a tone lets through, dB below full scale. */
const click = (d: Float32Array, from: number, to: number): number => {
  const k = Math.exp((-2 * Math.PI * 4000) / RATE), x = [0, 0, 0, 0], y = [0, 0, 0, 0];
  let worst = 0, sum = 0;
  const size = Math.floor(0.005 * RATE), a = Math.floor(from * RATE);
  for (let i = Math.max(0, a - 2000); i < to * RATE; i++) {
    let v = d[i];
    for (let s = 0; s < 4; s++) {
      const out = k * (y[s] + v - x[s]);
      x[s] = v;
      v = y[s] = out;
    }
    if (i < a) continue;
    sum += v * v;
    if ((i - a) % size === size - 1) {
      worst = Math.max(worst, Math.sqrt(sum / size));
      sum = 0;
    }
  }
  return db(worst);
};
/** The same over the tone. */
const stray = (d: Float32Array, from: number, to: number): number => click(d, from, to) - db(rms(d, from, to));
const nothing = { blocked: () => false };
/** How loud one side of the tone is in the middle through a low-pass, a panner and the kit's limiter, which adds a third of a decibel of its own. */
async function asBefore(): Promise<number> {
  const ctx = new OfflineAudioContext(2, RATE * 1.5, RATE), source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), pan = ctx.createStereoPanner(), limiter = ctx.createDynamicsCompressor();
  source.buffer = await ctx.decodeAudioData(CLIPS.tone().slice().buffer as ArrayBuffer);
  source.loop = true;
  filter.frequency.value = 18000;
  limiter.threshold.value = -10;
  limiter.ratio.value = 6;
  source.connect(filter).connect(pan).connect(limiter).connect(ctx.destination);
  source.start();
  return rms((await ctx.startRendering()).getChannelData(0), 0.8, 1.4);
}

const checks = {
  /** Each side against the formula, and the sum of both (one speaker). */
  async sides() {
    const out = [], tone = (await asBefore()) * Math.SQRT2, ear = { x: 0, y: 1.6, z: 0, dirX: 0, dirZ: 1, vx: 0, vz: 0, ease: 0, behind: 0 };
    for (const [x, z] of [[0, 30], [-30, 0], [30, 0], [-20, 25], [8, 60]]) {
      const r = await play(1.5, ({ kit }) => kit.loop('t', 'tone', { x, z }), { echo: 'none' });
      const h = locate(ear, x, NaN, z, 20, 400, { gain: 0, pan: 0, cutoff: 0 }), a = ((h.pan + 1) * Math.PI) / 4;
      const left = rms(r.left, 0.8, 1.4), right = rms(r.right, 0.8, 1.4), both = Math.hypot(left, right);
      out.push({ x, z, offLeft: round(db(left, tone * h.gain * Math.cos(a))), offRight: round(db(right, tone * h.gain * Math.sin(a))), oneSpeaker: round(db((left + right) / Math.SQRT2, both)) });
    }
    return out;
  },
  /** A sound at the listener, against the low-pass, gain and panner the kit used to give each one. */
  async middle() {
    const now = await play(1.5, ({ kit }) => kit.loop('t', 'tone'));
    return { off: round(db(rms(now.left, 0.8, 1.4), await asBefore()), 3) };
  },
  /** A siren drives by from left to right, 25 m/s, 10 m ahead. */
  async passing() {
    const speed = 25, start = -100;
    const r = await play(8, ({ kit, t }) => kit.loop('s', 'siren', { x: -(start + speed * t), z: 10, vx: -speed, vz: 0 }), { echo: 'none' });
    const lean = [];
    for (let t = 1; t < 7.4; t += 0.5) lean.push(round(db(rms(r.right, t, t + 0.4), rms(r.left, t, t + 0.4)), 1));
    const semitones = (hz: number): number => round(12 * Math.log2(hz / 800));
    return { lean, before: semitones(pitch(r.left, 1, 1.5)), after: semitones(pitch(r.right, 6.5, 7)), stray: round(stray(r.left, 1, 7), 1) };
  },
  /** A wall comes between, stays, and goes again. */
  async wall() {
    let shut = false;
    const walls = { blocked: () => shut }, turn = ({ t }: Scene): void => { shut = t > 1.5 && t < 3.5; };
    const noise = await play(5.5, (s) => { turn(s); s.kit.loop('n', 'noise', { x: 0, z: 22 }); }, { walls, echo: 'none' });
    const tone = await play(5, (s) => { turn(s); s.kit.loop('t', 'tone', { x: 0, z: 22 }); }, { walls, echo: 'none' });
    // (The noise is two seconds long: what is compared is the same stretch of it.)
    const down = (hz: number, from: number): number => round(db(band(noise.left, hz, from, from + 1), band(noise.left, hz, 0.4, 1.4)), 1);
    return { high: down(4000, 2.4), low: down(200, 2.4), backHigh: down(4000, 4.4), backLow: down(200, 4.4), stray: round(stray(tone.left, 0.4, 4.9), 1) };
  },
  /** One voice, taken by a louder sound and given back; and a listener who turns right round at once. */
  async clicks() {
    // (The other plays a tone too, so that what is over it is a click.)
    const taken = await play(4, ({ kit, t }) => {
      kit.loop('a', 'tone', { x: -30, z: 60 });
      if (t > 1 && t < 2.5) kit.loop('b', 'tone', { x: 0, z: 10 });
    }, { voices: 1, loops: 1, echo: 'none' });
    const turned = await play(3, ({ kit, t }) => {
      kit.ear.ease = 0.2;
      kit.ear.dirX = t > 1.5 ? 0.05 : 0;
      kit.ear.dirZ = t > 1.5 ? -1 : 1;
      kit.loop('a', 'tone', { x: -30, z: 5 });
    }, { echo: 'none' });
    return { taken: round(stray(taken.right, 0.5, 3.9), 1), turned: round(stray(turned.right, 0.5, 2.9), 1) };
  },
  /** A low, smooth tone, on which any step is heard: silenced, and its voice taken by another. */
  async fades() {
    const silenced = await play(2, ({ kit, t }) => (t < 1 ? kit.loop('a', 'low', { x: 0, z: 10 }) : kit.step(null, null, 0)), { echo: 'none' });
    const taken = await play(2, ({ kit, t }) => {
      if (t < 1) kit.loop('a', 'low', { x: 0, z: 60 });
      else kit.play('silence', { x: 0, z: 10 });
    }, { voices: 1, loops: 1, echo: 'none' });
    return { steady: round(click(silenced.left, 0.6, 0.9), 1), silenced: round(click(silenced.left, 0.95, 1.3), 1), taken: round(click(taken.left, 0.95, 1.3), 1) };
  },
  /** Round the head, a short bang on the left, by itself and after one on the right has ended: which ear its first 10 ms are in. */
  async reused() {
    const lean = async (before: boolean): Promise<number> => {
      let right = before ? 0 : 1, left = 0;
      const { left: l, right: r } = await play(2, ({ kit, t }) => {
        if (t > 0.3 && !right++) kit.play('bang', { x: -25, z: 0 });
        if (t > 1 && !left++) kit.play('bang', { x: 25, z: 0 });
      }, { binaural: true, echo: 'none' });
      let i = Math.floor(0.95 * RATE);
      while (Math.abs(l[i]) + Math.abs(r[i]) < 0.005) i++;
      return round(db(rms(l, i / RATE, i / RATE + 0.01), rms(r, i / RATE, i / RATE + 0.01)), 1);
    };
    return { alone: await lean(false), after: await lean(true) };
  },
  /** Storm Rescue's thunder with the place of its strike and without one: the highs of it, and all of it, dB. */
  async thunder() {
    const real = Math.random, out = [];
    for (const d of [60, 300, 1500]) {
      const levels = [];
      for (const placed of [true, false]) {
        const ctx = new OfflineAudioContext(2, RATE, RATE);
        let s = 5;
        Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647;
        const space = new SoundSpace(ctx, ctx.destination, { law: sideOnly, echo: 'none' });
        const strike = placed ? space.place({ x: 0, z: d, gain: Math.SQRT2 })! : undefined;
        new WeatherSound(ctx, ctx.destination).thunder(d, 0, strike);
        const left = (await ctx.startRendering()).getChannelData(0), high = new Float32Array(RATE);
        // Twice over what lies above 2 kHz.
        const k = Math.exp((-2 * Math.PI * 2000) / RATE);
        let x1 = 0, y1 = 0, x2 = 0, y2 = 0;
        for (let i = 0; i < RATE; i++) {
          y1 = k * (y1 + left[i] - x1);
          x1 = left[i];
          y2 = k * (y2 + y1 - x2);
          x2 = y1;
          high[i] = y2;
        }
        levels.push([rms(high, 0, 0.3), rms(left, 0, 0.3)]);
      }
      out.push({ d, highs: round(db(levels[0][0], levels[1][0])), all: round(db(levels[0][1], levels[1][1])) });
    }
    Math.random = real;
    return out;
  },
  /** Round the head: noise on the left is louder in the left ear, and about as loud in all as without. */
  async binaural() {
    const ears = async (binaural: boolean): Promise<[number, number]> => {
      const r = await play(3, ({ kit }) => kit.loop('n', 'noise', { x: 25, z: 8 }), { binaural, echo: 'none' });
      return [rms(r.left, 1, 2.9), rms(r.right, 1, 2.9)];
    };
    const [l, r] = await ears(true), [l0, r0] = await ears(false);
    return { leftOverRight: round(db(l, r), 1), inAll: round(db(Math.hypot(l, r), Math.hypot(l0, r0)), 1) };
  },
  /** The sea to the right, and as loud in all as one voice in the middle. */
  async sea() {
    const coast = new WideSound([12, 32, 60], [0.16, 0.1, 0.05]);
    const r = await play(6, ({ kit }) => {
      coast.look(kit.ear, (x) => (x < -4 ? 1 : 0), null);
      kit.wide('sea', 'noise', coast);
    });
    const plain = await play(3, ({ kit }) => kit.loop('sea', 'noise', { gain: coast.level }));
    const left = rms(r.left, 3, 5.9), right = rms(r.right, 3, 5.9);
    return { rightOverLeft: round(db(right, left), 1), inAll: round(db(Math.hypot(left, right), Math.hypot(rms(plain.left, 1, 2.9), rms(plain.right, 1, 2.9)))) };
  },
  /** After a bang: silence with the echo off, a short tail with it on. */
  async echo() {
    const tail = async (room: number, o: SoundSpaceOptions): Promise<number> => {
      const r = await play(3, ({ kit, t }) => {
        kit.space!.room(room);
        if (t > 1.5 && t < 1.51) kit.play('bang', { x: 0, z: 5 });
      }, { walls: nothing, ...o });
      return round(db(Math.hypot(rms(r.left, 1.76, 1.9), rms(r.right, 1.76, 1.9)), rms(r.left, 1.5, 1.7)), 1);
    };
    return { off: await tail(0, {}), street: await tail(0.2, {}), tunnel: await tail(0.35, {}), hall: await tail(0.35, { echo: { hall: 1.15 } }) };
  },
  /** Sixty at once: how many play, how high it peaks, and what it costs. */
  async sixty() {
    const o: PlayOptions = {};
    let most = 0;
    const r = await play(10, ({ kit, t }) => {
      for (let i = 0; i < 60; i++) {
        o.x = Math.sin(t * 0.4 + i) * (12 + i * 2);
        o.z = Math.cos(t * 0.3 + i * 2) * (12 + i * 2);
        o.vx = 12;
        o.vz = 0;
        kit.loop('s' + i, i % 2 ? 'tone' : 'noise', o);
      }
      if (Math.floor(t * 60) % 6 === 0) kit.play('bang', { x: 5, z: 5 });
      most = Math.max(most, kit.space!.count);
    }, { voices: 16, loops: 10, walls: nothing });
    let peak = 0;
    for (const d of [r.left, r.right]) for (const v of d) peak = Math.max(peak, Math.abs(v));
    return { most, peak: round(peak), renderMsPerSecond: round(r.took, 1), scriptMsPerFrame: round(r.script / 60, 4) };
  },
  /** Sound switched off (paused, muted): how long till nothing is left. */
  async stopped() {
    const coast = new WideSound([12], [0.2]);
    const r = await play(2, ({ kit, ctx, t }) => {
      if (t > 1) return kit.step(null, null, 0);
      coast.look(kit.ear, () => 1, null);
      kit.loop('a', 'noise', { x: 5, z: 5 });
      kit.loop('b', 'noise');
      kit.wide('c', 'noise', coast);
      if (Math.floor(ctx.currentTime * 60) % 10 === 0) kit.play('bang', { x: 5, z: 1 });
    });
    return { before: round(db(rms(r.left, 0.6, 1)), 1), after: round(db(rms(r.left, 1.2, 2)), 1) };
  },
  /** The app is left for a while on a real context: nothing plays, and nothing bursts out on return. */
  async left() {
    const ctx = new AudioContext(), kit = new SoundKit({}, () => 0.5), wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
    const show = (state: string): void => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    const off = suspendWhenHidden(ctx);
    await ctx.resume();
    kit.add(new Map([['noise', [{ data: CLIPS.noise(), loop: 0 }]], ['bang', [{ data: CLIPS.bang(), loop: 0 }]]]));
    let started = 0;
    const make = ctx.createBufferSource.bind(ctx);
    ctx.createBufferSource = () => (started++, make());
    kit.step(ctx, ctx.destination, 0);
    await kit.prepare(['noise', 'bang']);
    const frames = async (n: number): Promise<void> => {
      for (let i = 0; i < n; i++) {
        kit.step(ctx, ctx.destination, 0.016);
        kit.loop('a', 'noise', { x: 5, z: 5 });
        if (i % 4 === 0) kit.play('bang', { x: 5, z: 5 });
        await wait(16);
      }
    };
    await frames(10);
    const playing = started;
    show('hidden');
    await wait(100);
    const { state } = ctx;
    await frames(30);
    const hidden = started - playing;
    show('visible');
    await wait(300);
    const back = ctx.state;
    off();
    await ctx.close();
    return { playing, state, hidden, back };
  },
  /** Ten minutes of play: nodes made, and what is still held at the end. */
  async tenMinutes() {
    const counts = [];
    let made = 0, most = 0, nodes = 0;
    const o: PlayOptions = {}, P = BaseAudioContext.prototype;
    const kinds = ['createGain', 'createBiquadFilter', 'createStereoPanner'] as const, real = kinds.map((k) => P[k]);
    kinds.forEach((k, i) => { P[k] = function (this: BaseAudioContext) { made++; return (real[i] as () => never).call(this); } as never; });
    const heap = (): number => (performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize / 1048576;
    const r = await play(600, ({ kit, t }) => {
      for (let i = 0; i < 24; i++) {
        const a = t * (0.05 + i * 0.004) + i;
        o.x = Math.sin(a) * (15 + i * 6);
        o.z = Math.cos(a * 1.3) * (15 + i * 6);
        o.vx = 10;
        o.vz = 0;
        if (Math.sin(t * 0.1 + i) > -0.5) kit.loop('s' + i, 'noise', o);
      }
      if (Math.floor(t * 20) % 8 === 0) kit.play('bang', { x: 20 * Math.sin(t), z: 12 });
      most = Math.max(most, kit.space!.count);
      if (Math.floor(t * 20) % 2400 === 0) {
        (globalThis as unknown as { gc(): void }).gc();
        counts.push({ minute: Math.round(t / 60), made: made - nodes, heapMb: round(heap(), 1) });
        nodes = made;
      }
    }, { voices: 16, loops: 10, walls: { blocked: (ax, _y, _z, bx) => Math.sin(ax + bx) > 0.3 } }, undefined, 8000, 1 / 20);
    kinds.forEach((k, i) => { P[k] = real[i] as never; });
    return { most, renderMsPerSecond: round(r.took), counts };
  },
};
Object.assign(globalThis, { soundSpace: checks });
