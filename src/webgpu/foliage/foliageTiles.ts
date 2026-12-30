/**
 * The pictures plants are made of, as layers of one texture: barks (which repeat) and leaf sprays (which don't).
 *
 * The hyper foliage libraries keep a texture set per species, so every species is a material and a pipeline. Here each
 * picture is a layer, a vertex names its layer, and one material draws every plant. `bakeFoliageTiles` paints the
 * layers on the CPU, only the ones a place's plants use.
 */
import * as THREE from 'three/webgpu';
import { allAtOnce, named, type Steps } from '../../core/steps';
import { tileFbmGrid } from '../core/tex';
import { biomeBuilders } from './hyperBiomes';
import { dilateAlphaBleed, hyperTexturePainters } from './hyperTextures';

const { bakeBark, bakeUndergrowthTileRaw, drawTwig, drawLeaf, heightToNormal, makeRng } = hyperTexturePainters;
const { bakeBiomeBark, bakeBiomeTile } = biomeBuilders;

/** Every tile there is. */
export const FOLIAGE_TILES = [
  'bark-oak', 'bark-birch', 'bark-fir', 'bark-maple', 'bark-palm', 'bark-pine', 'bark-snag', 'bark-aspen', 'rock', 'wood-end',
  'hedge', 'oak', 'birch', 'maple', 'shrub', 'blossom', 'bough', 'larch', 'pine', 'fern', 'flowers', 'blade', 'groundcover',
  'palm', 'fanPalm', 'palmSkirt', 'tropical', 'agave', 'sagebrush',
] as const;
export type FoliageTile = (typeof FOLIAGE_TILES)[number];
/** Barks, rock and cut wood fill their layer and repeat, as a clipped hedge's face does; the rest are cut-outs. */
export const isSolidTile = (t: FoliageTile): boolean => t === 'rock' || t === 'wood-end' || t === 'hedge' || t.startsWith('bark-');

/**
 * One layer: colour with its cut-out in alpha, and the surface (normal x, y; how much light comes through; 255), empty
 * where it was painted without.
 */
export interface FoliageTileImage { color: Uint8Array; surface: Uint8Array }
/** What a painter is asked for: how many pixels a side, and whether the surface too. */
interface Ask { size: number; relief: boolean }

type Rgb = readonly [number, number, number];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const step = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const bytes = (t: THREE.DataTexture) => t.image.data as Uint8Array;

const FLAT = new Uint8Array(0);

function surfaceOf(normal: Uint8Array, data: Uint8Array | null): Uint8Array {
  const out = new Uint8Array(normal.length);
  for (let i = 0; i < normal.length; i += 4) {
    out[i] = normal[i];
    out[i + 1] = normal[i + 1];
    out[i + 2] = data ? data[i] : 0;
    out[i + 3] = 255;
  }
  return out;
}

// ---- Wood and rock

function* wood({ size, relief }: Ask, seed: number, strength: number, paint: (u: number, v: number, idx: number, out: [number, number, number]) => number): Steps<FoliageTileImage> {
  const color = new Uint8Array(size * size * 4), height = new Float32Array(size * size);
  const grainGrid = tileFbmGrid(size, 20, 2, seed);
  yield 'bark';
  const c: [number, number, number] = [0, 0, 0];
  for (let y = 0; y < size; y++) {
    if (y % 8 === 7) yield 'bark';
    const v = y / size, row = y * size;
    for (let x = 0; x < size; x++) {
      const u = x / size, idx = row + x, o = idx * 4;
      height[idx] = paint(u, v, idx, c);
      const grain = 0.93 + 0.14 * grainGrid[idx];
      for (let k = 0; k < 3; k++) color[o + k] = Math.max(0, Math.min(255, c[k] * grain));
      color[o + 3] = 255;
    }
  }
  return { color, surface: relief ? surfaceOf(heightToNormal(height, size, strength, true), null) : FLAT };
}

