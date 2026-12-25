/**
 * What characters see and hear, and what they remember of it. Looking costs rays, and there are only so many per update:
 * pairs take turns, so a hundred watchers cost no more than ten, they only notice a little later.
 */
import type { CollisionWorld } from '../../physics/collision';
import type { NavPoint } from './path';

/** Is there nothing solid between two points? */
export type SenseClearLine = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => boolean;

/** Lines of sight through the colliders of a `CollisionWorld`, given their heights. `tags` as in its `raycast3D`. */
export function senseClearLine(world: CollisionWorld, tags?: readonly string[]): SenseClearLine {
  return (ax, ay, az, bx, by, bz) => {
    const x = bx - ax, y = by - ay, z = bz - az, l = Math.sqrt(x * x + y * y + z * z);
    return l < 1e-6 || !world.raycast3D(ax, ay, az, x, y, z, l, tags);
  };
}

export interface SenseWatcherSpec {
  /** How far it sees, m (default 40), and how wide, degrees (default 120). */
  range?: number;
  fov?: number;
  /** It notices everybody this close whichever way it looks, m (default 1.5), unless a wall is between them. */
  close?: number;
  /** Height of its eyes over its feet, m (default 1.65). */
  eyes?: number;
  /** How long it takes to notice somebody right in front of it, s (default 0.2); far away and half hidden longer. */
  notice?: number;
  /** Multiplies how far it hears (default 1; 0 is deaf). */
  hearing?: number;
  /** After this long without a sign it forgets, s (default 20). */
  memory?: number;
}

export interface SenseTarget extends NavPoint {
  readonly id: string;
  /** m, from the feet (default 1.8). */
  height: number;
}

/** What a watcher knows of somebody. */
export interface SenseMemory extends NavPoint {
  /** Who, or what a noise was called. */
  readonly id: string;
  /** In sight now. */
  seen: boolean;
  /** How it knows the place: by eye, by ear, or because it was told. */
  by: 'sight' | 'sound' | 'told';
  /** Seconds since the last sign. */
  age: number;
  /** 1 while in sight, down to 0 when it is forgotten. */
  sure: number;
  /** Its last known speed. */
  vx: number;
  vz: number;
}

interface Look {
  /** How much of it was visible at the last look, 0 to 1, and how long ago that was. */
  part: number;
  since: number;
  /** Rises to 1, and then it is noticed. */
  notice: number;
}

export class SenseWatcher implements NavPoint {
  x = 0;
  y = 0;
  z = 0;
  /** Which way it looks: any length. */
  faceX = 0;
  faceZ = 1;
  readonly spec: Readonly<Required<SenseWatcherSpec>>;
  /** @internal */ readonly looks = new Map<string, Look>();
  /** @internal */ readonly known = new Map<string, SenseMemory>();
  /** @internal Cosine of half its field of view, rounded so that every browser has the same. */
  readonly edge: number;

  constructor(readonly id: string, spec: SenseWatcherSpec) {
    this.spec = { range: spec.range ?? 40, fov: spec.fov ?? 120, close: spec.close ?? 1.5, eyes: spec.eyes ?? 1.65, notice: spec.notice ?? 0.2, hearing: spec.hearing ?? 1, memory: spec.memory ?? 20 };
    for (const [k, v] of Object.entries(this.spec)) if (!Number.isFinite(v) || v < 0) throw new RangeError(`Invalid ${k} of a watcher`);
    if (!(this.spec.fov <= 360) || !(this.spec.memory > 0)) throw new RangeError('Invalid watcher');
    this.edge = Math.round(Math.cos((this.spec.fov * Math.PI) / 360) * 1e6) / 1e6;
  }

  /** Everything it knows, the surest first. */
  memories(): SenseMemory[] {
    return [...this.known.values()].sort((a, b) => b.sure - a.sure || (a.id < b.id ? -1 : 1));
  }

  recall(id: string): SenseMemory | null {
    return this.known.get(id) ?? null;
  }

  /** How close it is to noticing somebody, 0 to 1. */
  suspicion(id: string): number {
    return this.known.get(id)?.seen ? 1 : (this.looks.get(id)?.notice ?? 0);
  }

  /** Tell it where somebody is. What it sees itself counts for more. */
  tell(of: Pick<SenseMemory, 'id' | 'x' | 'y' | 'z'> & Partial<SenseMemory>): void {
    const old = this.known.get(of.id), age = of.age ?? 0;
    if (old && old.age <= age) return;
    this.known.set(of.id, { id: of.id, x: of.x, y: of.y, z: of.z, seen: false, by: 'told', age, sure: Math.max(0, 1 - age / this.spec.memory), vx: of.vx ?? 0, vz: of.vz ?? 0 });
  }

  forget(id: string): void {
    this.known.delete(id);
    this.looks.delete(id);
  }
}

interface Noise extends NavPoint {
  id: string;
  radius: number;
}

