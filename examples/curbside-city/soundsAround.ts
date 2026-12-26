/**
 * What there is to hear where the player is (`citySounds.ts` plays it): the ground underfoot, trees in the wind, a knot
 * of people talking, a bar with its music on. Looked up a few times a second from the map; no audio here.
 */
import type { Ear } from '../../src/index';
import type { CityMapFile } from '../../src/kits/urban/index';
import { SURFACE, type Surface } from '../../src/kits/urban/index';
import type { CityHeard, Footing, HauntSound, Place } from './citySounds';
import type { RoadGraph, RoadHit } from './island/roadGraph';
import { placeFor } from './places/index';

export interface GroundLookups {
  /** A country map's ground. */
  surface: ((x: number, z: number) => Surface) | null;
  /** How far into the beach, m. */
  sand: ((x: number, z: number) => number) | null;
  forest: readonly { shape: string; x: number; z: number }[];
}
interface Walker { x: number; z: number; mode: string }

const TREES = /^(palm|tree_)/;
const BARS = /\bBAR\b|TIKI/;
/** How near a tree is heard, m. */
const LEAVES = 16;
const COMPANY = 15;
const CELL = 32;

const inside = (poly: readonly (readonly [number, number])[], x: number, z: number): boolean => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
  }
  return hit;
};
/** Bars play from late afternoon until three. */
export const barsOpen = (hour: number): boolean => hour >= 16.5 || hour < 3;

/** Campfires burn from late afternoon until the campers turn in. */
export const firesLit = (hour: number): boolean => hour >= 16 || hour < 1.5;
/** How near a stream is heard, m from its bank. */
const BROOK = 45;
/** A haunt further off than this is not heard, m. */
const HAUNT = 90;

export class SoundsAround {
  readonly place: Place;
  /** Lawns between the lots, not paving. */
  private readonly yards: boolean;
  private readonly trees = new Map<string, { x: number; z: number }[]>();
  private readonly bars: { x: number; z: number }[];
  private readonly fires: { x: number; z: number }[];
  private readonly banks: [number, number][];
  private readonly falls: { x: number; z: number; reach: number } | undefined;
  private readonly parks: readonly (readonly (readonly [number, number])[])[];
  private readonly pads: readonly { x: number; z: number; rot: number; w: number; d: number }[];
  private readonly hit: RoadHit = { edge: -1, s: 0, lateral: 0, dist: 0, node: -1 };
  private readonly crowd = { x: 0, z: 0, n: 0 };
  private readonly haunts: { sound: HauntSound; x: number; z: number; gain: number; off: number }[] = [];
  private readonly ear: Ear = { x: 0, y: 0, z: 0, dirX: 0, dirZ: 1, vx: 0, vz: 0, ease: 0, behind: 0 };
  private lookIn = 0;

  constructor(private readonly mapId: string, map: CityMapFile, private readonly graph: RoadGraph, private readonly ground: GroundLookups) {
    const here = placeFor(mapId);
    this.place = here.air.sound;
    this.yards = here.ground.biome !== null;
    for (const t of [...(map.props ?? []).filter((p) => TREES.test(p.kind)), ...ground.forest.filter((f) => f.shape === 'circle')]) {
      const k = Math.floor(t.x / CELL) + ',' + Math.floor(t.z / CELL);
      const cell = this.trees.get(k);
      if (cell) cell.push(t);
      else this.trees.set(k, [t]);
    }
    const lots = map.lots as readonly { x: number; z: number; rot?: number; d: number; sign?: string }[];
    this.bars = lots.filter((l) => BARS.test(l.sign ?? '')).map((l) => ({ x: l.x + Math.sin(l.rot ?? 0) * l.d * 0.5, z: l.z + Math.cos(l.rot ?? 0) * l.d * 0.5 }));
    this.fires = (map.props ?? []).filter((p) => p.kind === 'campfire').map((p) => ({ x: p.x, z: p.z }));
    const { falls, brooks = [] } = here.air;
    this.falls = falls;
    this.banks = map.surfaces.filter((s) => brooks.includes((s as { id?: string }).id ?? '')).flatMap((s) => s.poly as unknown as [number, number][]);
    this.parks = map.surfaces.filter((s) => s.kind === 'park').map((s) => s.poly as unknown as [number, number][]);
    this.pads = (map as unknown as { pads?: SoundsAround['pads'] }).pads ?? [];
  }

