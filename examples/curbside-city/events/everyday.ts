/**
 * What goes on without anything happening: shops put their boards out and take them in, umbrellas go up, people make for
 * a doorway, pigeons peck about until something bangs, whoever is far enough off films it, and a bar can be heard down
 * the street. All of it round the player only, and nothing is looked for more than twice a second.
 */
import type { SidewalkPed } from '../../../src/kits/urban/index';
import { withinHours, type CitizenPlace } from '../citizensAndGangs';
import { walkTo } from '../cityServices';
import type { Thing } from './props';
import type { EventWorld, Noise } from './stage';

/** A shop with a door on the street. */
export interface Shop {
  name: string;
  x: number;
  z: number;
  /** Out of the door, into the street. */
  yaw: number;
  opens: number;
  closes: number;
  late: boolean;
}

export interface LotLike { x: number; z: number; rot?: number; w?: number; d?: number }

/** The doors of the roster's shops: on whichever side of their building the nearest road is. */
export function shopsOf(places: readonly CitizenPlace[], lots: readonly LotLike[], roadNear: (x: number, z: number) => { x: number; z: number } | null, clear?: (x: number, z: number) => { x: number; z: number }): Shop[] {
  const byPlace = new Map(lots.map((l) => [`${l.x},${l.z}`, l]));
  const out: Shop[] = [];
  for (const p of places) {
    if ((p.sort !== 'shop' && p.sort !== 'late') || p.spot === null) continue;
    const lot = byPlace.get(`${p.x},${p.z}`), road = roadNear(p.x, p.z);
    if (!lot || !road) continue;
    const rot = lot.rot ?? 0, dx = road.x - p.x, dz = road.z - p.z;
    let yaw = rot, best = -Infinity, deep = 0;
    for (let i = 0; i < 4; i++) {
      const a = rot + (i * Math.PI) / 2, along = Math.sin(a) * dx + Math.cos(a) * dz;
      if (along <= best) continue;
      best = along;
      yaw = a;
      deep = (i % 2 ? (lot.w ?? 14) : (lot.d ?? 14)) / 2;
    }
    // A building set back from the road has no pavement at its door.
    if (best - deep > 16 || best < deep) continue;
    const at = { x: p.x + Math.sin(yaw) * (deep + 0.9), z: p.z + Math.cos(yaw) * (deep + 0.9) };
    const free = clear?.(at.x, at.z) ?? at;
    if (Math.hypot(free.x - at.x, free.z - at.z) > 1.2) continue;
    out.push({ name: p.spot, x: free.x, z: free.z, yaw, opens: p.opens!, closes: p.closes!, late: p.sort === 'late' });
  }
  return out;
}

export const isOpen = (s: Shop, hour: number): boolean => withinHours(hour, s.opens % 24, s.closes);

interface Bird { x: number; z: number; y: number; yaw: number; hop: number; up: number; vx: number; vz: number; coat: number }
interface Flock { x: number; z: number; birds: Bird[]; up: boolean; clock: number }
interface Board { shop: Shop; thing: Thing; flat: boolean }

const NEAR = 58;
const UMBRELLAS = [0x1b2230, 0x252d3c, 0x5b232e, 0x1e3f5c, 0x264c3a, 0x6b562e, 0x3d3848, 0x8c8a86] as const;
const COATS = [0x8d949c, 0x747c86, 0xa9aeb4, 0x5f666e, 0xd8d6d0, 0x8a6f5c] as const;
/** Rain hard enough for an umbrella, 0..1. */
const WET = 0.22;

export class Everyday {
  /** People who have been asked to do something for a moment, and what. */
  private readonly asked = new Map<SidewalkPed, { left: number; do: (p: SidewalkPed) => void }>();
  private readonly boards = new Map<Shop, Board>();
  private readonly knocked = new Map<Shop, number>();
  private readonly flocks: Flock[] = [];
  private near: SidewalkPed[] = [];
  private doors: Shop[] = [];
  private lookIn = 0;
  private flockIn = 3;
  private wasWet = false;
  private readonly inHand: Thing[] = [];
  private readonly heard = new WeakSet<Noise>();
  private readonly bangs: Noise[] = [];

