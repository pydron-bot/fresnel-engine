/**
 * Life on foot (v0.99.25): people who stop for a chat, cross where they shouldn't, police on the beat, shoplifters and
 * pickpockets. After the original's `scenes/chats.ts`, `jaywalkers.ts`, `patrol.ts`, `shoplifters.ts` and
 * `pickpockets.ts`. Scuffles are in `streetRows.ts`.
 */
import type { SidewalkCrowdSim, SidewalkPed } from '../../src/kits/urban/index';
import type { ActiveCityScene, CityLifeStepDeps } from './livingCity';
import { GUARD, OFFICER, walkTo } from './cityServices';
import { face, passerBy, stand0, within } from './streetRows';

const MAX_CHATS = 3;
const CHAT_REACH = 1.9;
const CHAT_GAP = 1.1;
const CHAT_SECONDS = [5, 11] as const;
/** Somebody who has just had one walks on past the next, s. */
const CHATTED = 60;
const MAX_JAYWALKERS = 2;
const JAYWALK_EVERY = 9;
/** Over only when nothing gets there first, with this much to spare, s; given up at the kerb after a while. */
const JAY_PACE = 2.6;
const JAY_SPARE = 0.8;
const KERB_PATIENCE = 7;
/** Officers on foot: this long on the beat, s, and how far off they hear trouble, m. */
const BEAT_SECONDS = 100;
const BEAT_PACE = 1.15;
const HEAR = 55;
const GUARD_GIVES_UP = 12;
const PICKPOCKET_PATIENCE = 15;
const LIFT_AT = 1.15;
/** Get them within this long and the money comes back, s. */
const PICKPOCKET_AWAY = 28;

interface Chat { a: SidewalkPed; b: SidewalkPed; yawA: number; yawB: number; left: number; met: boolean }
interface Jaywalk { p: SidewalkPed; x: number; z: number; clock: number; over: boolean; yaw: number }

/** `p` runs off the way they face, round a corner when something is in the way, tiring as `clock` goes on. */
export function runOff(p: SidewalkPed, clock: number, deps: CityLifeStepDeps, rand: () => number, fast = 4.6): void {
  const pace = clock < 8 ? fast : clock < 16 ? fast * 0.7 : fast * 0.44;
  const way = p.yaw;
  walkTo(p, p.x + Math.sin(way) * 4, p.z + Math.cos(way) * 4, pace, deps);
  p.yaw = way;
  if (p.speed < pace * 0.35) p.yaw = way + (rand() < 0.5 ? 1 : -1) * (0.9 + rand() * 0.8);
}

export class FootLife {
  readonly chats: Chat[] = [];
  readonly jaywalkers: Jaywalk[] = [];
  private scanIn = 1;
  private jayIn = 5;
  private readonly chattedAt = new Map<number, number>();

  constructor(
    private readonly scenes: ActiveCityScene[],
    private readonly borrowPed: (crowd: SidewalkCrowdSim, x: number, z: number) => SidewalkPed | null,
    private readonly rand: () => number,
  ) {}

  /** The small things that go on all the time: chats and people crossing in the middle of the road. */
  stepPassersBy(deps: CityLifeStepDeps): void {
    this.scanIn -= deps.dt;
    this.jayIn -= deps.dt;
    if (this.scanIn <= 0) {
      this.scanIn = 1;
      if (this.chats.length < MAX_CHATS) this.startChat(deps);
      if (this.jayIn <= 0 && this.jaywalkers.length < MAX_JAYWALKERS) this.jayIn = this.startJaywalk(deps) ? JAYWALK_EVERY * (0.7 + this.rand() * 0.8) : 3;
    }
    for (let i = this.chats.length - 1; i >= 0; i--) if (!this.stepChat(this.chats[i], deps)) this.chats.splice(i, 1);
    for (let i = this.jaywalkers.length - 1; i >= 0; i--) if (!this.stepJaywalk(this.jaywalkers[i], deps)) this.jaywalkers.splice(i, 1);
  }

  /** Back to walking the way they were going. */
  private walkOn(p: SidewalkPed, yaw: number, deps: CityLifeStepDeps): void {
    p.sceneLocked = false;
    if (p.mode !== 'walk') return;
    p.yaw = yaw;
    deps.crowd.resumeWalking(p);
  }

