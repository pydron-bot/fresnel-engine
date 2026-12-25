/**
 * The plants, rocks and logs a `FoliageField` can stand: each a set of meshes from near to far in one small vertex
 * layout, all drawn by one material from the tile textures (`foliageTiles.ts`).
 *
 * Palms, snags, sagebrush, agaves, boulders and the like are the hyper foliage ones. Crowns and conifers are made here:
 * a field stands them by the thousand, so they are shaped for their outline at a hundred triangles, and lit as one round
 * crown instead of leaf by leaf.
 */
import * as THREE from 'three/webgpu';
import type { FoliageTile } from './foliageTiles';
import { biomeBuilders, buildBiomeSpeciesGeometry, buildBoulderVariant, type BiomeTreeSpecies } from './hyperBiomes';
import { buildGroundcoverGeometry } from './hyperUndergrowth';

const { buildSagebrushGeo, buildAgaveGeo } = biomeBuilders;

export type FoliageLod = 0 | 1 | 2;

export interface FoliageKind {
  id: string;
  /** A tree goes on to the horizon as a picture; anything else fades out `reach` metres away. */
  tree: boolean;
  reach: number;
  /** What of it turns in autumn and falls in winter. */
  leaves: 'deciduous' | 'evergreen' | 'none';
  /** The two ends of its autumn colours. */
  autumn?: readonly [number, number];
  /** Colours of its flowers, one per plant (over the pale petals of the blossom tile). */
  bloom?: readonly number[];
  /** How far the wind bends its top, in metres at a strength of 1. */
  sway: number;
  /** Metres, at a scale of 1. */
  height: number;
  radius: number;
  /** The trunk's radius at the ground, for colliders (0: walked through). */
  trunk: number;
  tiles: readonly FoliageTile[];
  /** The mesh for a level: 0 close up, 1 across the street, 2 the last before the picture. */
  build(lod: FoliageLod): THREE.BufferGeometry;
}

/** Tiles by quarter of the picture a source geometry was mapped to: (0,0), (1,0), (0,1), (1,1). */
type Quads = readonly [FoliageTile, FoliageTile, FoliageTile, FoliageTile];
const BIOME_QUADS: Quads = ['palm', 'fanPalm', 'pine', 'tropical'];
const DRY_QUADS: Quads = ['sagebrush', 'palmSkirt', 'flowers', 'agave'];
const UNDER_QUADS: Quads = ['fern', 'shrub', 'flowers', 'groundcover'];

/** What a source geometry's parts are made of. */
interface Skin { wood: FoliageTile; leaves?: Quads }

/**
 * Bring a source geometry to the field's layout, welded and indexed:
 *  - `position`
 *  - `aSkin` (four signed bytes): the normal, and in w the tile, + for leaves and − for wood (`layerOf` numbers them)
 *  - `uv` (u, v, 0: the field writes its distance band there)
 *  - `aLeaf` (four bytes): height up the plant, how far out on its branch, shade, and a number per leaf spray
 */
function skin(source: THREE.BufferGeometry, s: Skin): THREE.BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source;
  const pos = g.getAttribute('position'), nrm = g.getAttribute('normal'), uvs = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const leafy = g.getAttribute('aFoliage') as THREE.BufferAttribute | undefined;
  const rise = g.getAttribute('aHeight') as THREE.BufferAttribute | undefined;
  const col = g.getAttribute('color') as THREE.BufferAttribute | undefined;
  const n = pos.count;
  if (!g.boundingBox) g.computeBoundingBox();
  const top = Math.max(0.1, g.boundingBox!.max.y);

  const tiles: FoliageTile[] = [];
  const row = new Float32Array(n * 13);
  const parent = new Int32Array(n).map((_, i) => i);
  for (let t = 0; t < n; t += 3) {
    let mask = leafy ? leafy.getX(t) : rise ? 1 : 0;
    let tile = s.wood;
    let qx = 0, qy = 0, inset = 0, span = 1;
    if (mask > 0.5 && uvs) {
      const quads = mask > 1.5 ? DRY_QUADS : s.leaves ?? BIOME_QUADS;
      const cu = (uvs.getX(t) + uvs.getX(t + 1) + uvs.getX(t + 2)) / 3, cv = (uvs.getY(t) + uvs.getY(t + 1) + uvs.getY(t + 2)) / 3;
      qx = cu >= 0.5 ? 1 : 0; qy = cv >= 0.5 ? 1 : 0;
      tile = quads[qy * 2 + qx];
      inset = 0.015;
      span = 0.5 - inset * 2;
      mask = 1;
    }
    let layer = tiles.indexOf(tile);
    if (layer < 0) layer = tiles.push(tile) - 1;
    for (let k = 0; k < 3; k++) {
      const i = t + k, o = i * 13;
      const y = pos.getY(i);
      row[o] = pos.getX(i); row[o + 1] = y; row[o + 2] = pos.getZ(i);
      row[o + 3] = nrm.getX(i); row[o + 4] = nrm.getY(i); row[o + 5] = nrm.getZ(i);
      row[o + 6] = (mask > 0.5 ? 1 : -1) * (layer + 1);
      const u = uvs ? uvs.getX(i) : 0, v = uvs ? uvs.getY(i) : 0;
      row[o + 7] = mask > 0.5 ? (u - qx * 0.5 - inset) / span : u;
      row[o + 8] = mask > 0.5 ? (v - qy * 0.5 - inset) / span : v;
      row[o + 9] = Math.max(0, Math.min(1, leafy ? leafy.getY(i) : y / top));
      row[o + 10] = leafy ? leafy.getZ(i) : Math.max(0, Math.min(1, y / top));
      const ao = leafy ? leafy.getW(i) : 1;
      row[o + 11] = Math.max(0.12, Math.min(1, (col ? col.getY(i) : 1) * (0.5 + 0.5 * ao)));
    }
  }
  if (!rise && !leafy && !uvs) boxProject(row, n);

  // Weld, and find which triangles hang together: one leaf spray is one piece, and gets one number.
  const seen = new Map<string, number>();
  const keep: number[] = [];
  const index = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 13;
    const key = `${Math.round(row[o] * 500)},${Math.round(row[o + 1] * 500)},${Math.round(row[o + 2] * 500)},${Math.round(row[o + 3] * 40)},${Math.round(row[o + 4] * 40)},${Math.round(row[o + 5] * 40)},${row[o + 6]},${Math.round(row[o + 7] * 300)},${Math.round(row[o + 8] * 300)}`;
    let at = seen.get(key);
    if (at === undefined) { at = keep.push(i) - 1; seen.set(key, at); }
    index[i] = at;
  }
  const root = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let t = 0; t < n; t += 3) { parent[root(index[t + 1])] = root(index[t]); parent[root(index[t + 2])] = root(index[t]); }

  const m = keep.length;
  const position = new Float32Array(m * 3), uv = new Float32Array(m * 3);
  const skinned = new Int8Array(m * 4), leaf = new Uint8Array(m * 4);
  for (let j = 0; j < m; j++) {
    const o = keep[j] * 13;
    position.set(row.subarray(o, o + 3), j * 3);
    const l = Math.hypot(row[o + 3], row[o + 4], row[o + 5]) || 1;
    for (let k = 0; k < 3; k++) skinned[j * 4 + k] = Math.round((row[o + 3 + k] / l) * 127);
    skinned[j * 4 + 3] = row[o + 6];
    uv[j * 3] = row[o + 7]; uv[j * 3 + 1] = row[o + 8];
    leaf[j * 4] = row[o + 9] * 255; leaf[j * 4 + 1] = row[o + 10] * 255; leaf[j * 4 + 2] = row[o + 11] * 255;
    leaf[j * 4 + 3] = (Math.imul(root(j) + 7, 0x9e3779b1) >>> 24);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(position, 3));
  out.setAttribute('aSkin', new THREE.BufferAttribute(skinned, 4, true));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 3));
  out.setAttribute('aLeaf', new THREE.BufferAttribute(leaf, 4, true));
  out.setIndex(new THREE.BufferAttribute(m < 65536 ? new Uint16Array(index) : index, 1));
  out.userData.tiles = tiles;
  if (g !== source) g.dispose();
  source.dispose();
  return out;
}

