/**
 * Curbside vehicle damage (`examples/curbside-city/carDamage.ts`) — v6.3.0, Phase 2: the original's damage pipeline
 * wired over Fresnel's three kinds of car (the player's own, woken / lane traffic, police units), on the engine's 1:1
 * ports (`src/physics/vehicleDamage.ts`, `src/physics/stinger.ts`, `src/vfx/carDebris.ts`):
 *
 *  - **Blasts** (original `Combat.blast`): every car within the radius (to its nearest part) catches fire on a short
 *    fuse inside `igniteRadius` (the player's own car on 3–4 s: time to bail) or takes the falloff, is blamed on the
 *    player if theirs, and is shoved away by `push / mass`.
 *  - **Fire** (original `stepFires`): a molotov's fire, spreading out over its first 0.2 s, burns cars at 12 HP / s.
 *  - **Effects** (original `fxDriving.damage`): smoke from 60%, flames, smoke, embers and a flickering fire light while
 *    burning, a wreck's flames dying over 6 s and its smoke to 25 s; burst tyres' shredded rubber (3 s) then
 *    grinding rim sparks. Pooled: the shared particle pools, the flash-light candidates (at most 12 fire lights).
 *  - **The explosion** (original `effects.ts` `explosion`): fireball, smoke column, dust ring, embers, sparks, a
 *    scorch, `debris.glb` parts in the car's paint (one instanced draw) and dark chunks.
 *  - **Stingers** (original `Combat.stepStingers` / `burst`): any car on the ground crossing a strip has its tyres
 *    burst for good (`burstTyres`), a bite off the strip; traffic stamps on the brake and sits.
 */
import * as THREE from 'three/webgpu';
import type { CurbsideFracture } from './fracture';
import {
  type DebrisSystem,
  type DecalSystem,
  type ParticleSystem,
} from '../../src/index';
import {
  BLASTS,
  BOOM_SCORE_RANGE,
  FIRE_CAR_DPS,
  applyDamage,
  blastPieces,
  blastVehicle,
  bodyDistance,
  bodyOf,
  burstTyres,
  damageFxRates,
  markPlayerHit,
  type BlastKind,
  type CarPartDebris,
  type DamageFxRates,
  type DamageState,
  type Stinger,
  type Stingers,
  type VehicleState,
} from '../../src/kits/vehicles/index';
import {
  type DynamicFlashLights,
} from '../../src/kits/stylized/index';
import { VEHICLE_SPECS } from './vehicles';
import type { CurbsideFxSink } from './curbsideFx';
import type { VehicleArchetype } from './economy';

export { BOOM_SCORE_RANGE };

/** One car as the damage pipeline sees it (rebuilt each step by the game; no allocation if reused). */
export interface DamageCar {
  kind: 'own' | 'traffic' | 'police';
  sim: VehicleState;
  damage: DamageState;
  archetype: VehicleArchetype;
  /** Body colour (sRGB hex): the debris' paint. */
  paintHex: number;
  /** Seconds since it blew up (wrecks only). */
  wreckAge: number;
  /** Ground height under it (the effects stand on it). */
  floor: number;
  /** Traffic: its agent index; police: its unit slot; own: -1. */
  index: number;
  /** The player is at the wheel. */
  occupied: boolean;
}

export interface CarDamageDeps {
  particles: ParticleSystem;
  flashes: DynamicFlashLights;
  decals: DecalSystem;
  debris: DebrisSystem;
  fracture?: CurbsideFracture | null;
  carDebris: CarPartDebris;
  rand: () => number;
  /** Effects scale (the original's per-tier `scale`): 1, less on phones. */
  fxScale: number;
  /**
   * 6.9.0: the effects layer (`curbsideFx.ts`: the engine's `EffectsSystem` and the SFX Lab flipbooks, drawn after
   * TAA). Without it, the 6.8.0 look on the shared `ParticleSystem` (the comparison pages' "before").
   */
  fx?: CurbsideFxSink | null;
}

/** Effects run only for cars this close to the action, m (original `FX_RANGE`). */
export const FX_RANGE = 110;
/** Most burning cars that get a fire light in one step (original `MAX_FIRE_GLOWS`). */
export const MAX_FIRE_GLOWS = 12;

interface FxRec {
  smoke: number;
  fire: number;
  rim: { rim: number };
}

const CHARCOAL = 0x15130f;

/** A car's nearest part to (x, z) (original `Combat.nearestPart`). */
export function nearestPart(s: VehicleState, x: number, z: number): number {
  if (Math.abs(s.x - x) > 12 || Math.abs(s.z - z) > 12) return Math.max(0, Math.hypot(s.x - x, s.z - z) - bodyOf(s).reach);
  return bodyDistance(s, x, z);
}