export interface SensesOptions {
  /** Lines of sight tried per update (default 60, at least 4). A quarter of them may go to noises. */
  rays?: number;
}

export interface SensesState {
  format: 1;
  turn: number;
  /** Whose turn it is to hear the first of the noises. */
  hearer: number;
  /** In the order they take turns. */
  targets: string[];
  noises: Noise[];
  watchers: { id: string; at: number[]; looks: [string, Look][]; known: SenseMemory[] }[];
  last: [string, number, number][];
}

/** Noises that may wait to be heard. */
const NOISES = 200;
/** Heights at which somebody is looked for, as parts of their own: head, chest, knees. */
const PARTS = [0.93, 0.68, 0.3] as const;

export class Senses {
  private readonly watching: SenseWatcher[] = [];
  private readonly targets: SenseTarget[] = [];
  private last = new Map<string, [number, number]>();
  private speeds = new Map<string, [number, number]>();
  private noises: Noise[] = [];
  private turn = 0;
  private hearer = 0;
  private readonly rays: number;

  constructor(private readonly clear: SenseClearLine, options: SensesOptions = {}) {
    this.rays = options.rays ?? 60;
    if (!(this.rays > PARTS.length)) throw new RangeError(`Senses need at least ${PARTS.length + 1} rays an update`);
  }

  /** Somebody who sees and hears. Set its place and `faceX`, `faceZ` before every update. */
  watcher(id: string, spec: SenseWatcherSpec = {}): SenseWatcher {
    if (this.watching.some((w) => w.id === id)) throw new RangeError(`There is a watcher ${id} already`);
    const w = new SenseWatcher(id, spec);
    this.watching.push(w);
    return w;
  }

  /** Somebody who can be seen. Set the place of its feet before every update. A watcher of the same id is itself. */
  target(id: string, height = 1.8): SenseTarget {
    if (this.targets.some((t) => t.id === id)) throw new RangeError(`There is a target ${id} already`);
    if (!(height > 0)) throw new RangeError('Invalid height of a target');
    const t: SenseTarget = { id, x: 0, y: 0, z: 0, height };
    this.targets.push(t);
    return t;
  }

  /** Take out a watcher, a target or both. Others remember it for a while. */
  remove(id: string): void {
    for (const list of [this.watching, this.targets]) {
      const i = list.findIndex((o) => o.id === id);
      if (i < 0) continue;
      if (list === this.watching && i < this.hearer) this.hearer--;
      list.splice(i, 1);
    }
    this.last.delete(id);
    this.speeds.delete(id);
    for (const w of this.watching) {
      w.looks.delete(id);
      const m = w.known.get(id);
      if (m) m.seen = false;
    }
  }

  /** A noise that carries `radius` metres in the open and half as far through walls. `id`: who made it, if one can tell. */
  noise(id: string, at: NavPoint, radius: number): void {
    if (!Number.isFinite(at.x + at.y + at.z) || !(radius >= 0)) throw new RangeError('Invalid noise');
    this.noises.push({ id, x: at.x, y: at.y, z: at.z, radius });
    // Too many to follow: the oldest is drowned out.
    if (this.noises.length > NOISES) {
      this.noises.shift();
      this.hearer = 0;
    }
  }

  update(dt: number): void {
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    for (const t of this.targets) {
      const l = this.last.get(t.id);
      this.speeds.set(t.id, l ? [(t.x - l[0]) / dt, (t.z - l[1]) / dt] : [0, 0]);
      this.last.set(t.id, [t.x, t.z]);
    }
    for (const w of this.watching) {
      for (const l of w.looks.values()) l.since += dt;
      for (const m of w.known.values()) {
        if (!m.seen) m.age += dt;
        m.sure = m.seen ? 1 : Math.max(0, 1 - m.age / w.spec.memory);
        if (!m.sure) w.known.delete(m.id);
      }
    }
    let left = this.rays;
    left -= this.listen(Math.floor(left / 4));
    this.look(left);
  }

  /** Go on with the noises where the last update stopped. Returns the rays it took. */
  private listen(most: number): number {
    let used = 0;
    while (this.noises.length) {
      const n = this.noises[0];
      for (; this.hearer < this.watching.length; this.hearer++) {
        const w = this.watching[this.hearer];
        const d = Math.sqrt((n.x - w.x) * (n.x - w.x) + (n.y - w.y) * (n.y - w.y) + (n.z - w.z) * (n.z - w.z)), far = n.radius * w.spec.hearing;
        if (n.id === w.id || d > far || w.known.get(n.id)?.seen) continue;
        if (d > far / 2) {
          if (used === most) return used;
          used++;
          if (!this.clear(w.x, w.y + w.spec.eyes, w.z, n.x, n.y + 1, n.z)) continue;
        }
        w.known.set(n.id, { id: n.id, x: n.x, y: n.y, z: n.z, seen: false, by: 'sound', age: 0, sure: 1, vx: 0, vz: 0 });
      }
      this.noises.shift();
      this.hearer = 0;
    }
    return used;
  }

