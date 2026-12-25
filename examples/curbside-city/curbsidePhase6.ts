/**
 * Curbside Phase 6 in the game (`examples/curbside-city/curbsidePhase6.ts`): the original's weather and the world
 * effects that hang off it, wired from the engine's standalone 1:1 modules.
 *
 *  - {@link CurbsideWeather}: the original's timed `WeatherCycle` (`render/fxWeather.ts`: dry spells, showers that ease
 *    in over 7 s and out over 12 s, streets that get wet behind the rain and dry at 1/70 per s, snow only on
 *    Northridge for 35 % of its showers, lying snow that melts into damp roads) runs by itself and drives the
 *    `WeatherSystem`'s rain and snow meshes; the debug button and `?rain=` hold a mode (`force`) until released.
 *  - {@link rainLight}: what the rain does to the light (`sceneLighting.ts`): the sun ×(1 − 0.55 rain), the sky
 *    fill ×(1 + 0.2 rain), the shadows ×(1 − 0.65 rain); the exposure's dip is `curbsideExposureBoost`.
 *  - {@link SteamVents}: the road vents breathe steam at night (`world/steamVents.ts`, `render/steamLook.ts`; planned
 *    on the original's 64 m lattice on every map, as it does) through the shared soft particles (no draw of their
 *    own, none by day).
 *  - {@link WaterBodies}: swimmers, cars and boats on the sea and the lakes: the original's two rings round each
 *    (`render/island/ripples.ts`, glow sprites: no draw of their own), the `WaterDisturbers` field under them
 *    (tier-capped bodies, splash events) and its splashes as spray.
 *  - {@link seeThroughOn}: which views open the see-through cut (`render/seeThrough.ts`).
 *
 * The paving's wet look (puddles, ripples, the night sheen and the lamps' streaks) is in `island/islandPaving.ts`.
 */
import * as THREE from 'three/webgpu';
import {
  addCanopyCut,
  addSeeThrough,
  canopyCutRadius,
  createSeeThroughUniforms,
  GLOW,
  WATER_DISTURBER_CAPS,
  WaterDisturbers,
  WeatherCycle,
  rainFill,
  rainShadow,
  rainSun,
  type QualityTier,
  type WaterBodyInput,
  type WaterSplashEvent,
  type WeatherState,
} from '../../src/index';
import {
  planSteamVents,
  steamPuffColor,
  type SteamVent,
} from '../../src/kits/urban/index';
import {
  setCarWetness,
} from '../../src/kits/vehicles/index';
import { uniform } from 'three/tsl';
import { islandWake, resetIslandWake, useIslandWake } from './island/ubTsl';
import { placeFor } from './places/index';

/** The debug button's / `?rain=`'s modes; 'auto' hands the weather back to the cycle. */
export type CurbsideWeatherMode = 'auto' | 'clear' | 'rain' | 'storm' | 'snow';

/** What the weather drives each frame (`WeatherSystem.drive`). */
export interface WeatherDriven {
  drive(s: { rain: number; snow: number; wetness: number; cover: number } | null): void;
  mode: 'clear' | 'rain' | 'storm' | 'snow';
}

/** A forced mode holds this long (s): in effect until the button moves on (the cycle resumes from there). */
const HOLD = 1e9;

/** The share of a map's showers that fall as snow. */
export function snowShareFor(mapId: string): number {
  return placeFor(mapId).air.snowShare;
}

/**
 * The original's weather on one map: `WeatherCycle` stepped on the frame's real dt (as `FxDirector` steps it), with a
 * mode the debug UI can hold.
 */
export class CurbsideWeather {
  readonly cycle: WeatherCycle;
  /** The held mode ('auto': the cycle runs by itself). */
  mode: CurbsideWeatherMode = 'auto';

  constructor(readonly mapId: string, rand: () => number = Math.random) {
    this.cycle = new WeatherCycle(rand);
    this.cycle.snowShare = snowShareFor(mapId);
  }