  constructor(private readonly world: EventWorld, private readonly shops: readonly Shop[], private readonly rand: () => number, private readonly flockSize = 10) {}

  /** Shops with their boards out, and pigeons about (for tests and the debug panel). */
  get counts(): { boards: number; pigeons: number; asked: number } {
    return { boards: this.boards.size, pigeons: this.flocks.reduce((n, f) => n + f.birds.length, 0), asked: this.asked.size };
  }

  step(dt: number): void {
    const { deps } = this.world;
    for (const t of this.inHand) t.gone = true;
    this.inHand.length = 0;
    this.lookIn -= dt;
    if (this.lookIn <= 0) {
      this.lookIn = 0.5;
      this.near = deps.crowd.pedestrians.filter((p) => p.mode === 'walk' && this.world.far(p.x, p.z) < NEAR);
      this.doors = this.shops.filter((s) => this.world.far(s.x, s.z) < 90).sort((a, b) => this.world.far(a.x, a.z) - this.world.far(b.x, b.z)).slice(0, 14);
      this.putOutBoards();
    }
    this.stepBoards();
    this.stepRain();
    this.stepAsked(dt);
    this.stepHands();
    this.stepNoises();
    this.stepFlocks(dt);
    const bar = this.doors.find((s) => s.late && isOpen(s, deps.hour));
    if (bar && deps.night > 0.4) this.world.hooks.loop('event-bar', 'bar_music', bar.x, bar.z, 0.5);
  }

  /** Boards stand outside what is open. Somebody carries each out, or in, if the player is there to see it. */
  private putOutBoards(): void {
    const { deps } = this.world;
    for (const [shop, until] of this.knocked) if (deps.simTime > until) this.knocked.delete(shop);
    for (const s of this.doors) {
      const open = isOpen(s, deps.hour) && !(this.world.raining > 0.7);
      const has = this.boards.get(s);
      if (open && !has && this.boards.size < 8 && !this.knocked.has(s)) {
        const x = s.x + Math.sin(s.yaw) * 1.5 + Math.cos(s.yaw) * 1.3, z = s.z + Math.cos(s.yaw) * 1.5 - Math.sin(s.yaw) * 1.3;
        const clear = deps.collide?.(x, z);
        if (clear && Math.hypot(clear.x - x, clear.z - z) > 0.2) { this.knocked.set(s, deps.simTime + 600); continue; }
        this.boards.set(s, { shop: s, flat: false, thing: this.world.props.put('board', x, deps.surfaceY(x, z), z, s.yaw) });
        this.keeper(s);
      } else if (!open && has && !has.flat) {
        this.keeper(s);
        this.takeIn(has);
      }
    }
    for (const [s, b] of this.boards) if (this.world.far(s.x, s.z) > 100) this.takeIn(b);
  }

  private takeIn(b: Board): void {
    b.thing.gone = true;
    this.boards.delete(b.shop);
  }

  /** Whoever is nearest the door sees to it, facing the board for a moment, if anybody is about to be seen at it. */
  private keeper(s: Shop): void {
    if (this.world.hidden(s.x, s.z)) return;
    const p = this.free(s, 14);
    if (p) this.ask(p, 7, () => { if (this.walk(p, s.x + Math.sin(s.yaw), s.z + Math.cos(s.yaw), 1.7) < 0.7) p.yaw = s.yaw; });
  }

  /** Driven over, a board goes flat, and nobody puts it up again today. */
  private stepBoards(): void {
    const { deps } = this.world;
    for (const b of this.boards.values()) {
      if (b.flat || !deps.playerInCar || this.world.pace < 2 || this.world.far(b.thing.x, b.thing.z) > 1.7) continue;
      b.flat = true;
      b.thing.pitch = Math.PI / 2;
      b.thing.y += 0.12;
      b.thing.x += this.world.headX * 1.6;
      b.thing.z += this.world.headZ * 1.6;
      this.knocked.set(b.shop, deps.simTime + 900);
      this.world.hooks.sound('knock', b.thing.x, b.thing.z, 1.1);
    }
  }

