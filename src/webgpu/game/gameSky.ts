/**
 * `GameSky` — WebGPU/TSL day-night sky, sun, ambient, fog, IBL and clouds for games.
 *
 * - Visible sky: the physical Hillaire 2020 atmosphere (transmittance + sky-view LUTs, multiple scattering, moon,
 *   stars, rainbow) from `sky/atmosphere`, scaled to the camera's far plane and centred on the camera.
 * - Sun: a shadow-casting `DirectionalLight` with a camera-centred, light-space texel-snapped orthographic frustum
 *   (no shadow swimming); a dim blue moon key light takes over at night.
 * - Ambient: `HemisphereLight` + `scene.environment` — a PMREM of an analytic sky (sun disc removed so the
 *   unshadowed fill doesn't wash out shadows) re-baked whenever the sun moves more than `envRefreshDegrees`,
 *   a step each frame that the GPU has finished the last one by (`environmentBake.ts`).
 * - Fog: rendered by the post chain (height fog, or froxel volumetric fog on medium+ tiers). `sky.fog` (a `FogExp2`)
 *   is the control: its density (denser at dusk/night/rain) scales the post fog via `fogMul`; it is NOT attached to
 *   `scene.fog` (that would fog twice).
 * - Clouds (optional): the Nubis-style volumetric cloud system, rendered by the {@link GamePipeline} post chain when
 *   its `clouds` setting is 'volumetric', plus drifting cloud shadows on any node material via
 *   `clouds.injectCloudShadows(material)`.
 *
 * Field names match the engine's former WebGL `SkyAtmosphere` (`hour`, `sunDir`, `sunColor`, `night`, `fog`,
 * `skyHorizon`, `skyZenith`, `update(cameraPos)`, `setShadowMapSize`) so games port by swapping the class.
 *
 * `timeOfDay: 'keyframes'` (v6.5.0, Curbside Phase 4) lights the scene from Original Curbside's 12 C¹ keyframes
 * (`src/world/timeOfDay.ts`) instead of the physical sun: the key light's colour, strength and direction (sun clamped
 * at 24°, moon after dark, swapped where the light is exactly 0), the hemisphere fill, the shadows' strength, the
 * IBL strength and the exposure (`exposure`) all follow the keys continuously; the sky dome keeps the physical
 * atmosphere on a sun that sets below the horizon. `fitShadowView(rect)` fits the shadow box to the visible ground in
 * light space (`src/world/sunShadow.ts`). The environment is still re-baked into the same target (never a new
 * texture), so no material rebuilds.
 */
import * as THREE from 'three/webgpu';
import { SkyMesh } from 'three/examples/jsm/objects/SkyMesh.js';
import { NO_DEPTH } from '../core/world';
import type { Steps } from '../../core/steps';
import { buildAtmosphere, type AtmosphereSystem } from '../sky/atmosphere';
import type { StormWeather } from '../sky/stormWeather';
import type { StormFront } from '../sky/stormFront';
import { buildCloudSystem, CLOUD_TYPES, type CloudLayerLook, type CloudSystem } from '../sky/clouds';
import type { GamePipeline, PipelineSkySource } from './gamePipeline';
import { createSkyState, lateness, morningMist, sampleSky, skySunDirection, type SkyKey, type SkyState } from '../../world/timeOfDay';
import { applyShadowBox, createShadowBox, fitShadowBox, shadowCentre, type GroundRect } from '../../world/sunShadow';
import { computeSkyEphemeris, createSkyEphemeris, ephemerisDay, moonPhaseName, type SkyEphemeris } from '../../world/astronomy';
import { SUN_DRAWN_RADIUS, type NightSkyComet, type NightSkyPlanet, type NightSkySolarEclipse, type NightSkyUpdate } from '../sky/nightSky';
import {
  cometInWindow, cometPosition, createBodyPosition, createCometPosition, GREAT_COMETS, PLANET_COLOR_K, PLANETS, planetPosition,
  type BodyPosition, type CometElements, type CometPosition, type PlanetName,
} from '../../world/solarSystem';
import {
  createLunarEclipseState, createSolarEclipseState, discOverlap, findNextEclipse, lunarEclipse, solarEclipse,
  type EclipseEvent, type FindEclipseOptions, type LunarEclipseState, type SolarEclipseState,
} from '../../world/eclipses';
import { ContrailSim, type ContrailOptions } from '../../world/contrails';
import { buildContrailRenderer, type ContrailRenderer } from '../sky/contrails';
import { EnvironmentBake } from './environmentBake';
import { LightningSystem } from '../sky/lightning';
import { CheckedEnvironment } from '../core/checkedEnvironment';
import { activeShowers, limitingMagnitude, MeteorSpawner, type Meteor, type MeteorShower } from '../../world/meteors';

/**
 * 6.19 — an eclipse played on demand, whatever the date (`GameSky.eclipseOverride`). `progress` runs −1 (first
 * contact) … 0 (greatest eclipse) … 1 (last contact); drive it from a timer.
 */
export interface EclipseOverride {
  kind: 'solar' | 'lunar';
  progress: number;
  /** Solar: the moon's size over the sun's (default 1.04: total; below 1: annular). */
  size?: number;
  /** How far the moon passes from the centre at greatest eclipse: in sun radii (solar) or moon radii (lunar). Default 0. */
  miss?: number;
}

/** 6.19 — what an eclipse is doing this frame (`GameSky.eclipse`). */
export interface EclipseInfo {
  /** The eclipse under way ('none' most of the time). */
  kind: 'none' | 'solar' | 'lunar';
  /** Solar: as the observer sees it (topocentric). */
  solar: SolarEclipseState;
  /** Lunar: the moon in the Earth's shadow (geocentric). */
  lunar: LunarEclipseState;
  /** 0 … 1: how dark a solar eclipse has made the day (it also raises `night`, so lamps come on in totality). */
  darkness: number;
}

/**
 * v6.6.2: the key light (and its shadows) turns in steps of this, rad (0.2°: a 12 m wall's shadow end moves ~4 cm a
 * step, about every 0.4 s of the day cycle), so between steps the shadow map's texel grid holds still.
 */
export const SHADOW_DIR_STEP = (0.2 * Math.PI) / 180;

/** Past this turn of the sun at once (a set clock, not a running one) the old light and the new have little in common: baked in one frame. */
const ENV_JUMP_COS = Math.cos((20 * Math.PI) / 180);

