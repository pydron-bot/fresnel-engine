/**
 * Fresnel Engine — public data format for the general effects system (`fresnel-effect` v1).
 *
 * Pure TypeScript: ZERO Three.js, WebGPU, or DOM imports.
 * Shared verbatim by:
 *   - WebGPU compute runner (`gpuRunner.ts`)
 *   - CPU / WebGL 2 / Phone runner (`cpuRunner.ts`)
 *   - Studio effects designer (drag curves, color bars, reorderable behavior cards, dice, undo, live cost)
 *   - CLI validators and headless Vitest tests
 *
 * One shader per `LookKind` (`shape | texture | flipbook | mesh | ribbon`), with all numbers carried in
 * buffers/uniforms so loading or editing an effect compiles nothing in play.
 */

export const EFFECT_FORMAT = 'fresnel-effect' as const;
export const EFFECT_FORMAT_VERSION = 1 as const;

export type Vec3 = readonly [number, number, number];
export type Rgb = readonly [number, number, number];
/** Deterministic per-particle random range `[min, max]`. If `min === max`, constant. */
export type Range = readonly [number, number];

/** Quality tiers used for budget scaling and cost reporting. */
export type EffectTier = 'phone' | 'low' | 'medium' | 'high' | 'ultra';

/** One scalar keyframe over normalized particle lifetime `t` in `[0, 1]`. */
export interface CurvePoint {
  readonly t: number;
  readonly v: number;
}

/** One linear RGB keyframe over normalized particle lifetime `t` in `[0, 1]`. */
export interface ColorStop {
  readonly t: number;
  readonly rgb: Rgb;
}

/** Scalar curve over particle life, optionally modulated by a per-particle random multiplier range. */
export interface LifeCurve {
  readonly keys: readonly CurvePoint[];
  /** Random multiplier `[min, max]` rolled once at birth (default `[1, 1]`). */
  readonly range?: Range;
}

/** Linear-RGB color gradient over particle life. */
export interface ColorCurve {
  readonly stops: readonly ColorStop[];
  /** Optional subtle random brightness/tint spread `[min, max]` at birth (default `[1, 1]`). */
  readonly jitter?: Range;
}

/** Emitter spawn volume shapes (local to the emitter offset). */
export type EmitterShape =
  | { readonly kind: 'point' }
  | { readonly kind: 'line'; readonly from: Vec3; readonly to: Vec3 }
  | { readonly kind: 'disc'; readonly radius: number; readonly innerRadius?: number; readonly normal?: Vec3 }
  | { readonly kind: 'sphere'; readonly radius: number; readonly shell?: boolean }
  | { readonly kind: 'box'; readonly halfExtents: Vec3; readonly shell?: boolean }
  | { readonly kind: 'mesh'; readonly meshId: string; readonly mode?: 'surface' | 'volume' }
  | { readonly kind: 'path'; readonly points: readonly Vec3[]; readonly closed?: boolean; readonly radius?: number };

/** Built-in procedural sprite shapes (zero image downloads required). */
export type BuiltinShapeId =
  | 'soft'
  | 'flame'
  | 'smoke'
  | 'spark'
  | 'ring'
  | 'glow'
  | 'star'
  | 'leaf'
  | 'confetti'
  | 'drop';

export type LookKind = 'shape' | 'texture' | 'flipbook' | 'mesh' | 'ribbon';
export type LookOrientation = 'camera' | 'velocity' | 'flat';
export type LookShading = 'lit' | 'glow';
export type LookBlend = 'normal' | 'additive' | 'premul';

