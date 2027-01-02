/**
 * Fresnel Engine — `EffectsSystem` (`src/vfx/effects.ts`): explosions, fire and smoke for any game, in one or two
 * draw calls whatever is burning.
 *
 * ```ts
 * const fx = new EffectsSystem({ tier: pipeline.tier, lights: new FxPointLights(scene), decals: decalSinkFrom(decals) });
 * pipeline.setLateLayer(fx);            // before pipeline.prewarm(): drawn after TAA / motion blur, before bloom
 * fx.explosions.spawn(x, y, z);         // a car going up
 * const h = fx.fires.start(x, y, z, { size: 3 });  // a burning wreck; fx.fires.stop(h) later
 * // every frame, before pipeline.render:
 * fx.setLighting(sky.sunDir, sky.sunColor, sky.skyZenith, sky.night);  fx.setWind(wx, wz);  fx.update(dt, camera);
 * ```
 *
 * It is the pipeline's **late layer** (`webgpu/post/lateLayer.ts`): its own scene, drawn after TAA and motion blur
 * (no velocity, no history: nothing smears or ghosts), composited in HDR before bloom (the fireball blooms), at a
 * resolution scale per tier, occluded by the world through scene depth (soft particles). Everything is one pooled
 * particle batch (`fxParticles.ts`): **1 draw** while anything is active on every tier (0 when idle: the late pass
 * skips itself), plus on tiers with heat haze (high, ultra) a full-screen copy of the scene colour every frame.
 * Lights and decals go through small sinks so each game keeps its own (Curbside: its analytic blast flashes and
 * decal batch; simple games: `FxPointLights`, a fixed pool of point lights that never changes the scene's light count).
 */
import * as THREE from 'three/webgpu';
import { texture } from 'three/tsl';
import type { QualityTier } from '../core/quality';
import { placeholderCloudsNode } from '../webgpu/post/clearSky';
import { placeholderDepthNode, type LateLayer } from '../webgpu/post/lateLayer';
import { ExplosionFx } from './explosions';
import { FireFx } from './fire';
import { FxParticleBatch } from './fxParticles';
import { SfxFlipbookLayer, type SfxFlipbookLayerOptions } from './sfxFlipbook';
import { SmokeFx } from './smoke';
import type { DecalSystem } from './decals';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Where effects put light: a short pulse (a blast) and per-frame lights (fires: call every frame they burn). */
export interface FxLightSink {
  /** A light that flares and fades over `seconds` (intensity in the sink's units; ~1 = a bright street lamp). */
  pulse(x: number, y: number, z: number, color: number, intensity: number, radius: number, seconds: number): void;
  /** A light for this frame only; `key` is stable per source (lets a sink keep one light per fire). */
  frameLight(x: number, y: number, z: number, color: number, intensity: number, radius: number, key: number): void;
}

/** Where effects put marks on the ground. */
export interface FxDecalSink {
  scorch(x: number, y: number, z: number, radius: number, angle: number): void;
}

/** A decal sink on the engine's `DecalSystem` ('scorch' decals, 75 s). */
export function decalSinkFrom(decals: DecalSystem): FxDecalSink {
  return {
    scorch(x, y, z, radius, angle) {
      decals.spawn({ kind: 'scorch', x, y: y + 0.04, z, width: radius * 2, length: radius * 2, angle, life: 75 });
    },
  };
}

/** Per-tier effects budget. */
export interface EffectsTierSettings {
  /** Particle pool size. */
  capacity: number;
  /** Spawn multiplier (1 = full). */
  density: number;
  /** Late-pass resolution scale. */
  resolutionScale: number;
  /** Second noise lookup in smoke and fire. */
  detail: boolean;
  /** Heat haze over fires (+1 full-screen copy of the scene colour). */
  haze: boolean;
}

export const EFFECTS_TIERS: Record<QualityTier, EffectsTierSettings> = {
  phone: { capacity: 384, density: 0.45, resolutionScale: 0.5, detail: false, haze: false },
  low: { capacity: 512, density: 0.55, resolutionScale: 0.6, detail: false, haze: false },
  medium: { capacity: 900, density: 0.75, resolutionScale: 0.75, detail: true, haze: false },
  high: { capacity: 1600, density: 1, resolutionScale: 1, detail: true, haze: true },
  ultra: { capacity: 2400, density: 1.15, resolutionScale: 1, detail: true, haze: true },
};

