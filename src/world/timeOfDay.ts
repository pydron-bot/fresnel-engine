/**
 * Time of day — 1:1 port of Original Curbside's `render/timeOfDay.ts` (+ `lateness` from `render/sceneLighting.ts`).
 *
 * A 24-hour clock that runs a full cycle in `CYCLE_SECONDS` of play and a keyframed sky: sun (or moon) direction,
 * colour and strength, sky/ground fill, fog, exposure and how "night" it is. Pure (no three.js): `sampleSky` fills a
 * plain `SkyState` that `GameSky` (`timeOfDay: 'keyframes'`) applies to the scene.
 *
 * The twelve keys are blended with a smoothstep between neighbours (a cubic Hermite with zero end tangents), so
 * every value is C¹ over the whole day, wrap at 24 h included. The light fades to exactly 0 at `SUNRISE` and
 * `SUNSET`, where its direction swaps between moon and sun, and the shadows fade with it: the swap is never seen.
 *
 * Fresnel additions (not in the original): `skySunDirection` (the sun for the physical sky dome, below the horizon
 * at night — the original draws no sky dome) and `TimeOfDay.slewTo` (presets glide instead of snapping).
 */

/** Real seconds for a full 24-hour day. */
export const CYCLE_SECONDS = 12 * 60;
/** Where a new game starts: late afternoon, a minute or so before golden hour. */
export const START_HOUR = 17;

/** Hours of daylight: the sun drives the light between these, the moon outside. */
export const SUNRISE = 5.6;
export const SUNSET = 19.8;
/** The sun's highest elevation, radians (kept below overhead so shadows always read). */
export const SUN_PEAK = (62 * Math.PI) / 180;
/** Lowest elevation used for the light direction, so dusk shadows don't swallow whole streets. */
export const MIN_LIGHT_ELEVATION = (24 * Math.PI) / 180;
/** Moonlight comes from high in the south-east. */
export const MOON_DIR: readonly [number, number, number] = normalise([0.45, 1.25, 0.55]);

type Rgb = readonly [number, number, number];

/** Everything about the sky at one moment. Colours are sRGB 0..1. */
export interface SkyState {
  hour: number;
  /** Unit vector toward the light (sun by day, moon by night). */
  lightDir: [number, number, number];
  lightColor: [number, number, number];
  lightIntensity: number;
  /** Hemisphere fill: sky colour from above, ground bounce from below. */
  skyColor: [number, number, number];
  groundColor: [number, number, number];
  hemiIntensity: number;
  /** Fog colour (also the clear colour) and its range, m. */
  fogColor: [number, number, number];
  fogNear: number;
  fogFar: number;
  /** Tone-mapping exposure. */
  exposure: number;
  /** 0 by day, 1 at night: window glow, street lamps, headlights. */
  night: number;
  /** Strength of reflections on car paint and glass. */
  envIntensity: number;
  /** How much shadows darken (fades with the light). */
  shadowStrength: number;
}

/** Which part of the day a keyframe belongs to. */
export type SkyBand = 'night' | 'dawn' | 'day' | 'golden' | 'sunset' | 'dusk';

export interface SkyKey {
  h: number;
  band: SkyBand;
  light: number;
  lightColor: Rgb;
  sky: Rgb;
  ground: Rgb;
  hemi: number;
  fog: Rgb;
  fogNear: number;
  fogFar: number;
  exposure: number;
  night: number;
  env: number;
}

const hex = (v: number): Rgb => [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];

/**
 * Keyframes over the day (hours, ascending; the list wraps at 24). The light fades to 0 at SUNRISE and SUNSET,
 * where its direction swaps between moon and sun, so the swap is never seen; the sky fill is strongest there, so
 * blue hour is no darker than the night after it. Night keeps a strong cyan moon and violet sky fill. Sunset runs
 * pink and magenta into a violet dusk.
 */