/** Texture coordinates for a rock: from whichever side each corner faces, a tile every two metres. */
function boxProject(row: Float32Array, n: number): void {
  for (let i = 0; i < n; i++) {
    const o = i * 13;
    const t = Math.floor(i / 3) * 3 * 13;
    // One side for a whole triangle, or its corners would tear.
    const nx = Math.abs(row[t + 3] + row[t + 16] + row[t + 29]), ny = Math.abs(row[t + 4] + row[t + 17] + row[t + 30]), nz = Math.abs(row[t + 5] + row[t + 18] + row[t + 31]);
    const [a, b] = ny >= nx && ny >= nz ? [0, 2] : nx >= nz ? [2, 1] : [0, 1];
    row[o + 7] = row[o + a] * 0.5;
    row[o + 8] = row[o + b] * 0.5;
  }
}

/** Renumber a skinned geometry's tiles to the layers of a texture, and stamp its band and its sway (as the fraction). */
export function layFoliageGeometry(g: THREE.BufferGeometry, layerOf: (t: FoliageTile) => number, band: number, sway: number): THREE.BufferGeometry {
  const tiles = g.userData.tiles as FoliageTile[];
  const a = g.getAttribute('aSkin') as THREE.BufferAttribute, uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const bytes = a.array as Int8Array;
  for (let i = 0; i < a.count; i++) {
    const code = bytes[i * 4 + 3];
    bytes[i * 4 + 3] = Math.sign(code) * (layerOf(tiles[Math.abs(code) - 1]) + 1);
    uv.setZ(i, band + Math.min(0.99, sway));
  }
  return g;
}

/** The shapes' own dice: the same tree every time. */
function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type P3 = readonly [number, number, number];
const TAU = Math.PI * 2, GOLDEN = 2.39996;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const norm = (x: number, y: number, z: number): P3 => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A corner as it is lit: which way it faces, how light it is, and how far out on its branch the wind finds it. */
interface Lit { n: P3; shade: number; bend: number }

/** Meshes written straight in the field's layout (see `skin`). */
class Sketch {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly st: number[] = [];
  private readonly leaf: number[] = [];
  private readonly index: number[] = [];
  private readonly tiles: FoliageTile[] = [];
  readonly rng: () => number;
  constructor(seed: number) { this.rng = dice(seed); }

  private code(tile: FoliageTile, leafy: boolean): number {
    let i = this.tiles.indexOf(tile);
    if (i < 0) i = this.tiles.push(tile) - 1;
    return leafy ? i + 1 : -(i + 1);
  }
  private corner(p: P3, l: Lit, code: number, u: number, v: number, spray: number): number {
    this.pos.push(...p);
    this.nrm.push(...l.n, code);
    this.st.push(u, v);
    this.leaf.push(l.bend, l.shade, spray);
    return this.pos.length / 3 - 1;
  }

