/**
 * The original's sky (`render/island/sky.ts`), ported 1:1 in TSL: a dome that follows the camera, blue by day, warm
 * round the sun when it's low (the sunset over the water), purple above that band, the sun's disc (the moon's at
 * night), stars, soft clouds drifting across. The sea (`islandGround.ts`, out to the fog) ends in the colour the sky
 * has at the horizon (`seaHorizon`), so they meet with no seam, and the skyline over the water stands on that line,
 * its windows lit at night. One draw, no depth writes, on the no-depth layer (the post chain's pre-pass
 * skips it, as it skips the engine's own sky dome, which this hides). Not drawn when the view looks down so steeply
 * that none of it can show (the overhead camera).
 *
 * `lowViewFar`: the original draws to 400 m with the fog done by 340 m (its farthest key), so whatever the far plane
 * cuts is already fog: the camera's far plane here follows the fog's end the same way (just past it), on every tier,
 * so a low view never shows the dome's below-horizon fog colour next to ground the fog hasn't finished with.
 *
 * The tone curve: the original draws its sky with a plain ShaderMaterial and no `tonemapping_fragment`, so where it
 * renders straight to the canvas with the tone mapping in each material (phones and tablets: its tiers without bloom)
 * the sky goes out untouched by its AgX grade, deep blue overhead and navy at night, while everything else is graded;
 * on the desktop's half-float pipeline the output pass grades the sky too. The port grades the whole frame in the
 * output pass on every tier, so on the tiers that stand for the original's handheld ones (`RAW_SKY_TIERS`) the dome
 * writes the grade's inverse of its colour (`gradeInverseLut`, a 3D table of the grade inverted at load, divided by
 * the frame's exposure): what reaches the screen is the original's raw sky.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { evalAgxGradeCpu, packAgxGradeUniforms, type AgxGradeTuning, type AgxGradeUniforms, type QualityTier } from '../../../src/index';
import { applyRainbow } from '../../../src/webgpu';
import { worldLight } from '../../../src/kits/urban/index';
import { allAtOnce, type Steps } from '../../../src/core/steps';
import { NO_DEPTH } from '../../../src/webgpu/core/world';
import { skylineStrip } from '../coastalSky';
import { auroraLight, createAurora } from './aurora';
import { starlight } from './stars';
import { LOW_SUN, cloudColumn, islandEnv, seaHorizon, ubHash, ubNoise, type N } from './ubTsl';
import { harbourSky } from '../afterHoursSky';
import { placeFor, type CurbsideMapId } from '../places/index';
import { cloudSheetTexture } from '../../../src/webgpu/sky/cloudSheet';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { clamp, dot, exp, float, floor, If, max, mix, modelViewProjection, normalize, pow, positionLocal, sin, smoothstep, step, texture3D, uniform, vec2, vec3, vec4 } = TSL as any;

/** The tiers that stand for the original's handheld renderer (no bloom, the grade in each material): a raw sky. */
export const RAW_SKY_TIERS: Readonly<Record<QualityTier, boolean>> = { phone: true, low: true, medium: true, high: false, ultra: false };

/** Scale factor for lightning flash on graded desktop tiers (`high` / `ultra`) so clouds and waves keep their shape under bloom + AgX. */
export const GRADED_LIGHTNING_SCALE = 0.24;

/**
 * Effective visual lightning flash (0 … 1) for `tier`.
 * Handheld raw-sky tiers (`phone`, `low`, `medium`) stay unchanged; graded desktop tiers (`high`, `ultra`) are scaled
 * down by {@link GRADED_LIGHTNING_SCALE} so near strikes never wash the sky, horizon or waves to white. Curbside has no
 * separate reduced-flashing setting — `reduceMotion` ("Less shake and flashing") keeps flashes off (`0`).
 */
export function lightningFlashForTier(rawFlash: number, tier: QualityTier, reduceMotion: boolean): number {
  if (reduceMotion) return 0;
  const clamped = Math.max(0, Math.min(1, rawFlash));
  return RAW_SKY_TIERS[tier] ? clamped : clamped * GRADED_LIGHTNING_SCALE;
}
/** The inverse table's size per axis. */
const LUT_N = 16;

/** The night horizon's glow: as it reaches the screen where the sky is raw, and what the grade turns into the same. */
const HORIZON_GLOW = { raw: [0.03, 0.055, 0.14], graded: [0.0029, 0.0049, 0.01] } as const;

/** The aurora's light, likewise. */
const AURORA = { raw: 0.95, graded: 0.2 } as const;

/** The stars', likewise: the grade lifts the faint ones, so at full light they all come out the same white. */
const STARLIGHT = { raw: 1, graded: 0.3 } as const;

const LOW = new THREE.Color(...LOW_SUN);
/**
 * The evening on medium and up, by the true sun, as shares of the full band: along the horizon, on the clouds, and in
 * the dusk of the reef towns. The scene's light is held at 24° or higher, so by it (phone and low) hardly any shows.
 */
export const SUNSET_BAND = { sky: 0.35, clouds: 0.35, dusk: 0.3 } as const;
/** How much of the band there is with the sun at this height (the sine of it), above the horizon or as far below. */
const lowSun = (height: number, night: number): number => (1 - THREE.MathUtils.smoothstep(Math.abs(height), 0.05, 0.45)) * (1 - 0.85 * night);
const EDGE: [number, number, number] = [0, 0, 0];
const OUT: [number, number, number] = [0, 0, 0];

/** The tallest tower of the skyline over the water, as the sine of its height above the horizon. */
export const SKYLINE_RISE = 0.23;
/** Columns of windows round the horizon, and rows to the same scale. */
const WINDOW_COLUMNS = 1150;
/** The lit windows of the skyline at a bearing (0 … 1 round) and height, linear. Fewer in the farther row of towers. */
function skylineWindows(angle: N, up: N, near: N): N {
  const at = vec2(angle.mul(WINDOW_COLUMNS), up.mul(WINDOW_COLUMNS / 4.4)).toVar();
  const cell = floor(at).toVar();
  const h = ubHash(cell.add(vec2(step(0.5, near).mul(613), 0))).toVar();
  const warm = mix(vec3(1, 0.6, 0.24), vec3(0.62, 0.8, 1), step(0.86, TSL.fract(h.mul(37))));
  const p = vec2(TSL.fract(at)).sub(0.5).abs() as N;
  const pane = float(1).sub(smoothstep(0.16, 0.36, p.x)).mul(float(1).sub(smoothstep(0.14, 0.34, p.y)));
  // Some towers are mostly awake, some asleep.
  const awake = ubHash(vec2(floor(cell.x.div(9)), step(0.5, near).mul(7).add(3))).sub(0.6).mul(0.3);
  return warm.mul(step(mix(0.87, 0.8, near).sub(awake), h)).mul(pane).mul(TSL.fract(h.mul(91)).mul(0.45).add(0.2));
}