export class CurbsideCarDamage {
  private readonly fx = new WeakMap<DamageState, FxRec>();
  private readonly rates: DamageFxRates = { smoke: 0, smokeSize: 0, fire: 0, glow: 0, embers: 0 };
  private readonly col = new THREE.Color();
  /** Blasts in the last moment (original `recentBooms`, decays 4 / s): a chain throws fewer pieces per car. */
  private recentBooms = 0;
  private time = 0;

  constructor(private readonly d: CarDamageDeps) {}

  /**
   * The cars round a blast of `kind` at (x, z) (original `Combat.blast`, per vehicle). `source`: the car that blew
   * up (skipped). `onShoved(car)` after a car's velocity was changed (wake traffic). Returns how many cars it reached.
   */
  blastCars(kind: BlastKind, x: number, z: number, byPlayer: boolean, now: number, cars: readonly DamageCar[], source: DamageCar | null, onShoved: (car: DamageCar) => void): number {
    const b = BLASTS[kind];
    let n = 0;
    for (const v of cars) {
      if (v === source || v.damage.wrecked) continue;
      const dist = nearestPart(v.sim, x, z);
      if (dist >= b.radius) continue;
      n++;
      const push = blastVehicle(v.damage, dist, b, v.kind === 'own' && v.occupied, this.d.rand, byPlayer, now) / VEHICLE_SPECS[v.archetype].mass;
      const cd = Math.hypot(v.sim.x - x, v.sim.z - z) || 1;
      v.sim.vx += ((v.sim.x - x) / cd) * push;
      v.sim.vz += ((v.sim.z - z) / cd) * push;
      onShoved(v);
    }
    return n;
  }

  /** Molotov fires burn the cars standing in them (original `stepFires`: 12 HP / s, to the nearest part). */
  burnCars(fires: readonly { x: number; z: number; reach: number; byPlayer: boolean }[], cars: readonly DamageCar[], dt: number, now: number): void {
    for (const f of fires) {
      for (const v of cars) {
        if (v.damage.wrecked || nearestPart(v.sim, f.x, f.z) > f.reach) continue;
        applyDamage(v.damage, FIRE_CAR_DPS * dt);
        if (f.byPlayer) markPlayerHit(v.damage, now);
      }
    }
  }

  /**
   * Stingers (original `Combat.stepStingers`): any car on the ground over a live strip, its tyres whole, has them
   * burst. `onBurst(car, strip, speed)` reports each (the caller stalls traffic, scores, blames).
   */
  stingCars(stingers: Stingers, cars: readonly DamageCar[], onBurst: (car: DamageCar, st: Stinger, speed: number) => void): void {
    if (!stingers.active) return;
    for (const v of cars) {
      if (v.damage.wrecked || (v.damage.flat ?? 0) >= 1) continue;
      const st = stingers.touching(v.sim, bodyOf(v.sim));
      if (!st) continue;
      const speed = Math.hypot(v.sim.vx, v.sim.vz);
      burstTyres(v.sim, v.damage, this.d.rand);
      stingers.bite(st);
      onBurst(v, st, speed);
    }
  }

