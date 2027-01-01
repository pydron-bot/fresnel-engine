/**
 * Where Palmera meets its water: the quays with their walks and lamps, the humped bridges over the canals, the Skyway
 * on its piers, the pleasure pier and the jetties. All of it follows the map: its water, its roads' spans, its piers.
 * Pure: no three.js.
 *
 * Heights come out as the lifted world takes them, over what things stand on at that place (`WorldLift`).
 */
import { allAtOnce, type Steps } from '../../../src/core/steps';
import type { CityMapFile, MapTerrainSpan } from '../../../src/kits/urban/index';
import { alongSpan } from '../island/terrain';
import { BRIDGE_WALL } from '../island/islandBuoys';
import { coastDistance, sandDistance, type IslandField } from '../island/islandField';
import type { RoadGraph } from '../island/roadGraph';
import type { ParkSolid } from '../parkLayout';
import { accent, hex, Mesher, shade, type Rgb } from './mesher';

/** The land: what things stand on, and the bare ground, m over the sea. */
export interface Land { height(x: number, z: number): number; ground(x: number, z: number): number }
export interface Shore { map: CityMapFile; graph: RoadGraph; field: IslandField; land: Land; detail: boolean }

const WHITE = hex('#f6efe0'), CORAL = hex('#eda293'), STONE = hex('#d6c9b4'), WALL = hex('#b9ab97'), CONCRETE = hex('#cfd0cb'), BOARD = hex('#a9825c'), POST = hex('#6d5642'), LAMP: Rgb = [1, 0.84, 0.6], STEEL = hex('#e9eef0');
/** A bridge's floor, against its paving, m: under the road's own slab (`causeways.ts`). */
const FLOOR = -0.05;
/** How far in from the wall the walk goes, m: over where the bare ground falls away (`terrain.ts` QUAY_WALK). */
const WALK = 6.6;

const spanAt = (spans: readonly MapTerrainSpan[], x: number, z: number, more = 0): MapTerrainSpan | undefined => spans.find((s) => { const a = alongSpan(s, x, z); return a.t > 0 && a.t < 1 && Math.abs(a.side) < s.width / 2 + more; });

/** So many lengths of shore, 6 m each, are looked at in one piece: each asks for the land's height some thirty times. */
const LENGTHS = 40;

/** The walls and walks along every quay: the map's water, cut off where it is beach, rock or a road. */
export const quays = (m: Mesher, shore: Shore): { lamps: { x: number; z: number }[] } => allAtOnce(quaySteps(m, shore));

