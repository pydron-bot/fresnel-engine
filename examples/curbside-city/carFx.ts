/**
 * Curbside's per-car visuals, every render frame (1:1 original `render/fxDriving.ts` `DrivingFx` + `render/
 * vehicleBatch.ts`'s lights + `render/trafficLook.ts` / `driversLook.ts` / `emergencyLook.ts` / `northridgeLook.ts`'s
 * car lights), for the player's car, the police and traffic alike:
 *  - body motion (`CarBodyMotion`: pitch / roll / squash springs from each car's acceleration, crash jolts, landing
 *    slams, blast hops), also for far cars so they don't snap when they come into view;
 *  - a stitched rubber ribbon from each rear wheel (per-archetype wheel tracks: `WHEELS`; one down the middle on a
 *    bike or snowmobile) whenever it skids, brown ruts on loose ground, damp tracks out of the water, rubber streaks
 *    off burst tyres then rim sparks;
 *  - tyre smoke on a real slide (the player's warming grey → gold → hot pink with the drift's points), dust off dry
 *    loose ground and park lawns, spray rooster-tails off a wet road, wind streaks past the player's car at speed;
 *  - at night 13 m headlight cones and lamp flares, tail and brake lights, light trails and wet-road smears; light
 *    bars and their wash; neon underglow; indicators, hazards, car alarms and the snowplough's beacons.
 * Everything draws through two batches: {@link GlowSprites} (one draw) and {@link GroundRibbons} (one draw), plus the
 * game's pooled particles: a whole traffic jam's lights and marks add two draw calls.
 */
import * as THREE from 'three/webgpu';
import {
  FxKind,
  fxEmit,
  GlowSprites,
  GLOW,
  type FxEmit,
  type ParticleSystem,
} from '../../src/index';
import type { RibbonKind } from '../../src/kits/vehicles/index';
import {
  isLoose,
  SURFACE,
  type Surface,
  type SirenSlots,
  worldLight,
} from '../../src/kits/urban/index';
import {
  CarBodyMotion,
  carBodyPose,
  createCarBodyPose,
  createCarLightTrack,
  crashScuff,
  DEFAULT_CAR_DIMS,
  DriftMeter,
  driftTint,
  drawAlarm,
  drawCarLights,
  drawHazards,
  drawIndicator,
  drawPloughBeacon,
  drawUnderglow,
  CarShade,
  dustRate,
  dustTint,
  DUST_DRY,
  DUST_PER_FRAME,
  FX_RANGE,
  GroundRibbons,
  hazardsLit,
  indicatorLit,
  alarmLit,
  lampsOn,
  LAWN_DUST,
  lawnDustRate,
  pickUnderglow,
  RIBBON,
  RIM_MARK,
  skidAmount,
  SkidTrail,
  SPRAY_TINT,
  sprayRate,
  streakRate,
  trackCarLights,
  tyreSmokeRate,
  untrackCarLights,
  carDimsOf,
  carLampsOf,
  type CarBodyPose,
  type CarDims,
  type CarLightTrack,
  type SkidInput,
  type VehicleState,
} from '../../src/kits/vehicles/index';
import type { VehicleArchetype } from './economy';
import type { CarLampsLit } from './lampFlares';
import { VEHICLE_SPECS } from './vehicles';

/** Rear axle (m behind the root, along the car) and half the track width, per model (1:1 `fxDriving.ts` `WHEELS`). */
export const WHEELS: Readonly<Record<VehicleArchetype, { rear: number; track: number }>> = {
  sedan: { rear: 1.35, track: 0.78 },
  compact: { rear: 1.15, track: 0.74 },
  sports: { rear: 1.3, track: 0.8 },
  van: { rear: 1.55, track: 0.82 },
  police: { rear: 1.35, track: 0.8 },
  taxi: { rear: 1.35, track: 0.78 },
  pickup: { rear: 1.6, track: 0.82 },
  muscle: { rear: 1.42, track: 0.82 },
  limo: { rear: 2.3, track: 0.8 },
  police_suv: { rear: 1.45, track: 0.83 },
  swat: { rear: 1.85, track: 0.92 },
  ambulance: { rear: 1.75, track: 0.9 },
  firetruck: { rear: 2.7, track: 1.05 },
  garbage_truck: { rear: 2.7, track: 1.05 },
  tow_truck: { rear: 1.75, track: 0.92 },
  ice_cream_van: { rear: 1.65, track: 0.88 },
  bus: { rear: 3.6, track: 1.08 },
  // One track down the middle (both trails on top of each other read as one dark line).
  scooter: { rear: 0.6, track: 0 },
  cop_bike: { rear: 0.78, track: 0 },
  logging_truck: { rear: 5.5, track: 1.08 },
  wagon: { rear: 1.5, track: 0.8 },
  rv: { rear: 2.6, track: 1.0 },
  snowplough: { rear: 2.4, track: 1.05 },
  atv: { rear: 0.62, track: 0.46 },
  // The snowmobile's track: one wide trail down the middle.
  snowmobile: { rear: 0.9, track: 0 },
};