  get rain(): number {
    return this.cycle.rain;
  }
  get snow(): number {
    return this.cycle.snow;
  }
  get wetness(): number {
    return this.cycle.wetness;
  }
  /** Snow lying on the ground (the shaders' `uSnow`). */
  get cover(): number {
    return this.cycle.cover;
  }

  /**
   * Hold `mode` (the debug button, `?rain=`, the bench): 'clear' stops the shower, 'rain' / 'snow' start one, 'storm'
   * is the hardest rain; 'auto' lets the cycle run on from here. `instant`: be there now (rain at full, the streets
   * wet / dry, snow lying) instead of easing in.
   */
  force(mode: CurbsideWeatherMode, instant = false): void {
    this.mode = mode;
    const c = this.cycle;
    if (mode === 'auto') {
      // Run on from here: the current spell ends on its own clock.
      const s = c.save();
      c.restore({ ...s, timer: Math.min(s.timer, s.raining ? 90 : 200) });
      return;
    }
    if (mode === 'clear') {
      c.set(false, HOLD);
      if (instant) c.restore({ ...c.save(), rain: 0, snow: 0, wetness: 0, cover: 0 });
      return;
    }
    const snow = mode === 'snow';
    c.set(true, HOLD, snow);
    const s = c.save();
    const target = mode === 'storm' ? 1 : s.target;
    if (instant) {
      c.restore({
        ...s,
        target,
        rain: snow ? 0 : target,
        snow: snow ? target : 0,
        wetness: snow ? s.wetness : Math.min(1, target * 1.25),
        cover: snow && c.snowShare > 0 ? Math.min(1, target * 1.2) : s.cover,
      });
    } else c.restore({ ...s, target });
  }

  /** A thunderstorm crosses now (`?rain=front`), and the cycle runs on after it. */
  passFront(seconds = 80): void {
    this.mode = 'auto';
    this.cycle.set(true, seconds, false);
    this.cycle.restore({ ...this.cycle.save(), target: 1, rain: 0, snow: 0 });
  }

  /** Advance on the frame's real dt (the weather runs behind menus too, as the original's does with `realDt`). */
  step(dt: number): void {
    this.cycle.step(dt);
  }

  /** Feed the rain and snow meshes (and everything reading `WeatherSystem`'s intensities). */
  drive(sys: WeatherDriven, local?: { rain: number; wetness: number; snow: number; cover: number }): void {
    const c = local ?? this.cycle;
    sys.drive({ rain: c.rain, snow: c.snow, wetness: c.wetness, cover: c.cover });
    // The cars wet with the streets (the original's `uWetness` in its car shader).
    setCarWetness(c.wetness);
    sys.mode = !local && this.mode === 'storm' ? 'storm' : c.snow > c.rain && c.snow > 0.01 ? 'snow' : c.rain > 0.01 ? 'rain' : 'clear';
  }

  /** The state for a save (or a crossing to another map: the original's `crossing.ts` carries it). */
  save(): WeatherState {
    return this.cycle.save();
  }

  /** Pick up a saved state (snow turns to rain where this map never snows). */
  restore(s: WeatherState): void {
    this.cycle.restore(s);
  }
}

/** The key light, sky fill and shadows under rain falling at `rain` (`SceneLighting.apply`, `Look.update`). */
export interface RainLight {
  sun: number;
  fill: number;
  shadow: number;
}

export function rainLight(rain: number, out: RainLight = { sun: 1, fill: 1, shadow: 1 }): RainLight {
  out.sun = rainSun(rain);
  out.fill = rainFill(rain);
  out.shadow = rainShadow(rain);
  return out;
}

/** The sky the rain dims: `GameSky`'s multipliers and its key light (shadow strength is set after its update). */
export interface RainLitSky {
  sunIntensity: number;
  hemiIntensity: number;
  shadowStrength: number;
  readonly sun: { shadow: { intensity: number } };
}

const lightScratch: RainLight = { sun: 1, fill: 1, shadow: 1 };

/** Before `sky.update`: the sun and fill multipliers for this rain. */
export function rainBeforeSky(sky: RainLitSky, rain: number): void {
  rainLight(rain, lightScratch);
  sky.sunIntensity = lightScratch.sun;
  sky.hemiIntensity = lightScratch.fill;
}