/** Bark in long plates: `across` × `up` of them, dark in the cracks between. */
function* plates(ask: Ask, seed: number, across: number, up: number, dark: Rgb, light: Rgb, crack: number): Steps<FoliageTileImage> {
  const rng = makeRng(seed), at = Array.from({ length: across * up }, () => [rng(), rng(), rng()] as const);
  const warpGrid = tileFbmGrid(ask.size, 6, 2, seed + 3);
  yield 'bark';
  const toneGrid = tileFbmGrid(ask.size, 9, 2, seed + 5);
  yield 'bark';
  return yield* wood(ask, seed, 4, (u, v, idx, c) => {
    const warp = (warpGrid[idx] - 0.5) * 0.7, gx = u * across + warp, gy = v * up;
    let near = 9, next = 9, tone = 0;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const cx = Math.floor(gx) + i, cy = Math.floor(gy) + j, p = at[(((cy % up) + up) % up) * across + (((cx % across) + across) % across)];
        const d = Math.hypot(gx - cx - 0.2 - 0.6 * p[0], (gy - cy - 0.2 - 0.6 * p[1]) * 0.55);
        if (d < near) { next = near; near = d; tone = p[2]; } else if (d < next) next = d;
      }
    }
    const open = step(0, crack, next - near), l = (0.8 + 0.2 * tone) * mix(0.9, 1.06, toneGrid[idx]);
    for (let k = 0; k < 3; k++) c[k] = 255 * mix(dark[k], light[k] * l, open);
    return open * (0.7 + 0.3 * (1 - near));
  });
}

/** Grey rock: broad facets, a few cracks, lichen. */
function* bakeRock(ask: Ask): Steps<FoliageTileImage> {
  const broadG = tileFbmGrid(ask.size, 3, 4, 1211);
  yield 'bark';
  const fineG = tileFbmGrid(ask.size, 11, 3, 1213);
  yield 'bark';
  const crackG = tileFbmGrid(ask.size, 4, 2, 1219);
  yield 'bark';
  const lichenG = tileFbmGrid(ask.size, 6, 3, 1217);
  yield 'bark';
  return yield* wood(ask, 1201, 4, (_u, _v, idx, c) => {
    const broad = broadG[idx], fine = fineG[idx], crack = Math.abs(crackG[idx] - 0.5) * 2;
    const split = step(0, 0.05, crack), lichen = step(0.6, 0.78, lichenG[idx]);
    const l = mix(122, 168, broad * 0.6 + fine * 0.4) * mix(0.93, 1, split);
    c[0] = mix(l * 1.01, 158, lichen * 0.3); c[1] = mix(l, 160, lichen * 0.3); c[2] = mix(l * 0.96, 132, lichen * 0.3);
    return broad * 0.5 + fine * 0.3 + split * 0.05;
  });
}
/** Aspen: chalk white with dark eyes and scars. */
function* bakeAspen(ask: Ask): Steps<FoliageTileImage> {
  const cloudG = tileFbmGrid(ask.size, 4, 3, 1303);
  yield 'bark';
  const scarG = tileFbmGrid(ask.size, 9, 2, 1307);
  yield 'bark';
  return yield* wood(ask, 1301, 3, (u, v, idx, c) => {
    const cloud = cloudG[idx];
    let dark = 0;
    for (let k = 0; k < 7; k++) {
      const cu = (k * 0.381 + 0.13) % 1, cv = (k * 0.618 + 0.09) % 1;
      const du = Math.abs(((u - cu + 1.5) % 1) - 0.5), dv = Math.abs(((v - cv + 1.5) % 1) - 0.5);
      const eye = 1 - step(0.5, 1, Math.hypot(du / 0.085, dv / 0.026));
      const brow = 1 - step(0.4, 1, Math.hypot(du / 0.16, (dv - 0.016 - du * 0.22) / 0.008));
      dark = Math.max(dark, eye, brow * 0.7);
    }
    dark = Math.max(dark, step(0.66, 0.8, scarG[idx]) * 0.35);
    const l = mix(198, 232, cloud);
    c[0] = mix(l, 44, dark); c[1] = mix(l * 0.985, 40, dark); c[2] = mix(l * 0.93, 36, dark);
    return 0.6 - dark * 0.5 + cloud * 0.2;
  });
}
/** The sawn end of a log. */
function* bakeWoodEnd(ask: Ask): Steps<FoliageTileImage> {
  const warpG = tileFbmGrid(ask.size, 4, 2, 1403);
  yield 'bark';
  return yield* wood(ask, 1401, 2, (u, v, idx, c) => {
    const r = Math.hypot(u - 0.5, v - 0.5) * 2 + (warpG[idx] - 0.5) * 0.12;
    const ring = 0.5 + 0.5 * Math.sin(r * 46), bark = step(0.86, 0.94, r);
    c[0] = mix(mix(176, 214, ring), 70, bark); c[1] = mix(mix(132, 170, ring), 50, bark); c[2] = mix(mix(82, 112, ring), 36, bark);
    return ring * 0.3;
  });
}