  /** It starts to rain: those without an umbrella near a doorway run for it and wait. */
  private stepRain(): void {
    const wet = this.world.raining > WET;
    if (wet && !this.wasWet) {
      let ran = 0;
      for (const p of this.near) {
        if (ran >= 7 || p.sceneLocked || p.gangId !== null || this.hasUmbrella(p)) continue;
        const door = this.doors.find((d) => Math.hypot(d.x - p.x, d.z - p.z) < 24);
        if (!door) continue;
        const beside = ((ran++ % 3) - 1) * 0.9;
        const x = door.x - Math.sin(door.yaw) * 0.3 + Math.cos(door.yaw) * beside, z = door.z - Math.cos(door.yaw) * 0.3 - Math.sin(door.yaw) * beside;
        this.ask(p, 24 + this.rand() * 26, () => {
          if (this.world.raining < WET * 0.7) { const a = this.asked.get(p); if (a) a.left = 0; }
          if (this.walk(p, x, z, 3.6) < 0.7) p.yaw = door.yaw;
        });
      }
    }
    this.wasWet = wet;
  }

  hasUmbrella(p: SidewalkPed): boolean {
    return (p.id * 37) % 10 < 5;
  }

  private stepHands(): void {
    const { deps, props } = this.world;
    const h = deps.hour, rush = this.world.weekday < 5 && ((h > 7 && h < 9.4) || (h > 16.4 && h < 18.6));
    if (!rush && this.world.raining <= WET) return;
    let umbrellas = 0, cases = 0;
    for (const p of this.near) {
      if (p.mode !== 'walk' || p.cower > 0) continue;
      if (this.world.raining > WET && this.hasUmbrella(p) && umbrellas < 34) {
        umbrellas++;
        const t = props.put('umbrella', p.x + Math.sin(p.yaw) * 0.14 - Math.cos(p.yaw) * 0.2, deps.surfaceY(p.x, p.z) + 1.32, p.z + Math.cos(p.yaw) * 0.14 + Math.sin(p.yaw) * 0.2, p.yaw, UMBRELLAS[p.id % UMBRELLAS.length]);
        t.pitch = Math.min(0.25, p.speed * 0.08);
        t.roll = Math.sin(deps.simTime * 2.2 + p.id) * 0.03;
        this.inHand.push(t);
      } else if (rush && p.id % 4 === 1 && cases < 10 && p.gangId === null) {
        cases++;
        const swing = Math.sin(deps.simTime * 5 + p.id) * Math.min(0.12, p.speed * 0.08);
        const t = props.put('bag', p.x - Math.cos(p.yaw) * 0.32 + Math.sin(p.yaw) * swing, deps.surfaceY(p.x, p.z) + 0.42, p.z + Math.sin(p.yaw) * 0.32 + Math.cos(p.yaw) * swing, p.yaw, 0x6b5a48);
        t.w = 0.35; t.h = 0.75; t.l = 0.55;
        this.inHand.push(t);
      }
    }
  }

  private stepNoises(): void {
    for (const n of this.world.noises) {
      if (this.heard.has(n)) continue;
      this.heard.add(n);
      const reach = n.kind === 'blast' ? 90 : n.kind === 'shot' ? 55 : n.kind === 'crash' ? 24 : 12;
      for (const f of this.flocks) if (Math.hypot(f.x - n.x, f.z - n.z) < reach) this.takeOff(f, n.x, n.z);
      if (n.kind !== 'blast' && n.kind !== 'shot') continue;
      this.bangs.push(n);
      if (this.bangs.length > 4) this.bangs.shift();
      // Far enough off not to run, near enough to see: they film it. The player will be in the picture.
      let films = 0;
      for (const p of this.near) {
        const d = Math.hypot(p.x - n.x, p.z - n.z);
        if (films >= 3 || d < 20 || d > 62 || p.sceneLocked || p.gangId !== null || this.asked.has(p) || p.id % 3 !== 0) continue;
        films++;
        this.ask(p, 6 + this.rand() * 5, () => {
          p.vx = p.vz = p.speed = 0;
          p.yaw = Math.atan2(n.x - p.x, n.z - p.z);
          this.phone(p);
        });
        if (n.byPlayer) this.world.hooks.remember(p, -6);
      }
    }
  }