  footing(x: number, z: number): Footing {
    if ((this.ground.sand?.(x, z) ?? -1) > 0) return this.graph.nearest(x, z, 12, this.hit) && this.hit.dist < this.width() / 2 + 2.5 ? 'paved' : 'sand';
    if (this.ground.surface) {
      const s = this.ground.surface(x, z);
      if (s === SURFACE.gravel || s === SURFACE.dirt) return 'loose';
      if (s !== SURFACE.paved) return this.onPad(x, z) ? 'paved' : 'grass';
      return 'paved';
    }
    if (!this.yards) return this.parks.some((p) => inside(p, x, z)) ? 'grass' : 'paved';
    // A road and its pavement, a drive or a car park; the rest is lawn.
    if (this.graph.nearest(x, z, 30, this.hit) && this.hit.dist < this.width() / 2 + 3) return 'paved';
    return this.onPad(x, z) ? 'paved' : 'grass';
  }

  /** The nearest of each kind of haunt that is open: as loud all over it as at its middle, falling off outside. */
  private atHaunts(x: number, z: number, hour: number): void {
    this.haunts.length = 0;
    for (const q of placeFor(this.mapId).air.haunts ?? []) {
      const { from = 0, to = 24, reach = 0 } = q;
      if (!(from <= to ? hour >= from && hour < to : hour >= from || hour < to)) continue;
      const d = Math.hypot(q.x - x, q.z - z), k = Math.min(1, reach / Math.max(d, 0.01));
      // The point of it nearest the listener.
      const at = { sound: q.sound, x: q.x + (x - q.x) * k, z: q.z + (z - q.z) * k, gain: q.gain ?? 1, off: Math.max(0, d - reach) };
      if (at.off > HAUNT) continue;
      const i = this.haunts.findIndex((o) => o.sound === q.sound);
      if (i < 0) this.haunts.push(at);
      else if (at.off < this.haunts[i].off) this.haunts[i] = at;
    }
  }

  update(h: CityHeard, dt: number, walkers: readonly Walker[], hour: number): void {
    if ((this.lookIn -= dt) > 0) return;
    this.lookIn = 0.25;
    h.footing = this.footing(h.x, h.z);
    const f = this.falls, roar = f ? Math.max(0, 1 - Math.hypot(f.x - h.x, f.z - h.z) / f.reach) : 0;
    this.ear.x = h.x;
    this.ear.z = h.z;
    h.falls.begin();
    if (f) h.falls.add(this.ear, f.x, f.z, 1);
    h.falls.end(roar * roar);
    // As loud as its nearest bank, from as wide as it runs past.
    let bank = BROOK;
    h.brook.begin();
    for (const [x, z] of this.banks) {
      const d = Math.hypot(x - h.x, z - h.z);
      if (d >= BROOK) continue;
      h.brook.add(this.ear, x, z, 1 - d / BROOK);
      bank = Math.min(bank, d);
    }
    h.brook.end(1 - bank / BROOK);
    this.atHaunts(h.x, h.z, hour);
    h.haunts = this.haunts;
    h.hearth = null;
    if (firesLit(hour)) for (let i = 0, best = 40; i < this.fires.length; i++) {
      const d = Math.hypot(this.fires[i].x - h.x, this.fires[i].z - h.z);
      if (d < best) { best = d; h.hearth = this.fires[i]; }
    }
    let near = 0;
    const cx = Math.floor(h.x / CELL), cz = Math.floor(h.z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const t of this.trees.get(cx + i + ',' + (cz + j)) ?? []) near += Math.max(0, 1 - Math.hypot(t.x - h.x, t.z - h.z) / LEAVES);
    }
    h.trees += (Math.min(1, near / 2) - h.trees) * 0.35;
    const c = this.crowd;
    c.x = c.z = c.n = 0;
    for (const p of walkers) {
      if (p.mode === 'down' || p.mode === 'flee' || Math.abs(p.x - h.x) > COMPANY || Math.abs(p.z - h.z) > COMPANY) continue;
      c.x += p.x;
      c.z += p.z;
      c.n++;
    }
    if (c.n > 0) {
      c.x /= c.n;
      c.z /= c.n;
    }
    h.crowd = c.n > 0 ? c : null;
    h.bar = null;
    if (!barsOpen(hour)) return;
    let best = 60;
    for (const b of this.bars) {
      const d = Math.hypot(b.x - h.x, b.z - h.z);
      if (d < best) {
        best = d;
        h.bar = b;
      }
    }
  }

  private width(): number {
    return this.graph.edges[this.hit.edge]?.width ?? 8;
  }

  private onPad(x: number, z: number): boolean {
    for (const p of this.pads) {
      const dx = x - p.x, dz = z - p.z;
      if (Math.abs(dx) > 40 || Math.abs(dz) > 40) continue;
      const c = Math.cos(p.rot), s = Math.sin(p.rot);
      if (Math.abs(c * dx - s * dz) < p.w / 2 && Math.abs(s * dx + c * dz) < p.d / 2) return true;
    }
    return false;
  }
}