// ---- Leaves

/** A sheet to paint leaves on, back to front. */
class Sheet {
  readonly color: Uint8Array;
  readonly data: Uint8Array;
  readonly height: Float32Array;
  readonly size: number;
  private readonly relief: boolean;
  constructor({ size, relief }: Ask) {
    this.size = size;
    this.relief = relief;
    this.color = new Uint8Array(size * size * 4);
    this.data = new Uint8Array(size * size * 4).fill(255);
    this.height = new Float32Array(size * size);
  }
  /** A tapering stroke, all in fractions of the sheet: a needle, a stem, a blade of grass. */
  stroke(x0: number, y0: number, x1: number, y1: number, w0: number, w1: number, from: Rgb, to: Rgb, bow = 0): void {
    const s = this.size, dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1e-9, l = Math.sqrt(l2), pad = Math.max(w0, w1) + Math.abs(bow) + 1.5 / s;
    for (let y = Math.max(0, Math.floor((Math.min(y0, y1) - pad) * s)); y <= Math.min(s - 1, (Math.max(y0, y1) + pad) * s); y++) {
      for (let x = Math.max(0, Math.floor((Math.min(x0, x1) - pad) * s)); x <= Math.min(s - 1, (Math.max(x0, x1) + pad) * s); x++) {
        const px = (x + 0.5) / s - x0, py = (y + 0.5) / s - y0, t = Math.max(0, Math.min(1, (px * dx + py * dy) / l2));
        const side = (px * dy - py * dx) / l - bow * 4 * t * (1 - t), along = t > 0 && t < 1 ? 0 : Math.hypot(px - dx * t, py - dy * t);
        const half = mix(w0, w1, t), a = Math.max(0, Math.min(1, (half - Math.max(Math.abs(side), along)) * s + 0.6));
        if (a <= 0) continue;
        const i = y * s + x, o = i * 4, round = 1 - 0.3 * Math.min(1, Math.abs(side) / Math.max(half, 1e-5));
        for (let k = 0; k < 3; k++) this.color[o + k] = mix(this.color[o + k], Math.min(1, mix(from[k], to[k], t) * round) * 255, a);
        this.color[o + 3] = Math.max(this.color[o + 3], a * 255);
        this.height[i] = mix(this.height[i], 0.4 + 0.6 * round, a);
      }
    }
  }
  leaf(p: Omit<Parameters<typeof drawLeaf>[4], 'cx' | 'cy' | 'length' | 'width'> & { x: number; y: number; length: number; width: number }): void {
    const s = this.size;
    drawLeaf(this.color, this.height, this.data, s, { ...p, cx: p.x * s, cy: p.y * s, length: p.length * s, width: p.width * s });
  }
  twig(x0: number, y0: number, x1: number, y1: number, w: number): void {
    const s = this.size;
    drawTwig(this.color, this.height, this.data, s, x0 * s, y0 * s, x1 * s, y1 * s, w * s, w * s * 0.5, [96, 74, 52]);
  }
  /** Leaf colour carried out past its edge (so the small mips don't darken), the edge itself left clear. */
  *done(height = 3.5): Steps<FoliageTileImage> {
    yield 'leaves';
    const s = this.size, edge = Math.max(1, Math.round(s * 0.012));
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) if (x < edge || y < edge || x >= s - edge || y >= s - edge) this.color[(y * s + x) * 4 + 3] = 0;
    dilateAlphaBleed(this.color, s, 16, 20);
    if (!this.relief) return { color: this.color, surface: FLAT };
    yield 'edges';
    return { color: this.color, surface: surfaceOf(heightToNormal(this.height, s, height, false), this.data) };
  }
}