  private phone(p: SidewalkPed): void {
    const { deps, props } = this.world;
    const t = props.put('box', p.x + Math.sin(p.yaw) * 0.42 - Math.cos(p.yaw) * 0.16, deps.surfaceY(p.x, p.z) + 1.42, p.z + Math.cos(p.yaw) * 0.42 + Math.sin(p.yaw) * 0.16, p.yaw, 0x1b1f27);
    t.w = 0.15; t.h = 0.08; t.l = 0.012;
    this.inHand.push(t);
    deps.pedModels[p.id]?.hail(0.2);
  }

  // --- Asked for a moment --------------------------------------------------------------------------------------------

  private free(at: { x: number; z: number }, r: number): SidewalkPed | undefined {
    return this.near.find((p) => !p.sceneLocked && p.mode === 'walk' && p.gangId === null && Math.hypot(p.x - at.x, p.z - at.z) < r);
  }

  private ask(p: SidewalkPed, seconds: number, what: (p: SidewalkPed) => void): void {
    p.sceneLocked = true;
    this.asked.set(p, { left: seconds, do: what });
  }

  private stepAsked(dt: number): void {
    for (const [p, a] of this.asked) {
      a.left -= dt;
      if (a.left > 0 && p.mode === 'walk' && p.sceneLocked) {
        a.do(p);
        continue;
      }
      this.letGo(p);
    }
  }

  private letGo(p: SidewalkPed): void {
    this.asked.delete(p);
    p.sceneLocked = false;
    if (p.mode === 'walk') this.world.deps.crowd.resumeWalking(p);
  }

  private walk(p: SidewalkPed, x: number, z: number, speed: number): number {
    return walkTo(p, x, z, speed, this.world.deps, 0.6);
  }

  // --- Pigeons -------------------------------------------------------------------------------------------------------

  /** Up quickly, down slowly: what a flock overhead does after a bang at (x, z)'s end of town. */
  startled(x: number, z: number): number {
    const now = this.world.deps?.simTime ?? 0;
    let most = 0;
    for (const b of this.bangs) {
      const age = now - b.at;
      if (age < 0 || age > 14) continue;
      const d = 1 - Math.hypot(b.x - x, b.z - z) / 130;
      if (d > 0) most = Math.max(most, Math.min(1, age / 1.2) * Math.min(1, (14 - age) / 9) * d);
    }
    return most;
  }

  private takeOff(f: Flock, x: number, z: number): void {
    if (f.up) return;
    f.up = true;
    f.clock = 0;
    for (const b of f.birds) {
      const a = Math.atan2(b.x - x, b.z - z) + (this.rand() - 0.5) * 1.6, v = 4.5 + this.rand() * 3;
      b.vx = Math.sin(a) * v;
      b.vz = Math.cos(a) * v;
      b.up = 2.6 + this.rand() * 2.4;
    }
    this.world.hooks.sound('bird', f.x, f.z, 0.7, 0.7);
  }