/** After `sky.update`: the shadows lightened under the cloud (`sunShadow.setStrength(... × rainShadow(rain))`). */
export function rainAfterSky(sky: RainLitSky, rain: number): void {
  sky.sun.shadow.intensity = Math.min(1, sky.shadowStrength * rainShadow(rain));
}

// ---- Steam vents --------------------------------------------------------------------------------------------------

/** Seconds between wisps from one vent at a particle scale of 1 (`steamLook.ts` EVERY). */
export const STEAM_EVERY = 0.18;

/** A soft particle (the shared `ParticleSystem.emit`'s options this needs). */
export interface SoftEmit {
  emit(o: {
    x: number; y: number; z: number; vx: number; vy: number; vz: number;
    gravity?: number; drag?: number; life: number; sizeStart: number; sizeEnd: number;
    rgb?: { r: number; g: number; b: number }; alpha?: number;
  }): unknown;
}

export interface ViewRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * The City's road steam at night (`SteamLook`): each vent in view puffs a wisp with chance dt / 0.18 × particle
 * scale × night (none below night 0.1), tinted by its district (`Effects.emitSteam`: rising 0.7–1.2 m/s, drifting
 * with half the wind, 2.2–3.4 s, growing 0.9–1.3 → 4.2–5.8 m). Into the shared soft particles: no draw of its own.
 */
export class SteamVents {
  readonly vents: readonly SteamVent[];
  private readonly tints: Float32Array;
  private readonly rgb = { r: 1, g: 1, b: 1 };

  constructor(vents: readonly SteamVent[]) {
    this.vents = vents;
    this.tints = new Float32Array(vents.length * 3);
    vents.forEach((v, i) => this.tints.set(steamPuffColor(v.district, i), i * 3));
  }

  /**
   * The original plans them on every map from the map's seed on its old 64 m lattice (`main.ts`:
   * `new SteamLook(effects, planSteamVents(city.seed))`, whatever the map): on the City they lie in its roads, on Low
   * Key and Northridge wherever the lattice falls (a car park, a lawn). Kept as it is.
   */
  static forMap(_mapId: string, seed: number): SteamVents {
    return new SteamVents(planSteamVents(seed));
  }

  /** Puffs emitted this frame (for tests). */
  update(dt: number, view: ViewRect, night: number, particleScale: number, fx: SoftEmit, windX: number, windZ: number, rand: () => number = Math.random): number {
    if (night < 0.1 || dt <= 0) return 0;
    const chance = (dt / STEAM_EVERY) * particleScale * night;
    let n = 0;
    for (let i = 0; i < this.vents.length; i++) {
      const v = this.vents[i];
      if (v.x < view.minX - 6 || v.x > view.maxX + 6 || v.z < view.minZ - 6 || v.z > view.maxZ + 6) continue;
      if (rand() >= chance) continue;
      const o = i * 3;
      this.rgb.r = this.tints[o];
      this.rgb.g = this.tints[o + 1];
      this.rgb.b = this.tints[o + 2];
      fx.emit({
        x: v.x + (rand() - 0.5) * 0.5,
        y: 0.15,
        z: v.z + (rand() - 0.5) * 0.5,
        vx: windX * 0.5 + (rand() - 0.5) * 0.3,
        vy: 0.7 + rand() * 0.5,
        vz: windZ * 0.5 + (rand() - 0.5) * 0.3,
        gravity: 0,
        drag: 0.5,
        life: 2.2 + rand() * 1.2,
        sizeStart: 0.9 + rand() * 0.4,
        sizeEnd: 4.2 + rand() * 1.6,
        rgb: this.rgb,
        alpha: 0.5,
      });
      n++;
    }
    return n;
  }
}

// ---- Water: rings, the disturbers' field, splashes ----------------------------------------------------------------

/** A body on the water this frame: a swimmer (~1 m ring), a car going down or a boat (~3 m). */
export interface WaterBody extends WaterBodyInput {
  /** Ring size, m (`swimRipple` size). */
  ring: number;
}