/** Odds of an underglow by model (1:1 `render/carNeon.ts`); anything not listed never has one. */
export const UNDERGLOW_ODDS: Readonly<Partial<Record<VehicleArchetype, number>>> = {
  sports: 1,
  muscle: 0.3,
  compact: 0.12,
  limo: 0.2,
  scooter: 0.15,
  pickup: 0.08,
  sedan: 0.05,
};

/** Light bars that wash the road at once and blast reach for body hops (fxDirector `BLAST_RADIUS` 9 + 3), m. */
export const BLAST_HOP_RADIUS = 12;
/** Cars this far outside the visible ground still draw their lights (their pools reach in), m. */
const VIEW_MARGIN = 10;
/** Metres a tyre runs before the water is out of it. */
const DRIES = 26;
/** Speed streaks: most alive at once. */
const STREAKS = 48;

/** One car this frame, as the game describes it (pooled: fill the one {@link CurbsideCarFx.car} hands out). */
export interface FxCar {
  key: object;
  archetype: VehicleArchetype;
  /** Its physics state (x, z, heading, velocity, height off the road, airborne). */
  sim: VehicleState;
  /** Drawn at all (in the scene, not a hidden pool slot). */
  visible: boolean;
  /** Burnt out (a charred husk). */
  charred: boolean;
  /** A wreck: no tyre marks. */
  wrecked: boolean;
  /** Burst tyres (a stinger): 0 whole. */
  flat: number;
  /** Its light bar is running. */
  siren: boolean;
  /** Indicating: −1 left, +1 right, 0 not. */
  signal: number;
  hazards: boolean;
  /** Seconds since its alarm went off, or −1. */
  alarmAge: number;
  /** Paint (sRGB hex): a new paint on a recycled car is a new car (a new underglow roll). */
  paint: number;
  /** The ground under it, m. */
  ground: number;
  /** Driven by the AI (a plough's beacon turns even standing; the player's or a parked one's only on the move). */
  driven: boolean;
  /** v6.6.2: someone sits at the wheel (the player in their car): its lamps stay on standing still (`lampsOn`). */
  atWheel?: boolean;
  /** Bitmask for left (1) / right (2) headlights (0 = both smashed/out, 3 = both lit). */
  headlightMask?: number;
  /** Driving completely dark (no headlights/cones, e.g. blackout crew van). */
  lightsOut?: boolean;
}

/** Further than this in a frame (beyond what it drives) is not driving, m. */
const JUMP = 4;

interface CarRecord {
  body: CarBodyMotion;
  left: SkidTrail;
  right: SkidTrail;
  smokeDebt: number;
  sprayDebt: number;
  dustDebt: number;
  /** Accel along the car (smoothed like the body's), m/s². */
  accel: number;
  svF: number;
  /** How wet its tyres still are from the sea or a lake, 0 … 1: it runs off over {@link DRIES} m. */
  wet: number;
  /** Seconds of shredded-rubber streaks left; −1 until its tyres burst. */
  rim: number;
  lights: CarLightTrack;
  underglow: number;
  /** The kind and paint its neon was rolled for. */
  rolledFor: string;
  rolledPaint: FxCar['paint'] | null;
  pose: CarBodyPose;
  seen: number;
}

/** What the world looks like this frame. */
export interface CarFxFrame {
  dt: number;
  /** The lights' clock (blinkers, light bars, beacons), s: the sim's, so the model's lenses flash with them. */
  time: number;
  /** The player's car key (null on foot) and its controls. */
  player: object | null;
  throttle: number;
  handbrake: boolean;
  focusX: number;
  focusZ: number;
  /** The visible ground (lights cull to it, plus a margin). */
  view: { minX: number; maxX: number; minZ: number; maxZ: number };
  night: number;
  wetness: number;
  rain: number;
  snow: number;
  /** Particle scale (phone 0.5). */
  scale: number;
  /** The surface under a wheel (`SURFACE` ids: 0 paved, 1 gravel, 2 dirt, 3 forest floor, 4 meadow), or null. */
  surfaceAt: ((x: number, z: number) => number) | null;
  /** A park lawn under a wheel. */
  lawnAt: ((x: number, z: number) => boolean) | null;
  /** In the sea (no marks). */
  wetAt: ((x: number, z: number) => boolean) | null;
  /** Metres of water over the ground now, the wash on a beach included, or null. */
  depthAt?: ((x: number, z: number) => number) | null;
  /** Where the waves run up a beach and back: no mark stays there. */
  washAt?: ((x: number, z: number) => boolean) | null;
  /** More glows this frame (searchlights, signals, fireworks), drawn with the cars'. */
  extraGlows?: ((g: GlowSprites, view: CarFxFrame['view']) => void) | null;
  /** v6.5.0: the light bars nearest the view for the wash on walls and road (`uSirens`), or null. */
  sirens?: SirenSlots | null;
  /** v6.6.1: the camera's position (the lights' flares and tail lights turn to face a low camera). */
  eye?: { x: number; y: number; z: number } | null;
  /** v6.6.1: the car the camera sits on (hood / bars view): its own lamps' glows are left out. */
  ownView?: object | null;
}