  /** A sheet of leaves `cols` × `rows`, its corners where `at` puts them (u, v in 0..1), the tile `times` across it. */
  sheet(tile: FoliageTile, cols: number, rows: number, at: (u: number, v: number) => P3, lit: (p: P3, u: number, v: number) => Lit, times = 1): void {
    const code = this.code(tile, true), spray = this.rng(), from = this.pos.length / 3;
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) { const u = c / cols, v = r / rows, p = at(u, v); this.corner(p, lit(p, u, v), code, u * times, v, spray); }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const a = from + r * (cols + 1) + c, b = a + 1, d = a + cols + 1; this.index.push(a, b, d, b, d + 1, d); }
  }
  /** A flat square of leaves facing `n`, turned by `spin`. */
  card(tile: FoliageTile, c: P3, n: P3, size: number, spin: number, lit: (p: P3) => Lit): void {
    const a = norm(...cross(Math.abs(n[1]) > 0.94 ? [1, 0, 0] : [0, 1, 0], n)), b = cross(n, a), cs = Math.cos(spin), sn = Math.sin(spin);
    this.sheet(tile, 1, 1, (u, v) => {
      const s = (u - 0.5) * size, t = (v - 0.5) * size, x = s * cs - t * sn, y = s * sn + t * cs;
      return [c[0] + a[0] * x + b[0] * y, c[1] + a[1] * x + b[1] * y, c[2] + a[2] * x + b[2] * y];
    }, lit);
  }
  /** Round wood along `points`. `uTile` turns of the bark round it, a repeat every `vTile` metres up it. */
  tube(tile: FoliageTile, points: readonly P3[], radii: readonly number[], sides: number, o: { uTile?: number; vTile?: number; flare?: number; bend?: number; shade?: (y: number) => number } = {}): void {
    const code = this.code(tile, false), from = this.pos.length / 3, n = points.length;
    let along = 0;
    for (let i = 0; i < n; i++) {
      const p = points[i], q = points[Math.min(n - 1, i + 1)], o0 = points[Math.max(0, i - 1)];
      if (i) along += Math.hypot(p[0] - o0[0], p[1] - o0[1], p[2] - o0[2]);
      const t = norm(q[0] - o0[0], q[1] - o0[1], q[2] - o0[2]), a = norm(...cross(Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], t)), b = cross(t, a);
      for (let k = 0; k <= sides; k++) {
        const w = (k / sides) * TAU, c = Math.cos(w), s = Math.sin(w), r = radii[i] * (i === 0 && o.flare ? 1 + o.flare * (0.6 + 0.4 * Math.cos(w * 5)) : 1);
        const d: P3 = [a[0] * c + b[0] * s, a[1] * c + b[1] * s, a[2] * c + b[2] * s];
        this.corner([p[0] + d[0] * r, p[1] + d[1] * r, p[2] + d[2] * r], { n: d, shade: o.shade ? o.shade(p[1]) : 1, bend: o.bend ? (o.bend * i) / (n - 1) : 0 }, code, (k / sides) * (o.uTile ?? 1), along / (o.vTile ?? 1.6), 0.5);
      }
    }
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) { const a = from + i * (sides + 1) + k, b = a + 1, c = a + sides + 1; this.index.push(a, c, b, b, c, c + 1); }
  }

  /** A flat fan facing up, `at` its rim (u round it, v 0 the middle). */
  disc(tile: FoliageTile, sides: number, at: (u: number, v: number) => P3): void {
    const code = this.code(tile, false), lit: Lit = { n: [0, 1, 0], shade: 1, bend: 0 }, mid = this.corner(at(0, 0), lit, code, 0.5, 0.5, 0.5);
    for (let k = 0; k <= sides; k++) { const a = (k / sides) * TAU; this.corner(at(k / sides, 1), lit, code, 0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5, 0.5); }
    for (let k = 1; k <= sides; k++) this.index.push(mid, mid + k + 1, mid + k);
  }

  done(): THREE.BufferGeometry {
    const n = this.pos.length / 3, top = Math.max(0.1, this.pos.reduce((m, v, i) => (i % 3 === 1 ? Math.max(m, v) : m), 0));
    const skinned = new Int8Array(n * 4), leaf = new Uint8Array(n * 4), uv = new Float32Array(n * 3);
    const byte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) skinned[i * 4 + k] = Math.round(this.nrm[i * 4 + k] * 127);
      skinned[i * 4 + 3] = this.nrm[i * 4 + 3];
      uv[i * 3] = this.st[i * 2]; uv[i * 3 + 1] = this.st[i * 2 + 1];
      leaf[i * 4] = byte(this.pos[i * 3 + 1] / top); leaf[i * 4 + 1] = byte(this.leaf[i * 3]); leaf[i * 4 + 2] = byte(this.leaf[i * 3 + 1]); leaf[i * 4 + 3] = byte(this.leaf[i * 3 + 2]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('aSkin', new THREE.BufferAttribute(skinned, 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 3));
    g.setAttribute('aLeaf', new THREE.BufferAttribute(leaf, 4, true));
    g.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(this.index) : new Uint32Array(this.index), 1));
    g.userData.tiles = this.tiles;
    return g;
  }
}

/** A ball of leaves in a crown: where, how wide, and how flat (1 a ball). */
type Lobe = readonly [x: number, y: number, z: number, r: number, flat?: number];
interface Crown {
  tile: FoliageTile;
  /** A second tile for some of the sprays, and their share. */
  also?: readonly [FoliageTile, number];
  lobes: readonly Lobe[];
  /** Sprays to a lobe and their size over its radius, near to far. */
  sprays: readonly [number, number, number];
  size: number;
}
/**
 * Balls of leaf sprays. Every corner is lit by where it is on its ball and on the whole crown, so a hundred flat cards
 * read as one soft mass, dark underneath and in the clefts.
 */
function crown(s: Sketch, c: Crown, lod: FoliageLod): void {
  let x = 0, y = 0, z = 0, low = Infinity, high = -Infinity;
  for (const l of c.lobes) { x += l[0]; y += l[1]; z += l[2]; low = Math.min(low, l[1] - l[3] * (l[4] ?? 1)); high = Math.max(high, l[1] + l[3] * (l[4] ?? 1)); }
  const n = c.lobes.length, mid: P3 = [x / n, low + (high - low) * 0.36, z / n];
  const reach = Math.max(...c.lobes.map((l) => Math.hypot(l[0] - mid[0], l[2] - mid[2]) + l[3])), tall = (high - low) * 0.62;
  // Far off, the smaller balls go and the rest swell to fill their place.
  const lobes = lod === 2 && n > 5 ? [...c.lobes].sort((a, b) => b[3] - a[3]).slice(0, Math.max(5, Math.ceil(n * 0.6))) : c.lobes;
  const swell = lod === 0 ? 1 : lod === 1 ? 1.16 : 1.55, loose = lod === 0 ? 0.9 : 0.55, count = c.sprays[lod];
  lobes.forEach(([lx, ly, lz, r0, flat = 1], k) => {
    const r = r0 * (lobes.length < n ? 1.14 : 1);
    for (let i = 0; i < count; i++) {
      // Spread over the ball, thinner underneath where nobody looks and light doesn't reach.
      const up = lerp(-0.62, 0.98, (i + 0.5) / count), side = Math.sqrt(1 - up * up), a = i * GOLDEN + k * 1.7 + s.rng() * 0.5;
      const d: P3 = [Math.cos(a) * side, up, Math.sin(a) * side], out = r * (0.6 + 0.2 * s.rng());
      const at: P3 = [lx + d[0] * out, ly + d[1] * out * flat, lz + d[2] * out];
      const face = norm(d[0] + (s.rng() - 0.5) * loose, d[1] * 0.8 + (s.rng() - 0.5) * loose + 0.12, d[2] + (s.rng() - 0.5) * loose);
      s.card(c.also && s.rng() < c.also[1] ? c.also[0] : c.tile, at, face, r * c.size * swell * (0.88 + 0.24 * s.rng()), s.rng() * TAU, (p) => {
        const bx = (p[0] - lx) / r, by = (p[1] - ly) / (r * flat), bz = (p[2] - lz) / r;
        const cx = (p[0] - mid[0]) / reach, cy = (p[1] - mid[1]) / tall, cz = (p[2] - mid[2]) / reach;
        const rim = Math.min(1, Math.hypot(cx, cy, cz)), ball = Math.min(1, Math.hypot(bx, by, bz) / 1.1);
        return { n: norm(bx * 0.6 + cx * 0.75, by * 0.55 + cy * 0.7 + 0.2, bz * 0.6 + cz * 0.75), shade: lerp(0.56, 1, ball * 0.45 + rim * 0.55) * lerp(0.76, 1, Math.max(0, Math.min(1, (p[1] - low) / (high - low) + by * 0.2))), bend: 0.35 + 0.65 * rim };
      });
    }
  });
}