/** Glow sprites' flat quad (the original's `GlowSprites.addFlat` signature). */
export interface FlatGlows {
  addFlat(x: number, y: number, z: number, heading: number, w: number, l: number, r: number, g: number, b: number, shape: number): void;
}

/**
 * The rings round each body on the water (`rippleGlows`): two, out of step, growing from 1.2 to 3.8 × its size over
 * 1 / 0.6 s and fading; faint by day (0.12), catching the light at night (+0.25).
 */
export function drawWaterRings(g: FlatGlows, ringShape: number, bodies: readonly WaterBody[], view: ViewRect, time: number, night: number, y = 0.06): number {
  const lit = 0.12 + 0.25 * night;
  let n = 0;
  for (const r of bodies) {
    if (r.x < view.minX - 8 || r.x > view.maxX + 8 || r.z < view.minZ - 8 || r.z > view.maxZ + 8) continue;
    for (let k = 0; k < 2; k++) {
      const u = (time * 0.6 + k * 0.5) % 1;
      const d = r.ring * (1.2 + 2.6 * u);
      const a = lit * (1 - u);
      g.addFlat(r.x, (r.waterY ?? 0) + y, r.z, 0, d, d, a * 0.8, a, a, ringShape);
      n++;
    }
  }
  return n;
}

/** How many bodies a tier tracks in the water field (`WATER_DISTURBER_CAPS`). */
export function waterBodyCap(tier: QualityTier): number {
  return WATER_DISTURBER_CAPS[tier];
}

/** A splash as spray: a few soft white puffs thrown up (entry) or a short wake puff (`Effects.puff`'s colours). */
export function splashSpray(fx: SoftEmit, ev: WaterSplashEvent, scale: number, rand: () => number = Math.random): number {
  const n = Math.max(1, Math.round((ev.kind === 'entry' ? 10 : 2) * (0.4 + ev.intensity) * scale));
  const rgb = { r: 0.78, g: 0.86, b: 0.92 };
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2;
    const s = (ev.kind === 'entry' ? 2.2 : 1.1) * (0.4 + rand() * 0.8) * (0.5 + ev.intensity);
    fx.emit({
      x: ev.x + Math.cos(a) * 0.3,
      y: ev.y + 0.1,
      z: ev.z + Math.sin(a) * 0.3,
      vx: Math.cos(a) * s,
      vy: (ev.kind === 'entry' ? 2.4 : 1.2) * (0.6 + rand() * 0.6),
      vz: Math.sin(a) * s,
      gravity: -6,
      drag: 1.4,
      life: 0.5 + rand() * 0.5,
      sizeStart: 0.35,
      sizeEnd: ev.kind === 'entry' ? 1.6 : 1.0,
      rgb,
      alpha: 0.55,
    });
  }
  return n;
}

// ---- The world effects together ------------------------------------------------------------------------------------

export interface Phase6Options {
  mapId: string;
  /** The map's seed (the steam vents' plan). */
  seed: number;
  tier: QualityTier;
  /** The shared soft particles (steam, splashes). */
  particles: SoftEmit;
  /** Is (x, z) on the sea or a lake (null: a map without island water)? */
  waterAt: ((x: number, z: number) => boolean) | null;
  /** Things floating where they are (Low Key's buoys): a ring round each, always (`swimRipple(…, 0.7)`). */
  floaters?: ReadonlyArray<{ x: number; z: number }>;
}

/** What `frame` reads. */
export interface Phase6Frame {
  dt: number;
  time: number;
  night: number;
  tier: QualityTier;
  /** The particle scale (the tier's `fx` share). */
  particleScale: number;
  view: ViewRect;
  focusX: number;
  focusZ: number;
  windX: number;
  windZ: number;
  /** False while a background NextPlace warms up, so it never steals the running world's wake texture. */
  bindWake?: boolean;
}

/** The wake field's span, m (`WaterDisturbers` round the player). */
export const WAKE_SPAN = 48;