/** The same, some {@link LENGTHS} of shore at a time (`core/steps.ts`). */
export function* quaySteps(m: Mesher, { map, graph, field, land }: Shore): Steps<{ lamps: { x: number; z: number }[] }> {
  let looked = 0;
  const lamps: { x: number; z: number }[] = [], spans = map.terrain?.spans ?? [];
  const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
  const paved = (x: number, z: number) => { const h = graph.nearest(x, z, 24, hit); return !!h && h.dist < graph.edges[h.edge].width / 2 + 3.2; };
  for (const s of map.surfaces) {
    if (s.kind !== 'water' && s.id !== 'town' && s.kind !== 'land') continue;
    const n = s.poly.length;
    // Every corner, and a point each 6 m between: with the way to the land.
    const run: { x: number; z: number; ix: number; iz: number; corner: boolean }[] = [];
    const way = (i: number): [number, number] => { const [ax, az] = s.poly[(i + n) % n], [bx, bz] = s.poly[(i + 1 + n) % n], l = Math.hypot(bx - ax, bz - az) || 1; return [-(bz - az) / l, (bx - ax) / l]; };
    for (let i = 0; i < n; i++) {
      const [ax, az] = s.poly[i], [bx, bz] = s.poly[(i + 1) % n], l = Math.hypot(bx - ax, bz - az), k = Math.max(1, Math.round(l / 6)), a = way(i - 1), b = way(i);
      const d = 1 + a[0] * b[0] + a[1] * b[1];
      run.push({ x: ax, z: az, ix: (a[0] + b[0]) / Math.max(0.4, d), iz: (a[1] + b[1]) / Math.max(0.4, d), corner: true });
      for (let q = 1; q < k; q++) run.push({ x: ax + ((bx - ax) * q) / k, z: az + ((bz - az) * q) / k, ix: b[0], iz: b[1], corner: false });
    }
    let since = 9;
    for (let i = 0; i < run.length; i++) {
      if (++looked > LENGTHS) { looked = 1; yield 'quays'; }
      const p = run[i], q = run[(i + 1) % run.length], mx = (p.x + q.x) / 2, mz = (p.z + q.z) / 2, l = Math.hypot(q.x - p.x, q.z - p.z);
      if (l < 0.1) continue;
      let nx = -(q.z - p.z) / l, nz = (q.x - p.x) / l;
      const here = coastDistance(field, mx + nx * 3, mz + nz * 3), there = coastDistance(field, mx - nx * 3, mz - nz * 3);
      if (here > 0 === there > 0) continue;
      const flip = here > 0 ? 1 : -1;
      nx *= flip; nz *= flip;
      const span = spanAt(spans, mx, mz, 3), top = span ? Math.min(land.height(mx + nx * 14, mz + nz * 14), 2.2) : land.height(mx + nx, mz + nz);
      if (top < 1.1 || sandDistance(field, mx + nx * 3, mz + nz * 3) > -2) continue;
      // From the water, the wall runs left to right: a corner is up its left side.
      const [a, b] = flip > 0 ? [p, q] : [q, p], at = (o: typeof p, inward: number, y: number): [number, number, number] => { const x = o.x + o.ix * flip * inward, z = o.z + o.iz * flip * inward; return [x, y - land.height(x, z), z]; };
      m.poly([at(a, 0, -0.9), at(b, 0, -0.9), at(b, 0, top + 0.02), at(a, 0, top + 0.02)].reverse() as [number, number, number][], WALL, 'stone');
      if (paved(mx + nx * 2, mz + nz * 2) || span) continue;
      // Coping, and the walk behind it: pale stone with a coral line.
      m.poly([at(a, 0, top + 0.02), at(b, 0, top + 0.02), at(b, 0, top + 0.2), at(a, 0, top + 0.2)].reverse() as [number, number, number][], WHITE, 'stone');
      const flat = (i0: number, i1: number, y0: number, y1: number, c: Rgb, finish: 'stone' | 'terrazzo') => m.poly([at(a, i0, y0), at(b, i0, y0), at(b, i1, y1), at(a, i1, y1)].reverse() as [number, number, number][], c, finish);
      flat(0, 0.45, top + 0.2, top + 0.2, WHITE, 'stone');
      m.poly([at(a, 0.45, top + 0.06), at(b, 0.45, top + 0.06), at(b, 0.45, top + 0.2), at(a, 0.45, top + 0.2)] as [number, number, number][], WHITE, 'stone');
      flat(0.45, 1.1, top + 0.06, top + 0.06, CORAL, 'terrazzo');
      if (!paved(mx + nx * WALK, mz + nz * WALK)) flat(1.1, WALK, top + 0.06, land.height(mx + nx * WALK, mz + nz * WALK) + 0.05, STONE, 'terrazzo');
      since += l;
      if (since > 23) { since = 0; const e = at(p, 0.9, top); lamps.push({ x: e[0], z: e[2] }); }
    }
  }
  // A lamp on a post: a white globe.
  for (const { x, z } of lamps) { const y = 0.05; m.post(x, y, z, y + 3.1, 0.07, STEEL, 'metal', 5); globe(m, x, y + 3.3, z, 0.24); }
  return { lamps };
}

function globe(m: Mesher, x: number, y: number, z: number, r: number): void {
  const n = 7;
  for (const [y0, r0, y1, r1] of [[-1, 0.35, -0.3, 0.95], [-0.3, 0.95, 0.5, 0.86], [0.5, 0.86, 1, 0.1]] as const) {
    m.post(x, y + y0 * r, z, y + y1 * r, r0 * r, LAMP, 'lamp', n, r1 * r);
  }
}

/** A road's pose at `s` metres along it, and its right side. */
function walker(graph: RoadGraph, e: number) {
  const P = { x: 0, z: 0, tx: 0, tz: 1 };
  return (s: number, out: number): [number, number] => { graph.centre(e, s, P); return [P.x - P.tz * out, P.z + P.tx * out]; };
}

