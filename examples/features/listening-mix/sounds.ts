/** The sounds of a street, each worked out from numbers. Nobody speaks. */
const RATE = 32000;
function dice(seed: number): () => number { let s = seed | 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
type Make = (t: number, i: number) => number;

/** Everything is as loud as the next: a loop at -20 dB over its length, a stroke with its peak at 0.9. What it is in the street, the mix is told. */
function made(seconds: number, make: Make, loop: boolean): Float32Array<ArrayBuffer> {
  const n = Math.round(seconds * RATE), x = new Float32Array(n), over = loop ? Math.round(0.25 * RATE) : 0;
  for (let i = 0; i < n; i++) x[i] = make(i / RATE, i);
  // The end goes over into the beginning.
  if (over) { const head = x.slice(0, over); for (let i = 0; i < over; i++) { const k = i / over; x[i] = head[i] * Math.sqrt(k) + x[n - over + i] * Math.sqrt(1 - k); } }
  const out = over ? x.slice(0, n - over) : x;
  let sum = 0, peak = 0;
  for (const v of out) { sum += v * v; peak = Math.max(peak, Math.abs(v)); }
  const k = loop ? Math.min(0.1 / Math.sqrt(sum / out.length || 1), 0.95 / peak) : 0.9 / peak;
  for (let i = 0; i < out.length; i++) out[i] *= k;
  if (!loop) for (let i = 0; i < 200; i++) out[out.length - 1 - i] *= i / 200;
  return out;
}
const TAU = Math.PI * 2;
/** Noise between two frequencies, with a state of its own. */
function band(r: () => number, low: number, high: number): () => number {
  const a = 1 - Math.exp((-TAU * high) / RATE), b = 1 - Math.exp((-TAU * low) / RATE);
  let p = 0, q = 0, s = 0;
  return () => { p += a * (r() * 2 - 1 - p); q += a * (p - q); s += b * (q - s); return q - s; };
}
const saw = (f: number, t: number): number => 2 * ((f * t) % 1) - 1;
/** Strokes that ring: at each time some partials that die away. */
function strokes(times: readonly number[], partials: readonly (readonly [hz: number, loud: number, seconds: number])[]): Make {
  return (t) => { let v = 0; for (const at of times) { const u = t - at; if (u < 0 || u > 2.5) continue; for (const [hz, loud, long] of partials) if (u < long * 7) v += Math.sin(TAU * hz * u) * loud * Math.exp(-u / long) * Math.min(1, u * 1500); } return v; };
}

const KINDS = {
  engine: [3.4, true, () => { const r = dice(1), n = band(r, 60, 900); return (t: number) => { const f = 44 + 1.5 * Math.sin(TAU * t * 0.9); return 0.5 * saw(f, t) + 0.25 * saw(f * 2, t) + 0.4 * Math.sin(TAU * f * 0.5 * t) + 2.6 * n() * (0.6 + 0.4 * Math.sin(TAU * f * t)); }; }],
  tyres: [2.9, true, () => { const n = band(dice(2), 300, 2600), low = band(dice(3), 60, 220); return () => n() + 1.6 * low(); }],
  fan: [3.1, true, () => { const n = band(dice(4), 150, 1400); return (t: number) => n() * (1 + 0.25 * Math.sin(TAU * 11 * t)) + 0.05 * Math.sin(TAU * 118 * t) + 0.02 * Math.sin(TAU * 236 * t); }],
  neon: [2.3, true, () => { const r = dice(5); return (t: number) => (Math.abs(Math.sin(TAU * 60 * t)) ** 9 - 0.3) * 0.5 + (r() - 0.5) * 0.12 * (Math.sin(TAU * 120 * t) > 0.6 ? 1 : 0.1); }],
  steps: [4.6, true, () => { const r = dice(6), heel = band(r, 200, 2400), times = Array.from({ length: 9 }, (_, i) => i * 0.51 + r() * 0.03); return (t: number) => { let v = 0; const n = heel(); for (const at of times) { const u = t - at; if (u > 0 && u < 0.16) v += n * Math.exp(-u / 0.022) * 6 + Math.sin(TAU * 92 * u) * Math.exp(-u / 0.03) * 0.5; } return v; }; }],
  fountain: [4.1, true, () => { const n = band(dice(7), 700, 6500), r = dice(8), f = Array.from({ length: 90 }, () => [r() * 4.1, 500 + r() * 1700, 0.01 + r() * 0.03]); return (t: number) => { let v = 0.9 * n(); for (const [at, hz, long] of f) { const u = t - at; if (u > 0 && u < long * 6) v += Math.sin(TAU * hz * (1 + u * 3) * u) * Math.exp(-u / long) * 0.12; } return v; }; }],
  generator: [2.7, true, () => { const n = band(dice(9), 80, 1800); return (t: number) => saw(31, t) * 0.5 + saw(62.4, t) * 0.3 + n() * 1.8 * (0.5 + 0.5 * saw(31, t)); }],
  hammer: [3.7, true, () => { const n = band(dice(10), 400, 5200); return (t: number) => { const u = (t * 13.4) % 1, on = t < 2.2 ? 1 : 0.0; return on * (n() * Math.exp(-u * 7) * 4 + Math.sin(TAU * 170 * t) * Math.exp(-u * 5) * 0.5); }; }],
  tune: [7.7, true, () => { const notes = [0, 7, 3, 10, 7, 12, 10, 3, 5, 12, 8, 7, 3, 2, 0, 7], step = 7.45 / 32; return (t: number) => { const i = Math.floor(t / step), u = t - i * step, hz = 220 * 2 ** (notes[i % 16] / 12), base = 55 * 2 ** ([0, 0, 5, 3][Math.floor(i / 8) % 4] / 12); return Math.sin(TAU * hz * t) * Math.exp(-u * 7) * 0.5 + 0.2 * Math.sin(TAU * hz * 2 * t) * Math.exp(-u * 12) + 0.4 * Math.sin(TAU * base * t) * Math.exp(-u * 3); }; }],
  bird: [5.3, true, () => { const r = dice(11), f = Array.from({ length: 13 }, () => [r() * 5, 2600 + r() * 2200, r() * 2 - 1, 0.05 + r() * 0.07]); return (t: number) => { let v = 0; for (const [at, hz, bend, long] of f) { const u = t - at; if (u > 0 && u < long) v += Math.sin(TAU * (hz + bend * 6000 * u) * u) * Math.sin((Math.PI * u) / long) ** 2; } return v; }; }],
  chime: [6.1, true, () => { const r = dice(12); return strokes(Array.from({ length: 11 }, () => r() * 5.6), [[1318, 0.3, 0.5], [2217, 0.2, 0.3], [3520, 0.1, 0.2]]); }],
  drone: [2.1, true, () => { const n = band(dice(13), 900, 4200); return (t: number) => saw(181, t) * 0.25 + saw(187.5, t) * 0.25 + saw(362, t) * 0.12 + n() * 0.5; }],
  phone: [6, true, () => (t: number) => { const u = t % 6, on = (u < 0.42 || (u > 0.62 && u < 1.04)) || (u > 3 && u < 3.42) || (u > 3.62 && u < 4.04) ? 1 : 0; const beat = 0.5 + 0.5 * Math.sign(Math.sin(TAU * 21 * t)); return on * beat * (Math.sin(TAU * 1480 * t) + 0.7 * Math.sin(TAU * 1865 * t) + 0.3 * Math.sin(TAU * 4100 * t)); }],
  ticking: [2.25, true, () => strokes(Array.from({ length: 9 }, (_, i) => i * 0.25), [[3100, 0.6, 0.006], [5200, 0.5, 0.004], [1250, 0.3, 0.012]])],
  beeps: [2.45, true, () => (t: number) => { const u = t % 1.1; return u < 0.09 || (u > 0.16 && u < 0.25) ? Math.sin(TAU * 2350 * t) * 0.6 : 0; }],
  glass: [1.4, false, () => { const r = dice(14), n = band(r, 2500, 11000), many = strokes(Array.from({ length: 26 }, () => 0.01 + r() ** 2 * 0.7), [[3300, 0.2, 0.05], [4710, 0.2, 0.04], [6890, 0.16, 0.03]]); return (t: number) => many(t, 0) + n() * Math.exp(-t / 0.05) * 5; }],
  blast: [3.2, false, () => { const low = band(dice(15), 24, 240), high = band(dice(16), 200, 7000), rumble = band(dice(17), 30, 130); return (t: number) => high() * Math.exp(-t / 0.045) * 9 + low() * Math.exp(-t / 0.32) * 7 + rumble() * Math.exp(-t / 1) * 3 + Math.sin(TAU * (42 + 60 * Math.exp(-t * 16)) * t) * Math.exp(-t / 0.22) * 1.6; }],
} as const satisfies Record<string, readonly [number, boolean, () => Make]>;
export type StreetSound = keyof typeof KINDS;

const cache = new Map<string, AudioBuffer>();
export function streetSound(context: BaseAudioContext, kind: StreetSound): AudioBuffer {
  let b = cache.get(kind);
  if (!b) {
    const [seconds, loop, make] = KINDS[kind], x = made(seconds, make(), loop);
    b = context.createBuffer(1, x.length, RATE);
    b.copyToChannel(x, 0);
    cache.set(kind, b);
  }
  return b;
}
/** All of them, one at a time, behind the loading screen. */
export async function prepareStreet(context: BaseAudioContext): Promise<void> {
  for (const k of Object.keys(KINDS) as StreetSound[]) { streetSound(context, k); await new Promise((done) => { setTimeout(done, 0); }); }
}