interface Cluster { shape: 'oak' | 'birch' | 'maple' | 'shrub'; leaves: number; length: number; width: number; dark: Rgb; light: Rgb; seed: number }
/** A round spray of small leaves, dark at the back and bright in front. */
function* spray(sheet: Sheet, c: Cluster, reach = 0.4): Steps<void> {
  const rng = makeRng(c.seed);
  for (let k = 0; k < 9; k++) { const a = (k / 9) * Math.PI * 2 + rng(); sheet.twig(0.5, 0.5, 0.5 + Math.cos(a) * reach * 0.75, 0.5 + Math.sin(a) * reach * 0.75, 0.006); }
  for (let k = 0; k < c.leaves; k++) {
    if (k % 8 === 0) yield 'leaves';
    const f = k / c.leaves, a = k * 2.39996 + rng() * 0.5;
    // The back layers reach furthest: a ragged edge, a full middle.
    const out = reach * Math.sqrt((k * 0.754877) % 1) * mix(1.02, 0.8, f) * (k % 9 === 4 ? 0.15 : 1), turn = a + (rng() - 0.5) * 1.5, l = c.length * (0.8 + rng() * 0.4);
    const lit = mix(0.42, 1, Math.pow(f, 0.8)) * (0.9 + rng() * 0.2), warm = rng();
    const tip = c.light.map((v, i) => v * (i === 0 ? 0.92 + 0.16 * warm : 1)) as [number, number, number];
    sheet.leaf({
      x: 0.5 + Math.cos(a) * out - Math.cos(turn) * l * 0.5, y: 0.5 + Math.sin(a) * out - Math.sin(turn) * l * 0.5, angle: turn, length: l, width: l * c.width, shape: c.shape,
      baseRgb: c.dark.map((v, i) => mix(v, c.light[i], 0.35)) as [number, number, number], tipRgb: tip, veinRgb: tip.map((v) => Math.min(1, v * 1.14)) as [number, number, number], aoMul: lit,
    });
  }
}
const CLUSTERS: Readonly<Record<'oak' | 'birch' | 'maple' | 'shrub', Cluster>> = {
  oak: { shape: 'oak', leaves: 150, length: 0.15, width: 0.5, dark: [0.21, 0.4, 0.15], light: [0.46, 0.7, 0.29], seed: 401 },
  birch: { shape: 'birch', leaves: 130, length: 0.12, width: 0.74, dark: [0.28, 0.48, 0.18], light: [0.58, 0.8, 0.36], seed: 409 },
  maple: { shape: 'maple', leaves: 120, length: 0.145, width: 0.95, dark: [0.2, 0.4, 0.15], light: [0.43, 0.7, 0.29], seed: 419 },
  shrub: { shape: 'shrub', leaves: 170, length: 0.12, width: 0.52, dark: [0.18, 0.34, 0.12], light: [0.42, 0.64, 0.25], seed: 421 },
};
function* bakeCluster(ask: Ask, c: Cluster): Steps<FoliageTileImage> {
  const sheet = new Sheet(ask);
  yield* spray(sheet, c);
  return yield* sheet.done();
}

/** A clipped hedge's face: leaves edge to edge. It repeats, so leaves that cross one side come in at the other. */
function* bakeHedge(ask: Ask): Steps<FoliageTileImage> {
  const { size } = ask, sheet = new Sheet(ask), rng = makeRng(431), c = CLUSTERS.shrub;
  for (let i = 0; i < size * size; i++) { sheet.color.set([28, 48, 20, 255], i * 4); }
  for (let k = 0; k < 420; k++) {
    if (k % 8 === 0) yield 'leaves';
    const f = k / 420, x = rng(), y = rng(), turn = rng() * 6.28, l = 0.1 + rng() * 0.05, lit = mix(0.45, 1, f) * (0.9 + rng() * 0.2);
    for (const ox of [-1, 0, 1]) for (const oy of [-1, 0, 1]) {
      if (x + ox < -0.2 || x + ox > 1.2 || y + oy < -0.2 || y + oy > 1.2) continue;
      sheet.leaf({ x: x + ox, y: y + oy, angle: turn, length: l, width: l * 0.55, shape: 'shrub', baseRgb: [...c.dark], tipRgb: [...c.light], veinRgb: [...c.light], aoMul: lit });
    }
  }
  // `drawLeaf` keeps off the outermost pixels: copy their neighbours over them.
  for (let i = 0; i < size; i++) for (const [a, b] of [[i, i + size], [(size - 1) * size + i, (size - 2) * size + i], [i * size, i * size + 1], [i * size + size - 1, i * size + size - 2]]) sheet.color.copyWithin(a * 4, b * 4, b * 4 + 4);
  for (let i = 3; i < sheet.color.length; i += 4) sheet.color[i] = 255;
  yield 'edges';
  return { color: sheet.color, surface: ask.relief ? surfaceOf(heightToNormal(sheet.height, size, 3.5, true), sheet.data) : FLAT };
}