interface Broadleaf extends Crown {
  bark: FoliageTile;
  /** The trunk: how high it forks and how thick it is there and at the ground. */
  fork: number;
  trunk: number;
  lean?: number;
  /** How many of the lobes have a limb to them, close up: in a closed crown nobody sees the rest. */
  limbs: number;
  /** An open crown, with sky between its lobes: each has its own limb off the trunk at every level, or it would float. */
  open?: boolean;
  seed: number;
}
function broadleaf(t: Broadleaf, lod: FoliageLod): THREE.BufferGeometry {
  const s = new Sketch(t.seed), bow = t.lean ?? 0.12, shade = (y: number) => lerp(0.95, 0.5, Math.max(0, Math.min(1, (y - t.fork * 0.7) / (t.fork * 0.9))));
  const top: P3 = [bow, t.fork, bow * 0.4];
  s.tube(t.bark, lod === 0 ? [[0, -0.3, 0], [-bow * 0.4, t.fork * 0.42, bow * 0.3], top] : [[0, -0.3, 0], top], lod === 0 ? [t.trunk * 1.12, t.trunk * 0.86, t.trunk * 0.72] : [t.trunk * 1.12, t.trunk * 0.72], lod === 0 ? 9 : lod === 1 ? 6 : 4, { flare: lod === 0 ? 0.42 : 0.2, uTile: 2, vTile: 2.2, shade });
  const limbs = t.open ? t.lobes.length : lod === 0 ? t.limbs : lod === 1 ? Math.min(4, t.limbs) : Math.min(2, t.limbs);
  for (const l of t.lobes.slice(0, limbs)) {
    const to = t.open ? 1.02 : 0.86, end: P3 = [l[0] * to, l[1] - l[3] * (t.open ? 0 : 0.1), l[2] * to], w = t.trunk * 0.44;
    // Off the fork, or in an open crown off the trunk a little under the lobe.
    const f = t.open ? Math.max(0.3, Math.min(1, (l[1] - 0.7) / t.fork)) : 1, from: P3 = [top[0] * f, top[1] * f - (f === 1 ? 0.25 : 0), top[2] * f];
    const bend: P3 = [lerp(from[0], end[0], 0.5), lerp(t.open ? from[1] : top[1], end[1], 0.5) - (t.open ? 0.05 : 0.12) * Math.hypot(end[0], end[2]), lerp(from[2], end[2], 0.5)];
    const r = t.open ? w * 0.72 : w;
    s.tube(t.bark, lod === 0 ? [from, bend, end] : [from, end], lod === 0 ? [r, r * 0.7, r * 0.25] : [r, r * 0.3], lod === 0 ? 5 : 3, { uTile: 1, vTile: 2.2, bend: 0.4, shade });
  }
  crown(s, t, lod);
  return s.done();
}

interface Conifer {
  height: number;
  /** The lowest boughs' reach, and their height off the ground. */
  reach: number;
  skirt: number;
  /** How the crown narrows: 1 a cone, less a fuller one, near 0 a column. */
  taper: number;
  /** How far the boughs hang, radians. */
  droop: number;
  /** Boughs close up. */
  boughs: number;
  trunk: number;
  seed: number;
  bark: FoliageTile;
  tile: FoliageTile;
}
/**
 * A conifer of hanging boughs, each folded along its middle like a tent, so the tree has a thick shaggy
 * outline from the side as well as from above.
 */
function conifer(c: Conifer, lod: FoliageLod): THREE.BufferGeometry {
  const s = new Sketch(c.seed), H = c.height;
  const shade = (y: number) => lerp(0.95, 0.5, Math.max(0, Math.min(1, (y - c.skirt * 0.5) / (c.skirt * 0.6 + 0.4))));
  s.tube(c.bark, lod === 2 ? [[0, -0.3, 0], [0, H * 0.93, 0]] : [[0, -0.3, 0], [0.05, H * 0.35, -0.04], [0, H * 0.95, 0]], lod === 2 ? [c.trunk, 0.03] : [c.trunk * 1.05, c.trunk * 0.68, 0.03], lod === 0 ? 7 : lod === 1 ? 5 : 3, { flare: lod === 0 ? 0.35 : 0, uTile: 2, vTile: 2, shade });
  const reachAt = (f: number) => c.reach * Math.pow(1 - f * 0.94, c.taper) + 0.14, span = H - c.skirt - 0.45;
  const lit = (p: P3, v: number, f: number, light: number): Lit => {
    const round = Math.hypot(p[0], p[2]) || 1;
    return { n: norm((p[0] / round) * 0.84, 0.5 + f * 0.2, (p[2] / round) * 0.84), shade: Math.min(1, lerp(0.44, 1, Math.min(1, v * 1.2)) * lerp(0.78, 1, f) * light), bend: v * 0.7 };
  };
  const count = lod === 0 ? c.boughs : lod === 1 ? 14 : 8, step = Array.from({ length: count }, (_, i) => Math.pow(reachAt(i / count), 0.75));
  const total = step.reduce((x, y) => x + y, 0);
  if (lod === 0) {
    // The boughs wind up the trunk, each a step above the last in proportion to its length: thick at the foot and close
    // together at the tip, never in rings.
    for (let i = 0, up = 0; i < count; i++) {
      const f = up / total;
      up += step[i];
      // The top ones reach for the light, the low ones hang.
      const reach = reachAt(f), yaw = i * GOLDEN + (s.rng() - 0.5) * 0.5, long = reach * (0.86 + 0.28 * s.rng()), wide = Math.min(long * 0.62, 0.2 + reach * 0.42);
      const tilt = lerp(c.droop, -0.5, Math.pow(f, 3)) + (s.rng() - 0.5) * 0.24, light = 0.9 + 0.2 * s.rng(), y = c.skirt + f * span;
      const cs = Math.cos(yaw), sn = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt);
      const at = (u: number, v: number): P3 => {
        const w = (u - 0.5) * 2 * wide, out = long * v * ct, drop = long * (st * v + 0.14 * v * v) + Math.abs(w) * 0.5 * (0.4 + 0.6 * v);
        return [cs * out - sn * w, y - drop, sn * out + cs * w];
      };
      s.sheet(c.tile, 2, 2, at, (p, _u, v) => lit(p, v, f, light));
    }
  } else {
    // Further off, skirts of boughs one over the next: the same outline and no gaps, for a quarter of the triangles.
    const sides = lod === 1 ? 5 : 4;
    for (let i = 0, up = 0; i < count; i++) {
      const f = up / total, reach = reachAt(f) * 1.04, foot = c.skirt + f * span - reach * 0.4 * Math.max(0, Math.sin(c.droop)), crownTop = Math.min(H - 0.1, c.skirt + ((up + step[i] * 2) / total) * span);
      up += step[i];
      for (let k = 0; k < sides; k++) {
        const from = i * 1.05 + (k / sides) * TAU, across = (TAU / sides) * 1.12, light = 0.88 + 0.22 * s.rng(), long = 0.88 + 0.24 * s.rng();
        s.sheet(c.tile, 1, 1, (u, v) => {
          const a = from + (u - 0.5) * across, r = v ? reach * long : reach * 0.24;
          return [Math.cos(a) * r, v ? foot : crownTop, Math.sin(a) * r];
        }, (p, _u, v) => lit(p, 0.3 + v * 0.7, f, light), 2);
      }
    }
  }
  // The leader.
  for (let k = 0; k < (lod === 2 ? 1 : 2); k++) {
    const a = k * 1.57, w = 0.06 * c.reach + 0.16, tall = 0.8 + H * 0.03;
    s.sheet(c.tile, 1, 1, (u, v) => [Math.cos(a) * (u - 0.5) * 2 * w, H - tall + v * tall, Math.sin(a) * (u - 0.5) * 2 * w], (p) => ({ n: norm(p[0] * 2, 0.7, p[2] * 2), shade: 1, bend: 0.4 }));
  }
  return s.done();
}

