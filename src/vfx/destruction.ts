/**
 * Wall breaches, presentation side — 1:1 port of Original Curbside's `render/destruction.ts`.
 *
 * Takes each breach (the simulation decides where and how big: `src/world/breaches.ts`) and shows it in the style
 * the mode picks for the live tier (`resolveStyle`): the crater on the wall (the facade shaders, `breachScars.ts`:
 * written for every breach, near or far, and kept for the run), the rubble spill decal at the wall's foot (200 s),
 * dust out of the crater tinted by the wall, and rubble: chunks thrown into the rubble world (one instanced batch,
 * cars push them, they never push anything back), or debris chips where there are none ('low'). Nothing here writes
 * to the simulation.
 *
 * Rubble runs on its own fixed 1/60 clock fed with sim-scaled time (so pause freezes it too), at most two steps a
 * frame. The original loads Rapier lazily for it; Fresnel's `RubbleWorld` (`rubble.ts`) is built in, so there is no
 * loading state and no fallback: the world is ready from the first frame.
 */
import * as THREE from 'three/webgpu';
import type { DecalSystem } from './decals';
import type { Rgb, StreetEffects } from './streetEffects';
import { puffShade } from './streetEffects';
import { AWNING_DEPTH, type BreachKind, type BreachResult, type Breaches, type Side } from '../world/breaches';
import { BreachScars } from '../world/breachScars';
import type { GroundRect } from '../world/knockables';
import {
  ChunkPlan, LIVE, RUBBLE_CAPACITY, RUBBLE_GRAVITY, RUBBLE_PROXIES, RubbleBatch, RubbleClock, RubbleSlots, RubbleWorld, SINKING, STYLE,
  TONE_CORE, TONE_SCORCHED, chipCount, needsPhysics, planChunks, resolveStyle,
  type DestructionMode, type DestructionStyle, type RubbleProxyCar, type RubbleSource, type StyleBudget,
} from './rubble';

/** Cars this close to a live rubble site get a proxy, m. */
const PROXY_RANGE = 14;
/** Cars higher than this (a jump) don't touch rubble, m. */
const PROXY_MAX_Y = 1.5;
/** A proxy whose car moved further than this since the last step is teleported, not swept, m. */
const PROXY_JUMP = 5;
/** forceSleep spares chunks this close to a car that is moving, m. */
const STIR_RANGE = 6;
/** A car this fast near rubble gets two substeps a step, m/s. */
const FAST_PROXY = 20;
/** Buildings this close to a breach become static boxes in the rubble world, m. */
const STATICS_RANGE = 16;
/** Breaches waiting to spawn their chunks (one spawns per frame; the oldest drops). */
const PENDING = 8;
/** Rubble sites (one per breach with live chunks) tracked for proxies. */
const SITES = 32;
/** A breach this far outside the last view throws no rubble or dust, m. */
const FAR_CUT = 20;
/** Chunks within the view plus this are drawn, m. */
const DRAW_MARGIN = 4;
/** Lifetimes are checked this often on the rubble clock, s. */
const TICK = 0.25;
const CONCRETE = new THREE.Color('#8a867f');
const BRICK = new THREE.Color('#8c4a3a');
const DUST = 0.55;
/** The rubble spill on the pavement outlives desktop rubble (120 s) and fades over its last 40%, s. */
export const SPILL_LIFE = 200;

/** A breach far off the map, for warmSpawn. */
const WARM_SITE = { x: 900, y: 1.2, z: 900, nx: 0, nz: 1, radius: 1.5, strength: 1, seed: 0.5, clear: 0 };

export interface DestructionDeps {
  scene: THREE.Object3D;
  effects: StreetEffects;
  /** The rubble spill's decal layer (no draw call of its own). */
  decals?: DecalSystem;
  /** The sim's craters: buildings, grid and building index come from it. */
  breaches: Breaches;
  /** The cars that push rubble (their sim states). */
  cars(): readonly RubbleProxyCar[];
  /** The player's car, first for a proxy (null on foot). */
  playerCar(): RubbleProxyCar | null;
  /** The live quality tier's name ('phone', 'low', 'medium', 'high', 'ultra'). */
  tier(): string;
  /** The shaders' clock (`worldLight.time`): the craters' birth for their hot rim and embers. */
  time(): number;
}

