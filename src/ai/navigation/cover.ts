/** Places to hide: next to a wall, out of sight of everybody who looks for one, and not too far to walk. */
import type { NavMesh, NavSpot } from './mesh';
import { NavSearch, type NavPath, type NavPoint } from './path';
import type { SenseClearLine } from './senses';

export interface CoverOptions {
  /** How far to look for one, m (default 20). */
  radius?: number;
  /** Height of the eyes looking for one over their feet (default 1.65), and of one's own head standing (default 1.75) and crouching (default 1), m. */
  eyes?: number;
  standing?: number;
  crouching?: number;
  /** Not nearer than this to any of them, m (default 5). */
  away?: number;
}

export interface CoverPlace extends NavPoint {
  /** Low cover hides only somebody who crouches. */
  crouch: boolean;
  path: NavPath;
  /** Lower is better: metres to walk, and more for low cover and for walking towards them. */
  cost: number;
}

/** Looks at a few places per frame. */
export class CoverSearch {
  /** The best one so far; final once `done`. */
  best: CoverPlace | null = null;
  done = false;
  /** How many places were looked at, and why they were no good. */
  readonly tried = { places: 0, seen: 0, near: 0, unreachable: 0 };
  private readonly list: { spot: NavSpot; least: number }[] = [];
  private readonly start: NavSpot | null;
  private readonly o: Required<CoverOptions>;
  private at = 0;

  constructor(private readonly mesh: NavMesh, private readonly clear: SenseClearLine, from: NavPoint, private readonly threats: readonly NavPoint[], options: CoverOptions = {}) {
    this.o = { radius: options.radius ?? 20, eyes: options.eyes ?? 1.65, standing: options.standing ?? 1.75, crouching: options.crouching ?? 1, away: options.away ?? 5 };
    if (!Object.values(this.o).every((v) => Number.isFinite(v) && v >= 0)) throw new RangeError('Invalid cover options');
    this.start = mesh.nearest(from.x, from.y, from.z);
    if (!this.start) {
      this.done = true;
      return;
    }
    const seen = new Set<string>(), { x, y, z } = this.start;
    // One place every half metre of wall is enough.
    for (const { spot, way } of mesh.edges(x, z, this.o.radius, Math.max(1, Math.round(0.5 / mesh.rules.cell)))) {
      const dx = way === 0 ? 1 : way === 2 ? -1 : 0, dz = way === 1 ? 1 : way === 3 ? -1 : 0;
      // The wall has to be on the side of one of them.
      if (!threats.some((t) => (t.x - spot.x) * dx + (t.z - spot.z) * dz > 0)) continue;
      const id = `${spot.x},${spot.y},${spot.z}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const d = Math.sqrt((spot.x - x) * (spot.x - x) + (spot.y - y) * (spot.y - y) + (spot.z - z) * (spot.z - z));
      this.list.push({ spot, least: d + this.towards(spot) });
    }
    this.list.sort((a, b) => a.least - b.least || a.spot.x - b.spot.x || a.spot.z - b.spot.z || a.spot.y - b.spot.y);
  }

  /** How much nearer to them it is than where one is now, m. */
  private towards(p: NavPoint): number {
    let most = 0;
    for (const t of this.threats) {
      const now = Math.sqrt((this.start!.x - t.x) ** 2 + (this.start!.z - t.z) ** 2), then = Math.sqrt((p.x - t.x) ** 2 + (p.z - t.z) ** 2);
      most = Math.max(most, now - then);
    }
    return most;
  }

  private hidden(p: NavPoint, height: number): boolean {
    return this.threats.every((t) => !this.clear(t.x, t.y + this.o.eyes, t.z, p.x, p.y + height, p.z));
  }

  /** Look at up to `places` more. Returns whether it is done. */
  run(places = Infinity): boolean {
    for (let i = 0; i < places && !this.done; i++) {
      const c = this.list[this.at++];
      // The rest is further away than the best one.
      if (!c || (this.best && c.least >= this.best.cost)) {
        this.done = true;
        break;
      }
      this.tried.places++;
      const { spot } = c;
      if (spot.plot.gone || this.threats.some((t) => (t.x - spot.x) ** 2 + (t.z - spot.z) ** 2 < this.o.away * this.o.away)) {
        this.tried.near++;
        continue;
      }
      if (!this.hidden(spot, this.o.crouching)) {
        this.tried.seen++;
        continue;
      }
      const crouch = !this.hidden(spot, this.o.standing), search = new NavSearch(this.mesh, this.start!, spot, 400);
      search.run();
      if (!search.path?.complete || search.path.length > this.o.radius * 2) {
        this.tried.unreachable++;
        continue;
      }
      const cost = search.path.length + this.towards(spot) + (crouch ? 3 : 0);
      if (!this.best || cost < this.best.cost) this.best = { x: spot.x, y: spot.y, z: spot.z, crouch, path: search.path, cost };
    }
    return this.done;
  }
}

/** The best cover at once, or null. */
export function findCover(mesh: NavMesh, clear: SenseClearLine, from: NavPoint, threats: readonly NavPoint[], options?: CoverOptions): CoverPlace | null {
  mesh.refresh();
  const s = new CoverSearch(mesh, clear, from, threats, options);
  s.run();
  return s.best;
}