  /**
   * A car blew up at (x, z) (original `effects.ts` `explosion`): the fireball, the smoke column and the dust ring,
   * embers and sparks, a scorch, and `debris.glb` parts in its paint with dark chunks.
   */
  explosion(x: number, z: number, y: number, paintHex: number): void {
    const { particles, flashes, decals, debris, carDebris, rand } = this.d;
    this.recentBooms += 1;
    this.d.fracture?.vehicle(x, y, z, paintHex);
    if (this.d.fx) {
      // 6.9.0: the fireball, shockwave, sparks, soot, scraps, embers and smoke column on the effects layer; the flash
      // on the walls, the scorch and the `debris.glb` parts as before.
      this.d.fx.carExplosion(x, y, z, paintHex, this.recentBooms);
      flashes.flash(x, y + 1.6, z, 0xff7a2a, 3.4 / Math.max(1, this.recentBooms), 22, 0.45, 'fire');
      decals.spawn({ kind: 'scorch', x, y: y + 0.045, z, width: 4.2 + rand() * 0.8, length: 4.2 + rand() * 0.8, angle: rand() * 6.3, life: 75 });
      this.col.setHex(paintHex);
      carDebris.burst(x, z, this.col.r, this.col.g, this.col.b, blastPieces(this.recentBooms));
      return;
    }
    const budget = this.d.fxScale / Math.max(1, this.recentBooms * 0.6);
    const n = (k: number) => Math.max(1, Math.round(k * budget));
    particles.burst({ x, y: y + 1.2, z, count: n(40), speedMin: 3, speedMax: 13, upBias: 1.4, colorStart: 0xffe7a0, colorEnd: 0xff3d10, additive: true });
    for (let k = n(14); k > 0; k--) {
      const a = rand() * Math.PI * 2;
      const r = rand() * 1.5;
      particles.emit({
        x: x + Math.cos(a) * r, y: y + 2 + rand() * 2, z: z + Math.sin(a) * r,
        vx: Math.cos(a) * 1.5, vy: 4.5 + rand() * 3, vz: Math.sin(a) * 1.5,
        gravity: 0, drag: 0.9, life: 2.6 + rand() * 1.6, sizeStart: 2.4, sizeEnd: 5.5 + rand() * 2.5,
        colorStart: 0x2a2622, colorEnd: 0x121110, additive: false,
      });
    }
    for (let k = n(14); k > 0; k--) {
      const a = (k / 14) * Math.PI * 2 + rand() * 0.4;
      const sp = 9 + rand() * 5;
      particles.emit({
        x: x + Math.cos(a) * 1.5, y: y + 0.5, z: z + Math.sin(a) * 1.5,
        vx: Math.cos(a) * sp, vy: 0.6, vz: Math.sin(a) * sp,
        gravity: 0, drag: 3.5, life: 0.9 + rand() * 0.5, sizeStart: 1.5, sizeEnd: 4.5,
        colorStart: 0x6b5e4f, colorEnd: 0x3a342c, additive: false,
      });
    }
    particles.burst({ x, y: y + 1.4, z, count: n(28), speedMin: 12, speedMax: 26, upBias: 0.6, colorStart: 0xffffff, colorEnd: 0xffb347, additive: true });
    this.embers(x, z, y, n(22), 2.5, 7);
    flashes.flash(x, y + 1.6, z, 0xff7a2a, 3.4 / Math.max(1, this.recentBooms), 22, 0.45, 'fire');
    decals.spawn({ kind: 'scorch', x, y: y + 0.045, z, width: 4.2 + rand() * 0.8, length: 4.2 + rand() * 0.8, angle: rand() * 6.3, life: 75 });
    const pieces = blastPieces(this.recentBooms);
    this.col.setHex(paintHex);
    const parts = carDebris.burst(x, z, this.col.r, this.col.g, this.col.b, pieces);
    // The rest (every third, or all of them before debris.glb is in): dark chunks.
    const chunks = pieces - parts;
    if (chunks > 0) debris.spawnExplosion({ x, y: y + 1.2, z, count: chunks, speedMin: 3, speedMax: 11, sizeMin: 0.25, sizeMax: 0.6, color: CHARCOAL, lifeMin: 5, lifeMax: 9 });
  }

  private embers(x: number, z: number, y: number, count: number, spread: number, speed: number): void {
    const { particles, rand } = this.d;
    for (let k = 0; k < count; k++) {
      const a = rand() * Math.PI * 2;
      const sp = rand() * speed;
      particles.emit({
        x: x + (rand() - 0.5) * spread, y: y + 1 + rand(), z: z + (rand() - 0.5) * spread,
        vx: Math.cos(a) * sp * 0.4, vy: 2 + rand() * speed * 0.6, vz: Math.sin(a) * sp * 0.4,
        gravity: -2.5, drag: 0.6, life: 0.9 + rand() * 1.2, sizeStart: 0.09, sizeEnd: 0.02,
        colorStart: 0xffc35a, colorEnd: 0xff4a10, additive: true,
      });
    }
  }