export class CurbsideCarFx {
  readonly glows: GlowSprites;
  readonly ribbons: GroundRibbons;
  /** The drift in progress (its points colour the player's smoke). */
  readonly drift = new DriftMeter();
  /** Where the tyres' smoke, dust and spray go when set: soft smoke lit by the sky (`FxParticleBatch.emit`). */
  smoke: ((e: FxEmit) => void) | null = null;
  /** Lit smoke puffs a second at most, so that a blast never finds the pool full (the rest are the flat sprites). */
  smokeRate = 160;
  /** Dust and spray as lit smoke too (off on phones: a wet street would keep the smoke pass running). */
  smokeAll = true;
  /** A crash's sparks: where, how big, and which way they fly. */
  spark: ((x: number, y: number, z: number, scale: number, dx: number, dz: number, burst: boolean) => void) | null = null;
  /** Told of every car's lamps and light bar near the view: their glare (`lampFlares.ts`). */
  flares: { car(c: CarLampsLit): void; siren(key: object, d: CarDims, x: number, y: number, z: number, sin: number, cos: number, time: number, night: number): void } | null = null;
  private readonly lit: CarLampsLit = { key: this, dims: DEFAULT_CAR_DIMS, x: 0, y: 0, z: 0, sin: 0, cos: 1, on: 0, mask: 3 };
  private smokeLeft = 0;
  private sparkWait = 0;
  private readonly cloud = fxEmit();
  private readonly records = new Map<object, CarRecord>();
  private readonly pool: FxCar[] = [];
  private count = 0;
  private frame = 0;
  private time = 0;
  private rolls = 0;
  private readonly tint = { r: 0.78, g: 0.78, b: 0.78 };
  private readonly skid: SkidInput = { slip: 0, speed: 0, forward: 0, accel: 0, handbrake: false, throttle: 0 };
  private readonly dims = new Map<string, CarDims>();
  private streakDebt = 0;
  private ownView: object | null = null;
  private liftFy = 0;
  // Keeps ground-hugging additive pools (underglow 0.05, wet smear 0.06, beam 0.07, washes 0.08) above paving that writes
  // depth (K_ROAD 0.072, K_JUNCTION 0.086, L_DECK 0.095) without changing shared carLights.ts numbers or facing flares.
  private readonly liftedGlows: GlowSprites;
  private dustLeft = 0;
  private readonly streaks: { x: number; y: number; z: number; h: number; len: number; alpha: number; age: number; life: number }[] = [];

  constructor(
    scene: THREE.Scene,
    private readonly particles: ParticleSystem,
    private readonly heightAt: (x: number, z: number) => number,
    glowCapacity = 640,
  ) {
    this.glows = new GlowSprites(glowCapacity);
    const glows = this.glows;
    const self = this;
    this.liftedGlows = {
      addFlat(x, y, z, heading, w, l, r, g, b, shape) {
        const lift = y - self.liftFy < 0.2 || y < 0.2 ? 0.055 : 0;
        glows.addFlat(x, y + lift, z, heading, w, l, r, g, b, shape);
      },
      addFacing(x, y, z, heading, w, l, r, g, b, shape, mode) {
        glows.addFacing(x, y, z, heading, w, l, r, g, b, shape, mode);
      },
      addUpright(x, y, z, yaw, w, h, r, g, b, shape) {
        glows.addUpright(x, y, z, yaw, w, h, r, g, b, shape);
      },
      lampFacing(x, y, z, dx, dz) {
        return glows.lampFacing(x, y, z, dx, dz);
      },
      nearness(x, y, z) {
        return glows.nearness(x, y, z);
      },
      faceAmount(x, y, z) {
        return glows.faceAmount(x, y, z);
      },
    } as GlowSprites;
    this.ribbons = new GroundRibbons();
    this.ribbons.heightAt = (x, z) => heightAt(x, z) + 0.085;
    this.ribbons.mesh.renderOrder = 0.35;
    scene.add(this.glows.mesh, this.ribbons.mesh, this.shade.mesh);
    for (let i = 0; i < STREAKS; i++) this.streaks.push({ x: 0, y: 0, z: 0, h: 0, len: 0, alpha: 0, age: 1, life: 0 });
  }

  /** The meshes to prewarm (`GamePipeline.registerPrewarm`). */
  get meshes(): THREE.Object3D[] {
    return [this.glows.mesh, this.ribbons.mesh];
  }

  /** vehicles.glb is in: each archetype's lamps and size from its tagged geometry. */
  setModels(geometries: ReadonlyMap<string, THREE.BufferGeometry>): void {
    for (const [arch, geo] of geometries) {
      const pos = geo.getAttribute('position');
      const kind = geo.getAttribute('aPartKind');
      const positions = new Float32Array(pos.count * 3);
      const kinds = kind ? new Float32Array(pos.count) : null;
      for (let i = 0; i < pos.count; i++) {
        positions[i * 3] = pos.getX(i);
        positions[i * 3 + 1] = pos.getY(i);
        positions[i * 3 + 2] = pos.getZ(i);
        if (kinds && kind) kinds[i] = kind.getX(i);
      }
      const dims = carDimsOf(positions, kinds);
      const lamps = kinds ? carLampsOf(positions, kinds) : null;
      this.dims.set(arch, lamps ? { ...dims, lamps } : dims);
    }
  }