/** Leaf spray under heads of five-petalled flowers. The petals are pale, so an instance's tint colours them. */
function* bakeBlossom(ask: Ask): Steps<FoliageTileImage> {
  const sheet = new Sheet(ask), rng = makeRng(9907);
  yield* spray(sheet, { ...CLUSTERS.shrub, leaves: 60, length: 0.15 }, 0.41);
  for (let k = 0; k < 46; k++) {
    if (k % 8 === 0) yield 'leaves';
    const a = k * 2.39996, d = 0.39 * Math.sqrt((k + 0.4) / 46), x = 0.5 + Math.cos(a) * d, y = 0.5 + Math.sin(a) * d, turn = rng() * 6.28, r = 0.052 + rng() * 0.018;
    for (let p = 0; p < 5; p++) {
      sheet.leaf({ x, y, angle: turn + (p / 5) * Math.PI * 2, length: r, width: r * 0.7, shape: 'petal', baseRgb: [0.8, 0.72, 0.7], tipRgb: [1, 0.98, 0.96], veinRgb: [0.86, 0.8, 0.78], aoMul: 0.8 + 0.2 * rng() });
    }
  }
  return yield* sheet.done();
}

/** A conifer's bough from above, trunk end at v = 0: side twigs swept forward, thick with needles. */
function* bakeBough(ask: Ask, dark: Rgb, light: Rgb, seed: number, thin: number): Steps<FoliageTileImage> {
  const sheet = new Sheet(ask), rng = makeRng(seed);
  const needles = (x0: number, y0: number, x1: number, y1: number, long: number, shade: number) => {
    const l = Math.hypot(x1 - x0, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0), n = Math.max(3, Math.round((l * thin) / 0.0125));
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = mix(x0, x1, t), y = mix(y0, y1, t), end = long * mix(1, 0.62, t);
      for (const s of [-1, 1]) {
        const at = a + s * (0.72 + rng() * 0.35) * mix(1, 0.6, t), lit = shade * (0.82 + rng() * 0.3) * mix(0.8, 1.08, t);
        const tip = light.map((v, k) => mix(dark[k], v, 0.45 + 0.55 * t) * lit) as unknown as Rgb;
        sheet.stroke(x, y, x + Math.cos(at) * end, y + Math.sin(at) * end, 0.0062, 0.0036, dark.map((v) => v * lit) as unknown as Rgb, tip);
      }
    }
  };
  // Widest a third of the way out, then in to the tip.
  const wide = (t: number) => 0.44 * Math.min(1, 0.45 + t * 1.8) * Math.pow(1 - t, 0.72) + 0.03;
  for (let i = 0; i < 13; i++) {
    yield 'leaves';
    const t = i / 13, y = 0.03 + t * 0.9;
    for (const s of [-1, 1]) {
      const l = wide(t) * (0.9 + rng() * 0.2), up = 0.42 + rng() * 0.16, x1 = 0.5 + s * l, y1 = Math.min(0.97, y + l * up);
      sheet.stroke(0.5, y, x1, y1, 0.006, 0.002, [0.27, 0.19, 0.12], [0.24, 0.24, 0.13]);
      needles(0.5, y, x1, y1, 0.062, 0.74 + 0.26 * rng());
    }
  }
  sheet.stroke(0.5, 0, 0.5, 0.95, 0.01, 0.003, [0.3, 0.21, 0.14], [0.26, 0.25, 0.14]);
  needles(0.5, 0.1, 0.5, 0.95, 0.05, 0.8);
  return yield* sheet.done(2.5);
}