  private stepFlocks(dt: number): void {
    const { deps, props } = this.world;
    this.flockIn -= dt;
    if (this.flockIn <= 0) {
      this.flockIn = 5;
      // By day, in the dry, somewhere ahead that nobody is looking at yet.
      if (this.flocks.length < 2 && deps.night < 0.5 && this.world.raining < WET && !((deps.snow ?? 0) > 0.4)) this.land();
    }
    const run = this.world.pace;
    for (let i = this.flocks.length - 1; i >= 0; i--) {
      const f = this.flocks[i];
      f.clock += dt;
      const d = this.world.far(f.x, f.z);
      if ((f.up && f.clock > 7) || d > 95 || (deps.night > 0.7 && this.world.hidden(f.x, f.z))) {
        this.flocks.splice(i, 1);
        continue;
      }
      if (!f.up && d < (deps.playerInCar ? 7 + run * 0.35 : 1.6 + run * 1.1)) this.takeOff(f, deps.playerX, deps.playerZ);
      for (const b of f.birds) {
        if (f.up) {
          b.x += b.vx * dt;
          b.z += b.vz * dt;
          b.y += b.up * dt;
          b.up += (1.4 - b.up) * dt * 0.6;
          const t = props.put('pigeonUp', b.x, b.y, b.z, Math.atan2(b.vx, b.vz), b.coat);
          t.h = 0.35 + 1.5 * Math.abs(Math.sin(f.clock * 17 + b.hop * 9));
          t.w = 1.1 - t.h * 0.18;
          this.inHand.push(t);
          continue;
        }
        // Two pecks, a few steps, a look round.
        b.hop -= dt;
        if (b.hop <= 0) { b.hop = 0.5 + this.rand() * 2.4; b.yaw = Math.atan2(f.x - b.x, f.z - b.z) + (this.rand() - 0.5) * 3.4; }
        const steps = b.hop > 1.3 ? 1 : 0;
        b.x += Math.sin(b.yaw) * steps * 0.42 * dt;
        b.z += Math.cos(b.yaw) * steps * 0.42 * dt;
        const t = props.put('pigeon', b.x, b.y, b.z, b.yaw, b.coat);
        t.pitch = steps ? Math.sin(deps.simTime * 14 + b.x * 9) * 0.07 : b.hop < 0.7 ? 0.55 * Math.abs(Math.sin(b.hop * 9)) : 0;
        this.inHand.push(t);
      }
    }
  }

  private land(): void {
    const { deps } = this.world;
    const near = deps.graph.edges.filter((e) => e.style !== 'causeway' && this.world.far(deps.graph.nodes[e.from].x + (e.dx * e.length) / 2, deps.graph.nodes[e.from].z + (e.dz * e.length) / 2) < 75 + e.length / 2);
    for (let i = 0; i < 8 && near.length > 0; i++) {
      const e = near[Math.floor(this.rand() * near.length)];
      const side = this.rand() < 0.5 ? -1 : 1, p = deps.graph.lanePosition(e, 0.2 + this.rand() * 0.6, side * (e.roadWidth / 2 + 1.7));
      const d = this.world.far(p.x, p.z);
      if (d < 24 || d > 75 || !this.world.hidden(p.x, p.z)) continue;
      const clear = deps.collide?.(p.x, p.z) ?? p;
      const gulls = (deps.shore?.(p.x, p.z) ?? 99) < 45;
      this.flocks.push({ x: clear.x, z: clear.z, up: false, clock: 0, birds: Array.from({ length: this.flockSize }, () => {
        const a = this.rand() * 6.28, r = Math.sqrt(this.rand()) * 1.5, x = clear.x + Math.sin(a) * r, z = clear.z + Math.cos(a) * r;
        return { x, z, y: deps.surfaceY(x, z), yaw: this.rand() * 6.28, hop: this.rand() * 2, up: 0, vx: 0, vz: 0, coat: gulls ? 0xf4f6f7 : COATS[Math.floor(this.rand() * COATS.length)] };
      }) });
      return;
    }
  }

  /** The map is being left, or somebody wants the street to themselves. */
  clear(): void {
    for (const p of [...this.asked.keys()]) this.letGo(p);
    for (const b of [...this.boards.values()]) this.takeIn(b);
    for (const t of this.inHand) t.gone = true;
    this.inHand.length = this.flocks.length = 0;
    this.knocked.clear();
  }
}
