/**
 * The height of what is drawn underfoot. The game plays on one flat ground, and the pavement, the road and the kerb
 * stones are drawn up to 14 cm above it: people stand on what they are seen to stand on. For the picture only, nothing
 * in the game asks here.
 *
 * Read once from the meshes while the place is built: heights in half metre squares, kept only where something is laid,
 * and the kerb stones as the lines they are. Looking a height up costs a few numbers and no memory.
 */
import type * as THREE from 'three/webgpu';
import type { Steps } from '../../../src/core/steps';
import type { KerbLine } from '../../../src/world/kerbs';

/** A square's side, m, and how many go along a tile. */
const CELL = 0.5;
const TILE = 64;
/** The unit heights are kept in, m: a byte goes up to 12.75 cm. */
const UNIT = 0.0005;
/** What lies lower or higher than this isn't a surface laid on the ground, m. */
const LOWEST = 0.01;
const HIGHEST = 0.127;
/** The kerbs' squares, m, and a stone: its width and its height over the pavement, and the pavement's (`world/kerbs.ts`). */
const KERB_CELL = 8;
const STONE_WIDTH = 0.215;
const PAVEMENT = 0.074;
const RISE = 0.07;
/** Numbers a stretch of kerb takes: its start, its way, how far down it goes at each end, and the pavement's side. */
const K = 7;

export class LaidGround {
  private readonly tiles = new Map<number, Uint8Array>();
  private kerbs = new Float32Array(0);
  private readonly near = new Map<number, number[]>();

  /** Lay a flat mesh's triangles, as they are before any hill lifts them. */
  *lay(geometry: THREE.BufferGeometry): Steps<void> {
    const at = geometry.getAttribute('position'), index = geometry.index;
    const count = index ? index.count : at.count;
    let squares = 0;
    for (let i = 0; i + 2 < count; i += 3) {
      const a = index ? index.getX(i) : i, b = index ? index.getX(i + 1) : i + 1, c = index ? index.getX(i + 2) : i + 2;
      const y = Math.max(at.getY(a), at.getY(b), at.getY(c));
      if (y < LOWEST || y > HIGHEST) continue;
      squares += this.fill(at.getX(a), at.getZ(a), at.getX(b), at.getZ(b), at.getX(c), at.getZ(c), Math.round(y / UNIT));
      if (squares > 40000) {
        squares = 0;
        yield 'the ground underfoot';
      }
    }
  }

  /** The kerb stones along these lines. */
  *layKerbs(lines: readonly KerbLine[]): Steps<void> {
    const all: number[] = [];
    let since = 0;
    for (const { points, side } of lines) {
      if (since > 1500) {
        since = 0;
        yield 'the kerbs underfoot';
      }
      since += points.length;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i], dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
        if (length < 1e-4) continue;
        const n = all.length;
        all.push(a.x, a.z, dx, dz, a.drop ?? 0, b.drop ?? 0, side);
        // The squares its face and its back run through.
        for (let s = 0; ; s = Math.min(length, s + KERB_CELL / 4)) {
          for (let out = 0; out < 2; out++) {
            const o = (out * STONE_WIDTH * side) / length;
            const key = keyOf(Math.floor((a.x + (dx * s) / length - dz * o) / KERB_CELL), Math.floor((a.z + (dz * s) / length + dx * o) / KERB_CELL));
            const list = this.near.get(key);
            if (!list) this.near.set(key, [n]);
            else if (list[list.length - 1] !== n) list.push(n);
          }
          if (s >= length) break;
        }
      }
    }
    this.kerbs = Float32Array.from(all);
  }

  /** How high the street or the pavement here lies over the game's ground, m, without its kerbs. */
  paved(x: number, z: number): number {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
    const tile = this.tiles.get(keyOf(Math.floor(i / TILE), Math.floor(j / TILE)));
    return tile ? tile[(j & (TILE - 1)) * TILE + (i & (TILE - 1))] * UNIT : 0;
  }

  /** The same with its kerbs: what a shoe comes down on. */
  underfoot(x: number, z: number): number {
    const base = this.paved(x, z);
    return base > 0 ? Math.max(base, this.kerbAt(x, z)) : base;
  }

  private kerbAt(x: number, z: number): number {
    const list = this.near.get(keyOf(Math.floor(x / KERB_CELL), Math.floor(z / KERB_CELL)));
    if (!list) return 0;
    const k = this.kerbs;
    let top = 0;
    for (let i = 0; i < list.length; i++) {
      const o = list[i], dx = k[o + 2], dz = k[o + 3], d2 = dx * dx + dz * dz, px = x - k[o], pz = z - k[o + 1];
      const t = (px * dx + pz * dz) / d2;
      if (t < 0 || t > 1) continue;
      const out = ((px * -dz + pz * dx) * k[o + 6]) / Math.sqrt(d2);
      if (out >= 0 && out <= STONE_WIDTH) top = Math.max(top, PAVEMENT + RISE * (1 - k[o + 4] * (1 - t) - k[o + 5] * t));
    }
    return top;
  }

  /** Every square whose middle a triangle covers; returns how many it went through. */
  private fill(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, height: number): number {
    const j0 = Math.ceil(Math.min(az, bz, cz) / CELL - 0.5), j1 = Math.floor(Math.max(az, bz, cz) / CELL - 0.5);
    let n = 0;
    for (let j = j0; j <= j1; j++) {
      const z = (j + 0.5) * CELL;
      let from = Infinity, to = -Infinity;
      for (let e = 0; e < 3; e++) {
        const x0 = e === 0 ? ax : e === 1 ? bx : cx, z0 = e === 0 ? az : e === 1 ? bz : cz;
        const x1 = e === 0 ? bx : e === 1 ? cx : ax, z1 = e === 0 ? bz : e === 1 ? cz : az;
        if (z0 === z1 || (z < z0 && z < z1) || (z > z0 && z > z1)) continue;
        const x = x0 + ((x1 - x0) * (z - z0)) / (z1 - z0);
        from = Math.min(from, x);
        to = Math.max(to, x);
      }
      const i1 = Math.floor(to / CELL - 0.5);
      for (let i = Math.ceil(from / CELL - 0.5); i <= i1; i++) {
        const key = keyOf(Math.floor(i / TILE), Math.floor(j / TILE));
        let tile = this.tiles.get(key);
        if (!tile) this.tiles.set(key, (tile = new Uint8Array(TILE * TILE)));
        const at = (j & (TILE - 1)) * TILE + (i & (TILE - 1));
        if (tile[at] < height) tile[at] = height;
        n++;
      }
    }
    return n;
  }
}

const keyOf = (i: number, j: number): number => i * 0x100000 + j;