/** Bursts of long pine needles. */
function* bakeNeedles(ask: Ask): Steps<FoliageTileImage> {
  const sheet = new Sheet(ask), rng = makeRng(443), dark: Rgb = [0.2, 0.39, 0.2], light: Rgb = [0.49, 0.73, 0.4];
  for (let k = 0; k < 30; k++) {
    if (k % 2 === 0) yield 'leaves';
    const f = k / 30, a = k * 2.39996, d = 0.3 * Math.sqrt(((k * 0.618) % 1)), x = 0.5 + Math.cos(a) * d, y = 0.5 + Math.sin(a) * d, lit = mix(0.5, 1, f);
    if (k % 3 === 0) sheet.twig(0.5, 0.5, x, y, 0.007);
    for (let i = 0; i < 30; i++) {
      const at = (i / 30) * Math.PI * 2 + rng() * 0.2, l = 0.11 + rng() * 0.05, tip = light.map((v) => v * lit * (0.86 + rng() * 0.24)) as unknown as Rgb;
      sheet.stroke(x, y, x + Math.cos(at) * l, y + Math.sin(at) * l, 0.0058, 0.0034, dark.map((v) => v * lit) as unknown as Rgb, tip);
    }
  }
  return yield* sheet.done(2.5);
}

/** One arching frond, root at v = 0. */
function* bakeFrond(ask: Ask): Steps<FoliageTileImage> {
  const sheet = new Sheet(ask), rng = makeRng(449);
  sheet.stroke(0.5, 0.01, 0.5, 0.97, 0.011, 0.004, [0.3, 0.32, 0.14], [0.4, 0.52, 0.2]);
  for (let i = 0; i < 24; i++) {
    if (i % 4 === 0) yield 'leaves';
    const t = i / 24, y = 0.07 + t * 0.89, l = 0.43 * Math.min(1, 0.4 + t * 3) * Math.pow(1 - t, 0.75) + 0.02;
    for (const s of [-1, 1]) {
      const lit = 0.8 + rng() * 0.28;
      sheet.leaf({ x: 0.5, y, angle: s > 0 ? 0.32 : Math.PI - 0.32, length: l, width: 0.036, shape: 'shrub', baseRgb: [0.22 * lit, 0.44 * lit, 0.17 * lit], tipRgb: [0.45 * lit, 0.76 * lit, 0.31 * lit], veinRgb: [0.5 * lit, 0.78 * lit, 0.34 * lit], aoMul: 1 });
    }
  }
  return yield* sheet.done();
}

/** A tuft of grass, root at v = 0, leaning out from the middle. */
function* blades(sheet: Sheet, count: number, tall: number, seed: number): Steps<void> {
  const rng = makeRng(seed);
  for (let k = 0; k < count; k++) {
    if (k % 6 === 5) yield 'leaves';
    const f = k / count, side = ((k * 0.618) % 1) * 2 - 1, x = 0.5 + side * 0.26, h = tall * (0.62 + rng() * 0.38) * (1 - 0.35 * side * side), lit = mix(0.62, 1.02, f) * (0.92 + rng() * 0.16);
    const from: Rgb = [0.27 * lit, 0.52 * lit, 0.2 * lit], to: Rgb = [0.55 * lit, 0.86 * lit, 0.38 * lit];
    sheet.stroke(x, 0.015, x + side * 0.24 + (rng() - 0.5) * 0.1, 0.015 + h, 0.0115, 0.003, from, to, -side * 0.035);
  }
}
function* bakeBlades(ask: Ask): Steps<FoliageTileImage> {
  const sheet = new Sheet(ask);
  yield* blades(sheet, 42, 0.94, 8803);
  return yield* sheet.done(2.4);
}
/** Meadow flowers on their stems. The petals are pale, so an instance's tint colours them. */
function* bakeFlowers(ask: Ask): Steps<FoliageTileImage> {
  const sheet = new Sheet(ask), rng = makeRng(8807);
  yield* blades(sheet, 26, 0.52, 8809);
  for (let k = 0; k < 11; k++) {
    if (k % 3 === 0) yield 'leaves';
    const side = ((k * 0.618 + 0.3) % 1) * 2 - 1, x = 0.5 + side * 0.36, y = 0.5 + ((k * 0.414) % 1) * 0.36, r = 0.05 + rng() * 0.02, turn = rng() * 6;
    sheet.stroke(0.5 + side * 0.14, 0.02, x, y, 0.007, 0.004, [0.26, 0.38, 0.13], [0.42, 0.56, 0.22], -side * 0.03);
    for (let p = 0; p < 7; p++) sheet.leaf({ x, y, angle: turn + (p / 7) * Math.PI * 2, length: r, width: r * 0.62, shape: 'petal', baseRgb: [0.86, 0.8, 0.78], tipRgb: [1, 0.98, 0.96], veinRgb: [0.9, 0.86, 0.84], aoMul: 0.9 + 0.1 * rng() });
    sheet.stroke(x - 0.001, y, x + 0.001, y, r * 0.3, r * 0.3, [0.92, 0.68, 0.16], [0.92, 0.68, 0.16]);
  }
  return yield* sheet.done(2.4);
}

