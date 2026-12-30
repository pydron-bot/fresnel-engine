/**
 * Fresnel Engine — fire (`src/vfx/fire.ts`): pooled burning-object emitters (a car on fire, a wreck, a bin, a molotov
 * pool) on the effects particle batch.
 *
 * A fire is licking flames (upright, noise-eroded, flickering), embers drifting up, black smoke rising from above the
 * flames with the flames' glow on its underside, a flickering light (`FxLightSink.frameLight`), and — in rain — fewer,
 * lower flames, white steam and no embers. Fires are a fixed pool of handles (numbers): `start` returns one, `move`,
 * `setIntensity` and `stop` take it; a stopped fire dies down over `fadeSeconds`. Heat haze above the flames on tiers
 * that composite the scene colour (`EffectsSystem` `haze`). Nothing is allocated per call.
 */
import { FxKind, fxEmit, type FxParticleBatch } from './fxParticles';
import { smokeGrey } from './smoke';
import type { FxLightSink } from './effects';

/** Options for {@link FireFx.start}. */
export interface FireOptions {
  /** Size of the burning area, m across (default 1.6: a car's engine bay; 3.5 a whole wreck). */
  size?: number;
  /** 0..1 strength (default 1). */
  intensity?: number;
  /** Smoke darkness (default 0.9). */
  darkness?: number;
  /** Seconds a stopped fire takes to die down (default 2.5). */
  fadeSeconds?: number;
  /**
   * Draw the flames (default true). False when something else draws them (e.g. a baked flipbook,
   * `SfxFlipbookLayer`): the smoke, embers, steam, heat haze and light still come from here.
   */
  flames?: boolean;
  /** Draw the black smoke above the flames (default true). False when the caller puffs its own smoke. */
  smoke?: boolean;
}

interface Fire {
  on: boolean;
  dying: number; // seconds left once stopped; -1 while burning
  x: number; y: number; z: number;
  size: number; intensity: number; dark: number; fade: number; drawFlames: boolean; drawSmoke: boolean;
  flames: number; smoke: number; embers: number; haze: number; steam: number;
  phase: number;
}

export class FireFx {
  /** Spawn multiplier for the quality tier. */
  density = 1;
  /** Rain on the fires (0..1): fewer, lower flames, white steam, no embers. */
  rain = 0;
  /** Heat haze above flames (needs a scene-colour late layer). */
  haze = false;
  private readonly batch: FxParticleBatch;
  private readonly lights: Pick<FxLightSink, 'frameLight'> | null;
  private readonly fires: Fire[];
  private readonly e = fxEmit();
  private rng = 0x51ab37;
  private time = 0;
  /** Most fires given a light in one frame. */
  maxLights = 4;

  constructor(batch: FxParticleBatch, lights: Pick<FxLightSink, 'frameLight'> | null, maxFires = 16) {
    this.batch = batch;
    this.lights = lights;
    this.fires = Array.from({ length: maxFires }, () => ({
      on: false, dying: -1, x: 0, y: 0, z: 0, size: 1, intensity: 1, dark: 0.9, fade: 2.5, drawFlames: true, drawSmoke: true,
      flames: 0, smoke: 0, embers: 0, haze: 0, steam: 0, phase: 0,
    }));
  }

  /** Fires burning (or dying down) now. */
  get active(): number {
    let n = 0;
    for (const f of this.fires) if (f.on) n++;
    return n;
  }

  /** Light a fire at (x, y, z) (y: the base of the flames). Returns its handle, or -1 if every slot burns. */
  start(x: number, y: number, z: number, o: FireOptions = {}): number {
    for (let i = 0; i < this.fires.length; i++) {
      const f = this.fires[i];
      if (f.on) continue;
      f.on = true; f.dying = -1; f.x = x; f.y = y; f.z = z;
      f.size = o.size ?? 1.6; f.intensity = o.intensity ?? 1; f.dark = o.darkness ?? 0.9; f.fade = o.fadeSeconds ?? 2.5;
      f.drawFlames = o.flames !== false;
      f.drawSmoke = o.smoke !== false;
      f.flames = f.smoke = f.embers = f.haze = f.steam = 0;
      f.phase = this.rand() * 100;
      return i;
    }
    return -1;
  }

  move(h: number, x: number, y: number, z: number): void {
    const f = this.fires[h];
    if (!f || !f.on) return;
    f.x = x; f.y = y; f.z = z;
  }

  setIntensity(h: number, intensity: number): void {
    const f = this.fires[h];
    if (f?.on) f.intensity = Math.max(0, Math.min(1.5, intensity));
  }

  /** Let a fire die down (over its `fadeSeconds`). */
  stop(h: number): void {
    const f = this.fires[h];
    if (f?.on && f.dying < 0) f.dying = f.fade;
  }

  /** Put every fire out at once. */
  clear(): void {
    for (const f of this.fires) f.on = false;
  }

