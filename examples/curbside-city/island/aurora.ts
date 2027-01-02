/**
 * An aurora as it hangs over a valley at night: long curtains, folded in plan like cloth, their lower edges in the
 * north a hundred kilometres up. Seen from below, every ray of light in them follows the Earth's field, so all of them
 * lean toward one point high in the south, where a curtain would be overhead; the curtains end well before it.
 *
 * The folds are worked out once, at load: each curtain is walked from end to end and its light put into a strip of the
 * sky (`auroraStrip`), by bearing across and by height up, so a fold that turns back over itself shows as two layers
 * and is brightest where it is seen edge on. What the sky dome does per pixel is one bearing, two looks at that strip
 * and one at the noise.
 *
 * What moves: the strip's four channels hold four sets of rays, each lit along its own quarter of every wave of
 * brightness. Mixing them by four weights (`auroraWeights`, once a frame) makes that wave travel along the folds, the
 * rays change as it passes, and all of it flares now and then. The folds themselves drift with a slow warp.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { ubNoise, type N } from './ubTsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { abs, clamp, dot, length, sin, smoothstep, texture, uniform, vec2, vec3 } = TSL as any;

/** Bearings across, heights up: the green light's rows, then the violet's. */
export const AURORA_STRIP = { width: 1152, green: 136, violet: 56 } as const;
/** The strip reaches this far each side of north (`auroraBearing`; 1 is due south) and from here to there in height. */
const SPAN = 0.68;
const LOW = -0.14, HIGH = 0.86;
/** How far the field leans from straight up, toward the south. */
const TILT = (15 * Math.PI) / 180;
const LEAN = [Math.cos(TILT), Math.sin(TILT)] as const;

/** A direction (north is -Z) to its bearing round the field, -1..1 with 0 north and no seam in the north, and its height. */
export function auroraBearing(x: number, y: number, z: number): [bearing: number, height: number] {
  const n = y * LEAN[1] - z * LEAN[0];
  return [x / (Math.hypot(x, n) + n + Math.abs(x) + 1e-6), y * LEAN[0] + z * LEAN[1]];
}