export interface DestructionStats {
  mode: DestructionMode;
  style: DestructionStyle;
  live: number;
  awake: number;
  sinking: number;
  drawn: number;
  proxies: number;
  statics: number;
  scars: number;
  scarCap: number;
  breaches: number;
  spawnMaxMs: number;
  spawnLastMs: number;
}

export class Destruction {
  readonly batch = new RubbleBatch(RUBBLE_CAPACITY);
  /** The craters' shader slots. */
  readonly scars = new BreachScars();
  readonly world = new RubbleWorld(RUBBLE_CAPACITY, RUBBLE_PROXIES, RUBBLE_GRAVITY);
  private readonly slots: RubbleSlots;
  private readonly clock = new RubbleClock();
  private breachCount = 0;
  private spawnMaxMs = 0;
  private spawnLastMs = 0;
  private drawn = 0;
  private tickAt = 0;
  private bodies: StyleBudget = STYLE.phone;
  private readonly deskBorn = new Uint8Array(RUBBLE_CAPACITY);
  private gen = 1;
  private drawnGen = 0;
  private readonly size = new Float32Array(RUBBLE_CAPACITY * 3);
  private readonly colour = new Float32Array(RUBBLE_CAPACITY * 3);
  private readonly fade = new Float32Array(RUBBLE_CAPACITY);
  private readonly src: RubbleSource;
  private readonly site = new Int16Array(RUBBLE_CAPACITY).fill(-1);
  private readonly siteX = new Float32Array(SITES);
  private readonly siteZ = new Float32Array(SITES);
  private readonly siteLive = new Int16Array(SITES);
  private nextSite = 0;
  private readonly pend = new Float64Array(PENDING * 10);
  private pendHead = 0;
  private pendCount = 0;
  private readonly plan = new ChunkPlan();
  private readonly planSite = { x: 0, y: 0, z: 0, nx: 0, nz: 0, radius: 0, strength: 0, seed: 0, clear: 0 };
  private readonly claimed = new Int32Array(64);
  private readonly blockers: GroundRect[] = [];
  private readonly proxyCar: Array<RubbleProxyCar | null> = new Array<RubbleProxyCar | null>(RUBBLE_PROXIES).fill(null);
  private readonly proxyX = new Float32Array(RUBBLE_PROXIES);
  private readonly proxyZ = new Float32Array(RUBBLE_PROXIES);
  private readonly candidate: Array<RubbleProxyCar | null> = new Array<RubbleProxyCar | null>(RUBBLE_PROXIES).fill(null);
  private readonly candidateKey = new Float32Array(RUBBLE_PROXIES);
  private fastProxy = false;
  private readonly lastView: GroundRect = { minX: -Infinity, minZ: -Infinity, maxX: Infinity, maxZ: Infinity };
  private readonly tmp = new THREE.Color();
  private readonly rgb: Rgb = { r: 0, g: 0, b: 0 };
  private lastStyle: DestructionStyle = 'off';
  /** The latest breach shown (tests aim the camera with it). */
  readonly lastBreach = { x: 0, y: 0, z: 0, set: false };

  constructor(private readonly d: DestructionDeps, public mode: DestructionMode = 'auto') {
    this.slots = new RubbleSlots(RUBBLE_CAPACITY, (i) => this.removeBody(i));
    this.src = { pose: this.world.pose, size: this.size, colour: this.colour, fade: this.fade };
    d.scene.add(this.batch.mesh);
    this.warmSpawn();
  }

  /** The style a breach now would be shown in. */
  get style(): DestructionStyle {
    return resolveStyle(this.mode, this.d.tier());
  }

  /** Switch the mode (`?destruction`): 'off' clears everything. */
  setMode(m: DestructionMode): void {
    if (m === this.mode) return;
    this.mode = m;
    if (m === 'off') {
      this.clear();
      this.d.breaches.reset();
      return;
    }
    this.restyleScars(this.style);
  }

  /** A blast of `kind` at (x, z): the sim's crater (if any wall is in reach) and how it's shown. Null when none. */
  blast(kind: BreachKind, x: number, z: number): BreachResult | null {
    if (this.mode === 'off') return null;
    const r = this.d.breaches.blast(kind, x, z);
    if (r) this.onBreach(r);
    return r;
  }