  /** Two people meeting head on, near enough to be seen. */
  private startChat(deps: CityLifeStepDeps): void {
    const free = deps.crowd.pedestrians.filter((p) => passerBy(p) && within(p, deps, 4, 60) && p.speed > 0.3 && deps.simTime - (this.chattedAt.get(p.id) ?? -Infinity) > CHATTED);
    for (const a of free) {
      const b = free.find((o) => o !== a && Math.hypot(o.x - a.x, o.z - a.z) < CHAT_REACH && Math.cos(o.yaw - a.yaw) < 0.2);
      if (!b || this.rand() > 0.35) continue;
      for (const p of [a, b]) {
        p.sceneLocked = true;
        this.chattedAt.set(p.id, deps.simTime);
      }
      this.chats.push({ a, b, yawA: a.yaw, yawB: b.yaw, left: CHAT_SECONDS[0] + this.rand() * (CHAT_SECONDS[1] - CHAT_SECONDS[0]), met: false });
      return;
    }
  }

  private stepChat(c: Chat, deps: CityLifeStepDeps): boolean {
    const { a, b } = c;
    c.left -= deps.dt;
    if (a.mode !== 'walk' || b.mode !== 'walk' || c.left <= 0) {
      if (c.left <= 0) for (const p of [a, b]) deps.pedModels[p.id]?.hail(0.6);
      this.walkOn(a, c.yawA, deps);
      this.walkOn(b, c.yawB, deps);
      return false;
    }
    const d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    if (Math.abs(d - CHAT_GAP) > 0.25) {
      // A step nearer, or back.
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      const k = CHAT_GAP / 2 / d;
      walkTo(a, mx + (a.x - b.x) * k, mz + (a.z - b.z) * k, 0.8, deps, 0.05);
      walkTo(b, mx + (b.x - a.x) * k, mz + (b.z - a.z) * k, 0.8, deps, 0.05);
    } else {
      stand0(a);
      stand0(b);
      if (!c.met) {
        c.met = true;
        deps.pedModels[a.id]?.hail(0.6);
      }
    }
    face(a, b.x, b.z);
    face(b, a.x, a.z);
    return true;
  }

  private startJaywalk(deps: CityLifeStepDeps): boolean {
    for (const p of deps.crowd.pedestrians) {
      if (!passerBy(p) || !within(p, deps, 10, 50)) continue;
      const lane = deps.graph.nearestLane(p.x, p.z, 9);
      // The middle of a block, and not across half the town.
      if (!lane || lane.edge.length < 36 || lane.t < 0.25 || lane.t > 0.75 || Math.abs(lane.side) < 3.5) continue;
      const x = p.x + 2 * lane.side * lane.edge.dz;
      const z = p.z - 2 * lane.side * lane.edge.dx;
      if (!(deps.clearWalk?.(p.x, p.z, x, z) ?? true)) continue;
      p.sceneLocked = true;
      this.jaywalkers.push({ p, x, z, clock: 0, over: false, yaw: p.yaw });
      return true;
    }
    return false;
  }

  /** Seconds until something on the road crosses the line from `p` to (x, z). */
  private nextCar(p: SidewalkPed, x: number, z: number, deps: CityLifeStepDeps): number {
    const len = Math.hypot(x - p.x, z - p.z) || 1;
    const ux = (x - p.x) / len, uz = (z - p.z) / len;
    let soonest = Infinity;
    const look = (cx: number, cz: number, vx: number, vz: number, reach: number) => {
      const across = (cx - p.x) * ux + (cz - p.z) * uz;
      if (across < -1.5 || across > len + 1.5) return;
      const off = (cx - p.x) * uz - (cz - p.z) * ux;
      const closing = -Math.sign(off) * (vx * uz - vz * ux);
      const gap = Math.max(0, Math.abs(off) - reach - 0.6);
      if (gap === 0) soonest = 0;
      else if (closing > 0.3) soonest = Math.min(soonest, gap / closing);
    };
    for (const a of deps.traffic.agents) if (!a.away && !a.parked) look(a.x, a.z, Math.sin(a.yaw) * Math.max(a.speed, 3), Math.cos(a.yaw) * Math.max(a.speed, 3), a.sim.body?.reach ?? 2.4);
    // The player could be going any way: a circle round them.
    if (deps.playerInCar) {
      const off = Math.hypot(deps.playerX - (p.x + ux * len * 0.5), deps.playerZ - (p.z + uz * len * 0.5)) - len * 0.5 - 3;
      soonest = Math.min(soonest, Math.max(0, off) / Math.max(1, deps.playerSpeed));
    }
    return soonest;
  }