function lattice(seed: number) {
  const at = (i: number) => {
    let h = Math.imul(i + seed * 7919, 374761393);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  return (x: number) => {
    const i = Math.floor(x), f = x - i;
    return at(i) + (at(i + 1) - at(i)) * f * f * (3 - 2 * f);
  };
}

/**
 * The curtains in plan, in units of their lower edge's height above the ground: how far north they pass, how wide
 * their bends and folds are, how bright, how soft the lower edge is, and where they turn the corner and come south past
 * the east, so there is some to see from a street that looks that way.
 */
const CURTAINS = [
  { seed: 3, from: -15, to: 13, off: 2.5, bend: 1.2, fold: 0.75, light: 1, hem: 0.09, corner: 1 },
  { seed: 11, from: -16, to: 19, off: 4.6, bend: 1.9, fold: 1.1, light: 0.8, hem: 0.09, corner: 99 },
  { seed: 29, from: -2.5, to: 6.5, off: 1.6, bend: 0.8, fold: 0.5, light: 0.24, hem: 0.3, corner: 99 },
] as const;

/** How wide the turn at a `corner` is, and how thick a curtain, in the same units. */
const CORNER = 4;
const THICK = 0.13;
const TAU = Math.PI * 2;
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** `auroraStrip` in short parts: so many steps along a curtain, or rows of the strip. */
const STEPS_AT_ONCE = 512, ROWS_AT_ONCE = 32;
function* drawStrip(): Generator<void, Uint8Array<ArrayBuffer>> {
  const { width, green, violet } = AURORA_STRIP;
  const rows = green + violet;
  const light = new Float32Array(width * rows * 4);
  // The slope of each row's line of sight, and the falloff with height above the lower edge.
  const slope = Float32Array.from({ length: rows }, (_, r) => {
    const s = LOW + (HIGH - LOW) * (r < green ? r / (green - 1) : (r - green) / (violet - 1));
    return s / Math.sqrt(1 - s * s);
  });
  const fade = Float32Array.from({ length: 512 }, (_, i) => Math.exp(-i / 80));
  const ray = [0, 0, 0, 0];
  for (const c of CURTAINS) {
    const wave = lattice(c.seed), wave2 = lattice(c.seed + 1), fine = lattice(c.seed + 2), edge = lattice(c.seed + 3);
    // Loops along the way, wider and narrower, so the cloth turns back over itself in places.
    const walk = (s: number): [east: number, north: number] => {
      const turn = s * 1.5 + 5 * wave2(s * 0.24), size = c.fold * (0.2 + 1.6 * wave(s * 0.37 + 40) ** 2);
      const along = size * Math.sin(turn) + 0.3 * c.fold * Math.sin(turn * 2.3 + 1);
      const aside = c.bend * (wave(s * 0.2) - 0.5) * 2 + size * 0.9 * Math.cos(turn) + 0.22 * c.fold * Math.cos(turn * 1.7);
      const past = Math.max(0, s - c.corner), a = Math.min(past / CORNER, Math.PI / 2), after = past - a * CORNER;
      const e = Math.sin(a), n = Math.cos(a);
      return [
        Math.min(s, c.corner) + CORNER * e + along * n + aside * e,
        c.off - CORNER * (1 - n) - after - along * e + aside * n,
      ];
    };
    let [x0, n0] = walk(c.from), col0 = 0, ds = 0.01, i = 0;
    let steps = 0;
    for (let s = c.from; s < c.to; s += ds) {
      if (++steps % STEPS_AT_ONCE === 0) yield;
      const [x, n] = walk(s);
      const north = LEAN[1] + n * LEAN[0], base = LEAN[0] - n * LEAN[1];
      const r = Math.hypot(x, north), wide = r + north + Math.abs(x);
      const bearing = x / wide;
      const middle = ((bearing / SPAN) * 0.5 + 0.5) * width - 0.5;
      const step = Math.hypot(x - x0, n - n0) + 1e-9, moved = Math.abs(middle - col0);
      const columns = (width / (2 * SPAN)) * (r / wide) * (r / wide);
      // The curtain has a thickness, which shows where it is seen edge on: each step's light sits somewhere in it.
      i = (i + 0.618034) % 1;
      const deep = (i < 0.5 ? Math.sqrt(2 * i) - 1 : 1 - Math.sqrt(2 - 2 * i)) * THICK;
      const across = ((x - x0) * x + (n - n0) * north) / (step * r);
      const edgeOn = Math.abs(across) ** 3;
      const col = middle + (deep * edgeOn * columns) / r;
      x0 = x; n0 = n; col0 = middle;
      ds = Math.min(0.03, Math.max(0.002, ds * Math.min(1.5, Math.max(0.3, 0.62 / (moved * (1 + 2 * edgeOn) + 0.05)))));
      if (col < 2 || col > width - 4 || moved > 3) continue;
      // How much curtain this line of sight passes through: the step's width over the column's, in angle.
      const ends = ease((s - c.from) / 3) * ease((c.to - s) / 6) * ease((SPAN - Math.abs(bearing)) / 0.2);
      const much = (step / r) * columns * 0.36 * c.light * ends;
      const phase = s * 0.55 + c.seed;
      const foot = base + 0.2 * (edge(s * 0.7) - 0.5);
      const slow = fine(s * 2.6), quick = fine(s * 8.5 + 500);
      for (let k = 0; k < 4; k++) {
        const thin = fine(s * 21 + k * 37 + 900), more = fine(s * 6.1 + k * 91 + 300);
        ray[k] = (0.36 + 1.1 * slow * more + 0.9 * quick * quick * thin) * (0.5 + 0.5 * Math.cos(phase - (k * TAU) / 4));
      }
      const tall = 0.6 + 0.5 * slow + 0.6 * quick * quick + 0.4 * edge(s * 0.45 + 77);
      const i0 = Math.floor(col), f = col - i0;
      const [k0, k1, k2, k3] = ray, near = 1 - f;
      // The first row above the lower edge.
      const low = foot / Math.hypot(foot, r);
      for (let part = 0; part < 2; part++) {
        const first = part ? green : 0, count = part ? violet : green;
        const drop = 80 / ((part ? 0.85 : 0.44) * tall), soft = part ? 1 / (1.1 * tall) : 1 / c.hem;
        for (let q = Math.max(0, Math.ceil(((low - LOW) / (HIGH - LOW)) * (count - 1))); q < count; q++) {
          const h = r * slope[first + q] - foot, a = h * drop;
          if (a >= 511) break;
          const rise = h * soft;
          const lit = 1.25 * much * fade[a | 0] * (rise >= 1 ? 1 : rise * rise * (3 - 2 * rise)), beside = lit * f, here = lit * near;
          const o = ((first + q) * width + i0) * 4;
          light[o] += here * k0;
          light[o + 1] += here * k1;
          light[o + 2] += here * k2;
          light[o + 3] += here * k3;
          light[o + 4] += beside * k0;
          light[o + 5] += beside * k1;
          light[o + 6] += beside * k2;
          light[o + 7] += beside * k3;
        }
      }
    }
    yield;
  }
  const out = new Uint8Array(light.length);
  for (let q = 0; q < rows; q++) {
    if (q % ROWS_AT_ONCE === ROWS_AT_ONCE - 1) yield;
    const v = q < green ? q / (green - 1) : (q - green) / (violet - 1);
    const gone = ease((1 - v) / 0.3);
    // Smoothed across, so neighbouring steps of the walk run together.
    for (let i = (q * width + 2) * 4, end = i + (width - 4) * 4; i < end; i++) {
      const l = (light[i] * 0.36 + (light[i - 4] + light[i + 4]) * 0.24 + (light[i - 8] + light[i + 8]) * 0.08) * gone;
      out[i] = Math.round(255 * Math.sqrt(l / (1 + l)));
    }
  }
  return out;
}

/** The strip's texels, four sets of rays in each. A byte holds the square root of the light, so the dark ends don't band. */
export function auroraStrip(): Uint8Array<ArrayBuffer> {
  const parts = drawStrip();
  for (;;) {
    const part = parts.next();
    if (part.done) return part.value;
  }
}

/** The one strip there is, kept for the next visit. */
let kept: Uint8Array<ArrayBuffer> | null = null;

/** Work the strip out ahead of `createAurora`, with a `pause` after each part, so a page that is running doesn't stop for it. */
export async function prepareAurora(pause: () => Promise<void>): Promise<void> {
  if (kept) return;
  const parts = drawStrip();
  for (;;) {
    const part = parts.next();
    if (part.done) kept = part.value;
    await pause();
    if (part.done) return;
  }
}

const swell = lattice(97), flare = lattice(131);

/** The light over a valley: how much the aurora shows, and what the four sets of rays give of it, at a time in seconds. */
export function auroraWeights(time: number, out: number[] = []): number[] {
  // The wave of brightness runs along the curtains, slower and faster, and always the same way.
  const wave = time * 0.13 + 2.5 * swell(time * 0.031);
  const much = 0.72 + 0.3 * swell(time * 0.017 + 9) + 0.75 * ease((flare(time * 0.041) - 0.66) / 0.3);
  for (let k = 0; k < 4; k++) out[k] = much * (0.16 + 1.15 * (0.5 + 0.5 * Math.cos(wave - (k * TAU) / 4)));
  return out;
}

export interface Aurora {
  readonly strip: THREE.DataTexture;
  /** The aurora's light toward `d` (a unit direction in the world, `up` its height, not below 0). */
  light(d: N, up: N, level0?: boolean): N;
  /**
   * Once a frame: the time in seconds, how dark it is and how thick the overcast is (0..1), and the light it gives at
   * most. Returns how much of that it gives now (1 is a bright night).
   */
  update(time: number, night: number, overcast: number, strength: number): number;
  dispose(): void;
}

/** Shared aurora sampling helper (level0 = true keeps shared-sky shaders identical across towns). */
export function auroraLight(tex: THREE.DataTexture, weights: N, drift: N, d: N, up: N, level0 = false): N {
  const { green, violet } = AURORA_STRIP, rows = green + violet;
  const north = d.y.mul(LEAN[1]).sub(d.z.mul(LEAN[0])).toVar();
  const bearing = d.x.div(length(vec2(d.x, north)).add(north).add(abs(d.x)).add(1e-6)).toVar();
  // The folds wander sideways and up and down, the same for a whole ray, so rays stay straight.
  const across = bearing.add(sin(bearing.mul(9).add(drift.x)).mul(0.012)).add(sin(bearing.mul(23).sub(drift.y)).mul(0.005));
  const height = d.y.mul(LEAN[0]).add(d.z.mul(LEAN[1])).add(sin(bearing.mul(7).add(drift.z)).mul(0.014));
  const u = across.mul(0.5 / SPAN).add(0.5).toVar();
  const v = clamp(height.sub(LOW).div(HIGH - LOW), 0, 1).toVar();
  const look = (first: number, count: number) => {
    const sample = texture(tex, vec2(u, v.mul((count - 1) / rows).add((first + 0.5) / rows)));
    const root = (level0 ? sample.level(0) : sample).toVar();
    return dot(root.mul(root), weights);
  };
  // Finer rays than the strip can hold, running along the curtains.
  const fine = ubNoise(vec2(bearing.mul(170).add(drift.w), drift.w.mul(0.9))).mul(0.7).add(0.65);
  const colour = vec3(0.05, 0.8, 0.6).mul(look(0, green)).add(vec3(0.5, 0.13, 0.96).mul(look(green, violet)));
  return colour.mul(fine).mul(smoothstep(0, 0.2, up));
}

export function createAurora(): Aurora {
  const { width, green, violet } = AURORA_STRIP, rows = green + violet;
  const strip = new THREE.DataTexture((kept ??= auroraStrip()), width, rows);
  strip.name = 'aurora';
  strip.minFilter = strip.magFilter = THREE.LinearFilter;
  strip.needsUpdate = true;
  const weights = uniform(new THREE.Vector4());
  /** Where the slow warps of the folds have got to, and the fine rays. */
  const drift = uniform(new THREE.Vector4());
  const now: number[] = [];
  return {
    strip,
    light(d, up, level0 = false) {
      return auroraLight(strip, weights, drift, d, up, level0);
    },
    update(time, night, overcast, strength) {
      // Squared: it waits until the glow of dusk has nearly gone.
      const shown = night * night * (1 - 0.85 * overcast);
      auroraWeights(time, now);
      weights.value.fromArray(now).multiplyScalar(shown * strength);
      drift.value.set((time * 0.05) % TAU, (time * 0.083) % TAU, (time * 0.061) % TAU, (time * 0.32) % 2560);
      return ((now[0] + now[1] + now[2] + now[3]) / 4) * shown;
    },
    dispose: () => strip.dispose(),
  };
}