/** The view's highest ray points down at least this steeply (y of a unit ray): keep dome visible during aerial/jump/heli views. */
const HIDDEN_BELOW = -0.55;
/** The dome's size, as a share of the far plane. Nothing depends on it: its depth is the far plane's (`createIslandSky`). */
const DOME_AT = 0.92;
/**
 * Where the dome comes among the opaque things: after all that writes depth (buildings, cars, 0; the paving, 0.15; the
 * ground, 0.2), so the sky is worked out only where it shows, and before what lies on the ground and writes none (the
 * highway's verge, 0.5; painted paving, 1), which it would cover at the crest of a hill. Where there are hills the ground
 * comes after it too (`islandLook.ts`).
 */
export const SKY_ORDER = 0.3;
/** The original's far plane, m (`cameraRig.ts`): the low views see this far, at least. */
const ORIGINAL_FAR = 400;

export interface IslandSky {
  readonly mesh: THREE.Mesh;
  /** Per-instance horizon edge colors for this world's sea (prevents two simultaneously loaded places bleeding into each other). */
  readonly seaEdge: { away: THREE.Color; toward: THREE.Color; sun: THREE.Vector2 };
  /**
   * Centre on the camera, take the fog's colour and the key light's direction (toward the sun, or the moon at
   * night); call once the fog is set for the frame, before rendering. `sun`: toward the sun itself, wherever it is, and
   * how much weather hides it (0 … 1), for the evening's band on medium and up.
   */
  update(camera: THREE.PerspectiveCamera, fog: THREE.Fog, lightDir: ArrayLike<number>, tier?: QualityTier, storm?: StormSky, sun?: { dir: THREE.Vector3; hidden: number }, rainbow?: number): void;
  /** Give the light that falls from the sky (linear) the aurora's colour, as bright as the aurora is now. */
  lightGround(hemi: THREE.Color): void;
  /** Toggle inline 3D cloud panorama composite (only meaningful when `createIslandSky` was given `cloud3d`). */
  setCloud3dActive?(on: boolean): void;
  dispose(): void;
}

export interface IslandSkyExtras {
  /** Optional 3D cloud panorama sampler (`dir -> vec4(inScatterRgb, transmittance)`) for WebGPU `high`/`ultra`. */
  cloud3d?: ((dir: N) => N) | null;
  /** Optional enhanced painted clouds (for WebGL 2 `high` comparison; never enabled on `phone`). */
  richClouds?: boolean;
  /** Optional HDR lift uniform (`pipeline.hdrLift`: 0 in SDR, >0 when HDR active) to raise sun/moon disc past white. */
  hdrLift?: N;
  /** Trial flag (Job 341, default false): gate reef-dusk / meteors via uniforms so towns share one sky shader. */
  sharedSky?: boolean;
}

/** The storm the sky paints: cloud overhead, a bank of it to one side, lightning in it (each 0 … 1). */
export interface StormSky { cloud: number; bank: { x: number; z: number; much: number }; flash: number }

/** A storm's cloud, linear, by day and at night. */
const STORM_CLOUD = { day: [0.2, 0.24, 0.31], night: [0.012, 0.014, 0.028] } as const;
/** What lightning adds to that cloud where it is thickest, linear. */
const FLASH_LIGHT = [0.42, 0.47, 0.66] as const;
/** Up to so much of the haze is the cloud's colour. */
const HAZE_UNDER_CLOUD = 0.8;
const CLOUD_COLOUR = new THREE.Color();

/**
 * The haze under a sky as overcast as `cloud` (0 … 1): it has its colour from the cloud, as the horizon the dome paints
 * has. In the hour's own colour (blue, violet, gold) it lay as a bright band between the dark waves and the grey sky.
 * Lightning (`flash`, 0 … 1) lights it as it does the foot of the cloud, or it would be a dark band for that moment.
 */
export function hazeUnder(fog: THREE.Color, cloud: number, night: number, flash = 0): void {
  if (cloud <= 0) return;
  const { day, night: dark } = STORM_CLOUD;
  CLOUD_COLOUR.setRGB(day[0] + (dark[0] - day[0]) * night, day[1] + (dark[1] - day[1]) * night, day[2] + (dark[2] - day[2]) * night);
  const over = THREE.MathUtils.smoothstep(cloud, 0.3, 1);
  fog.lerp(CLOUD_COLOUR, HAZE_UNDER_CLOUD * over);
  // Half: the dome's clouds are neither thick nor thin at the horizon.
  const lit = 0.5 * flash * over;
  fog.r += FLASH_LIGHT[0] * lit;
  fog.g += FLASH_LIGHT[1] * lit;
  fog.b += FLASH_LIGHT[2] * lit;
}

/** The linear colour the grade (exposure 1) turns into `y`, display-linear, below 1. */
export function gradeInverse(tuning: Partial<AgxGradeTuning>): (y: readonly number[], out: [number, number, number]) => void {
  const packed = packAgxGradeUniforms({ ...tuning, exposure: 1 });
  const g: [number, number, number] = [0, 0, 0];
  return (y, x) => {
    for (let c = 0; c < 3; c++) x[c] = Math.max(1e-5, y[c] * 0.5);
    for (let it = 0; it < 32; it++) {
      evalAgxGradeCpu(x[0], x[1], x[2], packed, g);
      for (let c = 0; c < 3; c++) x[c] = Math.min(64, Math.max(1e-6, x[c] * Math.min(2, Math.max(0.5, ((y[c] + 1e-4) / (g[c] + 1e-4)) ** 1.5))));
    }
  };
}