  private stepJaywalk(j: Jaywalk, deps: CityLifeStepDeps): boolean {
    const { p } = j;
    j.clock += deps.dt;
    if (p.mode !== 'walk' || j.clock > 25) {
      this.walkOn(p, j.yaw, deps);
      return false;
    }
    if (!j.over) {
      // A look both ways.
      stand0(p);
      face(p, j.x, j.z);
      p.yaw += Math.sin(j.clock * 2.4) * 0.7;
      if (j.clock > KERB_PATIENCE) {
        this.walkOn(p, j.yaw, deps);
        return false;
      }
      if (j.clock > 1 && this.nextCar(p, j.x, j.z, deps) > Math.hypot(j.x - p.x, j.z - p.z) / JAY_PACE + JAY_SPARE) j.over = true;
      return true;
    }
    const hurry = this.nextCar(p, j.x, j.z, deps) < 3.5;
    if (walkTo(p, j.x, j.z, hurry ? 3.8 : JAY_PACE, deps) > 0.5) return true;
    this.walkOn(p, j.yaw, deps);
    return false;
  }

  private scene(kind: ActiveCityScene['kind'], title: string, at: { x: number; z: number }, timer: number, pedIds: number[], deps: CityLifeStepDeps): ActiveCityScene {
    const sc: ActiveCityScene = { id: `${kind}-${Math.floor(deps.simTime * 10)}`, kind, title, x: at.x, z: at.z, timer, phase: 'onsite', reward: 0, carIds: [], pedIds, stage: 0, clock: 0 };
    this.scenes.push(sc);
    return sc;
  }

  /** A stretch of pavement `from`..`to` m from the player. */
  private pavement(deps: CityLifeStepDeps, from: number, to: number): { walk: number; i: number } | null {
    const { walks } = deps.crowd.network;
    const start = Math.floor(this.rand() * walks.length);
    for (let k = 0; k < walks.length; k++) {
      const walk = (start + k) % walks.length;
      const { xs, zs } = walks[walk];
      if (xs.length < 4) continue;
      const i = Math.floor(xs.length / 2);
      if (within({ x: xs[i], z: zs[i] }, deps, from, to)) return { walk, i };
    }
    return null;
  }

  // --- Police on foot -----------------------------------------------------------------------------------------------

  startBeat(deps: CityLifeStepDeps): ActiveCityScene | null {
    const at = this.pavement(deps, 45, 75);
    if (!at) return null;
    const pair = [this.borrowPed(deps.crowd, deps.playerX, deps.playerZ), this.borrowPed(deps.crowd, deps.playerX, deps.playerZ)];
    if (!pair[0] || !pair[1]) {
      for (const p of pair) if (p) p.sceneLocked = false;
      return null;
    }
    const w = deps.crowd.network.walks[at.walk];
    pair.forEach((p, k) => {
      p!.x = w.xs[at.i] + k * 0.5;
      p!.z = w.zs[at.i] + k * 0.5;
      p!.walk.walk = at.walk;
      p!.walk.i = at.i;
      p!.walk.dir = 1;
      p!.walk.cross = -1;
      deps.pedModels[p!.id]?.setOutfit(k === 0 ? OFFICER : { ...OFFICER, skin: 0x7a4a30, hair: 0x15100d });
    });
    return this.scene('foot_patrol', 'POLICE ON THE BEAT', pair[0], 400, pair.map((p) => p!.id), deps);
  }