interface Palm {
  height: number;
  /** How far the top stands off the foot. */
  lean: number;
  trunk: number;
  tile: 'palm' | 'fanPalm';
  /** Fronds near to far, how long and how wide for it, and how far they sag. */
  fronds: readonly [number, number, number];
  length: number;
  width: number;
  sag: number;
  /** From the lowest frond's rise to the youngest's, radians. */
  rise: readonly [number, number];
  /** Dead fronds hanging under the crown. */
  dry: number;
  seed: number;
}
/** A palm: a curved trunk and a round head of arching fronds, each folded along its rib. */
function palm(p: Palm, lod: FoliageLod): THREE.BufferGeometry {
  const s = new Sketch(p.seed), H = p.height, rings = lod === 0 ? 6 : lod === 1 ? 4 : 2;
  // It leans from the foot and straightens up.
  const stem = (t: number): P3 => [p.lean * (1 - (1 - t) ** 2.2), H * t - 0.3 * (1 - t), p.lean * 0.25 * t * t];
  const spine = Array.from({ length: rings + 1 }, (_, i) => stem(i / rings));
  s.tube('bark-palm', spine, spine.map((_, i) => p.trunk * (i === 0 ? 1.45 : lerp(1.05, 0.72, i / rings))), lod === 0 ? 9 : lod === 1 ? 6 : 4, { uTile: 1, vTile: 1.3, bend: 0.25, shade: (y) => lerp(1, 0.6, Math.max(0, (y - H * 0.8) / (H * 0.2))) });
  const [cx, cy, cz] = stem(1), n = p.fronds[lod], rows = lod === 0 ? 4 : 2, cols = lod === 2 ? 1 : 2;
  const frond = (tile: FoliageTile, yaw: number, rise: number, long: number, wide: number, sag: number, light: number, old: number) => {
    const cs = Math.cos(yaw), sn = Math.sin(yaw), cr = Math.cos(rise), sr = Math.sin(rise);
    s.sheet(tile, cols, rows, (u, v) => {
      const w = (u - 0.5) * 2 * wide * (0.55 + 0.45 * Math.min(1, v * 2.5)), out = 0.06 + long * v * (cr + 0.12 * v * (1 - cr)), up = long * (sr * v - sag * v * v) - Math.abs(w) * 0.42;
      return [cx + cs * out - sn * w, cy + up, cz + sn * out + cs * w];
    }, (q, _u, v) => ({ n: norm((q[0] - cx) * 0.8, 0.9 * long + (q[1] - cy) * 0.6, (q[2] - cz) * 0.8), shade: lerp(0.5, 1, Math.min(1, v * 1.6)) * lerp(1, 0.78, old) * light, bend: 0.25 + 0.75 * v }));
  };
  for (let i = 0; i < n; i++) {
    const old = 1 - (i + 0.5) / n, rise = lerp(p.rise[1], p.rise[0], old ** 0.8) + (s.rng() - 0.5) * 0.16;
    frond(p.tile, i * GOLDEN + (s.rng() - 0.5) * 0.3, rise, p.length * (0.86 + 0.2 * s.rng()) * lerp(0.86, 1, Math.min(1, old * 2)), p.length * p.width * 0.5 * [1, 1.15, 1.4][lod], p.sag * lerp(0.35, 1.2, old), 0.92 + 0.16 * s.rng(), old);
  }
  for (let i = 0, dry = [p.dry, Math.ceil(p.dry * 0.6), 0][lod]; i < dry; i++) frond('palmSkirt', (i / dry) * TAU + s.rng() * 0.4, -1.12 - 0.2 * s.rng(), p.length * 0.52, p.length * p.width * 0.3, 0.06, 0.8, 1);
  return s.done();
}

/** Fronds or leaves arching out of one root. */
function rosette(o: { tile: FoliageTile; seed: number; leaves: number; length: number; width: number; rise: number; fall: number }): THREE.BufferGeometry {
  const s = new Sketch(o.seed);
  for (let k = 0; k < o.leaves; k++) {
    const yaw = (k / o.leaves) * TAU + (s.rng() - 0.5) * 0.5, cs = Math.cos(yaw), sn = Math.sin(yaw), long = o.length * (0.78 + 0.34 * s.rng()), rise = o.rise * (0.8 + 0.4 * s.rng());
    s.sheet(o.tile, 1, 2, (u, v) => {
      const w = (u - 0.5) * o.width * long, out = long * v * 0.92 + 0.02;
      return [cs * out - sn * w, 0.02 + long * (rise * v * 1.9 - o.fall * v * v * 1.9), sn * out + cs * w];
    }, (p, _u, v) => ({ n: norm(p[0] * 0.5, 0.8, p[2] * 0.5), shade: lerp(0.5, 1, v), bend: v * 0.6 }));
  }
  return s.done();
}

/** Balls of leaves down to the ground. */
function bush(seed: number, tile: FoliageTile, also?: readonly [FoliageTile, number]): THREE.BufferGeometry {
  const s = new Sketch(seed);
  crown(s, { tile, also, lobes: [[0.03, 0.58, 0, 0.5], [-0.34, 0.32, 0.2, 0.42], [0.36, 0.3, 0.12, 0.42], [0.02, 0.3, -0.38, 0.4]], sprays: [9, 9, 9], size: 1.4 }, 0);
  return s.done();
}