  /** Go through the pairs from where the last update stopped, until the rays are used up or all have had a turn. */
  private look(left: number): void {
    const { watching, targets } = this, pairs = watching.length * targets.length;
    if (!pairs) return;
    this.turn %= pairs;
    for (let k = 0; k < pairs; k++) {
      const w = watching[Math.floor(this.turn / targets.length)], t = targets[this.turn % targets.length];
      if (t.id !== w.id) {
        const could = this.inView(w, t);
        if (could && left < PARTS.length) return;
        let part = 0;
        if (could) {
          for (const h of PARTS) if (this.clear(w.x, w.y + w.spec.eyes, w.z, t.x, t.y + t.height * h, t.z)) part += 1 / PARTS.length;
          left -= PARTS.length;
        }
        this.judge(w, t, part);
      }
      this.turn = (this.turn + 1) % pairs;
    }
  }

  private inView(w: SenseWatcher, t: SenseTarget): boolean {
    const x = t.x - w.x, y = t.y - w.y, z = t.z - w.z, d = Math.sqrt(x * x + y * y + z * z);
    if (d <= w.spec.close) return true;
    if (d > w.spec.range) return false;
    const flat = Math.sqrt(x * x + z * z), f = Math.sqrt(w.faceX * w.faceX + w.faceZ * w.faceZ);
    return w.spec.fov >= 360 || !(flat * f > 0) || (x * w.faceX + z * w.faceZ) / (flat * f) >= w.edge;
  }

  private judge(w: SenseWatcher, t: SenseTarget, part: number): void {
    let l = w.looks.get(t.id);
    if (!l) w.looks.set(t.id, (l = { part: 0, since: 0, notice: 0 }));
    const { since } = l, m = w.known.get(t.id);
    l.since = 0;
    l.part = part;
    if (!part) {
      l.notice = Math.max(0, l.notice - since / 2);
      if (m) m.seen = false;
      return;
    }
    const x = t.x - w.x, z = t.z - w.z, d = Math.sqrt(x * x + z * z);
    // Five times as long at the end of its sight; and somebody it knows about it finds again at once.
    const time = (w.spec.notice * (1 + (4 * d) / Math.max(w.spec.range, 1e-9))) / part;
    l.notice = m || d <= w.spec.close || time <= 0 ? 1 : Math.min(1, l.notice + since / time);
    if (l.notice < 1) return;
    const [vx, vz] = this.speeds.get(t.id) ?? [0, 0];
    w.known.set(t.id, { id: t.id, x: t.x, y: t.y, z: t.z, seen: true, by: 'sight', age: 0, sure: 1, vx, vz });
  }

  /** Everything they know and how far their turns have got, as plain data. */
  save(): SensesState {
    return {
      format: 1, turn: this.turn, hearer: this.hearer, targets: this.targets.map((t) => t.id), noises: this.noises.map((n) => ({ ...n })), last: [...this.last].map(([id, [x, z]]) => [id, x, z]),
      watchers: this.watching.map((w) => ({ id: w.id, at: [w.x, w.y, w.z, w.faceX, w.faceZ], looks: [...w.looks].map(([id, l]) => [id, { ...l }]), known: [...w.known.values()].map((m) => ({ ...m })) })),
    };
  }

  /** Go on from a saved state. The same watchers and targets must be there, in any order. */
  restore(state: SensesState): void {
    if (state?.format !== 1) throw new RangeError('Not a state of senses this version can read');
    for (const s of state.watchers) if (!this.watching.some((w) => w.id === s.id)) throw new RangeError(`Add the watcher ${s.id} first`);
    for (const id of state.targets) if (!this.targets.some((t) => t.id === id)) throw new RangeError(`Add the target ${id} first`);
    // They take turns in the order they had. Any others come after them.
    const order = (list: { readonly id: string }[], ids: readonly string[]) => {
      const place = (o: { readonly id: string }) => (ids.includes(o.id) ? ids.indexOf(o.id) : ids.length);
      list.sort((a, b) => place(a) - place(b));
    };
    order(this.watching, state.watchers.map((w) => w.id));
    order(this.targets, state.targets);
    this.turn = state.turn;
    this.hearer = state.hearer;
    this.noises = state.noises.map((n) => ({ ...n }));
    this.last = new Map(state.last.map(([id, x, z]) => [id, [x, z]]));
    for (const s of state.watchers) {
      const w = this.watching.find((o) => o.id === s.id)!;
      [w.x, w.y, w.z, w.faceX, w.faceZ] = s.at;
      w.looks.clear();
      w.known.clear();
      for (const [id, l] of s.looks) w.looks.set(id, { ...l });
      for (const m of s.known) w.known.set(m.id, { ...m });
    }
  }
}