/**
 * Phase 6's per-frame world effects that aren't in a material: the night steam, and the bodies on the water
 * (their rings in the glow batch, their wake in the ground's water, their splashes as spray). Night-only and
 * water-only work costs nothing elsewhere: the steam and spray go through the shared particles, the rings through
 * the cars' glow batch (no draw of their own).
 */
export class CurbsidePhase6World {
  readonly steam: SteamVents;
  water: WaterDisturbers | null = null;
  /** This frame's bodies on the water (filled with {@link addBody} before {@link frame}). */
  readonly bodies: WaterBody[] = [];
  private readonly pool: WaterBody[] = [];
  private count = 0;
  private time = 0;
  private night = 0;
  private scale = 1;
  private tier: QualityTier;
  private readonly floaters: WaterBody[];
  /** Splashes and steam puffs so far (tests, debugging). */
  splashes = 0;
  puffs = 0;

  constructor(private readonly o: Phase6Options) {
    this.steam = SteamVents.forMap(o.mapId, o.seed);
    this.tier = o.tier;
    this.floaters = (o.floaters ?? []).map((f, i) => ({ id: `float${i}`, x: f.x, y: 0, z: f.z, radius: 0.35, ring: 0.7 }));
    if (o.waterAt) this.buildWater(o.tier);
  }

  /** The meshes to prewarm (none: everything here draws through batches that already exist). */
  get meshes(): never[] {
    return [];
  }

  private buildWater(tier: QualityTier): void {
    if (this.water) {
      resetIslandWake(this.water.texture);
      this.water.dispose();
    }
    const w = new WaterDisturbers({ tier, span: WAKE_SPAN, waterY: 0 });
    w.onSplash((ev) => {
      this.splashes++;
      splashSpray(this.o.particles, ev, this.scale);
    });
    this.water = w;
  }

  /** Start this frame's list of bodies. */
  beginBodies(): void {
    this.count = 0;
    this.bodies.length = 0;
  }

  /** A body at (x, y, z) (y: its middle), if it's on the water: `radius` its bulk, `ring` its rings' size. */
  addBody(id: string, x: number, y: number, z: number, radius: number, ring: number): boolean {
    const at = this.o.waterAt;
    if (!at || !at(x, z)) return false;
    let b = this.pool[this.count];
    if (!b) {
      b = { id, x, y, z, radius, ring };
      this.pool.push(b);
    }
    b.id = id;
    b.x = x;
    b.y = y;
    b.z = z;
    b.radius = radius;
    b.ring = ring;
    this.count++;
    this.bodies.push(b);
    return true;
  }

  frame(f: Phase6Frame): void {
    this.time = f.time;
    this.night = f.night;
    this.scale = f.particleScale;
    this.puffs += this.steam.update(f.dt, f.view, f.night, f.particleScale, this.o.particles, f.windX, f.windZ);
    if (!this.o.waterAt) return;
    if (f.tier !== this.tier) {
      this.tier = f.tier;
      this.buildWater(f.tier);
    }
    const w = this.water!;
    if (f.bindWake !== false && islandWake.tex.value !== w.texture) useIslandWake(w.texture, w.span, w.res);
    if (f.dt > 0) w.step(f.dt, f.focusX, f.focusZ, this.bodies);
    if (f.bindWake !== false) {
      const u = w.wake;
      islandWake.center.value.copy(u.centerUniform.value);
      islandWake.on.value = u.activeUniform.value;
    }
  }

  /** The rings round the bodies and floaters (a glow source: `CarFxFrame.extraGlows`). */
  readonly glows = (g: FlatGlows, view: ViewRect): void => {
    drawWaterRings(g, GLOW.ring, this.bodies, view, this.time, this.night);
    if (this.floaters.length) drawWaterRings(g, GLOW.ring, this.floaters, view, this.time, this.night);
  };

  dispose(): void {
    if (this.water) {
      resetIslandWake(this.water.texture);
      this.water.dispose();
    }
    this.water = null;
  }
}

// ---- See-through ---------------------------------------------------------------------------------------------------