  stepBeat(sc: ActiveCityScene, deps: CityLifeStepDeps): void {
    const [lead, mate] = sc.pedIds.map((id) => deps.crowd.pedestrians[id]);
    sc.stage = (sc.stage ?? 0) + deps.dt;
    // Attacked: they are hurt, or fighting back.
    if (lead.mode !== 'walk' || mate.mode !== 'walk') {
      if (lead.mode === 'walk' || mate.mode === 'walk') {
        const up = lead.mode === 'walk' ? lead : mate;
        const down = up === lead ? mate : lead;
        walkTo(up, down.x, down.z, 3, deps, 1.2);
      }
      sc.timer = Math.min(sc.timer, 12);
      return;
    }
    sc.x = lead.x;
    sc.z = lead.z;
    if ((deps.wanted ?? 0) > 0 && within(lead, deps, 0, 32) && (deps.clearWalk?.(lead.x, lead.z, deps.playerX, deps.playerZ) ?? true)) {
      // They can't run a car down, but they have a radio.
      stand0(lead);
      stand0(mate);
      face(lead, deps.playerX, deps.playerZ);
      face(mate, deps.playerX, deps.playerZ);
      if (Math.floor(sc.stage / 3) !== Math.floor((sc.stage - deps.dt) / 3)) {
        deps.pedModels[lead.id]?.hail(0.6);
        deps.onSpotted?.();
      }
      return;
    }
    // Trouble near by: over to it, and it stops when they get there.
    let about = sc.aboutId ? this.scenes.find((s) => s.id === sc.aboutId) : undefined;
    if (!about || about.row?.stage === 'back' || about.row?.stage === 'tow') {
      about = this.scenes.find((s) => (s.row?.stage === 'words' || s.row?.stage === 'blows') && !this.scenes.some((o) => o !== sc && o.aboutId === s.id) && Math.hypot(s.x - sc.x, s.z - sc.z) < HEAR && (deps.clearWalk?.(sc.x, sc.z, s.x, s.z) ?? true));
      sc.aboutId = about?.id;
      sc.clock = 0;
      if (about) about.attended = true;
    }
    if (about) {
      const left = walkTo(lead, about.x, about.z, about.row?.stage === 'blows' ? 4.4 : 2.6, deps, 1.9);
      this.beside(lead, mate, deps, 4.6);
      if (left <= 2) {
        stand0(lead);
        face(lead, about.x, about.z);
        sc.clock = (sc.clock ?? 0) + deps.dt;
      }
      return;
    }
    // Up and down the block.
    const w = deps.crowd.network.walks[lead.walk.walk];
    const i = Math.max(0, Math.min(w.xs.length - 1, lead.walk.i));
    if (walkTo(lead, w.xs[i], w.zs[i], BEAT_PACE, deps, 0.6) <= 0.6) {
      if (i + lead.walk.dir < 0 || i + lead.walk.dir >= w.xs.length) lead.walk.dir = lead.walk.dir === 1 ? -1 : 1;
      lead.walk.i = i + lead.walk.dir;
    }
    this.beside(lead, mate, deps, BEAT_PACE * 1.6);
    // Off shift once nobody is looking.
    if (sc.stage > BEAT_SECONDS && !within(lead, deps, 0, 62)) sc.timer = 0;
  }

  private beside(lead: SidewalkPed, mate: SidewalkPed, deps: CityLifeStepDeps, pace: number): void {
    const x = lead.x + Math.cos(lead.yaw) * 0.8 - Math.sin(lead.yaw) * 0.25;
    const z = lead.z - Math.sin(lead.yaw) * 0.8 - Math.cos(lead.yaw) * 0.25;
    if (walkTo(mate, x, z, pace, deps, 0.15) < 0.6) mate.yaw = lead.yaw;
  }

  // --- Thieves --------------------------------------------------------------------------------------------------------

  /** Out of a shop with something under one arm, and the shop's guard after them. */
  startShoplifter(deps: CityLifeStepDeps): ActiveCityScene | null {
    const at = this.pavement(deps, 18, 42);
    if (!at) return null;
    const thief = this.borrowPed(deps.crowd, deps.playerX, deps.playerZ);
    const guard = this.borrowPed(deps.crowd, deps.playerX, deps.playerZ);
    if (!thief || !guard) {
      if (thief) thief.sceneLocked = false;
      if (guard) guard.sceneLocked = false;
      return null;
    }
    const w = deps.crowd.network.walks[at.walk];
    const yaw = Math.atan2(w.xs[at.i + 1] - w.xs[at.i], w.zs[at.i + 1] - w.zs[at.i]);
    Object.assign(guard, { x: w.xs[at.i], z: w.zs[at.i], yaw });
    Object.assign(thief, { x: guard.x + Math.sin(yaw) * 4, z: guard.z + Math.cos(yaw) * 4, yaw, suspect: true });
    deps.pedModels[guard.id]?.setOutfit(GUARD);
    return this.scene('shoplifter', 'SHOPLIFTER — STOP THEM FOR A REWARD!', thief, 30, [thief.id, guard.id], deps);
  }