  /** The colour of the wall a `kind` blast at (x, z) will breach, scorched, or false when it breaches none. */
  blastPaint(kind: BreachKind, x: number, z: number, out: Rgb): boolean {
    if (this.mode === 'off') return false;
    const p = this.d.breaches.probe(kind, x, z);
    if (!p) return false;
    const c = this.wallLinear(p.building, this.tmp);
    out.r = c.r * 0.7;
    out.g = c.g * 0.7;
    out.b = c.b * 0.7;
    return true;
  }

  /** Per frame after the simulation, with sim-scaled seconds: spawn, proxies, steps, lifetimes. */
  update(simDt: number): void {
    const style = this.style;
    if (style !== this.lastStyle) {
      // 'auto' follows the live tier: a tier change restyles the scars already on the walls.
      this.lastStyle = style;
      if (style !== 'off') this.restyleScars(style);
    }
    const slots = this.slots;
    if (this.pendCount === 0 && slots.live === 0 && slots.sinking === 0) {
      this.clock.advance(simDt);
      return;
    }
    if (this.pendCount > 0) {
      this.spawnPending();
      this.gen++;
    }
    const steps = this.clock.advance(simDt);
    const w = this.world;
    if (steps > 0) {
      if (slots.live > 0) this.assignProxies(w);
      else this.parkProxies(w);
      if (w.awake > 0 || w.proxyMoved) {
        let moved = w.awake > 0;
        for (let s = 0; s < steps; s++) {
          if (w.awake === 0 && !w.proxyMoved) break;
          w.step(this.clock.step, this.fastProxy ? 2 : 1);
          if (w.awake > 0) moved = true;
        }
        if (moved) this.gen++;
      }
    }
    const now = this.clock.time;
    if (now - this.tickAt >= TICK) {
      this.tickAt = now;
      const before = slots.live * 1024 + slots.sinking;
      slots.tick(now);
      if (slots.live * 1024 + slots.sinking !== before) {
        this.gen++;
        this.updateShadows();
      }
      this.forceSleep(now);
    }
  }

  /** Test hook: `seconds` of rubble time now, in fixed 1/60 updates. */
  settle(seconds: number): void {
    for (let t = 0; t < seconds * 60 - 1e-6; t++) this.update(1 / 60);
  }

  /** Once per rendered frame: cull and write the instances. */
  draw(view: GroundRect): void {
    const lv = this.lastView;
    lv.minX = view.minX;
    lv.minZ = view.minZ;
    lv.maxX = view.maxX;
    lv.maxZ = view.maxZ;
    const batch = this.batch;
    const slots = this.slots;
    const pose = this.world.pose;
    if (slots.live + slots.sinking === 0) {
      batch.begin();
      batch.end();
      this.drawn = 0;
      return;
    }
    const x0 = view.minX - DRAW_MARGIN;
    const x1 = view.maxX + DRAW_MARGIN;
    const z0 = view.minZ - DRAW_MARGIN;
    const z1 = view.maxZ + DRAW_MARGIN;
    let dirty = this.gen !== this.drawnGen || slots.sinking > 0;
    for (let i = 0; i < RUBBLE_CAPACITY; i++) {
      const st = slots.state[i];
      if (st !== LIVE && st !== SINKING) continue;
      const x = pose[i * 7];
      const z = pose[i * 7 + 2];
      const seen = x >= x0 && x <= x1 && z >= z0 && z <= z1 ? 1 : 0;
      if (slots.seen[i] !== seen) {
        slots.seen[i] = seen;
        dirty = true;
      }
    }
    if (!dirty) {
      batch.hold();
      return;
    }
    this.drawnGen = this.gen;
    batch.begin();
    const now = this.clock.time;
    const fade = this.fade;
    let n = 0;
    for (let i = 0; i < RUBBLE_CAPACITY; i++) {
      const st = slots.state[i];
      if ((st !== LIVE && st !== SINKING) || !slots.seen[i]) continue;
      // Its end: it crumbles onto the pavement (settles, darkens, flattens and shrinks), then is gone.
      let f = 0;
      if (st === SINKING) {
        f = (now - slots.sinkAt[i]) / slots.sinkDur[i];
        if (f >= 1) continue;
        if (f < 0) f = 0;
      }
      fade[i] = f;
      batch.add(this.src, i);
      n++;
    }
    this.drawn = n;
    batch.end();
  }