export interface GameSkyOptions {
  /** Time of day in hours [0, 24) (default 17.3). */
  hour?: number;
  /** Sun shadow map size; 0 disables sun shadows (default 2048, 1024 on phone/low tiers). */
  shadowMapSize?: number;
  /** Half-extent in metres of the camera-centred sun shadow frustum (default 58). */
  shadowHalfSpan?: number;
  /** How far that frustum reaches ahead of the camera instead of behind it, m ({@link GameSky.shadowAhead}, default 0). */
  shadowAhead?: number;
  /** Build the volumetric cloud system (default true). */
  clouds?: boolean;
  /** Cloud coverage 0..1 (default 0.5). */
  cloudCoverage?: number;
  /** Re-bake the IBL environment when the sun direction changes by more than this many degrees (default 2). */
  envRefreshDegrees?: number;
  /**
   * What the IBL environment (and so every reflection and the ambient fill) is baked from (6.14): 'analytic' (default,
   * three's Preetham sky, the long-standing look) or 'atmosphere' — the physical sky the player sees (sunset and
   * twilight colours included) plus the volumetric clouds' reflection dome, so water and glossy surfaces reflect the
   * real sky and clouds.
   */
  envSource?: 'analytic' | 'atmosphere';
  /** Retarget exposure from sky luminance (physical EV auto-exposure). Default false: keep the pipeline exposure. */
  autoExposure?: boolean;
  /**
   * What lights the scene: 'physical' (default) — the physical sun and a moon key after dark; 'keyframes' — Original
   * Curbside's 12 keyframes (`sampleSky`), continuous through the day (see the class comment).
   */
  timeOfDay?: 'physical' | 'keyframes';
  /** 'keyframes' only: a game's own keyframes (ascending hours, wrapping at 24), in place of Original Curbside's. */
  skyKeys?: readonly SkyKey[];
  /** {@link GameSky.build} leaves the light of the sky to {@link GameSky.prepareEnvironment}, which the game awaits next. */
  paceEnv?: boolean;
  /** 'keyframes' only: scene IBL strength at a key's `env` of 1 (day); it scales with the keys (0.25 at night). Default 0.5. */
  envFill?: number;
  /**
   * 6.16 — the calendar day (its UTC date is used; `hour` is the local mean solar time): drives the moon's phase and
   * position and the stars. Advances a day each time `hour` wraps past midnight. Default 2026-02-27 (a waxing gibbous
   * moon up through the afternoon and evening, Orion in the evening sky).
   */
  date?: Date | string | number;
  /** 6.16 — the observer's latitude, degrees north (default 40): how the stars and the moon wheel across the sky. */
  latitude?: number;
  /** 6.16 — longitude, degrees east (default 0): turns local solar time into universal time. */
  longitude?: number;
  /**
   * 6.16 — the sun's path in 'physical' mode: 'stylized' (default, the engine's long-standing arc: up at 6, down at 18,
   * high in the south) or 'astronomical' — where the real sun is for `date`, `latitude` and `hour` (short low winter
   * days, long summer ones, the midnight sun past the polar circles), with the moon and stars placed exactly.
   */
  sunPath?: 'stylized' | 'astronomical';
  /** 6.16 — the moon's apparent size × (default 1: its real 0.52°; games often like 2–3). */
  moonScale?: number;
  /** 6.16 — light pollution, Bortle scale 1–9 (default 3, rural). See {@link GameSky.lightPollution}. */
  lightPollution?: number;
  /** 6.19 — draw the naked-eye planets, Mercury to Uranus (default true). */
  planets?: boolean;
  /** 6.19 — comets to show near their perihelia (default {@link GREAT_COMETS}; `[]` for none). */
  comets?: readonly CometElements[];
  /**
   * 6.19 — meteors: a multiplier on the real rates of the showers and sporadics (default 1, real: ~10 an hour on an
   * ordinary dark night, ~60–100 on a Perseid or Geminid peak). 0 turns them off; games like 10–60.
   */
  meteorRate?: number;
  /** 6.19 — seed for the meteors' timing and paths (default random). */
  meteorSeed?: number;
  /** 6.19 — solar and lunar eclipses when the date brings them (default true). */
  eclipses?: boolean;
  /**
   * 6.19 — contrails: `traffic` (aircraft an hour, default 0: none until set) and `humidity` (0 short-lived … 1
   * persistent, spreading). See {@link GameSky.contrails}.
   */
  contrails?: ContrailOptions;
  /**
   * 6.19 — cloud-to-ground lightning: `rate` strikes a minute, or 'auto' (default: from how stormy the sky is: heavy
   * rain under towering or near-overcast cloud), and the ground height for where bolts land (default 0).
   */
  lightning?: { rate?: number | 'auto'; groundAt?: (x: number, z: number) => number; seed?: number };
  /** 6.19 — snow in the air, 0..1 (hazier, whiter light; the falling flakes are `WeatherSystem`'s). */
  snow?: number;
  /** Add comets, meteors and contrail meshes to the scene (default true; disable on phone top-down views to save pipelines). */
  skyExtras?: boolean;
}

const smoothstep = THREE.MathUtils.smoothstep;

/** The IBL bake's sky and cloud domes, scaled to ~900 m: inside its far plane on WebGL 2 as well as WebGPU. */
const ENV_DOME_SCALE = 0.2;