  dimsOf(archetype: string): CarDims {
    return this.dims.get(archetype) ?? DEFAULT_CAR_DIMS;
  }

  /** Start describing this frame's cars. */
  begin(): void {
    this.count = 0;
  }

  /** The next car's descriptor (fill every field). */
  car(): FxCar {
    let c = this.pool[this.count];
    if (!c) {
      c = { key: this, archetype: 'sedan', sim: null as unknown as VehicleState, visible: true, charred: false, wrecked: false, flat: 0, siren: false, signal: 0, hazards: false, alarmAge: -1, paint: 0, ground: 0, driven: false };
      this.pool.push(c);
    }
    this.count++;
    c.atWheel = false;
    return c;
  }

  /** A car's body pose this frame (pitch, roll, lift, scale), or null if it isn't tracked. */
  pose(key: object): CarBodyPose | null {
    return this.records.get(key)?.pose ?? null;
  }

  /** A car's brake lights 0..1 and lamps on (from its motion: the original's render-side tracking). Shared: read it at once. */
  lamps(key: object, charred: boolean, driven = false): { brake: number; on: number } {
    const rec = this.records.get(key);
    const out = this.lampScratch;
    out.brake = rec && !charred ? rec.lights.brake : 0;
    out.on = rec ? lampsOn(rec.lights, charred, driven) : 0;
    return out;
  }
  private readonly lampScratch = { brake: 0, on: 0 };

  /** The underglow rolled for a car (sRGB hex, −1 none). */
  underglowOf(key: object): number {
    return this.records.get(key)?.underglow ?? -1;
  }

  /** Run every described car's effects for one frame. */
  update(f: CarFxFrame): void {
    const dt = f.dt;
    this.time += dt;
    this.frame++;
    const glows = this.glows;
    this.look.lamps = f.scale <= 0.5 ? 'phone' : 'desktop';
    this.look.wetness = f.wetness;
    glows.begin();
    glows.setTime(this.time);
    this.shade.begin();
    if (f.eye) glows.setEye(f.eye.x, f.eye.y, f.eye.z);
    this.ownView = f.ownView ?? null;
    this.dustLeft = DUST_PER_FRAME;
    this.smokeLeft = Math.min(this.smokeRate * 0.25, this.smokeLeft + this.smokeRate * dt);
    this.sparkWait -= dt;
    if (f.player === null) this.drift.reset();
    const time = f.time;
    const night = f.night;
    f.sirens?.begin(f.view);
    for (let i = 0; i < this.count; i++) {
      const c = this.pool[i];
      const s = c.sim;
      const rec = this.record(c);
      rec.seen = this.frame;
      // The light bars round the view wash the walls and road (1:1 original `CarBatch.flush` → `uSirens`).
      if (c.visible && c.siren && !c.charred) f.sirens?.offer(s.x, s.z);
      if (!c.visible) {
        untrackCarLights(rec.lights);
        rec.left.reset();
        rec.right.reset();
        rec.body.reset();
        carBodyPose(rec.body, rec.pose);
        continue;
      }
      // Body motion (also for far cars, so they don't snap when they come into view).
      rec.body.step(s, dt);
      carBodyPose(rec.body, rec.pose);
      const sin = Math.sin(s.heading);
      const cos = Math.cos(s.heading);
      const fwd = s.vx * sin + s.vz * cos;
      if (!rec.lights.tracked || Math.hypot(s.x - rec.lights.x, s.z - rec.lights.z) > JUMP + Math.abs(fwd) * dt) {
        // Just come into being, or put down somewhere else: it has been driving like this all along. (Its speed before
        // was another car's: a slower one smoked its tyres here, on an empty road, as if it had braked hard.)
        rec.svF = fwd;
        if (rec.lights.tracked) {
          rec.lights.x = s.x - s.vx * dt;
          rec.lights.z = s.z - s.vz * dt;
          rec.lights.speed = fwd;
        }
        rec.left.reset();
        rec.right.reset();
      }
      if (c.key === f.player && dt > 0) this.drift.step(s.spin > 0 || s.airborne ? 0 : Math.abs(s.vx * cos - s.vz * sin), Math.sqrt(s.vx * s.vx + s.vz * s.vz), dt);
      trackCarLights(rec.lights, s.x, s.z, sin, cos, dt);
      if (dt > 0) {
        const k = 1 - Math.exp(-9 * dt);
        rec.accel = (fwd - rec.svF) * 9;
        rec.svF += (fwd - rec.svF) * k;
      }
      // Lights: in (or near) view only.
      const v = f.view;
      if (s.x > v.minX - VIEW_MARGIN && s.x < v.maxX + VIEW_MARGIN && s.z > v.minZ - VIEW_MARGIN && s.z < v.maxZ + VIEW_MARGIN) this.drawLights(c, rec, sin, cos, night, time);
      if (dt <= 0) continue;
      const near = Math.abs(s.x - f.focusX) < FX_RANGE && Math.abs(s.z - f.focusZ) < FX_RANGE;
      if (!near) {
        rec.left.reset();
        rec.right.reset();
        continue;
      }
      // Wrecks, cars off the ground or up a ramp (the marks lie on the ground) and cars in the sea leave no marks.
      if (c.wrecked || s.y > 0.05 || (s.floor ?? 0) > 0.05 || (f.wetAt !== null && f.wetAt(s.x, s.z))) {
        rec.left.reset();
        rec.right.reset();
        if (f.wetAt?.(s.x, s.z) && s.y <= 0.05) rec.wet = 1;
        continue;
      }
      this.tyres(c, rec, f, sin, cos, fwd);
    }
    f.sirens?.end();
    this.updateStreaks(dt);
    f.extraGlows?.(glows, f.view);
    glows.end();
    this.shade.end();
    this.ribbons.night.value = night;
    this.ribbons.update(dt);
    // Forget cars gone for good (recycled into nothing, a new run).
    if (this.frame % 300 === 0) for (const [k, r] of this.records) if (this.frame - r.seen > 600) this.records.delete(k);
  }