/** Visual presentation of an emitter. One compiled shader per `kind`. */
export interface EmitterLook {
  readonly kind: LookKind;
  readonly shape?: BuiltinShapeId;
  readonly textureUrl?: string;
  readonly flipbook?: {
    readonly url?: string;
    readonly cols: number;
    readonly rows: number;
    readonly fps: number;
    readonly blendFrames: boolean;
    readonly loop?: boolean;
  };
  readonly meshId?: string;
  readonly ribbon?: {
    readonly segments: number;
    readonly width: number;
    readonly taper?: number;
  };
  readonly orientation: LookOrientation;
  readonly shading: LookShading;
  readonly blend: LookBlend;
  /** Soft fade distance where sprites meet opaque geometry (meters; 0 = off). */
  readonly softDepthFade?: number;
  /** Screen-color refraction strength on High/Ultra tiers (0 = off). */
  readonly refraction?: number;
  /** Back-to-front depth sort (recommended for `normal`/`premul` smoke/mist). */
  readonly sort?: boolean;
  /** Stretch factor along velocity when `orientation === 'velocity'`. */
  readonly velocityStretch?: number;
  /** Flipbook / noise scroll speed. */
  readonly noiseSpeed?: number;
  /** Procedural noise erosion strength (0..1) for flames/smoke/mist. */
  readonly noiseErosion?: number;
}

/** Shared force field referenced by multiple emitters/effects via `fieldId`. */
export type FieldKind = 'wind' | 'turbulence' | 'swirl' | 'attractor';

export interface FieldSpec {
  readonly id: string;
  readonly kind: FieldKind;
  readonly enabled: boolean;
  readonly strength: number;
  readonly position?: Vec3;
  readonly axis?: Vec3;
  readonly radius?: number;
  readonly frequency?: number;
}

/** Reorderable, toggleable behavior cards in an emitter's simulation stack. */
export type BehaviorSpec =
  | { readonly kind: 'gravity'; readonly enabled?: boolean; readonly accel: Vec3 }
  | { readonly kind: 'drag'; readonly enabled?: boolean; readonly amount: number }
  | { readonly kind: 'wind'; readonly enabled?: boolean; readonly influence: number; readonly fieldId?: string }
  | {
      readonly kind: 'turbulence';
      readonly enabled?: boolean;
      readonly strength: number;
      readonly frequency: number;
      readonly speed?: number;
      /** Divergence-free curl displacement (default true: avoids clumping). */
      readonly divergenceFree?: boolean;
      readonly fieldId?: string;
    }
  | {
      readonly kind: 'swirl';
      readonly enabled?: boolean;
      readonly strength: number;
      readonly axis: Vec3;
      readonly center?: Vec3;
      readonly pull?: number;
      readonly radius?: number;
      readonly fieldId?: string;
    }
  | {
      readonly kind: 'attractor';
      readonly enabled?: boolean;
      readonly position: Vec3;
      /** Positive pulls in, negative pushes away. */
      readonly strength: number;
      readonly radius?: number;
      readonly falloff?: number;
      readonly fieldId?: string;
    }
  | {
      readonly kind: 'path';
      readonly enabled?: boolean;
      readonly points: readonly Vec3[];
      readonly strength: number;
      readonly closed?: boolean;
    }
  | {
      readonly kind: 'bounds';
      readonly enabled?: boolean;
      readonly min: Vec3;
      readonly max: Vec3;
      readonly mode: 'kill' | 'wrap' | 'clamp';
    }
  | {
      readonly kind: 'bounce_ground';
      readonly enabled?: boolean;
      readonly height: number;
      readonly restitution: number;
      readonly friction?: number;
      readonly killBelowSpeed?: number;
    }
  | {
      readonly kind: 'bounce_depth';
      readonly enabled?: boolean;
      readonly restitution: number;
      readonly thickness?: number;
    }
  | { readonly kind: 'kill_water'; readonly enabled?: boolean; readonly waterLevel: number }
  | { readonly kind: 'decal'; readonly enabled?: boolean; readonly decalId: string; readonly size: Range; readonly chance?: number }
  | {
      readonly kind: 'sub_emit';
      readonly enabled?: boolean;
      readonly trigger: 'birth' | 'hit' | 'death';
      readonly effectId: string;
      readonly count: Range;
      readonly inheritVelocity?: number;
      readonly chance?: number;
    };

export interface BurstSpec {
  readonly time: number;
  readonly count: Range;
  readonly repeat?: number;
  readonly interval?: number;
}

/** Optional attached dynamic light curve on the same emitter timeline. */
export interface LightCue {
  readonly color: Rgb;
  readonly offset?: Vec3;
  readonly intensity: LifeCurve;
  readonly range: number;
  readonly flicker?: number;
}