  stepShoplifter(sc: ActiveCityScene, deps: CityLifeStepDeps): void {
    const [thief, guard] = sc.pedIds.map((id) => deps.crowd.pedestrians[id]);
    if (!thief || !guard) {
      sc.timer = 0;
      return;
    }
    sc.clock = (sc.clock ?? 0) + deps.dt;
    if (thief.mode === 'down' || !thief.suspect) {
      // Stopped: the guard comes up for the goods.
      if (sc.stage === 0) {
        sc.stage = 1;
        sc.timer = 9;
      }
      if (guard.mode === 'walk' && walkTo(guard, thief.x, thief.z, 3.4, deps, 1.1) <= 1.2) {
        face(guard, thief.x, thief.z);
        if (sc.stage === 1) deps.pedModels[guard.id]?.cheer(1.5);
        sc.stage = 2;
      }
      return;
    }
    if (thief.mode === 'walk') runOff(thief, sc.clock, deps, this.rand);
    sc.x = thief.x;
    sc.z = thief.z;
    if (guard.mode !== 'walk') return;
    // In bursts: a sprint, then a walk.
    if (sc.clock < GUARD_GIVES_UP) walkTo(guard, thief.x, thief.z, sc.clock % 4 < 2.6 ? 4.7 : 1.8, deps, 1);
    else {
      stand0(guard);
      face(guard, thief.x, thief.z);
      if (sc.stage === 0) deps.pedModels[guard.id]?.hail(1);
      sc.stage = 3;
    }
  }

  /** Somebody strolls up to the player, who has something worth taking. */
  startPickpocket(deps: CityLifeStepDeps): ActiveCityScene | null {
    if (deps.playerInCar || !deps.lift || (deps.wanted ?? 0) > 0) return null;
    const p = deps.crowd.pedestrians.find((o) => passerBy(o) && within(o, deps, 6, 25) && (deps.clearWalk?.(o.x, o.z, deps.playerX, deps.playerZ) ?? true));
    if (!p) return null;
    p.sceneLocked = true;
    // Nobody announces a pickpocket.
    return this.scene('pickpocket', '', p, 60, [p.id], deps);
  }

  /** Returns what comes back to the player when they catch them. */
  stepPickpocket(sc: ActiveCityScene, deps: CityLifeStepDeps): number {
    const p = deps.crowd.pedestrians[sc.pedIds[0]];
    sc.clock = (sc.clock ?? 0) + deps.dt;
    sc.x = p.x;
    sc.z = p.z;
    if (sc.stage === 0) {
      if (p.mode !== 'walk' || deps.playerInCar || sc.clock > PICKPOCKET_PATIENCE) sc.timer = 0;
      else if (walkTo(p, deps.playerX, deps.playerZ, 1.9, deps, LIFT_AT) <= LIFT_AT + 0.05) {
        sc.reward = deps.lift?.() ?? 0;
        if (sc.reward <= 0) {
          sc.timer = 0;
          return 0;
        }
        sc.title = 'PICKPOCKET';
        sc.stage = 1;
        sc.clock = 0;
        p.suspect = true;
        const witness = deps.crowd.pedestrians.find((o) => passerBy(o) && Math.hypot(o.x - p.x, o.z - p.z) < 14);
        if (witness) deps.say?.(witness, 'pickpocketed');
        p.yaw += 0.5;
      }
      return 0;
    }
    if (p.mode === 'down' || !p.suspect) {
      p.suspect = false;
      sc.timer = 0;
      return sc.reward;
    }
    if (p.mode === 'walk') runOff(p, sc.clock, deps, this.rand, 4.4);
    if (sc.clock > PICKPOCKET_AWAY) sc.timer = 0;
    return 0;
  }
}