/**
 * The grade's inverse (exposure 1) as a 3D table: at (u, v, w) the linear colour the grade maps to the display-linear
 * colour (u, v, w)^2.2 (indexed in a gamma so the dark night sky gets its share of the entries). Solved per entry by
 * a few dozen multiplicative steps (the grade is monotone per channel, its saturation coupling mild).
 */
export const gradeInverseTable = (tuning: Partial<AgxGradeTuning>, n = LUT_N): Float32Array => allAtOnce(gradeInverseSteps(tuning, n));

function* gradeInverseSteps(tuning: Partial<AgxGradeTuning>, n: number): Steps<Float32Array> {
  const ungrade = gradeInverse(tuning);
  const out = new Float32Array(n * n * n * 4);
  const y: [number, number, number] = [0, 0, 0];
  const x: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < n; k++) {
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        y[0] = Math.min(0.985, (i / (n - 1)) ** 2.2);
        y[1] = Math.min(0.985, (j / (n - 1)) ** 2.2);
        y[2] = Math.min(0.985, (k / (n - 1)) ** 2.2);
        ungrade(y, x);
        const o = ((k * n + j) * n + i) * 4;
        out[o] = x[0];
        out[o + 1] = x[1];
        out[o + 2] = x[2];
        out[o + 3] = 1;
      }
    }
    yield 'the sky: its colours behind the grade';
  }
  return out;
}

/** The tables solved so far (33 kB each): a district has the grade of the one before. */
const solved = new Map<string, Uint16Array<ArrayBuffer>>();

/** Solve `grade`'s table in steps, ready for the sky that asks for it (`createIslandSky`, which else does so in one go). */
export function* skyGradeSteps(tuning: Partial<AgxGradeTuning>): Steps<Uint16Array<ArrayBuffer>> {
  const key = packAgxGradeUniforms({ ...tuning, exposure: 1 }).join();
  let half = solved.get(key);
  if (!half) {
    half = Uint16Array.from(yield* gradeInverseSteps(tuning, LUT_N), (v) => THREE.DataUtils.toHalfFloat(v));
    solved.set(key, half);
  }
  return half;
}