/** Optional attached audio cue on the same timeline. */
export interface SoundCue {
  readonly at: number;
  readonly soundId: string;
  readonly gain: number;
  readonly pitch?: Range;
  readonly loop?: boolean;
}

/** One emitter within an `EffectFile`. */
export interface EmitterSpec {
  readonly id: string;
  readonly name?: string;
  readonly enabled: boolean;
  /** Offset in meters relative to effect origin. */
  readonly offset?: Vec3;
  /** Hard particle cap for this emitter on High (scaled per tier). */
  readonly maxParticles: number;
  /** Continuous spawn rate (particles/sec). */
  readonly rate: number;
  /** Discrete burst spawns. */
  readonly bursts?: readonly BurstSpec[];
  /** Active emitter duration (seconds; `0` = continuous while playing). */
  readonly duration: number;
  readonly loop: boolean;
  readonly delay?: number;
  /** Deterministic pre-warm duration (seconds) so steady-state effects start already full. */
  readonly prewarm?: number;
  readonly shape: EmitterShape;
  readonly life: Range;
  /** Initial velocity in emitter-local space (m/s) + speed multiplier + cone spread (rad). */
  readonly direction: Vec3;
  readonly speed: Range;
  readonly spread: number;
  /** Optional additive radial speed away from spawn center (m/s). */
  readonly radialSpeed?: Range;
  /** Initial angle (rad) and angular spin (rad/s) ranges. */
  readonly rotation?: Range;
  readonly spin?: LifeCurve;
  /** Size over normalized life (meters). */
  readonly size: LifeCurve;
  /** Linear RGB color over normalized life. */
  readonly color: ColorCurve;
  /** Opacity / glow strength over normalized life (`0..1+` for HDR glow). */
  readonly opacity: LifeCurve;
  /** Speed multiplier over normalized life (optional curve). */
  readonly speedOverLife?: LifeCurve;
  readonly look: EmitterLook;
  readonly behaviors: readonly BehaviorSpec[];
  readonly light?: LightCue;
  readonly sounds?: readonly SoundCue[];
}

/** Top-level serialized effect document (one file for game, Studio, and CLI). */
export interface EffectFile {
  readonly format: typeof EFFECT_FORMAT;
  readonly version: typeof EFFECT_FORMAT_VERSION;
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  /** Fixed seed guaranteeing identical start and playback everywhere. */
  readonly seed: number;
  /** Optional ambient world wind baseline when none is injected (m/s). */
  readonly defaultWind?: Vec3;
  /** Optional per-tier particle count multipliers (overrides defaults). */
  readonly tierScale?: Partial<Record<EffectTier, number>>;
  /** Optional shared force fields usable by multiple emitters in this file. */
  readonly fields?: readonly FieldSpec[];
  readonly emitters: readonly EmitterSpec[];
}

/** Per-tier budget constants matching the production plan. */
export const EFFECT_TIER_BUDGETS: Readonly<Record<EffectTier, { maxParticles: number; maxDraws: number; targetMs: number; defaultScale: number }>> = {
  phone: { maxParticles: 4_000, maxDraws: 6, targetMs: 1.0, defaultScale: 0.25 },
  low: { maxParticles: 12_000, maxDraws: 12, targetMs: 1.2, defaultScale: 0.45 },
  medium: { maxParticles: 35_000, maxDraws: 24, targetMs: 1.4, defaultScale: 0.70 },
  high: { maxParticles: 100_000, maxDraws: 48, targetMs: 1.5, defaultScale: 1.00 },
  ultra: { maxParticles: 500_000, maxDraws: 96, targetMs: 3.0, defaultScale: 1.50 },
};

export interface EffectCostEstimate {
  readonly tier: EffectTier;
  readonly peakParticles: number;
  readonly drawCalls: number;
  readonly estimatedBytes: number;
  readonly estimatedMs: number;
  readonly lights: number;
  readonly subEmitDepthRisk: boolean;
  readonly withinBudget: boolean;
}

export interface ValidationResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
}