/** A clipped hedge, one metre each way: a leafy block, with sprays breaking its edges. */
function hedge(): THREE.BufferGeometry {
  const s = new Sketch(877), y = (v: number) => v * 0.97 - 0.02, lit = (n: P3) => (p: P3): Lit => ({ n, shade: lerp(0.5, 1, Math.min(1, p[1] * 1.25)), bend: 0.1 * p[1] });
  const lean = 0.44; // the top narrower than the foot, as they are clipped
  for (const [cs, sn, half, run] of [[1, 0, 0.5, 0.5], [-1, 0, 0.5, 0.5], [0, 1, 0.5, 0.5], [0, -1, 0.5, 0.5]] as const) {
    s.sheet('hedge', 1, 1, (u, v) => { const w = (u - 0.5) * 2 * lerp(run, lean, v), d = lerp(half, lean, v); return [cs * w + sn * d, y(v), cs * d - sn * w]; }, lit(norm(sn, 0.35, cs)));
  }
  s.sheet('hedge', 1, 1, (u, v) => [(u - 0.5) * 2 * lean, y(1), (v - 0.5) * 2 * lean], lit([0, 1, 0]));
  for (let k = 0; k < 9; k++) {
    const u = ((k * 0.618) % 1) - 0.5, side = k % 3 === 0 ? 0 : k % 3 === 1 ? 1 : -1;
    s.card('shrub', [u * 0.86, 0.9 - 0.12 * Math.abs(side), side * 0.42], norm(s.rng() - 0.5, 0.9, side * 0.9 + s.rng() - 0.5), 0.36, s.rng() * 6, lit(norm(0, 0.9, side * 0.5)));
  }
  return s.done();
}

/** A tuft of three crossed cards. */
function tuft(seed: number, tile: FoliageTile, width: number, height: number): THREE.BufferGeometry {
  const s = new Sketch(seed);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI + s.rng() * 0.3, cs = Math.cos(a), sn = Math.sin(a), lean = (s.rng() - 0.5) * 0.5 * height;
    // Lit as the ground is: a meadow, not a stack of cards.
    s.sheet(tile, 1, 1, (u, v) => [cs * (u - 0.5) * width - sn * lean * v, v * height - 0.02, sn * (u - 0.5) * width + cs * lean * v], (_p, u, v) => ({ n: norm(cs * (u - 0.5) * 0.5, 1, sn * (u - 0.5) * 0.5), shade: lerp(0.62, 1, v), bend: v }));
  }
  return s.done();
}

/** A tree lying where it fell, its ends broken, with a stub or two of branch. */
function fallenLog(lod: FoliageLod): THREE.BufferGeometry {
  const s = new Sketch(613), shade = () => 0.95;
  s.tube('bark-pine', lod === 2 ? [[0, 0.34, -3.7], [0.05, 0.27, 3.6]] : [[0, 0.34, -3.7], [0.12, 0.38, -1.2], [-0.08, 0.33, 1.3], [0.05, 0.27, 3.6]], lod === 2 ? [0.45, 0.28] : [0.46, 0.4, 0.35, 0.27], lod === 0 ? 9 : lod === 1 ? 6 : 4, { uTile: 2, vTile: 2, shade });
  for (let k = 0; k < (lod === 0 ? 5 : lod === 1 ? 2 : 0); k++) {
    const z = -2.4 + k * 1.25, a = 0.5 + s.rng() * 2.1, l = 0.5 + s.rng() * 0.7;
    s.tube('bark-pine', [[0, 0.36, z], [Math.cos(a) * l, 0.36 + Math.sin(a) * l, z + 0.25]], [0.08, 0.03], 4, { shade });
  }
  return s.done();
}
function stump(lod: FoliageLod): THREE.BufferGeometry {
  const s = new Sketch(617), sides = lod === 0 ? 10 : 6;
  s.tube('bark-pine', [[0, -0.2, 0], [0, 0.25, 0], [0.02, 0.62, 0.02]], [0.5, 0.42, 0.4], sides, { flare: 0.5, uTile: 2, vTile: 1.6, shade: (y) => lerp(0.5, 1, Math.max(0, y) / 0.6) });
  // Its sawn face.
  s.disc('wood-end', sides, (u, v) => [0.02 + Math.cos(u * TAU) * 0.41 * v, 0.62, 0.02 + Math.sin(u * TAU) * 0.41 * v]);
  return s.done();
}

const cached = <T>(make: () => T): (() => T) => { let v: T | undefined; return () => (v ??= make()); };
/** The hyper builders make all three levels at once: keep them until each has been taken. */
function biome(species: BiomeTreeSpecies, variant: 0 | 1, wood: FoliageTile) {
  const made = cached(() => buildBiomeSpeciesGeometry(species, variant).lod);
  return (lod: FoliageLod) => skin(made()[lod].clone(), { wood, leaves: BIOME_QUADS });
}
const boughs = (c: Omit<Conifer, 'bark' | 'tile'> & Partial<Pick<Conifer, 'bark' | 'tile'>>) => (lod: FoliageLod) => conifer({ bark: 'bark-fir', tile: 'bough', ...c }, lod);
const palms = (p: Palm) => (lod: FoliageLod) => palm(p, lod);
const leafy = (t: Broadleaf) => (lod: FoliageLod) => broadleaf(t, lod);
const low = (make: () => THREE.BufferGeometry, s: Skin) => () => skin(make(), s);
const rock = (variant: 0 | 1 | 2) => (lod: FoliageLod) => skin(buildBoulderVariant(variant, lod === 0 ? 2 : 1), { wood: 'rock' });

/** Lobes in rings: how many, how far out, how high, how big. */
function lobes(seed: number, rings: readonly (readonly [count: number, out: number, y: number, r: number, flat?: number])[]): Lobe[] {
  const rng = dice(seed);
  return rings.flatMap(([count, out, y, r, flat], k) => Array.from({ length: count }, (_, i): Lobe => {
    const a = (i / count) * TAU + k * 1.1 + (rng() - 0.5) * 0.5, d = out * (0.86 + 0.28 * rng());
    return [Math.cos(a) * d, y + (rng() - 0.5) * r * 0.5, Math.sin(a) * d, r * (0.88 + 0.24 * rng()), flat ?? 0.9];
  }));
}