/** The humped bridges: a floor from wall to wall, white balustrades with lamps, and an arch under each. Drawn once for a span that rises. */
export function bridges(m: Mesher, { map, land, detail }: Shore, solids: ParkSolid[]): void {
  for (const s of map.terrain?.spans ?? []) {
    if (!s.rise) continue;
    const dx = s.to[0] - s.from[0], dz = s.to[1] - s.from[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, half = s.width / 2 - BRIDGE_WALL;
    const at = (t: number, out: number): [number, number] => [s.from[0] + dx * t - uz * out, s.from[1] + dz * t + ux * out], n = detail ? 22 : 12;
    const deck = (t: number) => { const [x, z] = at(t, 0); return land.height(x, z); };
    // The arch springs from the walls, 9 m in from the span's ends.
    const from = 11 / L, to = 1 - from, arch = (t: number) => { const k = (t - from) / (to - from); return k <= 0 || k >= 1 ? -1.2 : -0.3 + (deck(t) - 0.75 + 0.3) * Math.pow(Math.sin(Math.PI * k), 0.62); };
    const steps = [...Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n)];
    for (const side of [-1, 1]) {
      const v = (t: number, y: number, out: number, nx: number, ny: number, nz: number, c: Rgb) => { const [x, z] = at(t, out * side); return m.vertex(x, y - land.height(x, z), z, nx, ny, nz, c, 'plaster'); };
      const ox = -uz * side, oz = ux * side;
      const strip = (ts: readonly number[], lo: (t: number) => number, hi: (t: number) => number, out: number, nx: number, nz: number, c: Rgb) => {
        let before = -1;
        for (const t of ts) { const a = v(t, lo(t), out, nx, 0, nz, c); v(t, hi(t), out, nx, 0, nz, c); if (before >= 0) m.quad(before, a, a + 1, before + 1); before = a; }
      };
      const whole = Array.from({ length: n + 5 }, (_, i) => i / (n + 4));
      strip(steps, arch, (t) => deck(t) - 0.02, half + 0.35, ox, oz, WHITE);
      strip(whole, (t) => deck(t) - 0.02, (t) => deck(t) + 0.98, half + 0.35, ox, oz, WHITE);
      strip(whole, (t) => deck(t) - 0.02, (t) => deck(t) + 0.98, half, -ox, -oz, WHITE);
      // Coping, and a coral band along the arch.
      let before = -1;
      for (const t of whole) { const a = v(t, deck(t) + 0.98, half - 0.06, 0, 1, 0, CORAL); v(t, deck(t) + 0.98, half + 0.44, 0, 1, 0, CORAL); if (before >= 0) m.quad(before, a, a + 1, before + 1); before = a; }
      // Piers at the ends and the crown, a lamp on each.
      for (const t of [0.015, 0.3, 0.5, 0.7, 0.985]) { const [x, z] = at(t, side * (half + 0.17)); m.box(x, -0.1, z, 0.75, 1.42, 0.75, WHITE, 'plaster', Math.atan2(ux, uz)); if (t !== 0.5) { m.post(x, 1.32, z, 2.5, 0.05, STEEL, 'metal', 5); globe(m, x, 2.72, z, 0.25); } }
      const [cx, cz] = at(0.5, side * (half + 0.17));
      solids.push({ x: cx, z: cz, w: 0.5, d: L, rot: Math.atan2(ux, uz), h: 1.1 });
    }
    // The floor, for the road and its pavements to lie on: painted on lifted land they hide nothing, and the sea is
    // drawn after them. Just under them, as the land has it, and in rows close enough for the hump.
    const rows = 24, across = [-half - 0.1, -half * 0.8, half * 0.8, half + 0.1];
    for (let i = 0; i <= rows; i++) {
      const row = m.position.length / 3;
      for (const out of across) { const [x, z] = at(i / rows, out); m.vertex(x, FLOOR, z, 0, 1, 0, STONE, 'stone'); }
      if (i) for (let k = 0; k < 3; k++) m.quad(row - 4 + k, row - 3 + k, row + 1 + k, row + k);
    }
    // The soffit.
    let before = -1;
    for (const t of steps) {
      const [ax, az] = at(t, -half - 0.35), [bx, bz] = at(t, half + 0.35), y = arch(t);
      const a = m.vertex(ax, y - land.height(ax, az), az, 0, -1, 0, shade(STONE, 0.8), 'stone');
      m.vertex(bx, y - land.height(bx, bz), bz, 0, -1, 0, shade(STONE, 0.8), 'stone');
      if (before >= 0) m.quad(before, before + 1, a + 1, a);
      before = a;
    }
  }
}