  private tyres(c: FxCar, rec: CarRecord, f: CarFxFrame, sin: number, cos: number, fwd: number): void {
    const s = c.sim;
    const dt = f.dt;
    const scale = f.scale;
    const isPlayer = c.key === f.player;
    const sp = Math.sqrt(s.vx * s.vx + s.vz * s.vz);
    const sk = this.skid;
    sk.slip = Math.abs(s.vx * cos - s.vz * sin);
    sk.speed = sp;
    sk.forward = fwd;
    sk.accel = rec.accel;
    sk.handbrake = isPlayer && f.handbrake;
    sk.throttle = isPlayer ? f.throttle : 0;
    // Tyres burst (a stinger): streaks of shredded rubber for 3 s, then the rims grinding.
    if (c.flat <= 0) rec.rim = -1;
    else if (rec.rim < 0) rec.rim = 3;
    const streak = rec.rim > 0 && sp > 3;
    if (rec.rim > 0) rec.rim = Math.max(0, rec.rim - dt);
    const amount = Math.max(skidAmount(sk), streak ? RIM_MARK : 0);
    const w = WHEELS[c.archetype] ?? WHEELS.sedan;
    // Rear wheels: behind the centre, either side (left axis is (cos, -sin)).
    const rx = s.x - sin * w.rear;
    const rz = s.z - cos * w.rear;
    const lx = rx + cos * w.track;
    const lz = rz - sin * w.track;
    const qx = rx - cos * w.track;
    const qz = rz + sin * w.track;
    const ground = f.surfaceAt ? f.surfaceAt(rx, rz) : SURFACE.paved;
    const loose = isLoose(ground as Surface);
    // Off the tarmac the tyres churn the ground: ruts, and a slide throws its colour, not tyre smoke.
    let kind: RibbonKind = ground !== SURFACE.paved ? RIBBON.rut : RIBBON.skid;
    let mark = amount;
    // In the wash at the water's edge: no marks (the next wave takes them), no dust; past it, damp tracks for a while.
    const wash = f.washAt?.(rx, rz) ?? false;
    if (wash) {
      if (f.depthAt && f.depthAt(rx, rz) > 0) rec.wet = 1;
      mark = 0;
    } else if (rec.wet > 0) {
      rec.wet = Math.max(0, rec.wet - (sp * dt) / DRIES);
      if (rec.wet > mark && f.wetness < DUST_DRY) {
        mark = rec.wet;
        kind = RIBBON.wet;
      }
    }
    rec.left.step(lx, lz, mark, this.ribbons, kind);
    // A bike has one rear wheel: one trail.
    rec.right.step(qx, qz, w.track > 0 ? mark : 0, this.ribbons, kind);
    const gy = c.ground;
    if (amount > 0.3) {
      driftTint(isPlayer ? this.drift.points : 0, this.tint);
      if (ground !== SURFACE.paved) dustTint(ground, this.tint);
      const heat = isPlayer ? Math.min(1, this.drift.points / 800) : 0;
      rec.smokeDebt += dt * tyreSmokeRate(amount, heat) * scale;
      const a = Math.min(1, amount + heat * 0.5);
      while (rec.smokeDebt >= 1) {
        rec.smokeDebt -= 1;
        const side = Math.random() < 0.5;
        if (this.smoke && this.smokeLeft >= 1) {
          // Half as many as the flat sprites, twice as big: they billow, and hang behind the slide.
          if (Math.random() < 0.45) continue;
          this.smokeLeft--;
          const c = this.cloud;
          c.kind = FxKind.SMOKE;
          c.x = (side ? lx : qx) + (Math.random() - 0.5) * 0.4; c.y = gy + 0.3; c.z = (side ? lz : qz) + (Math.random() - 0.5) * 0.4;
          c.vx = s.vx * 0.3 + (Math.random() - 0.5) * 1.6; c.vy = 0.7 + Math.random() * 0.9; c.vz = s.vz * 0.3 + (Math.random() - 0.5) * 1.6;
          c.life = 1.5 + a * 1.4 + Math.random() * 0.6; c.delay = 0;
          c.size0 = 0.7; c.size1 = 3 + a * 2.8;
          c.r = this.tint.r; c.g = this.tint.g; c.b = this.tint.b;
          c.alpha = 0.34 + a * 0.4; c.drag = 1.7; c.lift = 0.5; c.wind = 0.8; c.heat = 0;
          c.spin = (Math.random() - 0.5) * 1.4;
          this.smoke(c);
          continue;
        }
        this.particles.emit({
          x: (side ? lx : qx) + (Math.random() - 0.5) * 0.4,
          y: gy + 0.35,
          z: (side ? lz : qz) + (Math.random() - 0.5) * 0.4,
          vx: s.vx * 0.25 + (Math.random() - 0.5),
          vy: 0.5 + Math.random() * 0.6,
          vz: s.vz * 0.25 + (Math.random() - 0.5),
          gravity: 0,
          drag: 1.4,
          life: 1.1 + a * 1.1 + Math.random() * 0.4,
          sizeStart: 0.7,
          sizeEnd: 2.4 + a * 2.4,
          rgb: this.tint,
          alpha: 0.3 + a * 0.35,
          spinSpeed: (Math.random() - 0.5) * 1.2,
        });
      }
    }
    if (loose && !wash && sp > 4 && this.dustLeft > 0 && f.wetness < DUST_DRY && f.rain < DUST_DRY && f.snow < DUST_DRY) {
      rec.dustDebt += dt * dustRate(sp) * scale;
      dustTint(ground, this.tint);
      while (rec.dustDebt >= 1 && this.dustLeft > 0) {
        rec.dustDebt -= 1;
        this.dustLeft--;
        const side = Math.random() < 0.5;
        this.puff(side ? lx : qx, gy + 0.3, side ? lz : qz, 0.8, 3.2 + sp * 0.08, 0.55, -s.vx * 0.12, 0.6, -s.vz * 0.12, 1.7, this.tint);
      }
      rec.dustDebt = Math.min(rec.dustDebt, 1);
    } else if (sp > 4 && f.lawnAt?.(rx, rz)) {
      rec.dustDebt += dt * lawnDustRate(sp) * scale;
      while (rec.dustDebt >= 1) {
        rec.dustDebt -= 1;
        const side = Math.random() < 0.5;
        this.puff(side ? lx : qx, gy + 0.3, side ? lz : qz, 0.6, 2.4 + sp * 0.04, 0.5, -s.vx * 0.15, 0.7, -s.vz * 0.15, 1.1, LAWN_RGB);
      }
    }
    // Wet road: spray off the rear tyres, more the faster and wetter.
    const spray = sprayRate(sp, f.wetness);
    if (spray > 0) {
      rec.sprayDebt += dt * spray * scale;
      while (rec.sprayDebt >= 1) {
        rec.sprayDebt -= 1;
        const side = Math.random() < 0.5;
        this.puff(side ? lx : qx, gy + 0.25, side ? lz : qz, 0.35, 1.6 + sp * 0.05, 0.32, -s.vx * 0.22, 0.8, -s.vz * 0.22, 0.6, SPRAY_RGB);
      }
    } else rec.sprayDebt = 0;
    if (c.flat > 0 && !streak && sp > 6 && Math.random() < dt * 3 * scale) {
      const side = Math.random() < 0.5;
      this.sparks(side ? lx : qx, gy + 0.15, side ? lz : qz, -s.vx / sp, -s.vz / sp);
    }
    if (isPlayer) this.speedStreaks(c, sp, dt, scale);
  }