export interface EffectsSystemOptions {
  /** Quality tier (budget, resolution, haze); default 'high'. */
  tier?: QualityTier;
  /** Override parts of the tier's settings. */
  settings?: Partial<EffectsTierSettings>;
  lights?: FxLightSink | null;
  decals?: FxDecalSink | null;
  /** Pool sizes (defaults 16 fires, 16 smoke columns). */
  maxFires?: number;
  maxColumns?: number;
  /** Optional SFX Lab baked flipbook layer (pass `true` or options to attach into this late layer). */
  flipbooks?: boolean | Omit<SfxFlipbookLayerOptions, 'sceneDepth' | 'tier'>;
  /**
   * A depth buffer of the layer's own, for extras whose materials use `depthTest` or `depthWrite` (a solid mesh hides its
   * own far side through it). Default: only on tiers without heat haze; the built-in effects need none.
   */
  depthBuffer?: boolean;
}

export interface LateLayerExtra {
  readonly active: boolean;
  /**
   * False if it never reads `EffectsSystem.sceneColor` (or not in this frame): the chain may then leave out copying the
   * picture. Left out: it may read it, so the copy is made while the extra is active.
   */
  readonly sceneColorNeeded?: boolean;
  readonly drawCalls: number;
  update(dt: number, camera: THREE.Camera): void;
  forPrewarm(): () => void;
  /** See `LateLayer.beforeDraw`. */
  beforeDraw?(renderer: THREE.Renderer, prewarm: boolean): void;
  clear(): void;
  dispose(): void;
}

export class EffectsSystem implements LateLayer {
  readonly scene = new THREE.Scene();
  readonly sceneDepth: N = placeholderDepthNode();
  readonly sceneClouds: N = placeholderCloudsNode();
  readonly sceneColor: N | null;
  readonly needsDepthBuffer: boolean;
  readonly resolutionScale: number;
  readonly settings: EffectsTierSettings;
  readonly particles: FxParticleBatch;
  readonly flipbooks: SfxFlipbookLayer | null;
  readonly smoke: SmokeFx;
  readonly fires: FireFx;
  readonly explosions: ExplosionFx;
  private extras: LateLayerExtra[] = [];
  private readonly lighting = { sunDir: new THREE.Vector3(0.4, 0.8, 0.3).normalize(), sunColor: new THREE.Color(1, 0.95, 0.88), ambient: new THREE.Color(0.32, 0.36, 0.42) };
  private time = 0;
  /** Who waits for the layer to be compiled ahead. */
  private wanted: (() => void)[] = [];

  constructor(o: EffectsSystemOptions = {}) {
    const tier = o.tier ?? 'high';
    this.settings = { ...EFFECTS_TIERS[tier], ...(o.settings ?? {}) };
    const st = this.settings;
    this.resolutionScale = st.resolutionScale;
    this.sceneColor = st.haze ? texture(placeholderColorTexture()) : null;
    this.needsDepthBuffer = o.depthBuffer ?? !st.haze;
    this.scene.name = 'vfx: late layer';
    this.scene.matrixWorldAutoUpdate = true;
    this.particles = new FxParticleBatch({ capacity: st.capacity, sceneDepth: this.sceneDepth, sceneColor: this.sceneColor, detail: st.detail });
    this.scene.add(this.particles.mesh);
    if (o.flipbooks) {
      const fbOpts = o.flipbooks === true ? {} : o.flipbooks;
      this.flipbooks = new SfxFlipbookLayer({ ...fbOpts, tier, sceneDepth: this.sceneDepth });
      this.scene.add(this.flipbooks.group);
    } else {
      this.flipbooks = null;
    }
    const lights = o.lights ?? null;
    this.smoke = new SmokeFx(this.particles, o.maxColumns ?? 16);
    this.fires = new FireFx(this.particles, lights, o.maxFires ?? 16);
    this.explosions = new ExplosionFx(this.particles, this.smoke, lights, o.decals ?? null);
    this.smoke.density = this.fires.density = this.explosions.density = st.density;
    this.fires.haze = st.haze;
  }