/** Whether (x, z) is on the walk behind a quay's wall. */
export function onWalk({ field, land }: Pick<Shore, 'field' | 'land'>, x: number, z: number): boolean {
  const in_ = coastDistance(field, x, z);
  return in_ > 0 && in_ < WALK + 0.5 && sandDistance(field, x, z) < -2 && land.height(x, z) > 1.1 && land.height(x, z) < 2.2;
}

/** The Skyway: a deck with a parapet and a line of light down each side, on paired piers out of the water. The parapets stop a car. */
export function skyway(m: Mesher, { graph, field, land, detail }: Shore, solids: ParkSolid[]): { lamps: { x: number; z: number; rot: number }[]; piers: { x: number; z: number }[] } {
  const lamps: { x: number; z: number; rot: number }[] = [], feet: { x: number; z: number }[] = [];
  graph.edges.forEach((E, e) => {
    if (E.kind !== 'causeway') return;
    const at = walker(graph, e), half = E.width / 2 + 0.35, step = detail ? 7 : 16, wet = (x: number, z: number) => coastDistance(field, x, z) < 2;
    for (const side of [-1, 1]) {
      let before = -1, was: [number, number] | null = null;
      for (let s = 0; s <= E.length + 0.01; s += E.length / Math.ceil(E.length / step)) {
        const [x, z] = at(s, side * half), [ix, iz] = at(s, side * (half - 0.32)), over = land.height(x, z) - land.ground(x, z);
        // On land the Skyway is a road like another.
        if (!wet(x, z) || graph.nodes[E.a].radius > s && !wet(...at(0, 0)) || E.length - s < graph.nodes[E.b].radius && !wet(...at(E.length, 0))) { before = -1; was = null; continue; }
        const drop = -Math.min(1.5, over + 0.6), nx = (x - ix) / 0.32, nz = (z - iz) / 0.32, first = m.position.length / 3;
        // Fascia, coping, inside; the underside to the middle.
        m.vertex(x, drop, z, nx, 0, nz, CONCRETE, 'plaster'); m.vertex(x, 0.86, z, nx, 0, nz, CONCRETE, 'plaster');
        m.vertex(x, 0.86, z, 0, 1, 0, WHITE, 'plaster'); m.vertex(ix, 0.86, iz, 0, 1, 0, WHITE, 'plaster');
        m.vertex(ix, 0.86, iz, -nx, 0, -nz, CONCRETE, 'plaster'); m.vertex(ix, 0, iz, -nx, 0, -nz, CONCRETE, 'plaster');
        const [cx, cz] = at(s, 0);
        m.vertex(cx, drop - 0.5, cz, 0, -1, 0, shade(CONCRETE, 0.6), 'plaster'); m.vertex(x, drop, z, 0, -1, 0, shade(CONCRETE, 0.6), 'plaster');
        if (before >= 0) for (const k of [0, 2, 4, 6]) m.quad(before + k, first + k, first + k + 1, before + k + 1);
        if (was) m.bar([was[0] + nx * 0.07, 0.42, was[1] + nz * 0.07], [x + nx * 0.07, 0.42, z + nz * 0.07], 0.13, accent(side > 0 ? 4 : 7), 'neon');
        before = first;
        was = [x, z];
      }
    }
    // The floor under the road, as the canals' bridges have it: the road is painted and hides nothing, and the sea is
    // drawn after it. All the way: the land falls away below the road well before the shore, and is drawn coarser far
    // off. In rows close enough for the road's kinks: it may not look through the paving.
    const rows = Math.ceil(E.length / 3.5);
    for (let i = 0; i <= rows; i++) {
      const row = m.position.length / 3;
      for (const u of [-1, -0.5, 0, 0.5, 1]) { const [x, z] = at((E.length * i) / rows, u * half); m.vertex(x, FLOOR - 0.06, z, 0, 1, 0, CONCRETE, 'plaster'); }
      if (i) for (let k = 0; k < 4; k++) m.quad(row - 5 + k, row - 4 + k, row + 1 + k, row + k);
    }
    // The parapets' blocks, in lengths short enough for its bends: the same however finely it is drawn.
    const count = Math.ceil(E.length / 9), long = E.length / count;
    for (const side of [-1, 1]) for (let k = 0; k < count; k++) {
      const [ax, az] = at(k * long, side * (half - 0.16)), [bx, bz] = at((k + 1) * long, side * (half - 0.16));
      if (wet(ax, az) && wet(bx, bz)) solids.push({ x: (ax + bx) / 2, z: (az + bz) / 2, w: 0.5, d: Math.hypot(bx - ax, bz - az) + 0.3, rot: Math.atan2(bx - ax, bz - az), h: 0.95 });
    }
    for (let s = 18, k = 0; s < E.length - 10; s += 36, k++) {
      const [x, z] = at(s, 0), [bx, bz] = at(s + 1, 0), rot = Math.atan2(bx - x, bz - z), over = land.height(x, z) - land.ground(x, z);
      if (over < 2.4 || !wet(x, z)) continue;
      feet.push({ x, z });
      m.box(x, -2.9, z, E.width * 0.86, 1.1, 1.7, CONCRETE, 'plaster', rot, true);
      for (const u of [-1, 1]) { const [px, pz] = at(s, u * E.width * 0.29); m.post(px, -over - 1.4, pz, -2.8, 0.95, CONCRETE, 'plaster', 9, 0.8); m.post(px, -over - 0.4, pz, -over + 0.7, 1.7, shade(CONCRETE, 0.8), 'stone', 9); }
      const [lx, lz] = at(s, (k % 2 ? 1 : -1) * (half + 0.1));
      lamps.push({ x: lx, z: lz, rot: Math.atan2(x - lx, z - lz) });
    }
  });
  // Tall lamps with an arm in over the road.
  for (const { x, z, rot } of lamps) {
    const ax = Math.sin(rot), az = Math.cos(rot);
    m.post(x, 0.8, z, 8.4, 0.12, STEEL, 'metal', 5, 0.07);
    m.bar([x, 8.4, z], [x + ax * 2.6, 8.9, z + az * 2.6], 0.12, STEEL);
    m.box(x + ax * 2.5, 8.76, z + az * 2.5, 0.42, 0.1, 1.1, LAMP, 'lamp', rot, true);
  }
  return { lamps, piers: feet };
}