  /** A fresh run: bodies, building boxes, waiting breaches, scars. */
  clear(): void {
    this.pendCount = 0;
    this.slots.clear();
    this.deskBorn.fill(0);
    this.gen++;
    this.world.clear();
    this.siteLive.fill(0);
    this.site.fill(-1);
    for (let i = 0; i < RUBBLE_PROXIES; i++) this.proxyCar[i] = null;
    this.lastBreach.set = false;
    this.scars.clear();
  }

  stats(): DestructionStats {
    const w = this.world;
    const style = this.style;
    return {
      mode: this.mode,
      style,
      live: this.slots.live,
      awake: w.awake,
      sinking: this.slots.sinking,
      drawn: this.drawn,
      proxies: w.proxiesOn,
      statics: w.statics,
      scars: this.scars.visible,
      scarCap: style === 'off' ? 0 : this.scarBudget(style).scarCap,
      breaches: this.breachCount,
      spawnMaxMs: this.spawnMaxMs,
      spawnLastMs: this.spawnLastMs,
    };
  }

  // --- Internals -------------------------------------------------------------

  /** One desktop breach's spawn path, run and undone at load, so the first real breach pays no first-call costs. */
  private warmSpawn(): void {
    const w = this.world;
    const plan = planChunks(WARM_SITE, STYLE.desktop, this.plan);
    const n = this.slots.claim(plan.count, STYLE.desktop, this.clock.time, this.claimed);
    for (let j = 0; j < n; j++) {
      const i = this.claimed[j];
      w.spawnAt(i, plan.px[j], plan.py[j], plan.pz[j], plan.qx[j], plan.qy[j], plan.qz[j], plan.qw[j], plan.hx[j], plan.hy[j], plan.hz[j], plan.vx[j], plan.vy[j], plan.vz[j], plan.wx[j], plan.wy[j], plan.wz[j]);
    }
    w.step(this.clock.step, 1);
    for (let j = 0; j < n; j++) {
      w.remove(this.claimed[j]);
      this.slots.release(this.claimed[j]);
    }
  }

  private restyleScars(style: DestructionStyle): void {
    if (style === 'off') return;
    const b = this.scarBudget(style);
    this.scars.restyle(b.richScar);
    this.scars.setCap(b.scarCap);
  }

  private updateShadows(): void {
    let desk = false;
    const st = this.slots.state;
    for (let i = 0; i < RUBBLE_CAPACITY && !desk; i++) if (this.deskBorn[i] && (st[i] === LIVE || st[i] === SINKING)) desk = true;
    this.batch.shadows = desk;
  }

  private scarBudget(style: DestructionStyle): StyleBudget {
    return style === 'desktop' ? STYLE.desktop : style === 'phone' ? STYLE.phone : STYLE.low;
  }

  /** A breach (the sim's result): its scar, spill, dust and rubble. */
  onBreach(e: BreachResult): void {
    const style = this.style;
    if (style === 'off') return;
    this.breachCount++;
    const sb = this.scarBudget(style);
    this.scars.setCap(sb.scarCap);
    const bd = this.d.breaches.buildings[e.building];
    this.scars.write(e.slot, e.x, e.y, e.z, e.radius, e.side, e.depth, e.seed, sb.richScar, this.d.time(), bd?.district ?? 'downtown');
    // Dust and gravel at the wall's foot (the decal layer: no draw call of its own), in every style.
    this.d.decals?.spawn({
      kind: this.isBrick(e.building) ? 'spillBrick' : 'spill',
      x: e.x,
      y: 0,
      z: e.z,
      angle: Math.atan2(-e.nx, -e.nz),
      width: e.radius * 1.5 + 1,
      length: e.radius * 1.5 + 1,
      life: SPILL_LIFE,
    });
    const v = this.lastView;
    if (e.x < v.minX - FAR_CUT || e.x > v.maxX + FAR_CUT || e.z < v.minZ - FAR_CUT || e.z > v.maxZ + FAR_CUT) return;
    this.lastBreach.x = e.x;
    this.lastBreach.y = e.y;
    this.lastBreach.z = e.z;
    this.lastBreach.set = true;
    const shown: DestructionStyle = needsPhysics(style) ? style : 'low';
    const b = shown === 'low' ? STYLE.low : STYLE[shown === 'desktop' ? 'desktop' : 'phone'];
    const wall = this.wallLinear(e.building, this.tmp);
    this.dust(e, b, wall);
    if (shown === 'low') {
      this.chips(e, b, chipCount(b, e.strength), wall);
      return;
    }
    if (b.chipsBase > 0) this.chips(e, b, chipCount(b, e.strength), wall);
    this.bodies = b;
    this.queue(e, shown === 'desktop' ? 2 : 1);
  }