/** A hyper foliage tile, lifted to the brightness of the ones painted here, and clear at its edges. */
function* borrowed(painted: Steps<{ albedo: Uint8Array; normal: Uint8Array; data: Uint8Array }>, { size, relief }: Ask, gain: number, red = 1): Steps<FoliageTileImage> {
  const raw = yield* painted;
  yield 'normals';
  const color = new Uint8Array(raw.albedo), edge = Math.max(1, Math.round(size * 0.012));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const o = (y * size + x) * 4;
      for (let k = 0; k < 3; k++) color[o + k] = Math.min(255, color[o + k] * gain * (k ? 1 : red));
      if (x < edge || y < edge || x >= size - edge || y >= size - edge) color[o + 3] = 0;
    }
  }
  return { color, surface: relief ? surfaceOf(raw.normal, raw.data) : FLAT };
}

function* bark(painted: Steps<{ albedo: THREE.DataTexture; normal: THREE.DataTexture }>, { relief }: Ask, gain: number): Steps<FoliageTileImage> {
  const set = yield* painted;
  yield 'normals';
  return { color: bytes(set.albedo).map((v, i) => (i % 4 === 3 ? 255 : Math.min(255, v * gain))), surface: relief ? surfaceOf(bytes(set.normal), null) : FLAT };
}

function bakeTile(t: FoliageTile, ask: Ask): Steps<FoliageTileImage> {
  const { size } = ask;
  switch (t) {
    case 'bark-oak': return plates(ask, 1501, 9, 3, [0.29, 0.22, 0.16], [0.61, 0.5, 0.39], 0.28);
    case 'bark-birch': return bark(bakeBark('birch', size), ask, 1.2);
    case 'bark-fir': return plates(ask, 1511, 8, 4, [0.3, 0.22, 0.17], [0.56, 0.44, 0.35], 0.22);
    case 'bark-maple': return plates(ask, 1523, 10, 3, [0.3, 0.26, 0.21], [0.59, 0.52, 0.44], 0.24);
    case 'bark-pine': return plates(ask, 1531, 7, 3, [0.32, 0.21, 0.14], [0.69, 0.47, 0.32], 0.26);
    case 'bark-palm': return bark(bakeBiomeBark('palm', size), ask, 1.25);
    case 'bark-snag': return bark(bakeBiomeBark('snag', size), ask, 1.7);
    case 'bark-aspen': return bakeAspen(ask);
    case 'rock': return bakeRock(ask);
    case 'wood-end': return bakeWoodEnd(ask);
    case 'hedge': return bakeHedge(ask);
    case 'oak': case 'birch': case 'maple': case 'shrub': return bakeCluster(ask, CLUSTERS[t]);
    case 'blossom': return bakeBlossom(ask);
    case 'bough': return bakeBough(ask, [0.2, 0.39, 0.22], [0.51, 0.75, 0.42], 457, 1);
    case 'larch': return bakeBough(ask, [0.42, 0.56, 0.22], [0.76, 0.88, 0.42], 461, 0.8);
    case 'pine': return bakeNeedles(ask);
    case 'fern': return bakeFrond(ask);
    case 'flowers': return bakeFlowers(ask);
    case 'blade': return bakeBlades(ask);
    case 'groundcover': return borrowed(bakeUndergrowthTileRaw(t, size), ask, 1.5);
    case 'palm': case 'fanPalm': return borrowed(bakeBiomeTile(t, size), ask, 1.5, 0.86);
    default: return borrowed(bakeBiomeTile(t, size), ask, t === 'palmSkirt' ? 1.15 : 1.45);
  }
}