  /**
   * One step of damaged-car effects (original `fxDriving.damage` and the burst tyres): smoke, flames, embers, fire
   * light and the smouldering wreck; shredded rubber then rim sparks. Only for cars within FX_RANGE of the focus.
   */
  stepFx(dt: number, cars: readonly DamageCar[], focusX: number, focusZ: number): void {
    const { particles, flashes, decals, rand } = this.d;
    const scale = this.d.fxScale;
    this.time += dt;
    this.recentBooms = Math.max(0, this.recentBooms - dt * 4);
    let glows = 0;
    for (const v of cars) {
      const s = v.sim;
      if (Math.abs(s.x - focusX) > FX_RANGE || Math.abs(s.z - focusZ) > FX_RANGE) continue;
      const d = v.damage;
      let rec = this.fx.get(d);
      if (!rec) {
        rec = { smoke: 0, fire: 0, rim: { rim: -1 } };
        this.fx.set(d, rec);
      }
      const r = damageFxRates(d, v.wreckAge, this.rates);
      const sin = Math.sin(s.heading);
      const cos = Math.cos(s.heading);
      const y = v.floor + s.y;
      const fxSink = this.d.fx;
      if (fxSink && (r.smoke > 0 || r.fire > 0)) {
        // 6.9.0: the flames, smoke and embers on the effects layer (at the hood; a wreck's at its middle).
        const wreck = d.wrecked;
        fxSink.carFire(d, wreck ? s.x : s.x + sin * 1.4, y, wreck ? s.z : s.z + cos * 1.4, r, wreck, d.burning, dt * scale);
        if (r.glow > 0 && glows < MAX_FIRE_GLOWS) {
          glows++;
          const fx = wreck ? s.x : s.x + sin * 1.4;
          const fz = wreck ? s.z : s.z + cos * 1.4;
          const flicker = 0.72 + 0.18 * Math.sin(this.time * 19 + fx) + 0.1 * Math.sin(this.time * 31.7 + fz * 1.3);
          flashes.addFrameLight(fx, y + 1.3, fz, 0xff7a2a, 2.2 * r.glow * flicker, 9, 'fire', v.index + 3);
        }
      } else if (r.smoke > 0 || r.fire > 0) {
        const wreck = d.wrecked;
        // A running car smokes and burns at the hood; a wreck all over.
        const hx = s.x + sin * 1.4;
        const hz = s.z + cos * 1.4;
        rec.fire += dt * r.fire * scale;
        while (rec.fire >= 1) {
          rec.fire -= 1;
          const fx = wreck ? s.x + (rand() - 0.5) * 1.6 : hx;
          const fz = wreck ? s.z + (rand() - 0.5) * 2.4 : hz;
          particles.emit({
            x: fx + (rand() - 0.5) * 0.5, y: y + (wreck ? 1.1 : 1.25), z: fz + (rand() - 0.5) * 0.5,
            vx: (rand() - 0.5) * 0.8, vy: 2.4 + rand() * 1.8, vz: (rand() - 0.5) * 0.8,
            gravity: 0, drag: 1.2, life: 0.45 + rand() * 0.3, sizeStart: 0.7 + rand() * 0.4, sizeEnd: 0.15,
            colorStart: 0xffd36a, colorEnd: 0xff3a0a, additive: true,
          });
        }
        rec.smoke += dt * r.smoke * scale;
        while (rec.smoke >= 1) {
          rec.smoke -= 1;
          const burning = d.burning;
          particles.emit({
            x: (wreck ? s.x : hx) + (rand() - 0.5) * 0.4, y: y + (wreck ? 1.4 : burning ? 2.45 : 1.25), z: (wreck ? s.z : hz) + (rand() - 0.5) * 0.4,
            vx: (rand() - 0.5) * 0.5, vy: 1.4 + rand() * 0.9, vz: (rand() - 0.5) * 0.5,
            gravity: 0, drag: 0.8, life: 1.6 + rand() * 0.8, sizeStart: 0.4 + r.smokeSize, sizeEnd: 1.2 + r.smokeSize * 3,
            colorStart: burning || wreck ? 0x2b2724 : 0x8f8f8f, colorEnd: burning || wreck ? 0x141210 : 0x4a4a4a, additive: false,
          });
        }
        if (r.embers > 0 && rand() < dt * r.embers * scale) this.embers(wreck ? s.x : hx, wreck ? s.z : hz, y, 1, wreck ? 0.3 : 0.5, wreck ? 1.5 : 2);
        if (r.glow > 0 && glows < MAX_FIRE_GLOWS) {
          glows++;
          const fx = wreck ? s.x : hx;
          const fz = wreck ? s.z : hz;
          // Two incommensurate flickers per fire, offset by position.
          const flicker = 0.72 + 0.18 * Math.sin(this.time * 19 + fx) + 0.1 * Math.sin(this.time * 31.7 + fz * 1.3);
          flashes.addFrameLight(fx, y + 1.3, fz, 0xff7a2a, 2.2 * r.glow * flicker, 9, 'fire', v.index + 3);
        }
      } else {
        rec.smoke = rec.fire = 0;
      }
      // Burst tyres (a stinger): the shredded-rubber streaks and rim sparks are `carFx`'s (v6.4.0, the original's skid path).
    }
    this.d.fx?.endCarFires();
  }
}