  /** The original `Effects.puff` (soft, drag 2, a little sideways scatter) in a colour. */
  private puff(x: number, y: number, z: number, size0: number, size1: number, alpha: number, vx: number, vy: number, vz: number, life: number, rgb: { r: number; g: number; b: number }): void {
    if (this.smoke && this.smokeAll && this.smokeLeft >= 1) {
      this.smokeLeft--;
      const c = this.cloud;
      c.kind = FxKind.SMOKE;
      c.x = x; c.y = y; c.z = z;
      c.vx = vx + (Math.random() - 0.5) * 0.7; c.vy = vy; c.vz = vz + (Math.random() - 0.5) * 0.7;
      c.life = life * (0.9 + Math.random() * 0.5); c.delay = 0;
      c.size0 = size0; c.size1 = size1 * 1.25;
      c.r = rgb.r; c.g = rgb.g; c.b = rgb.b;
      c.alpha = alpha * 0.9; c.drag = 2; c.lift = 0.1; c.wind = 0.6; c.heat = 0;
      c.spin = (Math.random() - 0.5) * 1.2;
      this.smoke(c);
      return;
    }
    this.particles.emit({
      x, y, z,
      vx: vx + (Math.random() - 0.5) * 0.5, vy, vz: vz + (Math.random() - 0.5) * 0.5,
      gravity: 0, drag: 2,
      life: life * (0.8 + Math.random() * 0.4),
      sizeStart: size0, sizeEnd: size1,
      rgb, alpha,
    });
  }

  /** Two rim sparks thrown back along (dx, dz) (the original `Effects.sparks(x, y, z, 2, 2, 5, dx, dz)`). */
  private sparks(x: number, y: number, z: number, dx: number, dz: number): void {
    for (let k = 0; k < 2; k++) {
      const a = Math.atan2(dz, dx) + (Math.random() - 0.5) * 2.2;
      const sp = 2 + Math.random() * 3;
      const up = 0.15 + Math.random() * 0.6;
      this.particles.emit({ x, y, z, vx: Math.cos(a) * sp, vy: sp * up, vz: Math.sin(a) * sp, gravity: -22, drag: 1.2, life: 0.22 + Math.random() * 0.4, sizeStart: 0.1 + Math.random() * 0.06, sizeEnd: 0.06, colorStart: 0xfff1c4, colorEnd: 0xff8a2a, additive: true });
    }
  }