/** Deterministic PRNG (mulberry32) used identically across CPU runner, preview, and tooling. */
export function makeEffectRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Sample a sorted scalar `LifeCurve` linearly at `t ∈ [0, 1]`. */
export function sampleLifeCurve(curve: LifeCurve | undefined, t: number, fallback = 1): number {
  if (!curve || curve.keys.length === 0) return fallback;
  const k = curve.keys;
  if (t <= k[0].t) return k[0].v;
  const last = k[k.length - 1];
  if (t >= last.t) return last.v;
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i], b = k[i + 1];
    if (t <= b.t) {
      const span = b.t - a.t;
      const f = span > 1e-6 ? (t - a.t) / span : 0;
      return a.v + (b.v - a.v) * f;
    }
  }
  return last.v;
}

/** Sample a `ColorCurve` linearly at `t ∈ [0, 1]` into `[r, g, b]`. */
export function sampleColorCurve(curve: ColorCurve, t: number, out: [number, number, number] = [1, 1, 1]): [number, number, number] {
  const s = curve.stops;
  if (s.length === 0) { out[0] = out[1] = out[2] = 1; return out; }
  if (t <= s[0].t || s.length === 1) { out[0] = s[0].rgb[0]; out[1] = s[0].rgb[1]; out[2] = s[0].rgb[2]; return out; }
  const last = s[s.length - 1];
  if (t >= last.t) { out[0] = last.rgb[0]; out[1] = last.rgb[1]; out[2] = last.rgb[2]; return out; }
  for (let i = 0; i < s.length - 1; i++) {
    const a = s[i], b = s[i + 1];
    if (t <= b.t) {
      const span = b.t - a.t;
      const f = span > 1e-6 ? (t - a.t) / span : 0;
      out[0] = a.rgb[0] + (b.rgb[0] - a.rgb[0]) * f;
      out[1] = a.rgb[1] + (b.rgb[1] - a.rgb[1]) * f;
      out[2] = a.rgb[2] + (b.rgb[2] - a.rgb[2]) * f;
      return out;
    }
  }
  out[0] = last.rgb[0]; out[1] = last.rgb[1]; out[2] = last.rgb[2];
  return out;
}

/** Validate an arbitrary parsed object against the `fresnel-effect` v1 contract. */
export function validateEffectFile(raw: unknown): ValidationResult {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') return { ok: false, errors: ['Effect file must be an object'] };
  const f = raw as Partial<EffectFile>;
  if (f.format !== EFFECT_FORMAT) errors.push(`format must be "${EFFECT_FORMAT}"`);
  if (f.version !== EFFECT_FORMAT_VERSION) errors.push(`version must be ${EFFECT_FORMAT_VERSION}`);
  if (!f.id || typeof f.id !== 'string') errors.push('id must be a non-empty string');
  if (!f.name || typeof f.name !== 'string') errors.push('name must be a non-empty string');
  if (typeof f.seed !== 'number' || !Number.isFinite(f.seed)) errors.push('seed must be a finite number');
  if (!Array.isArray(f.emitters) || f.emitters.length === 0) {
    errors.push('emitters must be a non-empty array');
    return { ok: false, errors };
  }
  const ids = new Set<string>();
  const validRange = (r: unknown, lbl: string): void => {
    if (!Array.isArray(r) || r.length !== 2 || typeof r[0] !== 'number' || typeof r[1] !== 'number' || !Number.isFinite(r[0]) || !Number.isFinite(r[1])) {
      errors.push(`${lbl} must be [min, max] finite numbers`);
    } else if (r[0] > r[1]) {
      errors.push(`${lbl} min (${r[0]}) > max (${r[1]})`);
    }
  };
  for (let i = 0; i < f.emitters.length; i++) {
    const e = f.emitters[i];
    const p = `emitters[${i}]`;
    if (!e || typeof e !== 'object') { errors.push(`${p} must be an object`); continue; }
    if (!e.id || typeof e.id !== 'string') errors.push(`${p}.id missing`);
    else if (ids.has(e.id)) errors.push(`${p}.id "${e.id}" is duplicated`);
    else ids.add(e.id);
    if (typeof e.maxParticles !== 'number' || e.maxParticles < 1 || !Number.isFinite(e.maxParticles)) errors.push(`${p}.maxParticles must be >= 1`);
    if (typeof e.rate !== 'number' || e.rate < 0 || !Number.isFinite(e.rate)) errors.push(`${p}.rate must be >= 0`);
    validRange(e.life, `${p}.life`);
    validRange(e.speed, `${p}.speed`);
    if (!e.size || !Array.isArray(e.size.keys) || e.size.keys.length === 0) errors.push(`${p}.size.keys must be non-empty`);
    if (!e.opacity || !Array.isArray(e.opacity.keys) || e.opacity.keys.length === 0) errors.push(`${p}.opacity.keys must be non-empty`);
    if (!e.color || !Array.isArray(e.color.stops) || e.color.stops.length === 0) errors.push(`${p}.color.stops must be non-empty`);
    if (!e.shape || typeof e.shape.kind !== 'string') errors.push(`${p}.shape.kind missing`);
    if (!e.look || typeof e.look.kind !== 'string') errors.push(`${p}.look.kind missing`);
    if (!Array.isArray(e.behaviors)) errors.push(`${p}.behaviors must be an array`);
  }
  return { ok: errors.length === 0, errors };
}