  update(dt: number): void {
    this.time += dt;
    let lights = 0;
    const rain = Math.max(0, Math.min(1, this.rain));
    for (let i = 0; i < this.fires.length; i++) {
      const f = this.fires[i];
      if (!f.on) continue;
      let k = f.intensity;
      if (f.dying >= 0) {
        f.dying -= dt;
        if (f.dying <= 0) { f.on = false; continue; }
        k *= f.dying / f.fade;
      }
      const s = f.size;
      const flick = 0.72 + 0.18 * Math.sin(this.time * 17 + f.phase) + 0.1 * Math.sin(this.time * 29.3 + f.phase * 1.7);
      const wet = 1 - rain * 0.55;
      const d = this.density;
      if (f.drawFlames) f.flames += dt * 26 * s * k * wet * d;
      if (f.drawSmoke) f.smoke += dt * 7 * Math.sqrt(s) * k * d;
      f.embers += dt * 5 * s * k * (1 - rain) * d;
      f.steam += dt * 6 * rain * Math.sqrt(s) * k * d;
      if (this.haze) f.haze += dt * 3 * k;
      const e = this.e;
      while (f.flames >= 1) {
        f.flames -= 1;
        e.kind = FxKind.FLAME;
        e.x = f.x + (this.rand() - 0.5) * s; e.y = f.y + this.rand() * 0.15; e.z = f.z + (this.rand() - 0.5) * s * 0.8;
        e.vx = (this.rand() - 0.5) * 0.6; e.vy = (1.8 + this.rand() * 1.6) * wet; e.vz = (this.rand() - 0.5) * 0.6;
        e.life = (0.45 + this.rand() * 0.45) * (0.8 + 0.2 * s); e.delay = 0;
        e.size0 = (0.35 + this.rand() * 0.3) * Math.sqrt(s) * (0.7 + 0.3 * k); e.size1 = e.size0 * 0.35;
        e.r = 1; e.g = 1; e.b = 1; e.alpha = 0.95 * flick; e.drag = 1.2; e.lift = 2.6; e.wind = 0.35;
        e.ground = -Infinity; e.bounce = 0; e.heat = (0.75 + this.rand() * 0.25) * (0.6 + 0.4 * k); e.spin = 0; e.trail = false;
        this.batch.emit(e);
      }
      while (f.smoke >= 1) {
        f.smoke -= 1;
        const g = smokeGrey(f.dark, this.rand());
        e.kind = FxKind.SMOKE;
        e.x = f.x + (this.rand() - 0.5) * s * 0.6; e.y = f.y + 0.9 * Math.sqrt(s) + this.rand() * 0.4; e.z = f.z + (this.rand() - 0.5) * s * 0.5;
        e.vx = (this.rand() - 0.5) * 0.4; e.vy = 1.5 + this.rand(); e.vz = (this.rand() - 0.5) * 0.4;
        e.life = 4.5 + this.rand() * 3; e.delay = 0; e.size0 = 0.55 * Math.sqrt(s); e.size1 = (2.6 + this.rand() * 1.6) * Math.sqrt(s);
        e.r = g; e.g = g * 0.96; e.b = g * 0.92; e.alpha = 0.7; e.drag = 0.7; e.lift = 0.5; e.wind = 1;
        e.ground = -Infinity; e.bounce = 0; e.heat = 0.55 * k; e.spin = (this.rand() - 0.5) * 0.4; e.trail = false;
        this.batch.emit(e);
      }
      while (f.steam >= 1) {
        f.steam -= 1;
        const g = smokeGrey(0.05, this.rand());
        e.kind = FxKind.SMOKE;
        e.x = f.x + (this.rand() - 0.5) * s; e.y = f.y + 0.5 + this.rand() * 0.5; e.z = f.z + (this.rand() - 0.5) * s;
        e.vx = (this.rand() - 0.5) * 0.5; e.vy = 1.2 + this.rand() * 0.8; e.vz = (this.rand() - 0.5) * 0.5;
        e.life = 1.6 + this.rand() * 1.2; e.delay = 0; e.size0 = 0.4 * Math.sqrt(s); e.size1 = 1.8 * Math.sqrt(s);
        e.r = g; e.g = g; e.b = g * 1.02; e.alpha = 0.32; e.drag = 1; e.lift = 0.6; e.wind = 1;
        e.ground = -Infinity; e.bounce = 0; e.heat = 0.3 * k; e.spin = (this.rand() - 0.5) * 0.6; e.trail = false;
        this.batch.emit(e);
      }
      while (f.embers >= 1) {
        f.embers -= 1;
        e.kind = FxKind.EMBER;
        e.x = f.x + (this.rand() - 0.5) * s * 0.8; e.y = f.y + 0.4 + this.rand() * 0.6; e.z = f.z + (this.rand() - 0.5) * s * 0.8;
        e.vx = (this.rand() - 0.5) * 1.6; e.vy = 2.2 + this.rand() * 2.5; e.vz = (this.rand() - 0.5) * 1.6;
        e.life = 1.2 + this.rand() * 1.6; e.delay = 0; e.size0 = 0.07 + this.rand() * 0.05; e.size1 = 0.03;
        e.r = 1; e.g = 0.45 + this.rand() * 0.2; e.b = 0.1; e.alpha = 1; e.drag = 0.8; e.lift = 0.4; e.wind = 0.8;
        e.ground = -Infinity; e.bounce = 0; e.heat = 0; e.spin = 0; e.trail = false;
        this.batch.emit(e);
      }
      while (f.haze >= 1) {
        f.haze -= 1;
        e.kind = FxKind.HAZE;
        e.x = f.x; e.y = f.y + 1.3 * Math.sqrt(s); e.z = f.z;
        e.vx = 0; e.vy = 1.4; e.vz = 0; e.life = 1.1; e.delay = 0; e.size0 = 1.1 * s; e.size1 = 1.8 * s;
        e.r = e.g = e.b = 1; e.alpha = 0.9 * k; e.drag = 0.5; e.lift = 0; e.wind = 0.6;
        e.ground = -Infinity; e.bounce = 0; e.heat = 0; e.spin = 0.2; e.trail = false;
        this.batch.emit(e);
      }
      if (this.lights && lights < this.maxLights && k > 0.02) {
        lights++;
        this.lights.frameLight(f.x, f.y + 0.9 * Math.sqrt(s), f.z, 0xff7a2a, 2.4 * k * flick * wet * Math.sqrt(s), 7 + 3 * s, i);
      }
    }
  }

  private rand(): number {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0;
    return this.rng / 4294967296;
  }
}