  /** Dust out of the crater, tinted by the wall: a cloud, a ring at the foot and a haze (desktop); a short puff (phone). */
  private dust(e: BreachResult, b: StyleBudget, wall: THREE.Color): void {
    const fx = this.d.effects;
    const dust = b.dust;
    const tx = -e.nz;
    const tz = e.nx;
    const c = this.tint(wall);
    for (let i = 0; i < dust.puffs; i++) {
      const u = (Math.random() * 2 - 1) * e.radius;
      const h = (Math.random() * 2 - 1) * e.radius * 0.6;
      const sp = dust.speedMin + Math.random() * (dust.speedMax - dust.speedMin);
      const life = dust.lifeMin + Math.random() * (dust.lifeMax - dust.lifeMin);
      fx.puff(e.x + tx * u + e.nx * 0.4, Math.max(0.3, e.y + h), e.z + tz * u + e.nz * 0.4, DUST, dust.size0, dust.size1, 0.55, e.nx * sp, 0.5 + Math.random(), e.nz * sp, life, c);
    }
    if (dust.ring > 0) fx.dustRing(e.x + e.nx * 1.2, e.z + e.nz * 1.2, dust.ring, 1, 3);
    for (let i = 0; i < dust.haze; i++) {
      const u = (Math.random() * 2 - 1) * (e.radius + 2);
      const out = 1.5 + Math.random() * 3.5;
      const vx = e.nx * 0.4 + fx.windX * 0.5;
      const vz = e.nz * 0.4 + fx.windZ * 0.5;
      fx.puff(e.x + tx * u + e.nx * out, 0.5 + Math.random() * 0.8, e.z + tz * u + e.nz * out, DUST, 2.5, 6, 0.3, vx, 0.12, vz, 6 + Math.random() * 3, c);
    }
  }

  /** A third of the wall's colour into a dust puff's grey. */
  private tint(wall: THREE.Color): Rgb {
    const p = puffShade(DUST, this.rgb);
    p.r = p.r * 0.7 + wall.r * 0.3;
    p.g = p.g * 0.7 + wall.g * 0.3;
    p.b = p.b * 0.7 + wall.b * 0.3;
    return p;
  }

  /** Debris chips (the debris pool, no rubble physics) in the wall's colour. */
  private chips(e: BreachResult, b: StyleBudget, n: number, wall: THREE.Color): void {
    const tx = -e.nz;
    const tz = e.nx;
    const c = { r: 0, g: 0, b: 0 };
    for (let i = 0; i < n; i++) {
      const u = (Math.random() * 2 - 1) * e.radius * 0.7;
      const out = 3 + 6 * e.strength * (0.6 + 0.6 * Math.random());
      const side = (Math.random() * 2 - 1) * 2.5;
      const s = b.chipMin + Math.random() * (b.chipMax - b.chipMin);
      const k = (0.7 + 0.3 * Math.random()) * (Math.random() < 0.3 ? 0.45 : 1);
      c.r = wall.r * k;
      c.g = wall.g * k;
      c.b = wall.b * k;
      this.d.effects.chip(e.x + tx * u + e.nx * 0.4, e.y, e.z + tz * u + e.nz * 0.4, e.nx * out + tx * side, 2 + 3 * Math.random(), e.nz * out + tz * side, s, s * (0.5 + 0.5 * Math.random()), s * (0.7 + 0.3 * Math.random()), c, 3, 8);
    }
  }

  /** Old Town and residential walls are brick inside; the rest concrete. */
  private isBrick(building: number): boolean {
    const district = this.d.breaches.buildings[building]?.district;
    return district === 'oldtown' || district === 'residential';
  }

  /** The breached building's wall colour, linear. */
  private wallLinear(building: number, out: THREE.Color): THREE.Color {
    const bd = this.d.breaches.buildings[building];
    return bd ? out.setHex(bd.wall) : out.copy(CONCRETE);
  }