/** Decks on posts: the pleasure pier, boards athwart and a white rail; and the marina's jetties with their bollards. */
export function decks(m: Mesher, { map, field, land, detail }: Shore, solids: ParkSolid[]): void {
  const piers = map.piers ?? [];
  piers.forEach((p, i) => {
    const s = Math.sin(p.rot), c = Math.cos(p.rot), big = p.width > 8, L = p.length, half = p.width / 2;
    const at = (along: number, out: number): [number, number] => [p.x + s * along + c * out, p.z + c * along - s * out];
    // The deck follows what it stands on; its edge a beam deep.
    const n = Math.max(2, Math.round(L / (detail ? 8 : 20))), deep = big ? 0.7 : 0.45;
    let before = -1;
    for (let k = 0; k <= n; k++) {
      const a = (L * k) / n, [lx, lz] = at(a, -half), [rx, rz] = at(a, half), v = (x: number, z: number, y: number, nx: number, ny: number, nz: number, col: Rgb) => m.vertex(x, y, z, nx, ny, nz, col, 'plank');
      const f = v(lx, lz, 0.04, 0, 1, 0, BOARD); v(rx, rz, 0.04, 0, 1, 0, BOARD);
      v(rx, rz, 0.04, c, 0, -s, POST); v(rx, rz, -deep, c, 0, -s, POST);
      v(lx, lz, 0.04, -c, 0, s, POST); v(lx, lz, -deep, -c, 0, s, POST);
      v(lx, lz, -deep, 0, -1, 0, shade(POST, 0.6)); v(rx, rz, -deep, 0, -1, 0, shade(POST, 0.6));
      if (before >= 0) { m.quad(before, before + 1, f + 1, f); m.quad(before + 2, before + 3, f + 3, f + 2); m.quad(before + 4, f + 4, f + 5, before + 5); m.quad(before + 6, f + 6, f + 7, before + 7); }
      before = f;
    }
    for (const a of [0, L]) { const [lx, lz] = at(a, -half), [rx, rz] = at(a, half), q: [number, number, number][] = [[lx, -deep, lz], [rx, -deep, rz], [rx, 0.04, rz], [lx, 0.04, lz]]; m.poly(a ? q : q.reverse(), POST, 'plank'); }
    // Piles.
    const every = big ? 11 : 9, across = big ? Math.max(2, Math.round(p.width / 9)) : 1;
    for (let a = 4; a < L - 0.5; a += every) for (let q = 0; q <= across; q++) {
      const [x, z] = at(a, (q / across - 0.5) * (p.width - 0.5)), over = land.height(x, z) - land.ground(x, z);
      if (over < 0.5) continue;
      m.post(x, -over - 1.2, z, big ? -0.62 : 0.75, big ? 0.24 : 0.15, POST, 'plank', 6);
    }
    if (!big) {
      for (let a = 7; a < L; a += 9) { const [x, z] = at(a, half - 0.3); m.post(x, 0.04, z, 0.42, 0.13, STEEL, 'metal', 6); }
      for (let a = 10; a < L; a += 19) { const [x, z] = at(a, -half + 0.35); m.post(x, 0.04, z, 1.15, 0.09, WHITE, 'plaster', 5); m.box(x, 1.15, z, 0.26, 0.2, 0.26, LAMP, 'lamp'); }
      return;
    }
    // The rail: along both sides and across the far end, broken where another deck goes on.
    const open = (x: number, z: number) => coastDistance(field, x, z) > -3 || piers.some((o, k) => { if (k === i || o.width < 8) return false; const os = Math.sin(o.rot), oc = Math.cos(o.rot), a = (x - o.x) * os + (z - o.z) * oc, u = (x - o.x) * oc - (z - o.z) * os; return a > -0.4 && a < o.length + 0.4 && Math.abs(u) < o.width / 2 + 0.4; });
    const inset = 0.35, lines: [[number, number], [number, number]][] = [[at(0, half - inset), at(L - inset, half - inset)], [at(L - inset, half - inset), at(L - inset, -half + inset)], [at(L - inset, -half + inset), at(0, -half + inset)], [at(0.3, half - inset), at(0.3, -half + inset)]];
    for (const [a, b] of lines) {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.round(l / 2.6)), way = Math.atan2(b[0] - a[0], b[1] - a[1]);
      let from: [number, number] | null = null;
      const close = (to: [number, number]) => { if (from) { const d = Math.hypot(to[0] - from[0], to[1] - from[1]); if (d > 0.5) solids.push({ x: (from[0] + to[0]) / 2, z: (from[1] + to[1]) / 2, w: 0.3, d, rot: way, h: 1.2 }); } from = null; };
      for (let q = 0; q < k; q++) {
        const A: [number, number] = [a[0] + ((b[0] - a[0]) * q) / k, a[1] + ((b[1] - a[1]) * q) / k], B: [number, number] = [a[0] + ((b[0] - a[0]) * (q + 1)) / k, a[1] + ((b[1] - a[1]) * (q + 1)) / k], mx = (A[0] + B[0]) / 2, mz = (A[1] + B[1]) / 2;
        // (Its own outline's end is another deck's start.)
        const dx = mx - (p.x + (s * L) / 2), dz = mz - (p.z + (c * L) / 2), dl = Math.hypot(dx, dz) || 1;
        if (open(mx + (dx / dl) * 0.9, mz + (dz / dl) * 0.9) || open(mx, mz)) { close(A); continue; }
        from ??= A;
        m.box(A[0], 0.04, A[1], 0.12, 1.12, 0.12, WHITE, 'plaster', way);
        m.bar([A[0], 1.1, A[1]], [B[0], 1.1, B[1]], 0.11, WHITE, 'plaster');
        if (detail) for (const y of [0.42, 0.76]) m.bar([A[0], y, A[1]], [B[0], y, B[1]], 0.06, STEEL);
        if (q % 3 === 1) m.box(A[0], 1.18, A[1], 0.2, 0.2, 0.2, accent(q), 'neon');
      }
      close(b);
    }
  });
}