function gradeInverseLut(tuning: Partial<AgxGradeTuning>): THREE.Data3DTexture {
  const n = LUT_N, half = allAtOnce(skyGradeSteps(tuning));
  const tex = new THREE.Data3DTexture(half, n, n, n);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.HalfFloatType;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

/** `grade`: the frame's grade (its tuning and the exposure uniform), for the raw sky on the handheld tiers. */
export function createIslandSky(
  grade: { tuning: Partial<AgxGradeTuning>; uniforms: AgxGradeUniforms } | null = null,
  harbour?: THREE.Texture,
  region?: CurbsideMapId,
  extras?: IslandSkyExtras,
): IslandSky {
  const lut = grade ? gradeInverseLut(grade.tuning) : null;
  const own = region ? placeFor(region).look.sky : null;
  const strip = !harbour && region && own?.skyline ? skylineStrip(region) : null;
  const sharedSky = !!extras?.sharedSky;
  const makeEmpty = (name: string) => {
    const t = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    t.name = name;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  };
  const dummyStripTex = sharedSky && !strip ? makeEmpty('sky-empty-strip') : null;
  const stripTex = strip ?? dummyStripTex;
  const aurora = own?.show === 'aurora' ? createAurora() : null;
  const dummyAuroraTex = sharedSky && !aurora ? makeEmpty('sky-empty-aurora') : null;
  const uAuroraWeights = sharedSky && !aurora ? uniform(new THREE.Vector4()) : null;
  const uAuroraDrift = sharedSky && !aurora ? uniform(new THREE.Vector4()) : null;
  const uDarkOn = sharedSky ? uniform(own?.dark ? 1 : 0) : null;
  const uAuroraOn = sharedSky ? uniform(aurora ? 1 : 0) : null;
  const uNightDim = sharedSky ? uniform(own?.night ?? 1) : null;
  const uRidgesOn = sharedSky ? uniform(own?.ridges ? 1 : 0) : null;
  const uAlpineOn = sharedSky ? uniform(own?.ridges === 'alpine' ? 1 : 0) : null;
  const uSkylineOn = sharedSky ? uniform(strip ? 1 : 0) : null;
  const uChimneysOn = sharedSky ? uniform(own?.skyline?.chimneys ? 1 : 0) : null;
  let auroraGlow = 0;
  const uRaw = uniform(0);
  const uCloud3dOn = uniform(0);
  const uClarity = uniform(1);
  const uHorizon = uniform(new THREE.Color(0xaec4dd));
  const ungrade = grade ? gradeInverse(grade.tuning) : null;
  /** The sky at the horizon itself, away from and toward a low sun: `uHorizon` with that sun's band and the night's glow. */
  const uAway = uniform(new THREE.Color());
  const uToward = uniform(new THREE.Color());
  /** Which way the bank lies (x, z), how much of it, and the cloud overhead. */
  const uStorm = uniform(new THREE.Vector4(0, 1, 0, 0));
  const uFlash = uniform(0);
  const uSun = uniform(new THREE.Vector3(0.4, 0.8, 0.4).normalize());
  const uRainbow = uniform(0);
  const uRainbowSun = uniform(new THREE.Vector3(0.4, 0.25, 0.88).normalize());
  /** The low sun's band: how much of it along the horizon, on the clouds and in a reef's dusk; and which way (x, z). */
  const uLow = uniform(new THREE.Vector3());
  const uLowTo = uniform(new THREE.Vector2(0, 1));
  const night = worldLight.night;
  const time = worldLight.time;
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  mat.name = 'curbside-island-sky';
  mat.userData.unlifted = true;
  mat.lights = false;
  // At the far plane (z = w, on either renderer). At its own depth, drawn after them, it covered the mountains and
  // towers that stand farther out than the sphere does, first at the sides of the picture.
  mat.vertexNode = vec4(modelViewProjection.xy, modelViewProjection.w, modelViewProjection.w);
  mat.colorNode = TSL.Fn(() => {
    const d = normalize(positionLocal).toVar();
    const up = max(d.y, 0).toVar();
    const sun = normalize(uSun).toVar();
    // Day: deepening blue overhead. Night: navy.
    const zenith = mix(vec3(0.07, 0.24, 0.62), vec3(0.004, 0.008, 0.03), night);
    const c = mix(uHorizon, zenith, pow(up, 0.55)).toVar();
    // Low sun: an orange band along the horizon, brightest toward the sun, purple above it.
    const low = uLow.x;
    const toward = max(dot(normalize(vec3(d.x, 0, d.z)), vec3(uLowTo.x, 0, uLowTo.y)), 0).toVar();
    const band = exp(up.negate().mul(7)).toVar();
    c.assign(mix(c, vec3(...LOW_SUN), low.mul(band).mul(toward.mul(toward).mul(0.65).add(0.35))));
    c.assign(mix(c, vec3(0.45, 0.2, 0.42), low.mul(float(1).sub(band)).mul(0.35).mul(float(1).sub(up))));
    // The sun (the moon at night, smaller and pale).
    const sd = max(dot(d, sun), 0).toVar();
    const disc = mix(vec3(1, 0.85, 0.55), vec3(0.8, 0.85, 1), night);
    c.addAssign(disc.mul(smoothstep(0.9993, 0.9997, sd).mul(3).add(pow(sd, 60).mul(0.5).mul(float(1).sub(night.mul(0.7))))));
    // Stars, and the northern lights: by day neither is worked out. An overcast hides both. With the city's power
    // out the stars stand out.
    If(night.greaterThan(0), () => {
      c.addAssign(starlight(d, time).mul(smoothstep(0, 0.25, up)).mul(night).mul(uStorm.w.mul(0.9).oneMinus()).mul(mix(STARLIGHT.graded, STARLIGHT.raw, uRaw)).mul(mix(float(2.2), float(1), worldLight.cityGlow)));
      const darkBlock = () => {
        const sp = d.xz.div(d.y.add(0.3)).mul(160).toVar();
        // The Milky Way over the valley, thick with small stars and split by its dark lane; bright ones all over.
        const across = dot(d, normalize(vec3(0.62, 0.42, -0.66))).toVar();
        const grain = ubNoise(sp.mul(0.035)).mul(0.6).add(ubNoise(sp.mul(0.11).add(9)).mul(0.4)).toVar();
        const way = exp(across.mul(across).mul(-26)).mul(smoothstep(0.02, 0.3, up)).toVar();
        const lane = exp(across.add(grain.sub(0.5).mul(0.16)).abs().mul(-22)).mul(0.75);
        const milk = way.mul(grain.mul(0.9).add(0.25)).mul(float(1).sub(lane)).toVar();
        c.addAssign(mix(vec3(0.3, 0.36, 0.56), vec3(0.62, 0.5, 0.46), smoothstep(0.35, 0.75, grain)).mul(milk).mul(night).mul(0.13));
        // Round points, each its own size and tint, in cells the pixels can hold.
        const cell = sp.mul(0.7).toVar(), id = floor(cell).toVar(), roll = ubHash(id.add(41)).toVar();
        const off = (TSL.fract as N)(cell).sub(0.5).sub(vec2(ubHash(id.add(7)), ubHash(id.add(19))).sub(0.5).mul(0.5)).length();
        const lit = step(float(0.972).sub(way.mul(0.12)), roll).mul(smoothstep(0.19, 0.05, off)).mul(ubHash(id.add(63)).mul(0.9).add(0.35));
        const twinkle = sin(time.mul(1.7).add(roll.mul(900))).mul(0.2).add(0.8);
        c.addAssign(mix(vec3(0.72, 0.84, 1), vec3(1, 0.86, 0.68), ubHash(id.add(85))).mul(lit).mul(twinkle).mul(smoothstep(0, 0.2, up)).mul(night).mul(0.95));
      };
      if (uDarkOn) {
        If(uDarkOn.greaterThan(0.5), darkBlock);
      } else if (own?.dark) darkBlock();
      if (uAuroraOn) {
        If(uAuroraOn.greaterThan(0.5), () => {
          if (aurora) c.addAssign(aurora.light(d, up, true));
          else if (dummyAuroraTex && uAuroraWeights && uAuroraDrift) c.addAssign(auroraLight(dummyAuroraTex, uAuroraWeights, uAuroraDrift, d, up, true));
        });
      } else if (aurora) c.addAssign(aurora.light(d, up));
    });
    // Compile only this region's sky into the existing dome, behind the moving cloud layer.
    if (extras?.sharedSky) {
      const uReefOn = uniform(own?.show === 'reef-dusk' ? 1 : 0);
      const uMeteorsOn = uniform(own?.show === 'meteors' ? 1 : 0);
      const dusk = uLow.z.mul(smoothstep(0, 0.04, up));
      const reef = mix(vec3(1, 0.32, 0.055), vec3(0.69, 0.08, 0.26), smoothstep(0.02, 0.23, up));
      c.assign(mix(c, reef, dusk.mul(exp(up.mul(-3))).mul(toward.mul(0.35).add(0.55)).mul(uReefOn)));
      const a = (TSL.atan as N)(d.z, d.x).mul(0.95493).toVar();
      const t = (TSL.fract as N)(time.mul(0.21).add(floor(a).mul(0.5))).toVar();
      const x = (TSL.fract as N)(a).sub(0.14);
      const tail = t.mul(2.4).sub(x).toVar();
      const line = up.sub(0.42).add(x.mul(0.46)).abs();
      const streak = smoothstep(0, 0.005, tail).mul(exp(max(0, tail).mul(-12))).mul(exp(line.mul(-370)));
      const mask = smoothstep(0, 0.08, x).mul(smoothstep(0, 0.1, up));
      c.addAssign(vec3(0.5, 0.85, 1).mul(streak).mul(mask).mul(night).mul(3).mul(uMeteorsOn));
    } else if (own?.show === 'reef-dusk') {
      const dusk = uLow.z.mul(smoothstep(0, 0.04, up));
      const reef = mix(vec3(1, 0.32, 0.055), vec3(0.69, 0.08, 0.26), smoothstep(0.02, 0.23, up));
      c.assign(mix(c, reef, dusk.mul(exp(up.mul(-3))).mul(toward.mul(0.35).add(0.55))));
    } else if (own?.show === 'meteors') {
      // A short meteor trail, repeated around the horizon with staggered timing.
      const a = (TSL.atan as N)(d.z, d.x).mul(0.95493).toVar();
      const t = (TSL.fract as N)(time.mul(0.21).add(floor(a).mul(0.5))).toVar();
      const x = (TSL.fract as N)(a).sub(0.14);
      const tail = t.mul(2.4).sub(x).toVar();
      const line = up.sub(0.42).add(x.mul(0.46)).abs();
      const streak = smoothstep(0, 0.005, tail).mul(exp(max(0, tail).mul(-12))).mul(exp(line.mul(-370)));
      const mask = smoothstep(0, 0.08, x).mul(smoothstep(0, 0.1, up));
      c.addAssign(vec3(0.5, 0.85, 1).mul(streak).mul(mask).mul(night).mul(3));
    }
    // A storm: grey from the clouds' own noise (`lump`) overhead, and a dark bank standing on the horizon it comes from.
    const bank = (lump: N): N => {
      const side = smoothstep(0.05, 0.8, dot(normalize(d.xz.add(vec2(1e-5, 0))), uStorm.xy));
      return side.mul(float(1).sub(smoothstep(0.16, 0.5, up.add(lump.mul(0.3)).sub(0.15)))).mul(uStorm.z);
    };
    const stormGrey = (lump: N): N => {
      const grey = mix(vec3(...STORM_CLOUD.day), vec3(...STORM_CLOUD.night), night).mul(lump.mul(0.9).add(0.55)).toVar();
      grey.addAssign(vec3(...FLASH_LIGHT).mul(uFlash).mul(lump));
      // (The horizon has the flash in it already: `hazeUnder`.)
      return mix(grey, uHorizon.mul(0.75), exp(up.mul(-14)).mul(0.6));
    };
    const paint = (): void => {
      // Clouds on a plane overhead, drifting.
      const profile = islandEnv.cloudShape;
      const puff = cloudColumn(TSL.cameraPosition.xz, d).toVar();
      const density = smoothstep(profile.x, profile.x.add(0.23), puff).toVar();
      const cloud = density.mul(smoothstep(0.025, 0.15, d.y)).toVar();
      if (uDarkOn) cloud.mulAssign(float(1).sub(night.mul(0.72).mul(float(1).sub(uStorm.w)).mul(uDarkOn)));
      else if (own?.dark) cloud.mulAssign(float(1).sub(night.mul(0.72).mul(float(1).sub(uStorm.w))));
      const cloudCol = mix(vec3(0.96, 0.95, 0.94), vec3(0.18, 0.18, 0.28), night).toVar();
      // It is the city that lights them from below.
      cloudCol.mulAssign(mix(float(1), mix(float(0.22), float(1), worldLight.cityGlow), night));
      cloudCol.assign(mix(cloudCol, vec3(0.55, 0.3, 0.45), uLow.y.mul(0.8)));
      cloudCol.assign(mix(cloudCol, vec3(1, 0.6, 0.3), uLow.y.mul(toward).mul(band).mul(1.2)));
      // Broad blue undersides, warm rim where the low sun catches thin edges.
      const edge = density.mul(float(1).sub(density)).mul(4).mul(profile.z);
      const core = density.mul(profile.y).mul(profile.w.mul(.19).add(.2));
      cloudCol.mulAssign(vec3(1).sub(vec3(1,.85,.62).mul(core)));
      cloudCol.addAssign(disc.mul(edge).mul(sd.mul(sd).mul(.42).add(.06)).mul(float(1).sub(night)));
      if (extras?.richClouds) {
        // Enhanced painted clouds for WebGL 2 high comparison (curved shell, domain warp, 3-tap sun OD, cirrus).
        const sheetTex = (TSL.texture as N)(cloudSheetTexture(), vec2(0));
        const detailFade = smoothstep(0.015, 0.24, d.y).toVar();
        const proj = float(1).div(TSL.sqrt(up.mul(up).add(0.075)).add(0.115)).toVar();
        const drift = islandEnv.cloudPlane.xy.mul(0.00055);
        const at = d.xz.mul(proj).mul(0.105).add(drift).toVar();
        const warpS = sheetTex.sample(at.mul(0.55).add(vec2(0.17, 0.41))).rg;
        const pR = at.add(warpS.sub(0.5).mul(0.055).mul(detailFade)).toVar();
        const bankR = sheetTex.sample(pR).r.toVar();
        const lumpsR = sheetTex.sample(pR.mul(2.35).add(drift.mul(1.45))).g.toVar();
        const microR = sheetTex.sample(pR.mul(5.1).sub(drift.mul(1.9))).g;
        const bodyR = mix(bankR, bankR.mul(0.68).add(lumpsR.mul(0.24)).add(microR.mul(0.08)), detailFade).toVar();
        const cov3 = clamp(float(0.87).sub(profile.x).div(0.62), 0.1, 0.96).toVar();
        const edgeR = mix(float(0.74), float(0.16), cov3).toVar();
        const coverR = smoothstep(edgeR, edgeR.add(0.15), bodyR).toVar();
        const sunStep = sun.xz.mul(0.022);
        const od = sheetTex.sample(pR.add(sunStep)).r.mul(0.55).add(sheetTex.sample(pR.add(sunStep.mul(2.3))).r.mul(0.30)).add(sheetTex.sample(pR.add(sunStep.mul(4.1))).g.mul(0.15));
        const beer = exp(od.negate().mul(2.1).mul(cov3.mul(0.6).add(0.5)));
        const powder = float(1).sub(exp(od.negate().mul(3.4))).mul(0.55).add(0.45);
        const hgF = float(1 - 0.65 * 0.65).div(pow(max(float(1 + 0.65 * 0.65).sub(float(1.3).mul(sd)), float(1e-4)), 1.5).mul(12.56637));
        const litR = mix(cloudCol.mul(0.46), cloudCol.mul(1.22).add(disc.mul(clamp(hgF, 0, 2.2).mul(0.18).mul(float(1).sub(night)))), beer.mul(powder)).toVar();
        const cirrusUV = d.xz.mul(float(1).div(max(up, 0.08).add(0.22))).mul(0.045).add(drift.mul(0.35));
        const cir = smoothstep(0.60, 0.88, sheetTex.sample(cirrusUV).g).mul(smoothstep(0.06, 0.25, d.y)).mul(float(0.28).mul(float(1).sub(uStorm.w)));
        const richAlpha = clamp(coverR.mul(smoothstep(0.02, 0.14, d.y)).add(cir), 0, 0.96).toVar();
        const richCol = mix(litR, mix(vec3(0.95, 0.92, 0.90), vec3(0.95, 0.62, 0.42), low).mul(float(1).sub(night.mul(0.8))), cir.mul(float(1).sub(coverR)));
        c.assign(mix(c, richCol, richAlpha));
        if (uNightDim) c.mulAssign(mix(float(1), mix(uNightDim, 1, uRaw), night));
      else if (own?.night !== undefined) c.mulAssign(mix(float(1), mix(float(own.night), 1, uRaw), night));
        if (harbour) c.assign(harbourSky(d, richAlpha, c, harbour));
        else {
          const lump = mix(float(0.5), bodyR, smoothstep(0, 0.18, d.y)).toVar();
          const cover = clamp(max(uStorm.w.mul(lump.mul(0.5).add(0.72)), bank(lump).mul(0.92)), 0, 0.96).toVar();
          c.assign(mix(c, stormGrey(lump), cover));
        }
        return;
      }
      // At night thicker, or the stars behind shine through.
      c.assign(mix(c, cloudCol, cloud.mul(night.mul(.07).add(.9))));
      if (uNightDim) c.mulAssign(mix(float(1), mix(uNightDim, 1, uRaw), night));
      else if (own?.night !== undefined) c.mulAssign(mix(float(1), mix(float(own.night), 1, uRaw), night));
      if (harbour) c.assign(harbourSky(d, cloud, c, harbour));
      else {
        const lump = mix(float(0.5), puff, smoothstep(0, 0.18, d.y)).toVar();
        const cover = clamp(max(uStorm.w.mul(lump.mul(0.5).add(0.72)), bank(lump).mul(0.92)), 0, 0.96).toVar();
        c.assign(mix(c, stormGrey(lump), cover));
      }
    };
    // Or the 3D ones (WebGPU, high and ultra), out of their panorama.
    const { cloud3d } = extras ?? {};
    if (cloud3d) If(uCloud3dOn.greaterThan(0.5), () => {
      const seen = cloud3d(d).toVar(), rise = smoothstep(-0.015, 0.032, d.y).toVar();
      const clear = mix(float(1), seen.a, rise).toVar();
      // (The lightning lights them as it strikes: it is not in the panorama.)
      const lit = vec3(...FLASH_LIGHT).mul(uFlash).mul(float(1).sub(clear)).mul(0.95);
      c.assign(c.mul(clear).add(seen.rgb.mul(rise)).add(lit));
      if (uNightDim) c.mulAssign(mix(float(1), mix(uNightDim, 1, uRaw), night));
      else if (own?.night !== undefined) c.mulAssign(mix(float(1), mix(float(own.night), 1, uRaw), night));
      if (harbour) c.assign(harbourSky(d, float(1).sub(clear), c, harbour));
      // The storm on its way still stands on the horizon it comes from: a dark bank, its top as ragged as the painted one's.
      else If(uStorm.z.greaterThan(0.001), () => {
        const lump = mix(float(0.5), cloudColumn(TSL.cameraPosition.xz, d), smoothstep(0, 0.18, d.y)).toVar();
        c.assign(mix(c, stormGrey(lump), bank(lump).mul(0.92)));
      });
    }).Else(paint);
    else paint();
    // Optional clearing double rainbow opposite a low sun (skipped when uRainbow <= 0.002).
    applyRainbow(c, d, normalize(uRainbowSun), uRainbow);
    // At night the horizon keeps a glow, so whatever stands before it (hills, roofs, the far shore) reads dark on it.
    // (After Hours has a night sky of its own.)
    if (!harbour) c.addAssign(mix(vec3(...HORIZON_GLOW.graded), vec3(...HORIZON_GLOW.raw), uRaw).mul(exp(up.mul(-6))).mul(night).mul(worldLight.cityGlow).mul(uClarity.mul(0.5).add(0.5)));
    if (uRidgesOn && uAlpineOn) {
      If(uRidgesOn.greaterThan(0.5), () => {
        const az = normalize(d.xz).toVar();
        const profile = (a: number, b: number) => sin(dot(az, vec2(a, b)));
        const peaks = profile(9, 5).mul(0.034).add(profile(23, -31).mul(0.023))
          .add(profile(-65, 44).abs().mul(0.012)).add(profile(132, 97).mul(0.005));
        const ridge = peaks.add(0.097).mul(mix(float(1), float(1.65), uAlpineOn)).toVar();
        const hills = profile(18, -6).mul(0.017).add(profile(59, 74).mul(0.005))
          .add(profile(283, 320).mul(0.003)).add(mix(float(0.051), float(0.079), uAlpineOn));
        const near = smoothstep(-0.002, 0.002, hills.sub(up)).toVar();
        const far = smoothstep(-0.002, 0.002, ridge.sub(up));
        const shade = mix(vec3(0.48, 0.61, 0.77), vec3(0.22, 0.46, 0.48), near).toVar();
        const snow = smoothstep(0.138, 0.19, up.add(profile(-25, 47).mul(0.015))).mul(uAlpineOn);
        shade.assign(mix(shade, vec3(1.21, 1.08, 1.04), snow));
        const mask = max(near, far).mul(smoothstep(0.002, 0.032, up)).mul(max(uClarity, night.mul(smoothstep(0.08, 0.35, uClarity))));
        c.assign(mix(c, uHorizon.mul(shade), mask));
      });
    } else if (own?.ridges) {
      // Two distant ridgelines on the existing sky dome. Project on the unit
      // circle to close the azimuth seam, then fade to the exact waterline fog.
      const alpine = own.ridges === 'alpine';
      const az = normalize(d.xz).toVar();
      const profile = (a: number, b: number) => sin(dot(az, vec2(a, b)));
      const peaks = profile(9, 5).mul(0.034).add(profile(23, -31).mul(0.023))
        .add(profile(-65, 44).abs().mul(0.012)).add(profile(132, 97).mul(0.005));
      const ridge = peaks.add(0.097).mul(alpine ? 1.65 : 1).toVar();
      const hills = profile(18, -6).mul(0.017).add(profile(59, 74).mul(0.005))
        .add(profile(283, 320).mul(0.003)).add(alpine ? 0.079 : 0.051);
      const near = smoothstep(-0.002, 0.002, hills.sub(up)).toVar();
      const far = smoothstep(-0.002, 0.002, ridge.sub(up));
      const shade = mix(vec3(0.48, 0.61, 0.77), vec3(0.22, 0.46, 0.48), near).toVar();
      if (alpine) {
        const snow = smoothstep(0.138, 0.19, up.add(profile(-25, 47).mul(0.015)));
        shade.assign(mix(shade, vec3(1.21, 1.08, 1.04), snow));
      }
      const mask = max(near, far).mul(smoothstep(0.002, 0.032, up)).mul(max(uClarity, night.mul(smoothstep(0.08, 0.35, uClarity))));
      c.assign(mix(c, uHorizon.mul(shade), mask));
    }
    // At the horizon and below it: what the sea's far edge fades into.
    const haze = mix(uAway, uToward, toward.mul(toward)).toVar();
    c.assign(mix(harbour ? uHorizon : haze, c, smoothstep(-0.02, 0.01, d.y)));
    if (stripTex && uSkylineOn && uChimneysOn) {
      If(uSkylineOn.greaterThan(0.5), () => {
        const angle = (TSL.atan as N)(d.x, d.z).mul(1 / (2*Math.PI)).add(.5).toVar();
        const skyline = (TSL.texture as N)(stripTex, vec2(angle, .5)).level(0).toVar();
        const tall = skyline.rg.mul(SKYLINE_RISE).toVar();
        const stands = smoothstep(.02, .07, skyline.rg);
        const near = smoothstep(-.002, .002, tall.y.sub(up)).mul(stands.y).toVar();
        const far = smoothstep(-.002, .002, tall.x.sub(up)).mul(stands.x);
        const perspective = mix(vec3(.65,.73,.84).mul(mix(1, .7, night)), vec3(.31,.43,.54).mul(mix(1, .5, night)), near);
        const mask = max(near, far).mul(uClarity).toVar();
        const foot = exp(up.mul(-34)).mul(mix(.55, .3, night));
        c.assign(mix(c, mix(uHorizon.mul(perspective), haze, foot), mask));
        If(night.mul(mask).greaterThan(.02), () => {
          c.addAssign(skylineWindows(angle, up, near).mul(night).mul(mask).mul(smoothstep(.0, .006, max(tall.x, tall.y).sub(up).sub(.003))));
        });
        const beacon = float(1).sub(smoothstep(.001,.005,up.sub(tall.y).abs()));
        c.addAssign(vec3(1,.09,.025).mul(skyline.b).mul(beacon).mul(night).mul(uClarity).mul(uChimneysOn));
      });
    } else if (strip) {
      // The town across the water: down to where the sea begins, paler toward its foot, lit windows at night.
      const angle = (TSL.atan as N)(d.x, d.z).mul(1 / (2*Math.PI)).add(.5).toVar();
      const skyline = (TSL.texture as N)(strip, vec2(angle, .5)).toVar();
      const tall = skyline.rg.mul(SKYLINE_RISE).toVar();
      const stands = smoothstep(.02, .07, skyline.rg);
      const near = smoothstep(-.002, .002, tall.y.sub(up)).mul(stands.y).toVar();
      const far = smoothstep(-.002, .002, tall.x.sub(up)).mul(stands.x);
      const perspective = mix(vec3(.65,.73,.84).mul(mix(1, .7, night)), vec3(.31,.43,.54).mul(mix(1, .5, night)), near);
      const mask = max(near, far).mul(uClarity).toVar();
      const foot = exp(up.mul(-34)).mul(mix(.55, .3, night));
      c.assign(mix(c, mix(uHorizon.mul(perspective), haze, foot), mask));
      If(night.mul(mask).greaterThan(.02), () => {
        c.addAssign(skylineWindows(angle, up, near).mul(night).mul(mask).mul(smoothstep(.0, .006, max(tall.x, tall.y).sub(up).sub(.003))));
      });
      if (own?.skyline?.chimneys) {
        const beacon = float(1).sub(smoothstep(.001,.005,up.sub(tall.y).abs()));
        c.addAssign(vec3(1,.09,.025).mul(skyline.b).mul(beacon).mul(night).mul(uClarity));
      }
    }
    const sky = c;
    if (!lut || !grade) return vec4(sky, 1);
    // Untouched by the grade on the handheld tiers (see the module comment).
    const u = pow(clamp(sky, 0, 1), vec3(1 / 2.2));
    const raw = (texture3D(lut, vec3(u.x, u.y, u.z).mul((LUT_N - 1) / LUT_N).add(0.5 / LUT_N)) as N).rgb.div(max(grade.uniforms.u0.x, 1e-3));
    const baseSky = mix(sky, raw.mul(mix(float(1), mix(float(0.42), float(1), worldLight.cityGlow), night)), uRaw);
    // HDR-only sun/moon disc lift (§4.3): strictly 0 when hdrLift is 0 (byte-identical SDR).
    if (!extras?.hdrLift) return vec4(baseSky, 1);
    const discLift = disc.mul(smoothstep(0.9993, 0.9997, sd)).mul(float(1).sub(uStorm.w)).mul(mix(float(8.0), float(1.8), night)).div(max(grade.uniforms.u0.x, 1e-3)).mul(extras.hdrLift);
    return vec4(baseSky.add(discLift), 1);
  })() as N;
  const geo = new THREE.SphereGeometry(1, 32, 16);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = SKY_ORDER;
  mesh.layers.set(NO_DEPTH);
  mesh.name = 'curbside-sky';
  const seaEdge = { away: new THREE.Color(), toward: new THREE.Color(), sun: new THREE.Vector2(0, 1) };
  return {
    mesh,
    seaEdge,
    update(camera, fog, lightDir, tier, storm, sun, rainbow = 0) {
      if (storm) uStorm.value.set(storm.bank.x, storm.bank.z, storm.bank.much, storm.cloud);
      else uStorm.value.set(0, 1, 0, 0);
      uFlash.value = storm?.flash ?? 0;
      uRainbow.value = rainbow;
      if (sun && sun.dir.y > 0.01) uRainbowSun.value.copy(sun.dir).normalize();
      else uRainbowSun.value.set(lightDir[0], lightDir[1], lightDir[2]).normalize();
      uRaw.value = tier !== undefined && RAW_SKY_TIERS[tier] ? 1 : 0;
      auroraGlow = aurora?.update(time.value as number, night.value as number, storm?.cloud ?? 0, uRaw.value ? AURORA.raw : AURORA.graded) ?? 0;
      mesh.visible = topOfView(camera) > HIDDEN_BELOW;
      mesh.position.copy(camera.position);
      mesh.scale.setScalar(camera.far * DOME_AT);
      uHorizon.value.copy(fog.color);
      uClarity.value = THREE.MathUtils.smoothstep(fog.far, 85, 235);
      uSun.value.set(lightDir[0], lightDir[1], lightDir[2]);
      // The dome's own sums at the horizon (its low sun's band and night glow), on the CPU for the sea's far edge.
      const dark = night.value as number, raw = uRaw.value as number;
      // (West: evening. The morning keeps the held light's.)
      const evening = !!sun && sun.dir.x < 0 && tier !== undefined && tier !== 'phone' && tier !== 'low';
      const full = harbour ? 0 : evening ? lowSun(sun.dir.y, dark) * (1 - 0.85 * sun.hidden) : lowSun(lightDir[1], dark);
      const low = evening ? full * SUNSET_BAND.sky : full;
      uLow.value.set(low, evening ? full * SUNSET_BAND.clouds : full, evening ? full * SUNSET_BAND.dusk : full);
      if (evening) uLowTo.value.set(sun.dir.x, sun.dir.z).normalize();
      else uLowTo.value.set(lightDir[0], lightDir[2]).normalize();
      const glow = harbour ? 0 : dark * (worldLight.cityGlow.value as number) * (uClarity.value * 0.5 + 0.5);
      const h = seaHorizon;
      for (const [to, sea, share] of [[uAway.value, h.away.value, 0.35], [uToward.value, h.toward.value, 1]] as const) {
        to.copy(fog.color).lerp(LOW, low * share);
        to.toArray(EDGE);
        for (let i = 0; i < 3; i++) EDGE[i] += glow * THREE.MathUtils.lerp(HORIZON_GLOW.graded[i], HORIZON_GLOW.raw[i], raw);
        to.setRGB(...EDGE);
        // On the raw tiers the dome skips the grade and the sea does not.
        if (raw && ungrade && grade) {
          ungrade(EDGE.map((v) => Math.min(1, v)), OUT);
          const k = 1 / Math.max(1e-3, grade.uniforms.u0.value.x);
          sea.setRGB(OUT[0] * k, OUT[1] * k, OUT[2] * k);
        } else sea.copy(to);
      }
      h.light.value.copy(uSun.value);
      h.sun.value.copy(uLowTo.value);
      h.low.value = low;
      seaEdge.away.copy(h.away.value);
      seaEdge.toward.copy(h.toward.value);
      seaEdge.sun.copy(h.sun.value);
      h.land.value.copy(fog.color);
      h.near.value = fog.near;
      h.reach.value = fog.far;
      h.clear.value = strip ? uClarity.value : 0;
    },
    lightGround(hemi) {
      hemi.r *= 1 - 0.2 * auroraGlow;
      hemi.g *= 1 + 0.3 * auroraGlow;
    },
    setCloud3dActive(on) {
      uCloud3dOn.value = extras?.cloud3d && on ? 1 : 0;
    },
    dispose() {
      mesh.removeFromParent();
      geo.dispose();
      mat.dispose();
      lut?.dispose();
      strip?.dispose();
      dummyStripTex?.dispose();
      dummyAuroraTex?.dispose();
      aurora?.dispose();
    },
  };
}

/** A layer no camera draws: the engine sky's Hillaire dome goes there (its `update` sets its `visible`, not its layers). */
const NEVER_DRAWN = 30;

/** The original's sky in `scene`, in place of `engineSkyDome` (the engine `GameSky`'s `atmosphere.skyMesh`). */
export function createCurbsideSky(
  scene: THREE.Scene,
  engineSkyDome: THREE.Object3D,
  grade: { tuning: Partial<AgxGradeTuning>; uniforms: AgxGradeUniforms } | null = null,
  harbour?: THREE.Texture,
  region?: CurbsideMapId,
  extras?: IslandSkyExtras,
): IslandSky {
  engineSkyDome.layers.set(NEVER_DRAWN);
  const sky = createIslandSky(grade, harbour, region, extras);
  scene.add(sky.mesh);
  return sky;
}

/**
 * The far plane for a low view (chase, hood, first person, the tilted overhead): just past the fog's end (all fog
 * there, the sky's horizon colour), and never short of the original's 400 m while the fog reaches that far.
 */
export function lowViewFar(fogFar: number, most = ORIGINAL_FAR): number {
  return Math.min(most, Math.max(120, fogFar * 1.03 + 6));
}

const FWD = new THREE.Vector3();
const UP = new THREE.Vector3();
const RIGHT = new THREE.Vector3();

/** The y of the highest of the view's corner rays (unit length). */
export function topOfView(camera: THREE.PerspectiveCamera): number {
  camera.updateMatrixWorld();
  const e = camera.matrixWorld.elements;
  RIGHT.set(e[0], e[1], e[2]).normalize();
  UP.set(e[4], e[5], e[6]).normalize();
  FWD.set(-e[8], -e[9], -e[10]).normalize();
  const ty = Math.tan(((camera.fov / camera.zoom) * Math.PI) / 360);
  const tx = ty * camera.aspect;
  let top = -1;
  for (const sy of [-1, 1]) {
    for (const sx of [-1, 1]) {
      const x = FWD.x + UP.x * ty * sy + RIGHT.x * tx * sx;
      const y = FWD.y + UP.y * ty * sy + RIGHT.y * tx * sx;
      const z = FWD.z + UP.z * ty * sy + RIGHT.z * tx * sx;
      top = Math.max(top, y / Math.hypot(x, y, z));
    }
  }
  return top;
}
