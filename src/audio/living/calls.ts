/**
 * What animals call (`src/audio/living/calls.ts`), worked out as numbers: birds, crickets, frogs and an owl. No recording and
 * no chance of its own: the same species and number give the same call. Each is made once and then played.
 */
export const CALL_RATE = 32000;

export type CreatureKind = 'blackbird' | 'robin' | 'wren' | 'tit' | 'warbler' | 'dove' | 'sparrow' | 'owl' | 'cricket' | 'treeFrog' | 'pondFrog';
export const CREATURE_KINDS: readonly CreatureKind[] = ['blackbird', 'robin', 'wren', 'tit', 'warbler', 'dove', 'sparrow', 'owl', 'cricket', 'treeFrog', 'pondFrog'];
/** How many different calls each has. */
export const CALLS: Readonly<Record<CreatureKind, number>> = { blackbird: 5, robin: 5, wren: 3, tit: 3, warbler: 3, dove: 1, sparrow: 5, owl: 2, cricket: 2, treeFrog: 3, pondFrog: 3 };

/** Numbers that look like chance, 0 to 1. */
export function chance(seed: number): () => number {
  let s = (Math.imul(seed + 1, 0x9e3779b1) ^ 0x5bd1e995) >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** One whistled note: from `t`, `long` seconds, gliding from `a` through `b` to `c` Hz. */
interface Note { t: number; long: number; a: number; b?: number; c?: number; gain?: number; /** Hz up and down, and how fast. */ shake?: readonly [number, number]; /** How much of the octave above. */ bright?: number; /** Roughness: how fast it beats. */ rough?: number; soft?: number }

function sing(notes: readonly Note[], rate: number): Float32Array<ArrayBuffer> {
  const end = notes.reduce((m, n) => Math.max(m, n.t + n.long), 0), out = new Float32Array(Math.ceil((end + 0.01) * rate));
  for (const n of notes) {
    const from = Math.round(n.t * rate), many = Math.round(n.long * rate), b = n.b ?? (n.a + (n.c ?? n.a)) / 2, c = n.c ?? n.a, gain = n.gain ?? 1, bright = n.bright ?? 0.12, soft = n.soft ?? 0.25, up = Math.max(8, many * soft);
    let phase = 0;
    for (let i = 0; i < many; i++) {
      const x = i / many, hz = (1 - x) * (1 - x) * n.a + 2 * x * (1 - x) * (2 * b - (n.a + c) / 2) + x * x * c + (n.shake ? n.shake[0] * Math.sin((2 * Math.PI * n.shake[1] * i) / rate) : 0);
      phase += (2 * Math.PI * hz) / rate;
      const rise = Math.min(1, i / up), fall = Math.min(1, (many - i) / (up * 1.4)), e = Math.sin((rise * Math.PI) / 2) ** 2 * Math.sin((fall * Math.PI) / 2) ** 2, beat = n.rough ? 0.55 + 0.45 * Math.sin((2 * Math.PI * n.rough * i) / rate) : 1;
      out[from + i] += gain * e * beat * (Math.sin(phase) + bright * Math.sin(2 * phase) + bright * 0.3 * Math.sin(3 * phase));
    }
  }
  return out;
}

/** A throat: a train of pulses that rings in a few hollows. */
function croak(out: Float32Array, rate: number, from: number, long: number, pulses: (x: number) => number, hollows: readonly (readonly [hz: number, gain: number, ring: number])[], shape: (x: number) => number): void {
  for (let t = 0; t < long;) {
    const x = t / long, at = Math.round((from + t) * rate), g = shape(x);
    for (const [hz, gain, ring] of hollows) {
      const many = Math.min(out.length - at, Math.ceil(ring * 6 * rate));
      for (let i = 0; i < many; i++) out[at + i] += g * gain * Math.exp(-i / (ring * rate)) * Math.sin((2 * Math.PI * hz * i) / rate);
    }
    t += 1 / pulses(x);
  }
}

/** The `which`-th call of a kind, its loudest point at 1. */
export function call(kind: CreatureKind, which: number, rate = CALL_RATE): Float32Array<ArrayBuffer> {
  const r = chance(CREATURE_KINDS.indexOf(kind) * 97 + which * 13 + 5), between = (a: number, b: number): number => a + (b - a) * r(), notes: Note[] = [];
  let t = 0, out: Float32Array<ArrayBuffer>;
  switch (kind) {
    case 'blackbird': {
      // Slow, round and low for a bird, on steps of a scale of its own, and a thin scribble at the end.
      const steps = [1.6, 1.8, 2.02, 2.27, 2.55, 2.86];
      for (let i = 0; i < 4 + Math.floor(r() * 3); i++) { const a = steps[Math.floor(r() * 6)] * 1000, b = steps[Math.floor(r() * 6)] * 1000, long = between(0.14, 0.34); notes.push({ t, long, a, b: (a + b) / 2 + between(-150, 250), c: b, gain: between(0.7, 1), bright: 0.07, shake: r() < 0.3 ? [60, 22] : undefined }); t += long + between(0.01, 0.09); }
      for (let i = 0; i < 5; i++) { const a = between(4200, 6800); notes.push({ t, long: between(0.03, 0.07), a, c: a + between(-1500, 1200), gain: 0.2 }); t += between(0.05, 0.08); }
      break;
    }
    case 'robin':
      // Thin, silver, high and low in turn, never twice the same.
      for (let i = 0; i < 9 + Math.floor(r() * 5); i++) { const high = r() < 0.55, a = high ? between(4500, 7200) : between(2300, 3600), long = between(0.05, 0.22); notes.push({ t, long, a, c: a + between(-900, 700), gain: high ? between(0.35, 0.6) : between(0.7, 1), shake: r() < 0.35 ? [between(150, 420), between(28, 46)] : undefined, bright: 0.05 }); t += long + between(0.005, 0.07); }
      break;
    case 'wren':
      // All breathless: runs and a long hard trill.
      for (let part = 0; part < 5; part++) {
        const many = part === 2 || part === 4 ? 16 : 6, a = between(4000, 6400), c = a + between(-1300, 900), step = part === 2 || part === 4 ? 0.046 : between(0.07, 0.11);
        for (let i = 0; i < many; i++) { notes.push({ t, long: step * 0.72, a, c, gain: between(0.8, 1), bright: 0.16 }); t += step; }
        t += 0.03;
      }
      break;
    case 'tit': {
      // Two notes like a saw, over and over.
      const a = between(4600, 5400), c = a * between(0.72, 0.8);
      for (let i = 0; i < 6; i++) { notes.push({ t, long: 0.11, a, c: a * 0.98, bright: 0.18 }, { t: t + 0.14, long: 0.14, a: c, c: c * 0.97, gain: 0.85, bright: 0.2 }); t += 0.33; }
      break;
    }
    case 'warbler':
      // Its two or three notes, counted out like coins.
      for (let i = 0; i < 11; i++) { const a = [5100, 4350, 4700][Math.floor(r() * 3)]; notes.push({ t, long: 0.09, a: a * 1.18, b: a, c: a * 0.96, gain: between(0.8, 1) }); t += between(0.24, 0.29); }
      break;
    case 'dove':
      for (const [long, hz, gain] of [[0.24, 480, 0.6], [0.62, 545, 1], [0.42, 500, 0.8], [0.3, 0, 0], [0.24, 490, 0.7], [0.3, 480, 0.6]] as const) { if (hz) notes.push({ t, long, a: hz * 0.94, b: hz * 1.03, c: hz * 0.93, gain, bright: 0.2, rough: 26, soft: 0.3 }); t += long + 0.07; }
      break;
    case 'sparrow':
      for (let i = 0; i < 1 + Math.floor(r() * 3); i++) { const a = between(3000, 3900); notes.push({ t, long: between(0.06, 0.11), a, b: a * between(1.2, 1.5), c: a * 0.9, bright: 0.45, rough: between(90, 140), soft: 0.12 }); t += between(0.16, 0.3); }
      break;
    case 'owl':
      if (which === 0) {
        notes.push({ t: 0, long: 0.75, a: 395, b: 440, c: 390, bright: 0.1, soft: 0.2 }, { t: 2.1, long: 0.16, a: 400, c: 410, gain: 0.45, bright: 0.1 });
        // A long one that shakes.
        for (let i = 0; i < 9; i++) notes.push({ t: 2.5 + i * 0.075, long: 0.085, a: 420, c: 425, gain: 0.6 + i * 0.03, bright: 0.1 });
        notes.push({ t: 3.17, long: 0.75, a: 430, b: 440, c: 385, bright: 0.1, soft: 0.25 });
      } else notes.push({ t: 0, long: 0.12, a: 700, c: 820, gain: 0.5, bright: 0.35 }, { t: 0.14, long: 0.32, a: 980, b: 1500, c: 1050, bright: 0.4, rough: 70 });
      break;
    case 'cricket':
      // One chirp: a wing drawn over the other a few times.
      for (let i = 0; i < 3 + which; i++) notes.push({ t: i * 0.031, long: 0.02, a: 4650, c: 4560, gain: 0.6 + 0.4 * Math.min(1, i / 2), bright: 0.05, soft: 0.3 });
      break;
    case 'treeFrog': {
      const many = 3 + which, step = between(0.2, 0.24), hz = between(850, 1000);
      out = new Float32Array(Math.ceil((many * step + 0.12) * rate));
      for (let i = 0; i < many; i++) croak(out, rate, i * step, 0.13, () => 62, [[hz, 0.7, 0.006], [hz * 2.35, 1, 0.004], [hz * 3.4, 0.25, 0.003]], (x) => Math.sin(Math.PI * Math.min(1, x * 1.05)) * (0.7 + 0.3 * Math.min(1, i / 2)));
      return loudest(out);
    }
    case 'pondFrog': {
      const long = between(0.5, 0.85), hz = between(560, 680);
      out = new Float32Array(Math.ceil((long + 0.12) * rate));
      croak(out, rate, 0, long, (x) => 34 + 16 * x, [[hz, 1, 0.009], [hz * 1.9, 0.55, 0.006], [hz * 0.42, 0.5, 0.012]], (x) => Math.min(1, x * 4) * (1 - x) ** 0.4 * (0.75 + 0.25 * Math.sin(x * 23)));
      return loudest(out);
    }
  }
  return loudest(sing(notes, rate));
}

function loudest(x: Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> {
  let most = 0;
  for (const v of x) most = Math.max(most, Math.abs(v));
  if (most > 0) for (let i = 0; i < x.length; i++) x[i] /= most;
  return x;
}