type Entry = Omit<FoliageKind, 'id' | 'tree'> & { tree?: boolean };
const tree = (e: Omit<Entry, 'tree' | 'reach'>): Entry => ({ ...e, tree: true, reach: Infinity });
const ENTRIES = {
  oak: tree({ leaves: 'deciduous', autumn: [0xb5662a, 0xd99a3c], sway: 0.3, height: 11, radius: 5.4, trunk: 0.46, tiles: ['bark-oak', 'oak'], build: leafy({ bark: 'bark-oak', tile: 'oak', fork: 3.1, trunk: 0.46, limbs: 6, seed: 101, sprays: [13, 8, 4], size: 1.12, lobes: lobes(102, [[5, 3, 5.4, 2.2], [3, 1.7, 7.5, 2.3], [1, 0.3, 9, 2]]) }) }),
  oakBroad: tree({ leaves: 'deciduous', autumn: [0xa85524, 0xcf8a33], sway: 0.3, height: 9.6, radius: 6.4, trunk: 0.52, tiles: ['bark-oak', 'oak'], build: leafy({ bark: 'bark-oak', tile: 'oak', fork: 2.5, trunk: 0.52, limbs: 6, seed: 107, sprays: [13, 8, 4], size: 1.12, lobes: lobes(108, [[6, 3.9, 5, 2.2, 0.8], [3, 1.9, 6.9, 2.4, 0.85], [1, 0.2, 7.7, 2]]) }) }),
  maple: tree({ leaves: 'deciduous', autumn: [0xc23320, 0xe8742a], sway: 0.28, height: 10.4, radius: 4.5, trunk: 0.36, tiles: ['bark-maple', 'maple'], build: leafy({ bark: 'bark-maple', tile: 'maple', fork: 2.9, trunk: 0.36, limbs: 5, seed: 113, sprays: [12, 8, 4], size: 1.14, lobes: lobes(114, [[5, 2.3, 5, 2], [4, 1.6, 7.1, 1.9], [1, 0.2, 8.7, 1.7]]) }) }),
  mapleBroad: tree({ leaves: 'deciduous', autumn: [0xb82a24, 0xe2602a], sway: 0.28, height: 9.8, radius: 5.2, trunk: 0.4, tiles: ['bark-maple', 'maple'], build: leafy({ bark: 'bark-maple', tile: 'maple', fork: 2.6, trunk: 0.4, limbs: 5, seed: 127, sprays: [12, 8, 4], size: 1.14, lobes: lobes(128, [[5, 3, 4.9, 2.1], [4, 2, 6.8, 2.1], [1, -0.3, 8, 1.8]]) }) }),
  birch: tree({ leaves: 'deciduous', autumn: [0xe0a92e, 0xf0cc52], sway: 0.42, height: 11.6, radius: 3.2, trunk: 0.22, tiles: ['bark-birch', 'birch'], build: leafy({ bark: 'bark-birch', tile: 'birch', fork: 6.4, trunk: 0.22, limbs: 5, lean: 0.3, seed: 131, sprays: [9, 6, 3], size: 1.24, lobes: lobes(132, [[3, 1.5, 4.7, 1.25], [4, 1.6, 6.7, 1.45], [3, 1, 8.7, 1.4], [1, 0.2, 10.2, 1.3]]) }) }),
  aspen: tree({ leaves: 'deciduous', autumn: [0xf0b429, 0xffd95a], sway: 0.45, height: 12.4, radius: 2.5, trunk: 0.2, tiles: ['bark-aspen', 'birch'], build: leafy({ bark: 'bark-aspen', tile: 'birch', fork: 8.2, trunk: 0.2, limbs: 4, lean: 0.22, seed: 137, sprays: [9, 6, 3], size: 1.24, lobes: lobes(138, [[3, 1, 6, 1.15], [3, 1.2, 7.8, 1.3], [3, 0.8, 9.6, 1.25], [1, 0, 11.1, 1.15]]) }) }),
  flameTree: tree({ leaves: 'evergreen', bloom: [0xe8351d, 0xf2502a, 0xd92a1c], sway: 0.24, height: 7.4, radius: 5.4, trunk: 0.36, tiles: ['bark-oak', 'blossom', 'birch'], build: leafy({ bark: 'bark-oak', tile: 'blossom', also: ['birch', 0.3], fork: 2.2, trunk: 0.36, limbs: 6, seed: 139, sprays: [11, 7, 4], size: 1.2, lobes: lobes(140, [[6, 3.3, 5.3, 1.8, 0.55], [3, 1.4, 6.2, 1.9, 0.6]]) }) }),
  pine: tree({ leaves: 'evergreen', sway: 0.3, height: 15.6, radius: 3.9, trunk: 0.36, tiles: ['bark-pine', 'pine'], build: leafy({ bark: 'bark-pine', tile: 'pine', fork: 12.6, trunk: 0.36, limbs: 13, open: true, lean: 0.3, seed: 149, sprays: [8, 5, 3], size: 1.3, lobes: lobes(150, [[3, 2.5, 7.4, 1.3, 0.55], [4, 2.4, 9.6, 1.5, 0.6], [4, 1.7, 11.8, 1.5, 0.65], [2, 0.7, 13.8, 1.4, 0.8]]) }) }),
  spruce: tree({ leaves: 'evergreen', sway: 0.22, height: 14.5, radius: 3.3, trunk: 0.34, tiles: ['bark-fir', 'bough'], build: boughs({ height: 14.5, reach: 3.1, skirt: 0.9, taper: 0.86, droop: 0.5, boughs: 74, trunk: 0.34, seed: 211 }) }),
  fir: tree({ leaves: 'evergreen', sway: 0.24, height: 15, radius: 2.8, trunk: 0.32, tiles: ['bark-fir', 'bough'], build: boughs({ height: 15, reach: 2.6, skirt: 1.7, taper: 0.78, droop: 0.3, boughs: 72, trunk: 0.32, seed: 311 }) }),
  firTall: tree({ leaves: 'evergreen', sway: 0.3, height: 23, radius: 3.2, trunk: 0.44, tiles: ['bark-pine', 'bough'], build: boughs({ height: 23, reach: 3, skirt: 6, taper: 0.7, droop: 0.42, boughs: 72, trunk: 0.44, seed: 733, bark: 'bark-pine' }) }),
  firYoung: tree({ leaves: 'evergreen', sway: 0.16, height: 5.6, radius: 1.7, trunk: 0.14, tiles: ['bark-fir', 'bough'], build: boughs({ height: 5.6, reach: 1.55, skirt: 0.35, taper: 0.9, droop: 0.22, boughs: 44, trunk: 0.12, seed: 97 }) }),
  cedar: tree({ leaves: 'evergreen', sway: 0.2, height: 17, radius: 4, trunk: 0.6, tiles: ['bark-pine', 'bough'], build: boughs({ height: 17, reach: 3.8, skirt: 1.2, taper: 0.6, droop: 0.55, boughs: 76, trunk: 0.6, seed: 1201, bark: 'bark-pine' }) }),
  larch: tree({ leaves: 'deciduous', autumn: [0xd99a24, 0xf2c14a], sway: 0.28, height: 16, radius: 2.9, trunk: 0.3, tiles: ['bark-pine', 'larch'], build: boughs({ height: 16, reach: 2.7, skirt: 2.4, taper: 0.8, droop: 0.3, boughs: 76, trunk: 0.3, seed: 409, bark: 'bark-pine', tile: 'larch' }) }),
  cypress: tree({ leaves: 'evergreen', sway: 0.16, height: 10, radius: 1.2, trunk: 0.18, tiles: ['bark-fir', 'bough'], build: boughs({ height: 10, reach: 1.05, skirt: 0.35, taper: 0.42, droop: -0.9, boughs: 62, trunk: 0.18, seed: 59 }) }),
  snag: tree({ leaves: 'none', sway: 0.06, height: 12.2, radius: 3, trunk: 0.4, tiles: ['bark-snag'], build: biome('snag', 0, 'bark-snag') }),
  palm: tree({ leaves: 'evergreen', sway: 0.55, height: 11, radius: 4.2, trunk: 0.28, tiles: ['bark-palm', 'palm', 'palmSkirt'], build: palms({ height: 9.4, lean: 1.3, trunk: 0.2, tile: 'palm', fronds: [17, 13, 10], length: 3.7, width: 0.46, sag: 0.62, rise: [-0.12, 1.25], dry: 5, seed: 811 }) }),
  palmTall: tree({ leaves: 'evergreen', sway: 0.6, height: 13.8, radius: 3.6, trunk: 0.26, tiles: ['bark-palm', 'palm', 'palmSkirt'], build: palms({ height: 12.2, lean: 0.5, trunk: 0.19, tile: 'palm', fronds: [16, 12, 9], length: 3.3, width: 0.46, sag: 0.56, rise: [-0.2, 1.2], dry: 6, seed: 821 }) }),
  fanPalm: tree({ leaves: 'evergreen', sway: 0.4, height: 10.6, radius: 2.2, trunk: 0.34, tiles: ['bark-palm', 'fanPalm', 'palmSkirt'], build: palms({ height: 8.8, lean: 0.25, trunk: 0.27, tile: 'fanPalm', fronds: [22, 15, 10], length: 2.05, width: 0.95, sag: 0.16, rise: [-0.6, 1.3], dry: 10, seed: 823 }) }),

  shrub: { reach: 70, leaves: 'deciduous', autumn: [0xa8542a, 0xd08a34], sway: 0.05, height: 1.2, radius: 0.9, trunk: 0, tiles: ['shrub'], build: () => bush(881, 'shrub') },
  flowerShrub: { reach: 70, leaves: 'evergreen', bloom: [0xe0409a, 0xf06ab4, 0xd8347c, 0xffffff], sway: 0.05, height: 1.2, radius: 0.9, trunk: 0, tiles: ['blossom', 'shrub'], build: () => bush(883, 'blossom', ['shrub', 0.34]) },
  /** One metre each way: scale it to the run. */
  hedge: { reach: 90, leaves: 'evergreen', sway: 0.01, height: 1, radius: 0.7, trunk: 0, tiles: ['hedge', 'shrub'], build: hedge },
  flowers: { reach: 40, leaves: 'none', bloom: [0xfff4e2, 0xf6c945, 0xe87aa8, 0xa98af0, 0xf2643c], sway: 0.05, height: 0.62, radius: 0.4, trunk: 0, tiles: ['flowers'], build: () => tuft(887, 'flowers', 0.8, 0.66) },
  groundcover: { reach: 34, leaves: 'evergreen', sway: 0, height: 0.14, radius: 0.7, trunk: 0, tiles: ['groundcover'], build: low(buildGroundcoverGeometry, { wood: 'bark-oak', leaves: UNDER_QUADS }) },
  fern: { reach: 46, leaves: 'deciduous', autumn: [0xb87a30, 0xd2a24a], sway: 0.05, height: 0.62, radius: 0.9, trunk: 0, tiles: ['fern'], build: () => rosette({ tile: 'fern', seed: 907, leaves: 11, length: 0.95, width: 0.62, rise: 0.92, fall: 0.62 }) },
  sagebrush: { reach: 60, leaves: 'evergreen', sway: 0.04, height: 1, radius: 0.8, trunk: 0, tiles: ['sagebrush'], build: low(buildSagebrushGeo, { wood: 'bark-oak', leaves: BIOME_QUADS }) },
  tropical: { reach: 60, leaves: 'evergreen', sway: 0.07, height: 1.5, radius: 1.3, trunk: 0, tiles: ['tropical'], build: () => rosette({ tile: 'tropical', seed: 929, leaves: 9, length: 1.5, width: 0.56, rise: 0.86, fall: 0.52 }) },
  agave: { reach: 56, leaves: 'evergreen', sway: 0, height: 0.9, radius: 0.9, trunk: 0, tiles: ['agave'], build: low(buildAgaveGeo, { wood: 'bark-palm', leaves: BIOME_QUADS }) },
  grass: { reach: 34, leaves: 'deciduous', autumn: [0xb39a4e, 0xd0b765], sway: 0.1, height: 0.42, radius: 0.5, trunk: 0, tiles: ['blade'], build: () => tuft(911, 'blade', 0.95, 0.5) },
  tallGrass: { reach: 52, leaves: 'deciduous', autumn: [0xb08f4a, 0xd8b868], sway: 0.2, height: 1.05, radius: 0.6, trunk: 0, tiles: ['blade'], build: () => tuft(919, 'blade', 1.1, 1.1) },
  boulderTall: { reach: 130, leaves: 'none', sway: 0, height: 1.2, radius: 1.2, trunk: 1, tiles: ['rock'], build: rock(0) },
  boulderFlat: { reach: 130, leaves: 'none', sway: 0, height: 0.6, radius: 1.6, trunk: 1.3, tiles: ['rock'], build: rock(1) },
  boulderRound: { reach: 130, leaves: 'none', sway: 0, height: 0.9, radius: 1.2, trunk: 1, tiles: ['rock'], build: rock(2) },
  fallenLog: { reach: 110, leaves: 'none', sway: 0, height: 0.8, radius: 3.8, trunk: 0.45, tiles: ['bark-pine'], build: fallenLog },
  stump: { reach: 80, leaves: 'none', sway: 0, height: 0.64, radius: 0.6, trunk: 0.42, tiles: ['bark-pine', 'wood-end'], build: stump },
} satisfies Record<string, Entry>;

export type FoliageKindId = keyof typeof ENTRIES;
export const FOLIAGE_KINDS = Object.fromEntries(
  Object.entries(ENTRIES as Record<string, Entry>).map(([id, e]) => [id, { ...e, id, tree: e.tree ?? false }]),
) as unknown as Readonly<Record<FoliageKindId, FoliageKind>>;
export const FOLIAGE_KIND_IDS = Object.keys(FOLIAGE_KINDS) as FoliageKindId[];