export class GameSky implements PipelineSkySource {
  hour: number;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  private readonly skyKeys: readonly SkyKey[] | undefined;
  readonly fog: THREE.FogExp2;
  readonly atmosphere: AtmosphereSystem;
  readonly cloudSystem: CloudSystem | null;
  /** Legacy-compatible handle: `sky.clouds?.injectCloudShadows(material)`. */
  readonly clouds: { injectCloudShadows(material: THREE.Material): void } | null;
  readonly sunDir = new THREE.Vector3(0.4, 0.4, 0.8);
  readonly sunColor = new THREE.Color(0xfff3dc);
  readonly skyHorizon = new THREE.Color(0xbcd8f4);
  readonly skyZenith = new THREE.Color(0x1b529e);
  readonly volHide: THREE.Object3D[];
  night = 0;
  /** Post-fog multiplier derived from `fog.density` (read by the pipeline). */
  fogMul = 1;
  /** How bright the post fog stays at night, of its colour by day (unset: 0.04). */
  fogNightFloor?: number;
  /** Mist over the horizon, 0..1, where a stormy sea meets the sky. Needs `settings: { horizonHaze: true }` on the pipeline. */
  horizonHaze = 0;
  /** The mist's colour, linear (null: the post fog's). */
  horizonHazeColor: THREE.Color | null = null;
  rain = 0;
  /** Local showers add to the caller's background weather without overwriting it. */
  private shower = 0;
  private readonly weatherSample = {} as StormWeather;
  /** Reused camera sample. Copy it before storing history. */
  localWeather: StormWeather | null = null;
  /** Replace or detach the caller-owned front at runtime. Rebuild the graph only for attachment changes. */
  setStormFront(front: StormFront | null): void {
    const cs = this.cloudSystem;
    if (!cs) {
      if (front) throw new Error('StormFront requires the GameSky cloud system');
      return;
    }
    if (front === this.stormFront) return;
    cs.formation = front ?? undefined;
    this.shower = 0;
    this.localWeather = null;
    this.pipeline.invalidate('storm front');
  }
  get stormFront(): StormFront | null {
    const f = this.cloudSystem?.formation;
    return f && 'companions' in f ? f : null;
  }
  /** Background plus local precipitation. Omit altitude for ground-level gameplay. */
  rainAt(x: number, z: number, y?: number): number {
    return this.rain + (1 - this.rain) * (this.stormFront?.rainAt(x, z, y) ?? 0);
  }
  get effectiveRain(): number { return this.rain + (1 - this.rain) * this.shower; }
  wind = 1;
  cloudCoverage: number;
  /** Keep `cloudSystem` uniforms and shadow map live while an external renderer (e.g. `CachedSkyClouds`) draws the sky instead of `VolumetricCloudsNode`. */
  externalClouds = false;
  /** Skip `cloudSystem.update()` inside `GameSky.update()` when an external controller owns updates (avoids double updates). */
  skipCloudUpdate = false;
  /**
   * The volumetric cloud look beyond coverage (6.12): cloud type (0 stratus → 1 cumulonimbus), density, silver lining,
   * cirrus amount, base altitude (m), phase model ('Horizon (Nubis)' | 'RDR2' | 'Ghost') and noise
   * ('Alligator (Nubis³)' | 'Perlin-Worley'). Unset fields keep the cloud system's defaults.
   */
  /**
   * Pin the sun to a position instead of following `hour` (6.12.1; 'physical' mode only): azimuth in degrees
   * clockwise from north (−z; 90 = east, +x), elevation in degrees above the horizon (negative = below, night).
   * `null` (default) follows the time of day. Read the current position back with {@link sunAngles}.
   */
  sunOverride: { azimuth: number; elevation: number } | null = null;
  /** The sun's current azimuth / elevation in degrees (same convention as {@link sunOverride}). */
  sunAngles(out = { azimuth: 0, elevation: 0 }): { azimuth: number; elevation: number } {
    const d = this.sunDir;
    out.elevation = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)));
    out.azimuth = (THREE.MathUtils.radToDeg(Math.atan2(d.x, -d.z)) + 360) % 360;
    return out;
  }
  cloudLook: {
    type?: number; density?: number; silver?: number; cirrus?: number; altitude?: number; phase?: string; noise?: string;
    /** 6.13: low-deck thickness (m), shape tile (m), detail strength, cumulonimbus towers (0–1) and their top (m). */
    depth?: number; scale?: number; detail?: number; towering?: number; towerTop?: number;
    /** 6.13: the mid (alto) deck, and the high layer's cirrocumulus / cirrostratus (0–1). */
    mid?: CloudLayerLook | null; cirrocumulus?: number; cirrostratus?: number; cloudbow?: number;
  } = {};
  /**
   * Apply a cloud genus (6.13, from `CLOUD_TYPES`, e.g. 'Cumulonimbus'): sets `cloudCoverage`, `cloudLook` and
   * `rain`. Keeps the phase / noise choices.
   */
  setCloudType(name: string): boolean {
    const t = CLOUD_TYPES[name];
    if (!t) return false;
    const l = t.low;
    this.cloudCoverage = l.coverage;
    this.cloudLook = {
      phase: this.cloudLook.phase, noise: this.cloudLook.noise,
      type: l.type, density: l.density, altitude: l.altitude, depth: l.depth, scale: l.scale, detail: l.detail,
      towering: l.towering ?? 0, towerTop: l.towerTop, silver: t.silver, cirrus: t.cirrus,
      mid: t.mid, cirrocumulus: t.cirrocumulus, cirrostratus: t.cirrostratus,
    };
    this.rain = t.rain;
    return true;
  }
  autoExposure: boolean;
  /** Scales of the three light sources (sun/moon key, IBL environment, hemisphere fill). */
  sunIntensity = 1;
  envIntensity = 1;
  hemiIntensity = 1;
  /** Unit vector toward the key light that lights the scene and casts the shadows (sun, or moon after dark). */
  readonly lightDir = new THREE.Vector3(0, 1, 0);
  /** 'keyframes': the keys' tone-mapping exposure (1.0 day → 1.14 golden → 1.38 dusk/night); 1 in 'physical'. */
  exposure = 1;
  /** 'keyframes': how far into the night (0 until 20:00, 1 by 04:00, 0 from 06:00): living windows go out. */
  late = 0;
  /** 'keyframes': morning mist 0..1 (05:00–08:15). */
  mist = 0;
  /** Shadow darkness 0..1 (the key light's `shadow.intensity`). */
  shadowStrength = 1;
  /** 'keyframes': the sky fill colour (linear), e.g. for faked reflections and the mist's tint. */
  readonly skyTint = new THREE.Color(0xbcd2ff);
  /** 'keyframes': the sampled keys this frame. */
  readonly skyState: SkyState = createSkyState();
  readonly mode: 'physical' | 'keyframes';

  // ---- 6.16 night sky
  /** The calendar day (UTC midnight, ms); `hour` is the time on it. Advances / goes back when `hour` wraps. */
  day: number;
  /** Observer latitude / longitude, degrees (north / east positive). */
  latitude: number;
  longitude: number;
  /** See {@link GameSkyOptions.sunPath}. */
  sunPath: 'stylized' | 'astronomical';
  /** Pin the moon's phase, 0..1 of the synodic cycle (0 new, 0.25 first quarter, 0.5 full); `null` follows the date. */
  moonPhase: number | null = null;
  /** Night-sky multipliers: star brightness (0 hides them), Milky Way, moon size. */
  starBrightness = 1;
  milkyWay = 1;
  moonScale: number;
  /**
   * Moonlight never drops below this fraction of a full moon's (default 0.35): a stand-in for starlight, airglow and
   * the dark-adapted eye, so a new-moon night is darker but still playable. 0 = physical (black on a moonless night).
   */
  nightLightFloor = 0.35;
  /**
   * Light pollution where the player stands, Bortle scale 1 (pristine, Milky Way blazing, stars to mag 7.6) … 9 (inner
   * city: orange-grey sky, a few dozen stars). Default 3 (rural). Fractions blend.
   */
  lightPollution = 3;
  /** Direction (azimuth °, clockwise from north) of the nearest town's light dome; `null` = skyglow all round. */
  lightDomeAzimuth: number | null = null;
  /** Sun, moon, phase and sky rotation this frame (`world/astronomy`). */
  readonly ephemeris: SkyEphemeris = createSkyEphemeris();

  // ---- 6.19 planets, comets, meteors, eclipses
  /** Draw the planets. */
  showPlanets: boolean;
  /** Planet brightness multiplier (default 1). */
  planetBrightness = 1;
  /** The planets this frame: geocentric J2000 direction, distances, magnitude (`world/solarSystem`). */
  readonly planetPositions: ReadonlyMap<PlanetName, BodyPosition>;
  /** Comets to show (each only within its apparition window). Assign a new array to change them. */
  comets: readonly CometElements[];
  /** The comets in their windows this frame. */
  readonly visibleComets: { comet: CometElements; position: CometPosition }[] = [];
  /** Solar and lunar eclipses follow the date (with `moonPhase` pinned they never do). */
  eclipses: boolean;
  /** Play an eclipse whatever the date: see {@link EclipseOverride}. `null` (default): only the real ones. */
  eclipseOverride: EclipseOverride | null = null;
  /** The eclipse under way this frame, if any. */
  readonly eclipse: EclipseInfo = {
    kind: 'none', solar: createSolarEclipseState(), lunar: createLunarEclipseState(), darkness: 0,
  };
  /** Meteor rate multiplier (0 off, 1 real). */
  get meteorRate(): number { return this.meteorSpawner.rate; }
  set meteorRate(v: number) { this.meteorSpawner.rate = Math.max(0, v); }
  /** Meteors seen per hour this frame by source ('PER', 'GEM', …, 'SPO'), × `meteorRate`. */
  get meteorRates(): ReadonlyMap<string, number> { return this.meteorSpawner.rates; }
  /** The meteor showers active on the current date, strongest first. */
  get activeMeteorShowers(): { shower: MeteorShower; zhr: number }[] { return activeShowers(this.ephemeris.sunLon); }
  /** Launch one meteor now (from a shower's radiant, by its code, or sporadic; `mag` −4 or brighter is a fireball). */
  spawnMeteor(opts: { shower?: string; mag?: number } = {}): Meteor | null {
    const m = this.meteorSpawner.spawn(this.meteorSky(), opts);
    if (m) this.atmosphere.nightSky.addMeteor(m);
    return m;
  }
  /**
   * The next eclipse seen from here after the current date and time (or `fromMs`): solar ones partly covering the
   * sun here, lunar ones anywhere (`visibleOnly` for those with the moon up). `setDate(new Date(e.maxMs))` and
   * `hour` take you there (with `sunPath: 'astronomical'` to see it where it really happens in the sky).
   */
  findNextEclipse(opts: FindEclipseOptions & { fromMs?: number } = {}): EclipseEvent | null {
    return findNextEclipse(opts.fromMs ?? this.instantMs() + 60000, this.latitude, this.longitude, opts);
  }
  /** Jump the sky to an instant (UTC ms): sets `day` and `hour` for this longitude. */
  setInstant(ms: number): void {
    const solarHours = ms / 3600000 + this.longitude / 15;
    const day = Math.floor(solarHours / 24) * 86400000;
    this.hour = solarHours - (day / 3600000);
    this.day = day;
    this.lastHour = this.hour;
  }
  /**
   * 6.19 — contrails: set `contrails.traffic` (aircraft an hour) and `contrails.humidity` (0..1: how long trails
   * last and how far they spread), or send one over with `contrails.addAircraft(camera.position, { heading, offset })`.
   * They drift with the clouds' wind (`wind`).
   */
  readonly contrails: ContrailSim;
  /**
   * 6.19 — visible lightning: bolts with branches and flickering return strokes, lighting the clouds and the scene.
   * `lightning.strike(camera.position, { azimuth, distance })` for a scripted one; `lightning.onStrike = (s) =>
   * weatherSound.thunder(s.distance)` for thunder. Set `lightning.auto = false` and `lightning.rate` to drive it.
   */
  readonly lightning: LightningSystem;
  /** 6.19 — how much lightning lights the scene this frame, 0..1 (flash your own lights with it). */
  lightningFlash = 0;
  /** 6.19 — snow in the air, 0..1. */
  snow = 0;
  private readonly contrailRenderer: ContrailRenderer;
  private readonly contrailState = {
    cameraPos: new THREE.Vector3(), sunDir: new THREE.Vector3(), sunColor: new THREE.Color(), skyZenith: new THREE.Color(),
    skyHorizon: new THREE.Color(), night: 0, pixelAngle: 0.001, time: 0,
  };
  private readonly meteorSpawner: MeteorSpawner;
  private readonly planetList: NightSkyPlanet[] = [];
  private readonly cometList: NightSkyComet[] = [];
  private readonly cometPool: CometPosition[] = [];
  private readonly solarDraw: NightSkySolarEclipse = { obscuration: 0, near: 0, totality: 0 };
  private readonly lunarDraw: LunarEclipseState = createLunarEclipseState();
  private readonly eq = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), q: new THREE.Quaternion() };
  /** Sky multiplier left by a solar eclipse this frame (1 = none). */
  private solarDim = 1;
  private meteorSky() {
    const e = this.ephemeris;
    return {
      sunLon: e.sunLon, latitude: this.latitude, lst: e.lst,
      limitingMag: limitingMagnitude(this.lightPollution, this.atmosphere.nightSky.moonLight),
      darkness: smoothstep(this.night, 0.55, 0.95),
    };
  }
  /** Unit vector toward the moon as drawn (in 'stylized' and 'keyframes' modes it follows the sun's arc, lagging by its phase). */
  readonly moonDir = new THREE.Vector3(0, 1, 0);
  /** Lit fraction of the moon's disc, 0..1. */
  get moonIllumination(): number { return this.ephemeris.illumination; }
  /** The moon's phase name ('Waxing gibbous', …). */
  get moonPhaseName(): string { return moonPhaseName(this.ephemeris.phase); }
  /** The instant `day` + `hour` stands for (UTC). */
  get dateTime(): Date { return new Date(this.instantMs()); }
  /** Set the calendar day (and optionally the hour). */
  setDate(date: Date | string | number, hour?: number): void {
    const d = new Date(date);
    this.day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    if (hour !== undefined) this.hour = hour;
    this.lastHour = this.hour;
  }
  private lastHour: number;
  private readonly nightUpdate: NightSkyUpdate;
  private readonly arr3: [number, number, number] = [0, 0, 0];
  private instantMs(): number {
    return this.day + (this.hour - this.longitude / 15) * 3600000;
  }
  /** The sun's arc in the current mode, unclamped, at any hour (the moon rides it, lagging by its elongation). */
  private arcAt(hour: number, out: THREE.Vector3): THREE.Vector3 {
    if (this.mode === 'keyframes') {
      skySunDirection(hour, this.arr3);
      return out.set(this.arr3[0], this.arr3[1], this.arr3[2]);
    }
    const angle = ((hour - 6) / 24) * Math.PI * 2;
    return out.set(Math.cos(angle) * 0.82, Math.sin(angle), 0.56).normalize();
  }

  private readonly pipeline: GamePipeline;
  private readonly scene: THREE.Scene;
  private readonly shadowHalfSpan: number;
  /**
   * The camera's sun shadow box is moved this far along the view, m: shadows reach as much further ahead. At most half
   * of `shadowHalfSpan` or a little over, or what is beside the camera loses its own. May change at any time.
   */
  shadowAhead: number;
  private readonly envScene = new THREE.Scene();
  private readonly envSky = new SkyMesh();
  /** Aerosol (haze) in the air, × Mie scattering (6.14; default 1): more = bigger orange glow round a low sun. */
  aerosol = 1;
  /** 6.14 'atmosphere' env source: the physical sky and the cloud reflection dome, re-used in the env scene. */
  envSource: 'analytic' | 'atmosphere';
  private envAtmo: THREE.Mesh | null = null;
  private envClouds: THREE.Mesh | null = null;
  /** Ground below the horizon in the IBL capture (an analytic sky is bright underneath; real probes see ground). */
  private readonly envGround = new THREE.Mesh(
    new THREE.CircleGeometry(4400, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicNodeMaterial({ color: 0x2a2620, fog: false }),
  );
  /** Albedo-ish colour of the ground the environment capture sees (default warm dark earth). */
  readonly envGroundColor = new THREE.Color(0x3b352c);
  private envBake: EnvironmentBake | null = null;
  /** An {@link update} that leaves the sky's light alone. */
  private envHeld = false;
  /** Checked on the GPU before the materials get it (`checkedEnvironment.ts`). */
  private readonly env: CheckedEnvironment;
  private readonly envSunDir = new THREE.Vector3(0, -1, 0);
  private readonly envCos: number;
  private envLocal: CloudSystem['formation'];
  private envStormTime = -Infinity;
  private readonly envEye = new THREE.Vector3();
  private lastCaptureAt = -Infinity;
  private time = 0;
  private disposed = false;
  private readonly keyDir = new THREE.Vector3();
  private readonly snap = new THREE.Vector3();
  private static readonly ORIGIN = new THREE.Vector3();
  /** Daytime clear-weather fog density; `fog.density / BASE_FOG_DENSITY` is the post-fog multiplier. */
  static readonly BASE_FOG_DENSITY = 0.00145;
  private readonly lightView = new THREE.Matrix4();
  private readonly viewDir = new THREE.Vector3();
  private readonly cSunDusk = new THREE.Color(0xff9244);
  private readonly cMoon = new THREE.Color(0.55, 0.65, 1.0);
  private readonly cGroundDay = new THREE.Color(0x3a372f);
  private readonly cGroundNight = new THREE.Color(0x0d121a);
  private readonly envFill: number;
  private readonly sunArr: [number, number, number] = [0, 1, 0];
  private readonly box = createShadowBox();
  /** The key light's direction as last stepped (see `SHADOW_DIR_STEP`). */
  private readonly shadowDir = new THREE.Vector3();
  private shadowDirSet = false;
  /** The shadow camera holds a `fitShadowView` box (restored to the camera-centred square on the next update). */
  private fitted = false;

  /** A sky made in steps (`core/steps.ts`), beside a running game: what it is made of, its colours, then its first light. */
  static *build(scene: THREE.Scene, pipeline: GamePipeline, opts: GameSkyOptions = {}): Steps<GameSky> {
    const sky = new GameSky(scene, pipeline, opts, true);
    yield 'the sky: dome, clouds, lights';
    // (With the sun on the keys' path. On the others the first update works it out.)
    if (sky.mode === 'keyframes') {
      skySunDirection(sky.hour, sky.sunArr);
      const sunDir = new THREE.Vector3(...sky.sunArr);
      yield* sky.atmosphere.prepare({ sunDir, rayleighSpace: 'LMS', rain: sky.effectiveRain, snow: THREE.MathUtils.clamp(sky.snow, 0, 1), aerosol: sky.aerosol });
    }
    sky.envHeld = opts.paceEnv === true;
    sky.update(pipeline.camera.position, 0);
    sky.envHeld = false;
    yield 'the sky: its first light';
    return sky;
  }

  /** @param later For {@link build}, which gives it its first light in a step of its own. */
  constructor(scene: THREE.Scene, pipeline: GamePipeline, opts: GameSkyOptions = {}, later = false) {
    this.scene = scene;
    this.pipeline = pipeline;
    this.env = new CheckedEnvironment(pipeline.renderer, (into) => this.bakeEnvironment(into), (fn) => pipeline.inWorld(fn));
    this.hour = opts.hour ?? 17.3;
    this.shadowHalfSpan = opts.shadowHalfSpan ?? 58;
    this.shadowAhead = opts.shadowAhead ?? 0;
    this.cloudCoverage = opts.cloudCoverage ?? 0.5;
    this.autoExposure = opts.autoExposure ?? false;
    this.envCos = Math.cos(THREE.MathUtils.degToRad(opts.envRefreshDegrees ?? 2));
    this.mode = opts.timeOfDay ?? 'physical';
    this.envFill = opts.envFill ?? 0.5;
    this.day = 0;
    this.latitude = opts.latitude ?? 40;
    this.longitude = opts.longitude ?? 0;
    this.sunPath = opts.sunPath ?? 'stylized';
    this.moonScale = opts.moonScale ?? 1;
    this.lightPollution = opts.lightPollution ?? 3;
    this.showPlanets = opts.planets ?? true;
    this.comets = opts.comets ?? GREAT_COMETS;
    this.eclipses = opts.eclipses ?? true;
    this.meteorSpawner = new MeteorSpawner({ rate: opts.meteorRate ?? 1, seed: opts.meteorSeed });
    this.contrails = new ContrailSim(opts.contrails);
    this.lightning = new LightningSystem(NO_DEPTH, opts.lightning?.seed);
    if (typeof opts.lightning?.rate === 'number') { this.lightning.auto = false; this.lightning.rate = opts.lightning.rate; }
    if (opts.lightning?.groundAt) this.lightning.groundAt = opts.lightning.groundAt;
    this.snow = opts.snow ?? 0;
    scene.add(this.lightning.mesh);
    this.contrailRenderer = buildContrailRenderer(NO_DEPTH);
    if (opts.skyExtras !== false) scene.add(this.contrailRenderer.mesh, this.contrailRenderer.heads, this.contrailRenderer.aircraft);
    const pp = new Map<PlanetName, BodyPosition>();
    for (const name of PLANETS) {
      const pos = createBodyPosition();
      pp.set(name, pos);
      this.planetList.push({ dir: pos.dir, mag: 99, kelvin: PLANET_COLOR_K[name] });
    }
    this.planetPositions = pp;
    this.lastHour = this.hour;
    this.skyKeys = opts.skyKeys;
    this.setDate(opts.date ?? '2026-02-27T00:00:00Z');
    this.nightUpdate = {
      sunDir: this.sunDir, night: 0, time: 0, moonDir: this.moonDir, phaseAngle: 0, celestial: this.ephemeris.celestial,
    };

    this.hemi = new THREE.HemisphereLight(0x8fb5ff, 0x3b352c, 0.65);
    this.sun = new THREE.DirectionalLight(0xffe0b2, 2.8);
    const lowTier = pipeline.tier === 'phone' || pipeline.tier === 'low';
    const size = opts.shadowMapSize ?? (lowTier ? 1024 : 2048);
    this.sun.castShadow = size > 0;
    this.sun.shadow.mapSize.set(Math.max(512, size), Math.max(512, size));
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -this.shadowHalfSpan;
    sc.right = sc.top = this.shadowHalfSpan;
    sc.near = 2;
    sc.far = 320;
    sc.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.045;
    this.sun.shadow.radius = 2.6;
    scene.add(this.hemi, this.sun, this.sun.target);

    this.fog = new THREE.FogExp2(0x9ab0c8, GameSky.BASE_FOG_DENSITY);

    this.atmosphere = buildAtmosphere(scene, NO_DEPTH, { skyExtras: opts.skyExtras });
    this.cloudSystem = opts.clouds === false ? null : buildCloudSystem(scene);
    const cs = this.cloudSystem;
    // The part of a bolt in front of the clouds, which the post chain's cloud composite adds back over them.
    if (cs) cs.boltsFront = this.lightning.front;
    this.clouds = cs
      ? {
          injectCloudShadows: (material: THREE.Material) => {
            if ((material as THREE.NodeMaterial).isNodeMaterial) cs.addShadowsTo(material as THREE.NodeMaterial);
            else console.warn('GameSky.clouds.injectCloudShadows: needs a NodeMaterial (e.g. MeshStandardNodeMaterial); skipped', material.name);
          },
        }
      : null;
    this.volHide = [this.atmosphere.skyMesh, ...(cs ? [cs.reflectionDome] : [])];

    // IBL source: an analytic sky (same look family) without the sun disc, prefiltered by PMREM.
    this.envSky.scale.setScalar(4500);
    this.envGround.position.y = -2;
    this.envScene.add(this.envSky, this.envGround);
    this.envSource = opts.envSource ?? 'analytic';
    // Same geometry and material as the live sky / cloud dome (both shade from the view direction only), on layer 0.
    this.envAtmo = new THREE.Mesh(this.atmosphere.skyMesh.geometry, this.atmosphere.skyMesh.material);
    // Shrunk well inside the bake's far plane (both domes shade by direction only, so size doesn't matter): at their
    // own 4.5 / 4.2 km radius WebGL 2 clipped them out of the cube capture entirely, and the IBL was only the ground
    // (the sea, glass and every glossy surface reflected a near-black sky on WebGL; WebGPU was unaffected).
    this.envAtmo.scale.setScalar(ENV_DOME_SCALE);
    this.envAtmo.frustumCulled = false;
    this.envAtmo.visible = false;
    this.envScene.add(this.envAtmo);
    if (cs) {
      this.envClouds = new THREE.Mesh(cs.reflectionDome.geometry, cs.reflectionDome.material);
      this.envClouds.scale.setScalar(ENV_DOME_SCALE);
      this.envClouds.frustumCulled = false;
      this.envClouds.renderOrder = 1;
      this.envClouds.visible = false;
      this.envScene.add(this.envClouds);
    }

    pipeline.attachSky(this);
    if (!later) this.update(pipeline.camera.position, 0);
  }

  /** Advance sun, sky LUTs, ambient, fog, clouds, IBL and the shadow frustum for this frame. */
  update(cameraPos: THREE.Vector3, dt = 1 / 60): void {
    if (this.disposed) return;
    this.time += dt;
    const front = this.stormFront;
    front?.advance(dt);
    const keyed = this.mode === 'keyframes';
    // 6.16: a clock that wraps past midnight moves the calendar on (or back) a day.
    const dh = this.hour - this.lastHour;
    if (dh < -12) this.day += 86400000;
    else if (dh > 12) this.day -= 86400000;
    this.lastHour = this.hour;
    const eph = computeSkyEphemeris(this.instantMs(), this.latitude, this.longitude, this.ephemeris, this.moonPhase);
    const astro = !keyed && this.sunPath === 'astronomical';
    let elev: number;
    if (keyed) {
      // The keys light the scene; the dome's sun sets below the horizon (C¹) so the physical sky darkens at night.
      const s = sampleSky(this.hour, this.skyState, this.skyKeys);
      skySunDirection(this.hour, this.sunArr);
      this.sunDir.set(this.sunArr[0], this.sunArr[1], this.sunArr[2]);
      elev = this.sunDir.y;
      this.night = s.night;
      this.late = lateness(s.hour);
      this.mist = morningMist(s.hour);
      this.exposure = s.exposure;
    } else {
      // Same diurnal path as the engine's former sky: sunrise ~6h, sunset ~18h, sun arcs over +x, leaning to +z.
      const angle = ((this.hour - 6) / 24) * Math.PI * 2;
      elev = Math.sin(angle);
      this.sunDir.set(Math.cos(angle) * 0.82, Math.max(-0.4, elev), 0.56).normalize();
      if (astro) {
        this.sunDir.set(eph.sunDir[0], eph.sunDir[1], eph.sunDir[2]);
        elev = this.sunDir.y;
      }
      const o = this.sunOverride;
      if (o) {
        const az = THREE.MathUtils.degToRad(o.azimuth), el = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(o.elevation, -24, 90));
        this.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
        elev = this.sunDir.y;
      }
      this.night = smoothstep(-elev, -0.05, 0.16);
      this.exposure = 1;
    }
    const dusk = Math.max(0, 1 - Math.abs(elev - 0.12) / 0.24) * (1 - this.night * 0.6);

    // 6.16: the moon. Astronomical: where it really is. Otherwise on the sun's own arc, as many hours behind the sun as
    // its elongation (15° an hour): a thin crescent sets just after the sun, a full moon rides high at midnight.
    if (astro && !this.sunOverride) this.moonDir.set(eph.moonDir[0], eph.moonDir[1], eph.moonDir[2]);
    else this.arcAt(this.hour - eph.elongation / 15, this.moonDir);
    const nu = this.nightUpdate;
    nu.phaseAngle = eph.phaseAngle;
    nu.moonDistance = eph.moonDistance;
    nu.moonScale = this.moonScale;
    if (front) front.solarDirection.copy(this.sunDir);
    this.localWeather = front?.weatherAt(cameraPos.x, cameraPos.z, cameraPos.y, this.weatherSample) ?? null;
    this.shower = this.localWeather?.rain ?? 0;
    // 6.19: eclipses (they move the drawn moon, and a total solar eclipse brings the night in at midday).
    this.updateEclipse(eph, nu);
    this.night = Math.max(this.night, this.eclipse.darkness * 0.92);
    nu.night = this.night;
    nu.time = this.time;
    nu.starBrightness = this.starBrightness;
    nu.milkyWay = this.milkyWay;
    nu.lightPollution = this.lightPollution;
    nu.lightDomeAzimuth = this.lightDomeAzimuth;
    // 6.19: planets and comets.
    const jde = ephemerisDay(eph.jd);
    if (this.showPlanets) {
      for (let i = 0; i < PLANETS.length; i++) {
        const pos = planetPosition(PLANETS[i], jde, this.planetPositions.get(PLANETS[i]) as BodyPosition);
        this.planetList[i].mag = pos.mag;
      }
    }
    nu.planets = this.showPlanets ? this.planetList : undefined;
    nu.planetBrightness = this.planetBrightness;
    const ms = this.instantMs();
    this.visibleComets.length = 0;
    this.cometList.length = 0;
    for (const c of this.comets) {
      if (!cometInWindow(c, ms)) continue;
      const k = this.visibleComets.length;
      const pos = cometPosition(c, ms, this.cometPool[k] ??= createCometPosition());
      this.visibleComets.push({ comet: c, position: pos });
      this.cometList.push({ dir: pos.dir, ionTip: pos.ionTip, dustTip: pos.dustTip, mag: pos.mag, dust: c.dust });
    }
    nu.comets = this.cometList;

    const s = this.pipeline.settings;
    const atmo = this.atmosphere;
    atmo.update({
      nightSky: nu,
      dt,
      time: this.time,
      sunDir: this.sunDir,
      night: this.night,
      mode: 'physical (Hillaire)',
      rayleighSpace: 'LMS',
      weatherMode: 'Manual',
      manualRain: this.effectiveRain,
      manualWind: this.wind,
      manualCloudCov: this.cloudCoverage,
      manualCloudType: 0.62,
      manualSnow: THREE.MathUtils.clamp(this.snow, 0, 1),
      aerosol: this.aerosol,
      underwater: 0,
      autoExposureOn: this.autoExposure,
      manualExposure: Number(s.exposure ?? 1),
    });
    if (this.autoExposure) this.pipeline.renderer.toneMappingExposure = atmo.autoExposure;
    this.skyHorizon.copy(atmo.horizonColor).multiplyScalar(this.solarDim);
    this.skyZenith.copy(atmo.zenithColor).multiplyScalar(this.solarDim);
    // 6.19: meteors, on the wall clock (they keep falling while the sky's clock is paused).
    if (this.meteorSpawner.rate > 0 && dt > 0) {
      for (const m of this.meteorSpawner.update(dt, this.meteorSky())) atmo.nightSky.addMeteor(m);
    }

    // Sun / moon key light.
    const sunEl = this.sunDir.y;
    let keyDir: THREE.Vector3;
    if (keyed) {
      const s = this.skyState;
      keyDir = this.keyDir.set(s.lightDir[0], s.lightDir[1], s.lightDir[2]);
      this.sunColor.setRGB(s.lightColor[0], s.lightColor[1], s.lightColor[2], THREE.SRGBColorSpace);
      this.sun.color.copy(this.sunColor);
      this.sun.intensity = s.lightIntensity * this.sunIntensity;
      this.hemi.color.setRGB(s.skyColor[0], s.skyColor[1], s.skyColor[2], THREE.SRGBColorSpace);
      this.hemi.groundColor.setRGB(s.groundColor[0], s.groundColor[1], s.groundColor[2], THREE.SRGBColorSpace);
      this.hemi.intensity = s.hemiIntensity * this.hemiIntensity * Math.max(0.05, this.solarDim);
      if (this.night < 0.55) this.sun.intensity *= 1 - this.eclipse.solar.obscuration;
      this.skyTint.copy(this.hemi.color);
      this.shadowStrength = Math.min(1, s.shadowStrength);
    } else {
      this.sunColor.setRGB(1, 0.55 + 0.45 * smoothstep(sunEl, 0.0, 0.5), 0.25 + 0.75 * smoothstep(sunEl, 0.02, 0.6)).lerp(this.cSunDusk, dusk * 0.35);
      const moon = this.night > 0.55;
      if (moon) {
        // 6.16: moonlight from the moon itself while it is up (never grazing: ≥ 14° for the shadow map), its
        // strength following the phase (a quarter moon gives ~1/11 of a full one) down to `nightLightFloor`; with
        // the moon down the floor's light comes from high opposite the sun, as before 6.16.
        const lit = atmo.nightSky.moonLight;
        const upW = smoothstep(this.moonDir.y, 0.0, 0.12);
        const fallback = this.keyDir.set(-this.sunDir.x, Math.max(0.35, -this.sunDir.y), -this.sunDir.z).normalize();
        this.snap.set(this.moonDir.x, Math.max(0.25, this.moonDir.y), this.moonDir.z).normalize();
        keyDir = fallback.lerp(this.snap, upW).normalize();
        this.sun.color.copy(this.cMoon);
        this.sun.intensity = 0.3 * Math.max(this.nightLightFloor, lit) * smoothstep(this.night, 0.55, 1) * this.sunIntensity;
      } else {
        keyDir = this.keyDir.copy(this.sunDir);
        this.sun.color.copy(this.sunColor);
        // 6.19: × the uncovered fraction of the sun in a solar eclipse.
        this.sun.intensity = 4.0 * smoothstep(sunEl, -0.04, 0.12) * this.sunIntensity * (1 - this.eclipse.solar.obscuration);
      }
      this.hemi.color.copy(this.skyHorizon).lerp(this.skyZenith, 0.5);
      this.hemi.groundColor.copy(this.cGroundDay).lerp(this.cGroundNight, this.night);
      this.hemi.intensity = THREE.MathUtils.lerp(0.55, 0.28, this.night) * this.hemiIntensity;
      this.shadowStrength = 1;
    }
    const localDim = this.localWeather ? this.localWeather.cloudShadow * 0.28 + this.localWeather.snow * 0.18 + this.shower * 0.22 : 0;
    this.sun.intensity *= 1 - localDim;
    this.hemi.intensity *= 1 - 0.44 * localDim;
    // v6.6.2: the light turns in steps of SHADOW_DIR_STEP (the clock moves the sun ~0.5°/s): a light basis turning
    // every frame moved every shadow texel every frame, and the texel snapping can't hold that still (shimmer).
    if (!this.shadowDirSet || this.shadowDir.angleTo(keyDir) > SHADOW_DIR_STEP) {
      this.shadowDir.copy(keyDir);
      this.shadowDirSet = true;
    }
    keyDir = this.shadowDir;
    this.lightDir.copy(keyDir);
    if (keyed) this.sun.shadow.intensity = this.shadowStrength;

    this.fog.color.copy(this.skyHorizon);
    this.fog.density = (THREE.MathUtils.lerp(0.00145, 0.0028, this.night) + dusk * 0.00055) * (1 + this.effectiveRain * 0.8 + (this.localWeather?.snow ?? 0) * 1.6);
    this.fogMul = (this.fog.density / GameSky.BASE_FOG_DENSITY) * atmo.weather.fogMul;

    // Sky dome: inside the camera's far plane, centred on the camera (the shader only uses the view direction).
    const cam = this.pipeline.camera;
    const dome = atmo.skyMesh;
    dome.position.copy(cameraPos);
    dome.scale.setScalar(Math.min(1, (cam.far * 0.92) / 4500));
    atmo.nightSky.place(cameraPos, dome.scale.x * 4500 * 0.97);

    // 6.19 contrails: drift with the high clouds' wind (the cirrus deck's direction and speed).
    {
      const ws = this.wind * 12 + 4;
      this.contrails.wind[0] = 0.82 * ws;
      this.contrails.wind[1] = 0.57 * ws;
      this.contrails.update(dt, cameraPos);
      const cr = this.contrailRenderer;
      if (this.contrails.trails.length > 0 || cr.mesh.visible) {
        const st = this.contrailState;
        st.cameraPos.copy(cameraPos);
        st.sunDir.copy(this.sunDir);
        // Sunlight at 10 km: the key light's colour by day; at night none (the moon's is too faint to matter).
        st.sunColor.copy(this.sunColor).multiplyScalar(1 - this.eclipse.solar.obscuration);
        st.skyZenith.copy(this.skyZenith);
        st.skyHorizon.copy(this.skyHorizon);
        st.night = this.night;
        st.time = this.time;
        const fov = (cam as THREE.PerspectiveCamera).fov ?? 55;
        const h = this.pipeline.renderer.domElement?.height || 1080;
        st.pixelAngle = THREE.MathUtils.degToRad(fov) / h;
        cr.update(this.contrails, st);
      }
      cr.place(cameraPos, dome.scale.x * 4500 * 0.96);
      cr.mesh.visible &&= dome.visible;
      cr.heads.visible &&= dome.visible;
      cr.aircraft.visible &&= dome.visible;
    }

    // Clouds.
    const cs = this.cloudSystem;
    if (cs && !this.skipCloudUpdate) {
      cs.update(this.pipeline.renderer, cam, front?.time ?? this.time, this.wind, this.effectiveRain, this.sunDir, this.sun.color, this.night, {
        volumetric: s.clouds === 'volumetric' || this.externalClouds,
        coverage: this.cloudCoverage,
        type: this.cloudLook.type ?? 0.62,
        density: this.cloudLook.density,
        silver: this.cloudLook.silver,
        cirrus: this.cloudLook.cirrus,
        altitude: this.cloudLook.altitude,
        phase: this.cloudLook.phase ?? 'Horizon (Nubis)',
        noise: this.cloudLook.noise ?? 'Alligator (Nubis³)',
        shadows: !!s.cloudShadows,
        depth: this.cloudLook.depth,
        scale: this.cloudLook.scale,
        detail: this.cloudLook.detail,
        towering: this.cloudLook.towering,
        towerTop: this.cloudLook.towerTop,
        mid: this.cloudLook.mid,
        cirrocumulus: this.cloudLook.cirrocumulus,
        cirrostratus: this.cloudLook.cirrostratus,
        cloudbow: this.cloudLook.cloudbow,
      });
    }

    // 6.19 lightning: strikes when it storms; the flash lights the scene, the sky and (from the bolt's top) the clouds.
    {
      const L = this.lightning;
      const storm = smoothstep(this.rain, 0.55, 0.9) * Math.max(smoothstep(this.cloudCoverage, 0.5, 0.8), this.cloudLook.towering ?? 0);
      if (L.auto) L.rate = storm * 5;
      if (cs) L.cloudBase = cs.uniforms.baseAlt.value as number;
      const fov = (cam as THREE.PerspectiveCamera).fov ?? 55;
      L.update(dt, cameraPos, THREE.MathUtils.degToRad(fov) / (this.pipeline.renderer.domElement?.height || 1080));
      L.place(cameraPos, dome.scale.x * 4500 * 0.95);
      L.mesh.visible &&= dome.visible;
      this.lightningFlash = Math.max(L.flash, front?.flash ?? 0);
      if (front && front.flash > 0) {
        const reach = 1 / (1 + cameraPos.distanceToSquared(front.center) / (front.controls.size.value ** 2));
        this.hemi.intensity += front.flash * reach * this.hemiIntensity;
      }
      if (L.flash > 0.001) {
        const a = L.active;
        if (cs && a.intensity > 0) {
          const lv = cs.uniforms.lightning.value as THREE.Vector4;
          if (lv.w < a.intensity * 1.5) lv.set(a.top.x, a.top.y + 250, a.top.z, Math.min(1.5, a.intensity * 1.5));
        }
        this.hemi.intensity += L.flash * 1.4 * this.hemiIntensity;
        (atmo.nightSky.skyDim as { value: number }).value *= 1 + L.flash * 2;
      }
    }

    // IBL environment, re-baked when the sun has moved enough.
    const local = cs?.formation;
    // Don't bake a lightning pulse into the environment. Short-lived flashes
    // modulate the live intensity below. Keep costly PMREM captures sparse.
    const localTime = front?.time ?? 0;
    const capturePeriod = front?.quality === 'phone' ? 12 : 5;
    const moved = local && this.envEye.distanceToSquared(cameraPos) > (local.controls.size.value * 0.24) ** 2;
    const refresh = this.time - this.lastCaptureAt > capturePeriod &&
      (moved || Math.abs(localTime - this.envStormTime) > capturePeriod);
    const turned = this.envSunDir.dot(this.sunDir);
    const other = this.env.texture === null || turned < ENV_JUMP_COS;
    // Nobody sees a waiting world's sky: by steps there while another is played, begun again when its hour is changed
    // meanwhile.
    if (this.envHeld) { /* `prepareEnvironment` sees to it. */ }
    else if (this.envBake?.pending && !other) this.bakeStep();
    else if ((turned < this.envCos || other || this.env.again || local !== this.envLocal || (local && refresh)) &&
        ((this.pipeline.isWaiting && !this.pipeline.alone) || !other ? this.beginBake() : this.env.bake())) {
      if (this.scene.environment !== this.env.texture) this.scene.environment = this.env.texture;
      this.envSunDir.copy(this.sunDir);
      this.envLocal = local;
      this.envStormTime = localTime;
      this.lastCaptureAt = this.time;
      this.envEye.copy(cameraPos);
    }
    // The analytic sky's radiance grows much faster with sun height than the key light does: a high sun needs a
    // dimmer sky fill or the shadowed side washes out; low sun / dusk keeps the fuller fill.
    if (keyed) {
      // Continuous IBL strength from the keys (0.25 night → 1.0 day), never a texture swap.
      this.scene.environmentIntensity = this.skyState.envIntensity * this.envFill * this.envIntensity * Math.max(0.03, this.solarDim);
    } else {
      const dayFill = THREE.MathUtils.lerp(0.85, 0.35, smoothstep(sunEl, 0.15, 0.6));
      this.scene.environmentIntensity = THREE.MathUtils.lerp(dayFill, 0.35, this.night) * this.envIntensity * Math.max(0.03, this.solarDim);
    }

    if (this.localWeather) this.scene.environmentIntensity *= 1 - localDim * 0.58 + this.localWeather.flash * 0.8;

    // Camera-centred shadow frustum, snapped to shadow-map texels in LIGHT space (stable under camera motion).
    if (this.sun.castShadow) {
      // Back to the camera-centred box after a fit (a `fitShadowView` later this frame refits it).
      const sc = this.sun.shadow.camera;
      if (this.fitted) {
        this.fitted = false;
        sc.left = sc.bottom = -this.shadowHalfSpan;
        sc.right = sc.top = this.shadowHalfSpan;
        sc.near = 2;
        sc.far = 320;
        sc.updateProjectionMatrix();
      }
      const texel = (this.shadowHalfSpan * 2) / this.sun.shadow.mapSize.x;
      const dist = 160;
      this.lightView.lookAt(keyDir, GameSky.ORIGIN, THREE.Object3D.DEFAULT_UP);
      const p = shadowCentre(this.snap, cameraPos, this.viewDir.set(0, 0, -1).applyQuaternion(this.pipeline.camera.quaternion), this.shadowAhead, this.lightView, texel);
      this.sun.target.position.copy(p);
      this.sun.position.copy(p).addScaledVector(keyDir, dist);
      this.sun.target.updateMatrixWorld();
      this.sun.updateMatrixWorld();
    }
  }

  /**
   * Fit this frame's shadow box to the visible ground `view` in light space (1:1 Original Curbside `fitShadowBox`:
   * `(view ± 3 m) × [0, 16 m]` in the light's basis, half-sizes in 6 m steps, centre snapped to shadow texels). Call
   * after `update` and before rendering; without it the box is the camera-centred `shadowHalfSpan` square.
   */
  fitShadowView(view: GroundRect): void {
    if (!this.sun.castShadow) return;
    fitShadowBox(view, this.lightDir, this.sun.shadow.mapSize.x, this.box, true);
    applyShadowBox(this.sun, this.box);
    this.fitted = true;
  }

  /** Change the sun shadow map size (0 disables sun shadows). */
  setShadowMapSize(size: number): void {
    this.sun.castShadow = size > 0;
    if (size > 0 && this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
  }

  /** Force the IBL environment to re-bake on the next update (the texture stays the same, so lit materials never rebuild). */
  invalidateEnvironment(): void {
    this.envSunDir.set(0, -1, 0);
  }

  /**
   * 6.19: this frame's eclipse. Real ones come from the ephemeris (solar: topocentric; lunar: geocentric); an
   * `eclipseOverride` makes one up. A solar eclipse draws the moon over the sun at the sun's drawn scale (the dome's
   * sun is ~3.7× real), so the two discs keep their true ratio and the moon really covers it.
   */
  private updateEclipse(eph: SkyEphemeris, nu: NightSkyUpdate): void {
    const info = this.eclipse;
    const sol = info.solar, lun = info.lunar;
    const o = this.eclipseOverride;
    const { a, b, c, q } = this.eq;
    info.kind = 'none';
    info.darkness = 0;
    this.solarDim = 1;
    nu.solarEclipse = null;
    nu.lunarEclipse = null;
    const natural = this.eclipses && this.moonPhase === null && !o;

    // ---- solar
    let solarOn = false;
    let w = 0; // 0 … 1: the drawn moon blends from its own place to its place over the sun
    if (o?.kind === 'solar') {
      const rs = 0.2666, rm = rs * (o.size ?? 1.04);
      const x = THREE.MathUtils.clamp(o.progress, -1.2, 1.2) * (rs + rm) * 1.02, y = (o.miss ?? 0) * rs;
      sol.sunRadius = rs; sol.moonRadius = rm;
      sol.separation = Math.hypot(x, y);
      // The moon's offset in the drawn sun's tangent plane: west to east along the horizon's direction.
      b.set(0, 1, 0).addScaledVector(this.sunDir, -this.sunDir.y);
      if (b.lengthSq() < 1e-6) b.set(0, 0, -1);
      b.normalize();
      c.crossVectors(this.sunDir, b).normalize();
      a.copy(c).multiplyScalar(x).addScaledVector(b, y);
      if (a.lengthSq() < 1e-12) a.copy(c); else a.normalize();
      w = 1;
      solarOn = true;
      nu.phaseAngle = 179;
    } else if (natural) {
      solarEclipse(eph, sol);
      if (sol.separation < 4) {
        // Offset of the real moon from the real sun, carried to the drawn sun.
        b.set(eph.sunDir[0], eph.sunDir[1], eph.sunDir[2]);
        a.set(eph.trueMoonDir[0], eph.trueMoonDir[1], eph.trueMoonDir[2]);
        a.addScaledVector(b, -b.dot(a));
        if (a.lengthSq() < 1e-14) a.set(0, 1, 0).addScaledVector(b, -b.y);
        a.normalize().applyQuaternion(q.setFromUnitVectors(b, this.sunDir));
        w = 1 - smoothstep(sol.separation, 1.2, 3.5);
        solarOn = true;
      }
    }
    if (solarOn) {
      if (o) {
        // Made-up eclipse: work out its geometry (a real one's is already in `sol`).
        const rs = sol.sunRadius, rm = sol.moonRadius, sep = sol.separation;
        sol.obscuration = discOverlap(rs, rm, sep);
        sol.magnitude = sep < rs + rm ? (rs + rm - sep) / (2 * rs) : 0;
        sol.type = sep >= rs + rm ? 'none' : sep <= rm - rs ? 'total' : sep <= rs - rm ? 'annular' : 'partial';
      }
      const k = THREE.MathUtils.radToDeg(SUN_DRAWN_RADIUS) / sol.sunRadius;
      const drawnSep = THREE.MathUtils.degToRad(sol.separation * THREE.MathUtils.lerp(1, k, w));
      c.copy(this.sunDir).multiplyScalar(Math.cos(drawnSep)).addScaledVector(a, Math.sin(drawnSep));
      this.moonDir.lerp(c, w).normalize();
      // Its size to the same scale: the moon's real radius × k (in place of `moonScale` × real) as it closes in.
      const own = THREE.MathUtils.radToDeg(Math.asin(1737.4 / eph.moonDistance));
      const want = THREE.MathUtils.lerp(sol.moonRadius * this.moonScale, sol.moonRadius * k, w);
      nu.moonScale = want / own;
      const up = smoothstep(this.sunDir.y, -0.03, 0.03);
      const d = this.solarDraw;
      d.obscuration = sol.obscuration * up;
      d.near = w;
      d.totality = smoothstep(sol.obscuration, 0.992, 1.0) * up;
      nu.solarEclipse = d;
      this.solarDim = Math.max(0.004, 1 - d.obscuration);
      info.darkness = smoothstep(sol.obscuration, 0.8, 1.0) * up;
      if (sol.type !== 'none') info.kind = 'solar';
    } else {
      sol.type = 'none'; sol.obscuration = 0; sol.magnitude = 0;
    }

    // ---- lunar
    if (o?.kind === 'lunar') {
      const rm = 0.259, umbra = 0.71, pen = 1.27;
      const x = THREE.MathUtils.clamp(o.progress, -1.2, 1.2) * (pen + rm) * 1.02, y = (o.miss ?? 0) * rm;
      lun.moonRadius = rm; lun.umbraRadius = umbra; lun.penumbraRadius = pen;
      lun.separation = Math.hypot(x, y);
      lun.umbralMagnitude = (umbra + rm - lun.separation) / (2 * rm);
      lun.penumbralMagnitude = (pen + rm - lun.separation) / (2 * rm);
      lun.type = lun.umbralMagnitude >= 1 ? 'total' : lun.umbralMagnitude > 0 ? 'partial' : lun.penumbralMagnitude > 0 ? 'penumbral' : 'none';
      // Toward the shadow: the moon moves east through it (its offset from the axis is −x east, −y north).
      b.set(eph.celestial[6], eph.celestial[7], eph.celestial[8]); // the celestial pole
      b.addScaledVector(this.moonDir, -this.moonDir.dot(b));
      if (b.lengthSq() < 1e-8) b.set(0, 1, 0);
      b.normalize();
      c.crossVectors(this.moonDir, b).normalize();
      a.copy(c).multiplyScalar(-x).addScaledVector(b, -y);
      if (a.lengthSq() < 1e-12) a.copy(b); else a.normalize();
      lun.shadowToward[0] = a.x; lun.shadowToward[1] = a.y; lun.shadowToward[2] = a.z;
      nu.phaseAngle = 1;
    } else if (natural) {
      lunarEclipse(eph, this.latitude, lun);
    } else {
      lun.type = 'none';
    }
    if (lun.type !== 'none') {
      const d = this.lunarDraw;
      const toward = d.shadowToward;
      Object.assign(d, lun);
      d.shadowToward = toward;
      // The shadow's direction was worked out at the real moon: carry it to the drawn one.
      a.set(lun.shadowToward[0], lun.shadowToward[1], lun.shadowToward[2]);
      if (!o) {
        b.set(eph.trueMoonDir[0], eph.trueMoonDir[1], eph.trueMoonDir[2]);
        a.applyQuaternion(q.setFromUnitVectors(b, this.moonDir));
      }
      toward[0] = a.x; toward[1] = a.y; toward[2] = a.z;
      nu.lunarEclipse = d;
      if (info.kind === 'none') info.kind = 'lunar';
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.pipeline.attachSky(null);
    this.scene.remove(this.hemi, this.sun, this.sun.target);
    if (this.env.texture && this.scene.environment === this.env.texture) this.scene.environment = null;
    this.atmosphere.skyMesh.removeFromParent();
    this.atmosphere.dispose();
    this.contrailRenderer.mesh.removeFromParent();
    this.contrailRenderer.heads.removeFromParent();
    this.contrailRenderer.aircraft.removeFromParent();
    this.contrailRenderer.dispose();
    this.lightning.mesh.removeFromParent();
    this.lightning.dispose();
    this.cloudSystem?.reflectionDome.removeFromParent();
    this.cloudSystem?.dispose();
    this.env.dispose();
    this.envBake?.dispose();
    this.envSky.geometry.dispose();
    this.envGround.geometry.dispose();
    (this.envGround.material as THREE.Material).dispose();
    (this.envSky.material as THREE.Material).dispose();
  }

  /** The light of the sky is still being baked, a step each {@link update}, or (nobody watching) looked at. */
  get bakingEnvironment(): boolean {
    return !!this.envBake?.pending || (this.pipeline.isWaiting && this.env.looking);
  }

  /** The next step of a bake: a face of the sky, or a part of the filtering. Not `now`: once the GPU is done with the last. */
  private bakeStep(now = false): void {
    const bake = this.envBake!;
    const disc = this.atmosphere.sunDisc.value;
    if (this.envSource === 'atmosphere') this.atmosphere.sunDisc.value = 0; // the sun's specular comes from the key light
    if (now) bake.step();
    else bake.turn();
    this.atmosphere.sunDisc.value = disc;
    if (!bake.pending) this.env.finish();
  }

  /** Begin to bake the sky as it is now, to go on a step each {@link update}. False: the last one is still looked at. */
  private beginBake(): boolean {
    const bake = (this.envBake ??= new EnvironmentBake(this.pipeline.renderer));
    const into = this.env.begin(() => bake.allocate());
    if (!into) return false;
    this.setEnvironmentSky();
    bake.start(this.envScene, into);
    this.bakeStep();
    return true;
  }

  /**
   * The light of the sky for the hour and weather that are set now, `pause` after each step of it. At once, its 32
   * passes wait in the GPU's line one behind the other: two seconds of it on a Quadro P1000. The {@link update} after it
   * finds the light made. For a loading screen, or a world that waits behind the one being played.
   */
  async prepareEnvironment(pause: () => Promise<unknown>): Promise<void> {
    this.envHeld = true;
    try {
      this.update(this.pipeline.camera.position, 0);
    } finally {
      this.envHeld = false;
    }
    if (this.env.texture !== null && !this.env.again && !this.envBake?.pending && this.envSunDir.dot(this.sunDir) >= this.envCos) return;
    const bake = (this.envBake ??= new EnvironmentBake(this.pipeline.renderer));
    const into = this.env.begin(() => bake.allocate(), true);
    if (!into) return;
    this.setEnvironmentSky();
    bake.start(this.envScene, into);
    this.envSunDir.copy(this.sunDir);
    this.envLocal = this.cloudSystem?.formation;
    this.lastCaptureAt = this.time;
    this.envEye.copy(this.pipeline.camera.position);
    let ready: Promise<void> | undefined;
    this.pipeline.inWorld(() => (ready = bake.ahead()));
    await ready;
    // (Compiling takes its time, and the world may have been let go meanwhile: then this is where it ends.)
    await pause();
    while (bake.pending) {
      // (Between the steps another world may have been drawn.)
      this.pipeline.inWorld(() => this.bakeStep(true));
      if (bake.pending) await pause();
    }
    this.scene.environment = this.env.texture;
  }

  /** Bake the sky as it is now, at once. */
  private bakeEnvironment(into: THREE.RenderTarget | null): THREE.RenderTarget {
    const bake = (this.envBake ??= new EnvironmentBake(this.pipeline.renderer));
    this.setEnvironmentSky();
    const disc = this.atmosphere.sunDisc.value;
    if (this.envSource === 'atmosphere') this.atmosphere.sunDisc.value = 0;
    const baked = bake.bake(this.envScene, into);
    this.atmosphere.sunDisc.value = disc;
    return baked;
  }

  /** What is baked, as it is now. */
  private setEnvironmentSky(): void {
    const sky = this.envSky;
    sky.sunPosition.value.copy(this.sunDir).multiplyScalar(1000);
    const turbidity = 2.2 + this.rain * 6;
    sky.rayleigh.value = 1.4;
    // No sun disc and a weak halo: direct sun comes from the shadowed key light, not the unshadowed fill.
    sky.showSunDisc.value = 0;
    // r188 deprecated `sky.turbidity`; fold it into `mieCoefficient` (`* turbidity / 2`).
    sky.mieCoefficient.value = 0.0012 * (turbidity / 2);
    sky.mieDirectionalG.value = 0.8;
    // Ground radiance ≈ albedo × (sun + sky irradiance), scaled to the analytic sky's output range.
    const lit = 0.25 + 0.75 * THREE.MathUtils.smoothstep(this.sunDir.y, -0.05, 0.35);
    (this.envGround.material as THREE.MeshBasicNodeMaterial).color.copy(this.envGroundColor).multiplyScalar(lit * (1 - this.night * 0.85));
    // `scene.environment` stays the same texture through every re-bake: a new one would give it a new texture node, and
    // node materials key their build on it — every lit material in the scene would rebuild its node graph (a
    // main-thread stall of hundreds of ms to seconds on phones) each time the sun moves `envRefreshDegrees`. So this
    // bakes into `CheckedEnvironment`'s spare, which is copied into that texture once it was found good.
    const fromSky = this.envSource === 'atmosphere';
    this.envSky.visible = !fromSky;
    if (this.envAtmo) this.envAtmo.visible = fromSky;
    if (this.envClouds) this.envClouds.visible = !!this.cloudSystem?.formation || (fromSky && (this.cloudSystem?.uniforms.enabled.value ?? 0) > 0.5);
  }
}