  /**
   * Attach an extra late-layer effect (e.g. a volumetric hero proxy) to be updated and prewarmed with this layer. If its
   * materials use `depthTest` or `depthWrite`, make the system with `depthBuffer: true`: high and ultra have none otherwise.
   */
  addExtra(extra: LateLayerExtra, object?: THREE.Object3D): void {
    this.extras.push(extra);
    if (object) this.scene.add(object);
  }

  /** Take an extra out again (it is not disposed). */
  removeExtra(extra: LateLayerExtra): void {
    this.extras = this.extras.filter((e) => e !== extra);
  }

  /**
   * After an extra was attached in the middle of play: have what it draws with compiled beside the game, in the next
   * frame the pipeline draws, so that its first appearance doesn't hold the picture. Settles when that is done (or the
   * layer was disposed). Before `prewarm` it isn't needed.
   */
  compileAhead(): Promise<void> {
    return new Promise((resolve) => this.wanted.push(resolve));
  }

  /** `LateLayer.takeCompileAhead`. */
  takeCompileAhead(): ((ready: Promise<void>) => void) | null {
    if (this.wanted.length === 0) return null;
    const wanted = this.wanted.splice(0);
    const tell = (): void => { for (const go of wanted) go(); };
    return (ready) => void ready.then(tell, tell);
  }

  /** Anything to draw this frame (`LateLayer`). */
  get active(): boolean {
    if (this.particles.drawnCount > 0) return true;
    if (this.flipbooks && this.flipbooks.activeCount > 0) return true;
    for (const e of this.extras) if (e.active) return true;
    return false;
  }

  /** Whether anything samples `sceneColor` this frame: a live heat-haze particle, or an extra that doesn't rule it out. */
  get sceneColorNeeded(): boolean {
    if (this.particles.hazeCount > 0) return true;
    for (const e of this.extras) if (e.active && e.sceneColorNeeded !== false) return true;
    return false;
  }

  /**
   * Draw calls this layer adds to a frame while active: the batch, plus any active flipbook atlases and extras,
   * plus the scene-colour copy with haze (that copy is in the chain, so it also runs while idle; the batch does not).
   */
  get drawCalls(): number {
    let n = 1 + (this.sceneColor ? 1 : 0);
    if (this.flipbooks) n += this.flipbooks.activeDrawCalls;
    for (const e of this.extras) if (e.active) n += e.drawCalls;
    return n;
  }

  forPrewarm(): () => void {
    const undos: Array<() => void> = [this.particles.forPrewarm()];
    if (this.flipbooks) undos.push(this.flipbooks.forPrewarm());
    for (const e of this.extras) undos.push(e.forPrewarm());
    return () => {
      for (const u of undos) u();
    };
  }

  beforeDraw(renderer: THREE.Renderer, prewarm: boolean): void {
    for (const e of this.extras) if (prewarm || e.active) e.beforeDraw?.(renderer, prewarm);
  }

  /** Wind the smoke drifts with (world m/s). */
  setWind(x: number, z: number): void {
    this.particles.wind.set(x, z);
  }

  /** Rain on the fires (0..1). */
  setRain(rain: number): void {
    this.fires.rain = rain;
  }

  /**
   * Sky lighting for the smoke, e.g. from `GameSky`: `setLighting(sky.sunDir, sky.sunColor, sky.skyZenith, sky.night)`.
   * The key light is the sun by day and a dim moon at night; the ambient is the sky's colour, dimmed at night.
   */
  setLighting(sunDir: THREE.Vector3, sunColor: THREE.Color, skyColor: THREE.Color, night = 0, sunIntensity = 1): void {
    const l = this.lighting;
    l.sunDir.copy(sunDir);
    if (l.sunDir.y < 0) l.sunDir.y = -l.sunDir.y * 0.3; // the moon / last light from above, never from below
    const day = 1 - night;
    l.sunColor.copy(sunColor).multiplyScalar((0.95 * day + 0.12 * night) * sunIntensity);
    l.ambient.copy(skyColor).multiplyScalar(0.55 * day + 0.06 * night).addScalar(0.015);
  }