/** Paint `tiles` at `size`² each. Deterministic. */
export function bakeFoliageTiles(tiles: readonly FoliageTile[] = FOLIAGE_TILES, size = 256): Map<FoliageTile, FoliageTileImage> {
  return allAtOnce(foliageTileSteps(tiles, { size }));
}

/**
 * Tiles painted before, to hand to the next field that wants them (`FoliageFieldOptions.painted`): painting takes a
 * second, and a game's places share most of theirs. It keeps one size, the last asked for: about 0.5 MB a tile at 256²
 * in relief, 0.06 MB at 128² without.
 */
export class PaintedFoliageTiles {
  private readonly images = new Map<FoliageTile, FoliageTileImage>();
  private size = 0;
  private relief = false;

  /** The tile as painted for this size, if it was. */
  get(tile: FoliageTile, size: number, relief: boolean): FoliageTileImage | undefined {
    return size === this.size && relief === this.relief ? this.images.get(tile) : undefined;
  }

  keep(tile: FoliageTile, size: number, relief: boolean, image: FoliageTileImage): void {
    if (size !== this.size || relief !== this.relief) this.images.clear();
    this.size = size;
    this.relief = relief;
    this.images.set(tile, image);
  }
}

/** {@link bakeFoliageTiles} in small steps; without `relief` no surfaces, and only what `painted` doesn't have. */
export function* foliageTileSteps(tiles: readonly FoliageTile[], o: { size: number; relief?: boolean; painted?: PaintedFoliageTiles }): Steps<Map<FoliageTile, FoliageTileImage>> {
  const { size, relief = true, painted } = o, out = new Map<FoliageTile, FoliageTileImage>();
  for (const t of tiles) {
    let image = painted?.get(t, size, relief);
    if (!image) {
      image = yield* named(`painting ${t}`, bakeTile(t, { size, relief }));
      painted?.keep(t, size, relief, image);
      yield `painting ${t}`;
    }
    out.set(t, image);
  }
  return out;
}

export interface FoliageTileTextures {
  /** The layer a tile is in. */
  layer: ReadonlyMap<FoliageTile, number>;
  color: THREE.DataArrayTexture;
  /** Null when the field was asked to do without. */
  surface: THREE.DataArrayTexture | null;
  bytes: number;
  dispose(): void;
}

/** Stack the painted tiles into array textures, solid ones first. */
export function buildFoliageTileTextures(images: ReadonlyMap<FoliageTile, FoliageTileImage>, opts: { surface?: boolean; anisotropy?: number } = {}): FoliageTileTextures {
  const tiles = [...images.keys()].sort((a, b) => Number(isSolidTile(b)) - Number(isSolidTile(a)) || FOLIAGE_TILES.indexOf(a) - FOLIAGE_TILES.indexOf(b));
  const size = Math.round(Math.sqrt(images.get(tiles[0])!.color.length / 4));
  const stack = (pick: (i: FoliageTileImage) => Uint8Array, srgb: boolean, name: string) => {
    const data = new Uint8Array(size * size * 4 * tiles.length);
    tiles.forEach((t, i) => data.set(pick(images.get(t)!), i * size * size * 4));
    const tex = new THREE.DataArrayTexture(data, size, size, tiles.length);
    tex.name = name;
    tex.format = THREE.RGBAFormat;
    tex.type = THREE.UnsignedByteType;
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = opts.anisotropy ?? 2;
    tex.needsUpdate = true;
    return tex;
  };
  const color = stack((i) => i.color, true, 'foliage: colour');
  const surface = opts.surface === false ? null : stack((i) => i.surface, false, 'foliage: surface');
  return {
    layer: new Map(tiles.map((t, i) => [t, i])),
    color,
    surface,
    bytes: Math.round(size * size * 4 * tiles.length * (4 / 3) * (surface ? 2 : 1)),
    dispose() { color.dispose(); surface?.dispose(); },
  };
}