  /** Pale streaks hanging in the air beside the player's car above ~62% of its top speed. */
  private speedStreaks(c: FxCar, sp: number, dt: number, scale: number): void {
    const rate = streakRate(sp, VEHICLE_SPECS[c.archetype].maxSpeed);
    if (rate <= 0) {
      this.streakDebt = 0;
      return;
    }
    const over = Math.min(1, rate / 55);
    const s = c.sim;
    const dx = s.vx / sp;
    const dz = s.vz / sp;
    this.streakDebt += dt * rate * Math.max(0.5, scale);
    while (this.streakDebt >= 1) {
      this.streakDebt -= 1;
      const side = Math.random() < 0.5 ? -1 : 1;
      const off = side * (2.2 + Math.random() * 9);
      const ahead = 4 + Math.random() * 26;
      let slot = this.streaks[0];
      for (const st of this.streaks) if (st.age >= st.life) { slot = st; break; }
      slot.x = s.x + dx * ahead - dz * off;
      slot.z = s.z + dz * ahead + dx * off;
      slot.y = c.ground + 1 + Math.random() * 4;
      slot.h = Math.atan2(dx, dz);
      slot.len = 3 + Math.random() * 5;
      slot.alpha = 0.12 + 0.2 * over;
      slot.age = 0;
      slot.life = 0.28;
    }
  }

  private updateStreaks(dt: number): void {
    for (const st of this.streaks) {
      if (st.age >= st.life) continue;
      st.age += dt;
      const k = st.alpha * Math.max(0, 1 - st.age / st.life);
      if (k <= 0) continue;
      this.glows.addFlat(st.x, st.y, st.z, st.h, 0.11, st.len, 1.4 * k, 1.5 * k, 1.7 * k, GLOW.bar);
    }
  }

  private readonly look: import('../../src/vfx/carLights').CarLightLook = {
    headlights: 0.48, underglow: 0.09, wetness: 0, twinTail: true,
  };

  /** The car {@link drawLights} is at, one after the other. */
  private readonly litCar: import('../../src/vfx/carLights').LitCar = {
    dims: this.dimsOf('sedan'), x: 0, z: 0, sin: 0, cos: 1, heading: 0, floor: 0, beams: 0, brake: 0, speed: 0, siren: false, ownView: false,
  };

  /** The shade each car keeps on the road under it. */
  readonly shade = new CarShade();

  private drawLights(c: FxCar, rec: CarRecord, sin: number, cos: number, night: number, time: number): void {
    const s = c.sim;
    const glows = this.liftedGlows;
    const d = this.dimsOf(c.archetype);
    const lights = c.lightsOut ? 0 : lampsOn(rec.lights, c.charred, c.driven || c.atWheel === true);
    const fy = c.ground + (s.floor ?? 0);
    this.liftFy = fy;
    const mask = c.headlightMask ?? 3;
    const beamFactor = mask === 0 ? 0 : mask < 3 ? 0.5 : 1;
    const n = this.litCar;
    n.dims = d;
    n.x = s.x;
    n.z = s.z;
    n.sin = sin;
    n.cos = cos;
    n.heading = s.heading;
    n.floor = fy;
    n.beams = night * lights * beamFactor;
    n.brake = c.charred ? 0 : rec.lights.brake;
    n.speed = rec.lights.speed;
    n.siren = c.siren && !c.charred;
    n.ownView = c.key === this.ownView;
    drawCarLights(glows, n, time, night, this.look);
    if (this.flares && c.key !== this.ownView && !c.charred) {
      const l = this.lit;
      l.key = c.key;
      l.dims = d;
      l.x = s.x;
      l.y = fy + s.y;
      l.z = s.z;
      l.sin = sin;
      l.cos = cos;
      l.on = night * lights;
      l.mask = mask;
      this.flares.car(l);
      if (c.siren) this.flares.siren(c.key, d, s.x, l.y, s.z, sin, cos, time, night);
    }
    this.shade.add(s.x, fy + 0.055, s.z, s.heading, d.halfWidth * 2, d.front + d.rear, s.y);
    // A neon tube is lost in daylight, and dims down with the grid during blackouts so headlights own the street.
    if (rec.underglow >= 0 && !c.charred && night > 0.02) {
      const prevUg = this.look.underglow;
      this.look.underglow = prevUg * (0.14 + 0.86 * (worldLight.cityGlow.value as number));
      drawUnderglow(glows, rec.underglow, d, s.x, s.z, sin, cos, s.heading, fy, night, time, this.look);
      this.look.underglow = prevUg;
    }
    if (c.charred) return;
    const reach = s.body?.reach ?? 2.3;
    const half = s.body?.halfWidth ?? 0.95;
    if (c.alarmAge >= 0) {
      if (alarmLit(c.alarmAge)) drawAlarm(glows, s.x, s.z, s.heading, reach, half, night);
    } else if (c.hazards) {
      if (hazardsLit(time)) drawHazards(glows, s.x, s.z, s.heading, reach, half);
    } else if (c.signal !== 0 && indicatorLit(time)) drawIndicator(glows, s.x, s.z, s.heading, c.signal, reach, half);
    // The plough's turning amber bar (any plough, traffic's or the player's: the player's only on the move).
    if (c.archetype === 'snowplough' && !c.wrecked && (c.driven || Math.hypot(s.vx, s.vz) >= 0.5)) {
      drawPloughBeacon(glows, s.x, fy + s.y, s.z, s.heading, time, night);
    }
  }