export const KEYS: readonly SkyKey[] = [
  { h: 0, band: 'night', light: 0.77, lightColor: hex(0x86c4f4), sky: hex(0x4a4490), ground: hex(0x22182c), hemi: 1.44, fog: hex(0x140f2a), fogNear: 46, fogFar: 150, exposure: 1.38, night: 1, env: 0.25 },
  { h: 4.6, band: 'night', light: 0.7, lightColor: hex(0x86c4f4), sky: hex(0x46448a), ground: hex(0x21182a), hemi: 1.44, fog: hex(0x16122e), fogNear: 46, fogFar: 150, exposure: 1.38, night: 1, env: 0.25 },
  { h: SUNRISE, band: 'dawn', light: 0, lightColor: hex(0xffa08a), sky: hex(0x6e6a9c), ground: hex(0x2c2228), hemi: 2.5, fog: hex(0x3e3258), fogNear: 60, fogFar: 190, exposure: 1.34, night: 0.55, env: 0.4 },
  { h: 6.4, band: 'dawn', light: 1.6, lightColor: hex(0xffa968), sky: hex(0xa7a6c4), ground: hex(0x4a3a30), hemi: 0.9, fog: hex(0xa69aa8), fogNear: 62, fogFar: 225, exposure: 1.08, night: 0.1, env: 0.75 },
  { h: 8, band: 'day', light: 2.5, lightColor: hex(0xffe2bd), sky: hex(0xb9cdf0), ground: hex(0x6b5a48), hemi: 0.9, fog: hex(0xa8bdd6), fogNear: 110, fogFar: 320, exposure: 1, night: 0, env: 1 },
  { h: 12.5, band: 'day', light: 2.75, lightColor: hex(0xfff1dc), sky: hex(0xbfd3ff), ground: hex(0x6e5e4c), hemi: 0.95, fog: hex(0xaec4dd), fogNear: 120, fogFar: 340, exposure: 1, night: 0, env: 1 },
  { h: 16.5, band: 'day', light: 2.75, lightColor: hex(0xffe4c0), sky: hex(0xb7c9ee), ground: hex(0x6d5a46), hemi: 0.92, fog: hex(0xb3bfd2), fogNear: 110, fogFar: 320, exposure: 1.02, night: 0, env: 1 },
  // Golden hour: the sun is low, so it lights the flat ground at a grazing angle; strong enough that the streets
  // stay about as bright as the afternoon, warm, with long shadows and cool lavender fill in them.
  { h: 18.2, band: 'golden', light: 4.4, lightColor: hex(0xffc488), sky: hex(0xb8b4e6), ground: hex(0x6e5a4c), hemi: 1.0, fog: hex(0xe8a08c), fogNear: 90, fogFar: 280, exposure: 1.14, night: 0, env: 0.95 },
  { h: 19, band: 'sunset', light: 3.2, lightColor: hex(0xff9668), sky: hex(0xa08ac8), ground: hex(0x5c3e46), hemi: 0.96, fog: hex(0xc46c82), fogNear: 75, fogFar: 240, exposure: 1.22, night: 0.25, env: 0.7 },
  { h: SUNSET, band: 'dusk', light: 0, lightColor: hex(0xff4f8a), sky: hex(0x6a4f9c), ground: hex(0x3a2238), hemi: 2.8, fog: hex(0x5a2f66), fogNear: 60, fogFar: 200, exposure: 1.38, night: 0.62, env: 0.45 },
  { h: 20.6, band: 'night', light: 0.59, lightColor: hex(0x8cbcf4), sky: hex(0x4c4290), ground: hex(0x26182e), hemi: 1.44, fog: hex(0x22163e), fogNear: 50, fogFar: 165, exposure: 1.38, night: 0.92, env: 0.28 },
  { h: 22, band: 'night', light: 0.77, lightColor: hex(0x86c4f4), sky: hex(0x4a4490), ground: hex(0x22182c), hemi: 1.44, fog: hex(0x140f2a), fogNear: 46, fogFar: 150, exposure: 1.38, night: 1, env: 0.25 },
];