  /** Simulate and upload this frame (call before `pipeline.render`). */
  update(dt: number, camera: THREE.Camera): void {
    this.time += dt;
    this.explosions.update(dt);
    this.fires.update(dt);
    this.smoke.update(dt);
    this.particles.setLighting(this.lighting, camera);
    this.particles.update(dt, camera, this.time);
    this.flipbooks?.update(dt, camera);
    for (const e of this.extras) e.update(dt, camera);
  }

  /** Stop every effect now. */
  clear(): void {
    this.fires.clear();
    this.smoke.clear();
    this.particles.clear();
    this.flipbooks?.clear();
    for (const e of this.extras) e.clear();
  }

  dispose(): void {
    this.particles.dispose();
    this.flipbooks?.dispose();
    for (const e of this.extras) e.dispose();
    for (const go of this.wanted.splice(0)) go();
  }
}

function placeholderColorTexture(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint16Array(4), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  t.name = 'late layer: placeholder colour';
  t.needsUpdate = true;
  return t;
}

/**
 * A fixed pool of point lights for {@link FxLightSink} (no shadows): added to the scene once, so the scene's light
 * count — and every lit material's shader — never changes; unused lights sit at intensity 0. Pulses take the light
 * that is closest to done; frame lights are reassigned every frame. Call {@link update} once per frame, after the
 * effects update.
 */
export class FxPointLights implements FxLightSink {
  readonly lights: THREE.PointLight[];
  /** Intensity scale from sink units to the scene's (default 40: candela-ish for physically based lights). */
  scale = 40;
  private readonly pulseLeft: Float32Array;
  private readonly pulseLen: Float32Array;
  private readonly pulsePeak: Float32Array;
  private readonly pulses: number;
  private frameUsed = 0;

  constructor(scene: THREE.Scene, pulses = 2, frameLights = 2) {
    this.pulses = pulses;
    this.lights = [];
    for (let i = 0; i < pulses + frameLights; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 10, 2);
      l.castShadow = false;
      l.name = i < pulses ? 'vfx: blast light' : 'vfx: fire light';
      scene.add(l);
      this.lights.push(l);
    }
    this.pulseLeft = new Float32Array(pulses);
    this.pulseLen = new Float32Array(pulses).fill(1);
    this.pulsePeak = new Float32Array(pulses);
  }

  pulse(x: number, y: number, z: number, color: number, intensity: number, radius: number, seconds: number): void {
    let best = 0;
    for (let i = 1; i < this.pulses; i++) if (this.pulseLeft[i] / this.pulseLen[i] < this.pulseLeft[best] / this.pulseLen[best]) best = i;
    const l = this.lights[best];
    l.position.set(x, y, z);
    l.color.setHex(color);
    l.distance = radius * 2;
    this.pulseLeft[best] = seconds;
    this.pulseLen[best] = seconds;
    this.pulsePeak[best] = intensity;
  }

  frameLight(x: number, y: number, z: number, color: number, intensity: number, radius: number): void {
    const i = this.pulses + this.frameUsed;
    if (i >= this.lights.length) return;
    this.frameUsed++;
    const l = this.lights[i];
    l.position.set(x, y, z);
    l.color.setHex(color);
    l.distance = radius * 2;
    l.intensity = intensity * this.scale;
  }

  /** Fade the pulses; clear the frame lights not set this frame. */
  update(dt: number): void {
    for (let i = 0; i < this.pulses; i++) {
      const left = Math.max(0, this.pulseLeft[i] - dt);
      this.pulseLeft[i] = left;
      const t = 1 - left / this.pulseLen[i];
      // Instant rise, fast then lingering fall.
      this.lights[i].intensity = left > 0 ? this.pulsePeak[i] * this.scale * Math.pow(1 - t, 2.2) : 0;
    }
    for (let i = this.pulses + this.frameUsed; i < this.lights.length; i++) this.lights[i].intensity = 0;
    this.frameUsed = 0;
  }

  dispose(): void {
    for (const l of this.lights) l.removeFromParent();
  }
}