  /** A crash at (x, z): bodies of cars at the contact lurch, and a scrape is left on the road. */
  crash(x: number, z: number, impact: number): void {
    for (let i = 0; i < this.count; i++) {
      const c = this.pool[i];
      if (!c.visible) continue;
      const d = Math.hypot(c.sim.x - x, c.sim.z - z);
      if (d > 3.6) continue;
      this.record(c).body.impact(c.sim, x, z, impact);
    }
    crashScuff(this.ribbons, x, z, impact, Math.random() * Math.PI);
    if (impact > 5) this.spark?.(x, this.heightAt(x, z) + 0.65, z, Math.min(2.4, 0.5 + impact / 11), 0, 0, false);
  }

  /** Metal along a wall: a stream of sparks thrown back from (x, z) while a car grinds past at (vx, vz) m/s. */
  scrape(x: number, z: number, vx: number, vz: number): void {
    const speed = Math.hypot(vx, vz);
    if (speed < 7 || this.sparkWait > 0) return;
    this.sparkWait = 0.045;
    this.spark?.(x, this.heightAt(x, z) + 0.5, z, 0.35 + Math.min(0.5, speed / 60), (-vx / speed) * 0.7, (-vz / speed) * 0.7, false);
  }

  /** A blast at (x, z) of radius r: nearby bodies hop and tumble (the source car hardest). */
  blast(x: number, z: number, r = BLAST_HOP_RADIUS): void {
    for (let i = 0; i < this.count; i++) {
      const c = this.pool[i];
      if (!c.visible) continue;
      const d = Math.hypot(c.sim.x - x, c.sim.z - z);
      if (d > r) continue;
      this.record(c).body.blast(c.sim, x, z, d < 0.5 ? 1 : 0.85 * (1 - d / r));
    }
  }

  /** Coming down from a jump: this car's body slams and bounces. */
  land(key: object, impact: number): void {
    this.records.get(key)?.body.land(impact);
  }

  /** Forget body motion, ribbons and streaks (a fresh run). */
  reset(): void {
    for (const rec of this.records.values()) {
      rec.body.reset();
      rec.left.reset();
      rec.right.reset();
    }
    this.ribbons.clear();
    this.drift.reset();
  }

  /** A uniform roll in [0, 1) for the cars' looks: the original `CarBatch.roll`'s hashed counter. */
  private roll(): number {
    let h = (this.rolls++ * 0x9e3779b1) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  private record(c: FxCar): CarRecord {
    let rec = this.records.get(c.key);
    if (!rec) {
      rec = {
        body: new CarBodyMotion(),
        left: new SkidTrail(),
        right: new SkidTrail(),
        smokeDebt: 0,
        sprayDebt: 0,
        dustDebt: 0,
        accel: 0,
        svF: 0,
        wet: 0,
        rim: -1,
        lights: createCarLightTrack(),
        underglow: -1,
        rolledFor: '',
        rolledPaint: null,
        pose: createCarBodyPose(),
        seen: 0,
      };
      this.records.set(c.key, rec);
    }
    // A new car (made, recycled or restyled): its neon rolled again.
    if (rec.rolledFor !== c.archetype || rec.rolledPaint !== c.paint) {
      rec.rolledFor = c.archetype;
      rec.rolledPaint = c.paint;
      rec.underglow = pickUnderglow(UNDERGLOW_ODDS[c.archetype] ?? 0, this.roll(), this.roll());
    }
    return rec;
  }

  dispose(): void {
    this.glows.dispose();
    this.ribbons.dispose();
    this.shade.dispose();
    this.records.clear();
  }
}

const LAWN_RGB = { r: LAWN_DUST[0], g: LAWN_DUST[1], b: LAWN_DUST[2] };
const SPRAY_RGB = { r: SPRAY_TINT[0], g: SPRAY_TINT[1], b: SPRAY_TINT[2] };

/** A body pose onto an Object3D the game has placed this frame (post-multiplied: on top of its heading, ramp pitch and lean). */
const qBody = new THREE.Quaternion();
const eBody = new THREE.Euler(0, 0, 0, 'YXZ');
export function applyBodyPose(o: THREE.Object3D, pose: CarBodyPose | null): void {
  if (!pose) {
    o.scale.set(1, 1, 1);
    return;
  }
  eBody.set(pose.pitch, 0, pose.roll, 'YXZ');
  o.quaternion.multiply(qBody.setFromEuler(eBody));
  o.position.y += pose.lift;
  o.scale.set(pose.sx, pose.sy, pose.sz);
}