export function createSkyState(): SkyState {
  return {
    hour: 0,
    lightDir: [0, 1, 0],
    lightColor: [1, 1, 1],
    lightIntensity: 1,
    skyColor: [1, 1, 1],
    groundColor: [0, 0, 0],
    hemiIntensity: 1,
    fogColor: [0, 0, 0],
    fogNear: 100,
    fogFar: 300,
    exposure: 1,
    night: 0,
    envIntensity: 1,
    shadowStrength: 1,
  };
}

/** Morning mist, 0..1: rises before dawn from 05:00, thickest 05:50-06:50, burnt off by the climbing sun by 08:15. */
export function morningMist(hour: number): number {
  const h = wrapHour(hour);
  if (h < 5 || h >= 8.25) return 0;
  if (h < 5.85) return smooth((h - 5) / 0.85);
  if (h < 6.85) return 1;
  return 1 - smooth((h - 6.85) / 1.4);
}

/** How far into the night an hour is: 0 until 20:00, 1 by 04:00, 0 again from 06:00 (living windows go out). */
export function lateness(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 20) return (h - 20) / 8;
  if (h < 4) return (h + 4) / 8;
  if (h < 6) return 1 - (h - 4) / 2;
  return 0;
}

/** Wrap any hour into [0, 24). */
export function wrapHour(h: number): number {
  return ((h % 24) + 24) % 24;
}

/** Is the sun (rather than the moon) the light source at this hour? */
export function isDaylight(hour: number): boolean {
  const h = wrapHour(hour);
  return h >= SUNRISE && h < SUNSET;
}

/**
 * Unit vector toward the sun: rises in the east (+X), crosses the south (+Z, so shadows fall toward the top of the
 * screen at noon) and sets in the west. Elevation is clamped at MIN_LIGHT_ELEVATION for the light direction.
 */
export function sunDirection(hour: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  const t = Math.min(1, Math.max(0, (wrapHour(hour) - SUNRISE) / (SUNSET - SUNRISE)));
  const azimuth = t * Math.PI;
  const elevation = Math.max(MIN_LIGHT_ELEVATION, SUN_PEAK * Math.sin(t * Math.PI));
  out[0] = Math.cos(azimuth) * Math.cos(elevation);
  out[1] = Math.sin(elevation);
  out[2] = Math.sin(azimuth) * Math.cos(elevation);
  return out;
}

/** How deep the sun sinks at midnight, radians: night's arc matches the day's slope at the horizon (C¹). */
export const SKY_SUN_DEPTH = SUN_PEAK * ((24 - (SUNSET - SUNRISE)) / (SUNSET - SUNRISE));

/**
 * Fresnel addition: the sun as the sky dome sees it — the same path as `sunDirection` by day but without the
 * elevation clamp, and below the horizon through the night (azimuth carrying on round under the world, the dip
 * deepest at the night's middle). Its elevation is C¹ through sunrise and sunset. Drives the physical atmosphere
 * only; the scene's light is `sampleSky`'s `lightDir`.
 */
export function skySunDirection(hour: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  const h = wrapHour(hour);
  const day = SUNSET - SUNRISE;
  let azimuth: number;
  let elevation: number;
  if (h >= SUNRISE && h < SUNSET) {
    const t = (h - SUNRISE) / day;
    azimuth = t * Math.PI;
    elevation = SUN_PEAK * Math.sin(t * Math.PI);
  } else {
    const s = (h >= SUNSET ? h - SUNSET : h + 24 - SUNSET) / (24 - day);
    azimuth = Math.PI + s * Math.PI;
    elevation = -SKY_SUN_DEPTH * Math.sin(s * Math.PI);
  }
  out[0] = Math.cos(azimuth) * Math.cos(elevation);
  out[1] = Math.sin(elevation);
  out[2] = Math.sin(azimuth) * Math.cos(elevation);
  return out;
}