  private queue(e: BreachResult, style: 1 | 2): void {
    if (this.pendCount === PENDING) {
      this.pendHead = (this.pendHead + 1) % PENDING;
      this.pendCount--;
    }
    const k = ((this.pendHead + this.pendCount) % PENDING) * 10;
    const p = this.pend;
    p[k] = e.x;
    p[k + 1] = e.y;
    p[k + 2] = e.z;
    p[k + 3] = e.nx;
    p[k + 4] = e.nz;
    p[k + 5] = e.radius;
    p[k + 6] = e.strength;
    p[k + 7] = e.seed;
    p[k + 8] = e.building;
    p[k + 9] = style;
    this.pendCount++;
  }

  /** One waiting breach's chunks into the world (one per frame keeps a chain's spawn cost spread). */
  private spawnPending(): void {
    const k = this.pendHead * 10;
    this.pendHead = (this.pendHead + 1) % PENDING;
    this.pendCount--;
    const w = this.world;
    const t0 = performance.now();
    const p = this.pend;
    const site = this.planSite;
    site.x = p[k];
    site.y = p[k + 1];
    site.z = p[k + 2];
    site.nx = p[k + 3];
    site.nz = p[k + 4];
    site.radius = p[k + 5];
    site.strength = p[k + 6];
    site.seed = p[k + 7];
    const building = p[k + 8];
    const b = p[k + 9] === 2 ? STYLE.desktop : STYLE.phone;
    const bs = this.d.breaches;
    // A crater raised over an awning: its chunks start past the awning.
    const side: Side = site.nz < 0 ? 0 : site.nx > 0 ? 1 : site.nz > 0 ? 2 : 3;
    site.clear = bs.underAwning(building, side, side === 0 || side === 2 ? site.x : site.z, site.radius) ? AWNING_DEPTH + 0.1 : 0;
    // Nearby buildings: static boxes for the chunks to land against, and blockers they mustn't start inside.
    const near = bs.grid.near(site.x, site.z, STATICS_RANGE);
    const blockers = this.blockers;
    blockers.length = 0;
    for (let i = 0; i < near.length; i++) {
      const r = near[i];
      const bi = bs.index.get(r);
      if (bi === undefined) continue;
      blockers.push(r);
      w.addStaticBox(bi, r.minX, r.minZ, r.maxX, r.maxZ, bs.buildings[bi].height);
    }
    const plan = planChunks(site, b, this.plan, blockers);
    const now = this.clock.time;
    const n = this.slots.claim(plan.count, b, now, this.claimed);
    const si = this.claimSite(site.x, site.z);
    const wall = this.wallLinear(building, this.tmp);
    const core = this.isBrick(building) ? BRICK : CONCRETE;
    for (let j = 0; j < n; j++) {
      const slot = this.claimed[j];
      w.spawnAt(slot, plan.px[j], plan.py[j], plan.pz[j], plan.qx[j], plan.qy[j], plan.qz[j], plan.qw[j], plan.hx[j], plan.hy[j], plan.hz[j], plan.vx[j], plan.vy[j], plan.vz[j], plan.wx[j], plan.wy[j], plan.wz[j]);
      const s3 = slot * 3;
      this.size[s3] = plan.hx[j] * 2;
      this.size[s3 + 1] = plan.hy[j] * 2;
      this.size[s3 + 2] = plan.hz[j] * 2;
      const tone = plan.tone[j];
      // A wall chunk is paint over broken core: part of it shows through; each chunk's tint wanders a little.
      const m = tone === TONE_CORE ? 1 : 0.15 + 0.3 * Math.random();
      const shade = plan.shade[j] * (tone === TONE_SCORCHED ? 0.3 : 1);
      const warm = (Math.random() - 0.5) * 0.14;
      this.colour[s3] = (wall.r + (core.r - wall.r) * m) * shade * (1 + warm);
      this.colour[s3 + 1] = (wall.g + (core.g - wall.g) * m) * shade;
      this.colour[s3 + 2] = (wall.b + (core.b - wall.b) * m) * shade * (1 - warm);
      this.site[slot] = si;
      this.siteLive[si]++;
      this.deskBorn[slot] = b.shadows ? 1 : 0;
    }
    this.updateShadows();
    const ms = performance.now() - t0;
    this.spawnLastMs = ms;
    if (ms > this.spawnMaxMs) this.spawnMaxMs = ms;
  }