/** Camera views that open the cut: the tilted view (the original's `rig.angled`) and the chase view behind the car. */
export function seeThroughOn(view: { angled: boolean; chase: boolean; firstPerson: boolean }): boolean {
  return !view.firstPerson && (view.angled || view.chase);
}

/** The building cut's uniforms (`uSeeThrough`) and the forest crowns' (`uCanopy`: x, z, radius, crown reach). */
export const seeThroughUniforms = createSeeThroughUniforms();
export const canopyUniform = uniform(new THREE.Vector4(0, 0, 0, 2.5));
/** The crowns' line of sight: the camera (xyz) and the player's height (w): only the crowns in the way open. */
export const canopyEyeUniform = uniform(new THREE.Vector4(0, 40, 0, 1));

/** A car's reach past the 2 m the cut is sized for (the original's `PlayerView.reach`: about its half length), m. */
export const CAR_REACH = 2.3;

/** Meshes the cut goes into: opaque node materials, standing at least this tall (m): buildings, roofs, lamps, signs. */
const CUT_MIN_TOP = 4;

const box = new THREE.Box3();

/**
 * Build the cuts into the materials before they compile (as the original's `enableSeeThrough`): on a map of city blocks, every
 * opaque mesh under `roots` that stands {@link CUT_MIN_TOP} m or more (its buildings, roofs, rooftop kit, signs and
 * lamps: the original's `cityMesh` buildings and props); on a forest map the crowns (`curbside-forest`). Off, the
 * uniforms cut nothing. Returns how many materials took a cut.
 */
export function applySeeThrough(mapId: string, roots: readonly THREE.Object3D[]): number {
  const done = new Set<THREE.Material>();
  const { blocks } = placeFor(mapId).buildings;
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry) return;
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        const nm = mat as THREE.NodeMaterial;
        if (!nm || !nm.isNodeMaterial || done.has(nm)) continue;
        if (nm.name === 'curbside-forest') {
          addCanopyCut(nm, canopyUniform, 1.8, canopyEyeUniform);
          done.add(nm);
          continue;
        }
        if (!blocks || nm.transparent || (m as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh) continue;
        // An instanced mesh's extent is its instances' (rooftop kit, signs, lamps), not its one model's.
        const inst = m as THREE.InstancedMesh;
        if (inst.isInstancedMesh) {
          if (inst.count === 0) continue;
          inst.computeBoundingBox();
          box.copy(inst.boundingBox!).applyMatrix4(m.matrixWorld);
        } else {
          if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
          box.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
        }
        if (box.max.y < CUT_MIN_TOP) continue;
        addSeeThrough(nm, seeThroughUniforms, { opaqueShadow: true });
        done.add(nm);
      }
    });
  }
  return done.size;
}

/** What the cuts follow each frame. */
export interface SeeThroughAim {
  /** The view cuts buildings (see {@link seeThroughOn}). */
  on: boolean;
  alive: boolean;
  x: number;
  z: number;
  driving: boolean;
  /** m/s (the crowns open wider at speed). */
  speed: number;
  eye: THREE.Vector3;
  /**
   * The crowns open: a forest map seen from above (the overhead view). In the chase, hood and first-person views the
   * camera is under the canopy, which then hides nothing: opening it only made nearby treetops vanish.
   */
  forest: boolean;
  /** The player's height (m; the crowns' line of sight starts a metre over it). */
  y?: number;
}

const aimAt = new THREE.Vector3();

/** Aim the building cut and the crowns' opening at the player (`Look.aimSeeThrough`, `WorldProps.begin`). */
export function aimSeeThrough(a: SeeThroughAim): void {
  aimAt.set(a.x, 0, a.z);
  seeThroughUniforms.update(a.on && a.alive, aimAt, a.eye, a.driving, a.driving ? CAR_REACH : 0);
  const c = canopyUniform.value;
  c.set(a.x, a.z, a.forest && a.alive ? canopyCutRadius(a.driving, a.speed) : 0, c.w);
  canopyEyeUniform.value.set(a.eye.x, a.eye.y, a.eye.z, (a.y ?? 0) + 1);
}

/** For the tests: the vector type used by the uniforms. */
export type { THREE };