/** Fill `out` with the sky at `hour` (from `keys`, default KEYS). Allocation-free. */
export function sampleSky(hour: number, out: SkyState, keys: readonly SkyKey[] = KEYS): SkyState {
  const h = wrapHour(hour);
  let i = keys.length - 1;
  for (let k = 0; k < keys.length; k++) if (keys[k].h <= h) i = k;
  const a = keys[i];
  const b = keys[(i + 1) % keys.length];
  const span = (b.h <= a.h ? b.h + 24 : b.h) - a.h;
  const t = smooth((h - a.h) / span);

  out.hour = h;
  out.lightIntensity = lerp(a.light, b.light, t);
  mix3(a.lightColor, b.lightColor, t, out.lightColor);
  mix3(a.sky, b.sky, t, out.skyColor);
  mix3(a.ground, b.ground, t, out.groundColor);
  out.hemiIntensity = lerp(a.hemi, b.hemi, t);
  mix3(a.fog, b.fog, t, out.fogColor);
  out.fogNear = lerp(a.fogNear, b.fogNear, t);
  out.fogFar = lerp(a.fogFar, b.fogFar, t);
  out.exposure = lerp(a.exposure, b.exposure, t);
  out.night = lerp(a.night, b.night, t);
  out.envIntensity = lerp(a.env, b.env, t);

  if (isDaylight(h)) sunDirection(h, out.lightDir);
  else {
    out.lightDir[0] = MOON_DIR[0];
    out.lightDir[1] = MOON_DIR[1];
    out.lightDir[2] = MOON_DIR[2];
  }
  // Shadows fade with the light so the direction swap at dusk/dawn is invisible.
  out.shadowStrength = Math.min(1, out.lightIntensity / (isDaylight(h) ? 1.2 : 0.3)) * (isDaylight(h) ? 0.92 : 0.6);
  return out;
}

/**
 * The game clock. `speed` is game hours per real second (default: a full day in CYCLE_SECONDS); 0 freezes time.
 * Advance it with the render frame's `dt` (the original's `Look.update`), not the fixed simulation step.
 */
export class TimeOfDay {
  hour: number;
  speed = 24 / CYCLE_SECONDS;
  /** A glide in progress (Fresnel addition): from, signed span (h), elapsed and total seconds. */
  private slewFrom = 0;
  private slewSpan = 0;
  private slewT = 0;
  private slewDur = 0;

  constructor(hour = START_HOUR) {
    this.hour = wrapHour(hour);
  }

  update(dt: number): void {
    if (this.slewDur > 0) {
      this.slewT = Math.min(this.slewDur, this.slewT + dt);
      this.hour = wrapHour(this.slewFrom + this.slewSpan * smooth(this.slewT / this.slewDur));
      if (this.slewT >= this.slewDur) this.slewDur = 0;
      return;
    }
    this.hour = wrapHour(this.hour + dt * this.speed);
  }

  /** Jump to an hour (0..24), e.g. for a mission or testing. Cancels a glide. */
  set(hour: number): void {
    this.slewDur = 0;
    this.hour = wrapHour(hour);
  }

  /**
   * Fresnel addition: glide to `hour` over `seconds` (eased, the short way round the clock) instead of snapping
   * the sun, shadows, lamps and exposure there in one frame. The clock's own run pauses while it glides.
   */
  slewTo(hour: number, seconds = 1.5): void {
    const target = wrapHour(hour);
    let span = target - this.hour;
    if (span > 12) span -= 24;
    else if (span < -12) span += 24;
    if (seconds <= 0 || span === 0) {
      this.set(target);
      return;
    }
    this.slewFrom = this.hour;
    this.slewSpan = span;
    this.slewT = 0;
    this.slewDur = seconds;
  }

  /** The hour a glide is bound for; the hour it is when none is under way. */
  get bound(): number {
    return this.slewDur > 0 ? wrapHour(this.slewFrom + this.slewSpan) : this.hour;
  }

  /** Is a glide in progress? */
  get slewing(): boolean {
    return this.slewDur > 0;
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smooth(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

function mix3(a: Rgb, b: Rgb, t: number, out: [number, number, number]): void {
  out[0] = lerp(a[0], b[0], t);
  out[1] = lerp(a[1], b[1], t);
  out[2] = lerp(a[2], b[2], t);
}

function normalise(v: [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
}
