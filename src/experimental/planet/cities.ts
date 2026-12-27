/**
 * Towns: where people would live, by water, on low and mild land. Each lies in a cell of a wide lattice of its own, with
 * its own size and its streets turned its own way, so that a glow seen from orbit comes apart into quarters, avenues,
 * streets and single lamps on the way down. The numbers of a town are to be had on the CPU, too (`townNear`).
 */
import { abs, clamp, cross, dot, exp, float, floor, Fn, fract, int, length, max, min, mix, normalize, smoothstep, sqrt, uint, vec2, vec3, vec4 } from 'three/tsl';
import { FREQUENCY, latticeBases, latticeIndex, LATTICES, PLANET_RADIUS, smooth, type LatticeName, type Place } from './shape';
import { noiseAt, type Bases, type LandNodes } from './shapeNodes';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Four even numbers from a cell of a lattice. */
const cellHash: N = /* @__PURE__ */ (Fn as N)(([cell]: [N]) => {
  const c = cell.toIVec3(), mask = int(0xffff);
  const h = uint(c.x.bitAnd(mask)).mul(uint(0x9e3779b1)).bitXor(uint(c.y.bitAnd(mask)).mul(uint(0x85ebca6b))).bitXor(uint(c.z.bitAnd(mask)).mul(uint(0xc2b2ae35))).toVar();
  h.assign(h.bitXor(h.shiftRight(uint(15))).mul(uint(0x2c1b3c6d)));
  h.assign(h.bitXor(h.shiftRight(uint(12))).mul(uint(0x297a2d39)));
  const a = h.bitXor(h.shiftRight(uint(15))).toVar(), b = a.mul(uint(0x2545f491)).toVar(), low = uint(0xffff);
  return vec4(float(a.bitAnd(low)), float(a.shiftRight(uint(16))), float(b.bitAnd(low)), float(b.shiftRight(uint(16)))).div(65536);
}).setLayout({ name: 'planetTown', type: 'vec4', inputs: [{ name: 'cell', type: 'vec3' }] });
function hash4(x: number, y: number, z: number): [number, number, number, number] {
  let h = Math.imul(x & 0xffff, 0x9e3779b1) ^ Math.imul(y & 0xffff, 0x85ebca6b) ^ Math.imul(z & 0xffff, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  const a = (h ^ (h >>> 15)) >>> 0, b = Math.imul(a, 0x2545f491) >>> 0;
  return [(a & 0xffff) / 65536, (a >>> 16) / 65536, (b & 0xffff) / 65536, (b >>> 16) / 65536];
}

/** The two lattices of towns: how wide a town is at least and at most, metres, and the share of cells without one. */
const SIZES = { cities: [7000, 26000, 0.3], towns: [1100, 4200, 0.2] } as const;

export interface Town {
  /** The way to its middle from the planet's (unit), and its radius in metres. */
  x: number;
  y: number;
  z: number;
  radius: number;
  /** How far its streets are turned from east, radians. */
  turn: number;
}
/** Streets lie this far apart, the lots along them half as far, metres; every sixth street is wide. */
export const BLOCK = 130;
const cells = new Float32Array(LATTICES * 4), parts = new Float32Array(LATTICES * 4);
/** The nearest city or town to a place, whether or not the land there would have it. */
export function townNear(ux: number, uy: number, uz: number, kind: 'cities' | 'towns'): Town | null {
  const [least, most, none] = SIZES[kind], i = latticeIndex(kind), size = 1 / FREQUENCY[i * 3];
  latticeBases(ux * PLANET_RADIUS, uy * PLANET_RADIUS, uz * PLANET_RADIUS, cells, parts);
  const f = [0, 1, 2].map((c) => parts[i * 4 + c]), at = [0, 1, 2].map((c) => cells[i * 4 + c]);
  let best: Town | null = null, near = Infinity;
  for (let k = 0; k < 8; k++) {
    const o = [k & 1, (k >> 1) & 1, k >> 2].map((b, c) => (b ? (f[c] > 0.5 ? 1 : -1) : 0)), h = hash4(at[0] + o[0], at[1] + o[1], at[2] + o[2]);
    if (h[3] < none) continue;
    // The pattern is one in space: a middle within half a cell of the ground is moved straight down, or up, to it.
    const x = ux * PLANET_RADIUS + (o[0] + 0.2 + 0.6 * h[0] - f[0]) * size, y = uy * PLANET_RADIUS + (o[1] + 0.2 + 0.6 * h[1] - f[1]) * size, z = uz * PLANET_RADIUS + (o[2] + 0.2 + 0.6 * h[2] - f[2]) * size;
    const from = Math.hypot(x, y, z), l = 1 / from;
    if (Math.abs(from - PLANET_RADIUS) > size / 2) continue;
    const far = Math.hypot(x * l - ux, y * l - uy, z * l - uz) * PLANET_RADIUS, radius = least + (most - least) * ((h[3] - none) / (1 - none)) ** 3;
    if (far / radius >= near) continue;
    near = far / radius;
    best = { x: x * l, y: y * l, z: z * l, radius, turn: (h[0] + h[1]) * 9.4 };
  }
  return best;
}

/** How much people want to live there (0 to about 1.2), and how closely they have built `d` radii from a town's middle. */
export function peopleAt(land: Place): number {
  const lean = Math.hypot(...land.slope), shore = smooth(0.09, 0.01, land.inland) * 0.5 + 0.6;
  const good = smooth(1.5, 6, land.height) * smooth(1100, 300, land.height) * smooth(0.3, 0.12, lean) * smooth(1, 9, land.warmth) * smooth(0.1, 0.34, land.wet) * smooth(1.05, 0.7, land.wet);
  return good * Math.min(1.2, Math.max(0.12, land.hilly * -0.9 + shore));
}
export const builtUp = (d: number): number => Math.exp(-5 * d * d) * 0.75 + smooth(1, 0.25, d) * 0.5;

/** How bright towns are at a place, and how much of it is built on, 0 to 1. `texel` is what the picture can hold, m. */
export function townNodes(rel: N, unit: N, texel: N, land: LandNodes, lean: N, bases: Bases, place: N): { lights: N; built: N } {
  const at = place.mul(LATTICES);
  const lattice = (name: LatticeName): { cell: N; part: N; size: number } => {
    const i = latticeIndex(name), q = bases.parts.element(at.add(i)).xyz.add(rel.mul(FREQUENCY[i * 3])).toVar(), whole = floor(q).toVar();
    return { cell: bases.cells.element(at.add(i)).xyz.add(whole).toVar(), part: q.sub(whole).toVar(), size: 1 / FREQUENCY[i * 3] };
  };
  // Low, mild, neither desert nor swamp, and not on a slope.
  const good = smoothstep(1.5, 6, land.height).mul(smoothstep(1100, 300, land.height)).mul(smoothstep(0.3, 0.12, lean)).mul(smoothstep(1, 9, land.warmth)).mul(smoothstep(0.1, 0.34, land.wet)).mul(smoothstep(1.05, 0.7, land.wet)).toVar();
  const shore = smoothstep(0.09, 0.01, land.inland).mul(0.5).add(0.6);
  const people = good.mul(clamp(land.hilly.mul(-0.9).add(shore), 0.12, 1.2)).toVar();
  const lights = float(0).toVar(), built = float(0).toVar();
  for (const kind of ['cities', 'towns'] as const) {
    const { cell, part, size } = lattice(kind), [least, most, none] = SIZES[kind];
    const near = float(9).toVar(), way = vec3(0).toVar(), radius = float(1).toVar(), own = float(0).toVar();
    for (let k = 0; k < 8; k++) {
      const pick = vec3(k & 1, (k >> 1) & 1, k >> 2), o = pick.mul((part as N).greaterThan(0.5).select(vec3(1), vec3(-1))).toVar(), h = cellHash(cell.add(o)).toVar();
      const q = o.add(0.2).add(h.xyz.mul(0.6)).sub(part).mul(size).toVar(), over = dot(unit, q).add(dot(q, q).div(2 * PLANET_RADIUS)).toVar(), d = q.sub(unit.mul(PLANET_RADIUS).add(q).mul(over.div(over.add(PLANET_RADIUS)))).toVar(), r = mix(least, most, max(h.w.sub(none), 0).div(1 - none).pow(3)), n = length(d).div(r).add(h.w.lessThan(none).or(abs(over).greaterThan(size / 2)).select(9, 0)).toVar();
      const closer = n.lessThan(near);
      way.assign(closer.select(d, way));
      radius.assign(closer.select(r, radius));
      own.assign(closer.select(h.x.add(h.y), own));
      near.assign(min(near, n));
    }
    // Ragged edges: quarters reach out along the roads.
    const rag = lattice('cover'), ragged = noiseAt(rag.cell, rag.part).w, d = near.add(ragged.mul(0.45)).toVar();
    const core = exp(d.mul(d).mul(-5)).mul(0.75), body = smoothstep(1, 0.25, d).mul(0.5);
    // Its streets: one square net, turned as its own number says, with a wide road every sixth.
    const turn = own.mul(9.4), east = normalize(cross(vec3(0, 1, 0), unit)), north = cross(unit, east), a = east.mul(turn.cos()).add(north.mul(turn.sin())), b = cross(unit, a);
    const p = vec2(dot(way, a), dot(way, b)).toVar();
    const net = (step: number, wide: number, shift: number): N => {
      const k = p.div(step).add(shift).toVar(), whole = floor(k).toVar(), next = floor(k.add(0.5)).toVar(), away = abs(k.sub(whole).sub(0.5)).mul(step), w = max(texel.mul(0.8), wide);
      // From above no two stretches of street are as bright as each other, and some lie dark: it would look like squared paper.
      const own2 = vec2(cellHash(vec3(whole.x, next.y, step)).x, cellHash(vec3(next.x, whole.y, step + 7)).x), line = smoothstep(w, w.mul(0.4), away).mul(mix(vec2(1), own2.mul(own2).mul(1.7).add(step > BLOCK ? 0.35 : 0.03), smoothstep(5, 12, texel))).toVar();
      // Finer than the picture: its mean instead.
      return mix(max(line.x, line.y).mul(min(float(wide).mul(1.6).div(w), 1).mul(0.6).add(0.4)), float((2.2 * wide) / step), smoothstep(step * 0.22, step * 0.5, texel));
    };
    const small = net(BLOCK, 7, 0).toVar(), wide = net(BLOCK * 6, 14, 5 / 12).toVar();
    // Lamps along them, once a picture can hold one (tighter pools so avenues read as dark asphalt with warm pools).
    const lamps = smoothstep(0.26, 0.06, length(fract(p.div(32.5)).sub(0.5))).mul(1.55);
    const lamp = mix(lamps.add(0.04), 1, smoothstep(5, 12, texel)).toVar();
    // Quarters: busy ones, quiet ones and parks.
    const q4 = rag.cell.mul(5), l4 = rag.part.mul(5).toVar(), f4 = floor(l4), busy = smoothstep(-0.42, 0.5, noiseAt(q4.add(f4), l4.sub(f4)).w).mul(1.25).add(0.1).toVar();
    // max() instead of add() stops street/avenue intersections from blowing out into bright cream bands.
    const streets = max(small.mul(mix(0.42, busy.mul(0.28), smoothstep(6, 25, texel))), wide.mul(0.56)).mul(lamp).toVar();
    const blocks = cellHash(floor(vec3(p.div(130), own.mul(50)))).x, windows = mix(blocks.mul(blocks).mul(blocks), 0.25, smoothstep(30, 90, texel)).mul(smoothstep(10, 28, texel));
    // Squares, yards and shops: single bright spots.
    const spots = cellHash(floor(vec3(p.div(37), own.mul(30)))).y.pow(14).mul(2.1).mul(smoothstep(4, 9, texel)).mul(smoothstep(45, 22, texel));
    const seen = min(radius.div(texel.mul(1.1)), 1), density = core.add(body).mul(people).mul(seen).toVar();
    lights.addAssign(density.mul(streets.mul(0.68).add(windows.mul(busy).mul(0.42)).add(spots.mul(busy)).add(busy.mul(smoothstep(8, 40, texel)).mul(0.07))));
    built.assign(max(built, clamp(density.mul(1.9), 0, 1).mul(mix(blocks.mul(0.5).add(0.6).sub(streets.mul(0.25)), 0.75, smoothstep(30, 90, texel)))));
  }
  // Roads from town to town: thin lines where a wide noise crosses nought.
  const r = lattice('roads'), n = noiseAt(r.cell, r.part).toVar(), slope = max(length(n.xyz).div(r.size), 1e-7), away = abs(n.w).div(slope), w = max(texel.mul(0.9), 14);
  const road = smoothstep(w, w.mul(0.3), away).mul(min(float(60).div(w), 1)).mul(smoothstep(0.02, 0.35, people));
  lights.addAssign(road.mul(0.34).mul(smoothstep(700, 120, texel)));
  return { lights: sqrt(clamp(lights, 0, 1)), built };
}