  private claimSite(x: number, z: number): number {
    let si = -1;
    for (let k = 0; k < SITES; k++) {
      const i = (this.nextSite + k) % SITES;
      if (this.siteLive[i] === 0) {
        si = i;
        break;
      }
    }
    if (si < 0) si = this.nextSite;
    this.nextSite = (si + 1) % SITES;
    this.siteX[si] = x;
    this.siteZ[si] = z;
    return si;
  }

  private removeBody(i: number): void {
    this.world.remove(i);
    const si = this.site[i];
    if (si >= 0 && this.siteLive[si] > 0) this.siteLive[si]--;
    this.site[i] = -1;
  }

  /** Cars near live rubble get a proxy: the player's car first, then the nearest, up to the style's count. */
  private assignProxies(w: RubbleWorld): void {
    const cap = Math.min(RUBBLE_PROXIES, this.bodies.proxies);
    const cand = this.candidate;
    const key = this.candidateKey;
    let nc = 0;
    const player = this.d.playerCar();
    const cars = this.d.cars();
    for (let vi = 0; vi < cars.length; vi++) {
      const v = cars[vi];
      if (v.y >= PROXY_MAX_Y) continue;
      let best = Infinity;
      for (let i = 0; i < SITES; i++) {
        if (this.siteLive[i] === 0) continue;
        const dx = this.siteX[i] - v.x;
        const dz = this.siteZ[i] - v.z;
        const d = dx * dx + dz * dz;
        if (d < best) best = d;
      }
      if (best > PROXY_RANGE * PROXY_RANGE) continue;
      const kk = v === player ? -1 : best;
      let j = nc < cap ? nc++ : cap;
      if (j === cap && kk >= key[cap - 1]) continue;
      if (j === cap) j = cap - 1;
      while (j > 0 && key[j - 1] > kk) {
        cand[j] = cand[j - 1];
        key[j] = key[j - 1];
        j--;
      }
      cand[j] = v;
      key[j] = kk;
    }
    for (let i = 0; i < RUBBLE_PROXIES; i++) {
      const car = this.proxyCar[i];
      if (!car) continue;
      let kept = false;
      for (let c = 0; c < nc; c++) if (cand[c] === car) kept = true;
      if (!kept) {
        this.proxyCar[i] = null;
        w.parkProxy(i);
      }
    }
    let fast = false;
    for (let c = 0; c < nc; c++) {
      const v = cand[c]!;
      let i = this.proxyCar.indexOf(v);
      let teleport = false;
      if (i < 0) {
        i = this.proxyCar.indexOf(null);
        if (i < 0) break;
        this.proxyCar[i] = v;
        teleport = true;
      }
      const dx = v.x - this.proxyX[i];
      const dz = v.z - this.proxyZ[i];
      if (dx * dx + dz * dz > PROXY_JUMP * PROXY_JUMP) teleport = true;
      this.proxyX[i] = v.x;
      this.proxyZ[i] = v.z;
      w.setProxy(i, v, teleport);
      if (v.vx * v.vx + v.vz * v.vz > FAST_PROXY * FAST_PROXY) fast = true;
    }
    for (let c = 0; c < nc; c++) cand[c] = null;
    this.fastProxy = fast;
  }

  private parkProxies(w: RubbleWorld): void {
    for (let i = 0; i < RUBBLE_PROXIES; i++) {
      if (!this.proxyCar[i]) continue;
      this.proxyCar[i] = null;
      w.parkProxy(i);
    }
    this.fastProxy = false;
  }

  /** Chunks still tumbling long after their breach with no moving car near are put to sleep. */
  private forceSleep(now: number): void {
    const w = this.world;
    if (w.awake > 0) {
      const slots = this.slots;
      const pose = w.pose;
      for (let i = 0; i < RUBBLE_CAPACITY; i++) {
        if (slots.state[i] !== LIVE || !w.awakeFlag[i] || now - slots.born[i] < STYLE.desktop.sleepAfter) continue;
        if (!w.stirredNear(pose[i * 7], pose[i * 7 + 2], STIR_RANGE)) w.sleepSlot(i);
      }
    }
    w.proxyStirred.fill(0);
  }
}