/** Deterministic cost estimator used by Studio's always-visible budget meter and CI checks. */
export function estimateEffectCost(file: EffectFile, tier: EffectTier = 'high'): EffectCostEstimate {
  const b = EFFECT_TIER_BUDGETS[tier];
  const scale = file.tierScale?.[tier] ?? b.defaultScale;
  let peakParticles = 0;
  let drawCalls = 0;
  let lights = 0;
  let subEmitDepthRisk = false;
  for (const e of file.emitters) {
    if (!e.enabled) continue;
    const cap = Math.max(1, Math.min(Math.round(e.maxParticles * scale), b.maxParticles));
    peakParticles += cap;
    drawCalls += e.look.kind === 'ribbon' ? 1 : 1;
    if (e.light) lights++;
    for (const beh of e.behaviors) {
      if (beh.enabled !== false && beh.kind === 'sub_emit' && beh.effectId === file.id) subEmitDepthRisk = true;
    }
  }
  // 64 B state per particle on GPU (pos4, vel4, col4, meta4) + estimated fill/sim cost.
  const estimatedBytes = peakParticles * 64;
  const estimatedMs = +(0.08 + peakParticles / 120_000 + drawCalls * 0.04).toFixed(3);
  return {
    tier,
    peakParticles,
    drawCalls,
    estimatedBytes,
    estimatedMs,
    lights,
    subEmitDepthRisk,
    withinBudget: peakParticles <= b.maxParticles && drawCalls <= b.maxDraws && estimatedMs <= b.targetMs,
  };
}

/** Serialize an `EffectFile` cleanly to deterministic formatted JSON. */
export function serializeEffectFile(file: EffectFile): string {
  return JSON.stringify(file, null, 2);
}

/** Parse and validate JSON text into an `EffectFile` (throws on invalid input). */
export function parseEffectFile(json: string): EffectFile {
  const parsed = JSON.parse(json) as unknown;
  const v = validateEffectFile(parsed);
  if (!v.ok) throw new Error(`Invalid effect file: ${v.errors.join('; ')}`);
  return parsed as EffectFile;
}

/** Bake a `LifeCurve` into a fixed-length LUT array for GPU uniform/buffer upload. */
export function bakeLifeCurve(curve: LifeCurve | undefined, samples = 16, fallback = 1): Float32Array {
  const out = new Float32Array(samples);
  for (let i = 0; i < samples; i++) out[i] = sampleLifeCurve(curve, samples > 1 ? i / (samples - 1) : 0, fallback);
  return out;
}

/** Bake a `ColorCurve` into an RGBA `samples × 4` float LUT (`a` = opacity curve) for GPU upload. */
export function bakeColorOpacityLut(color: ColorCurve, opacity: LifeCurve, samples = 16): Float32Array {
  const out = new Float32Array(samples * 4);
  const rgb: [number, number, number] = [1, 1, 1];
  for (let i = 0; i < samples; i++) {
    const t = samples > 1 ? i / (samples - 1) : 0;
    sampleColorCurve(color, t, rgb);
    out[i * 4] = rgb[0];
    out[i * 4 + 1] = rgb[1];
    out[i * 4 + 2] = rgb[2];
    out[i * 4 + 3] = sampleLifeCurve(opacity, t, 1);
  }
  return out;
}
