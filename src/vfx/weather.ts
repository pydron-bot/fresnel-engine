/**
 * Dynamic Weather & Precipitation System (`WeatherSystem`) for Fresnel Engine:
 *  - Modes: 'clear' | 'rain' | 'storm' | 'snow' with smooth wetness & intensity transitions
 *  - Camera-wrapped toroidal rain streaks and snow flurries (1 instanced draw call each)
 *  - Procedural storm lightning flash timer & shared `wetness` / `snowCover` scalars for wet / snowy ground shaders
 *  - WebGPU/TSL: rain streaks are camera-facing instanced quads stretched along the wind-slanted fall direction
 *    (`MeshBasicNodeMaterial`, fading towards the tail); snow is a `PointSpriteCloud` with world-space flake size.
 */
import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, clamp, cross, exp, float, Fn, length, max, min, mix, normalize, positionGeometry, positionWorld, select, smoothstep, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { SeededRandom } from '../core/random';
import { billboardCorner, PointSpriteCloud } from './particles';
import { keepSceneVelocity } from '../webgpu/post/velocity';
import {
  createHeadlightScatterUniforms,
  HEADLIGHT_SCATTER_MAX_ALPHA,
  HEADLIGHT_SCATTER_MAX_RGB,
  headlightScatterNode,
  MAX_SCATTER_CONES_PHONE,
  type HeadlightScatterCone,
  type HeadlightScatterUniforms,
} from '../webgpu/materials/roadExtras';

export type WeatherMode = 'clear' | 'rain' | 'storm' | 'snow';

/** The visible ground (x / z extent) a top-down view sees: the rain falls over it (`WeatherSystem.update`'s `ground`). */
export interface WeatherGround {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Per-frame view options for `WeatherSystem.update`. */
export interface WeatherViewOptions {
  /**
   * A top-down view's visible ground: drops fall through a box over it (margin 6 m) from `clamp(camera y − 4, 6,
   * 26)` m to the road at 26 m/s, 1.3 m streaks a few pixels wide, a tenth of them splash rings popping on the
   * ground (Curbside's `Rain`); flakes drift down at 1.8 m/s as dots. Null / absent: the camera-centred box.
   */
  ground?: WeatherGround | null;
  /** 0 by day, 1 at night: the drops dim at night (they catch the lamps). */
  night?: number;
  /** The drawing buffer's height in px (streak width / flake size in the ground view). */
  heightPx?: number;
  /** The camera's vertical field of view, degrees (with `heightPx`). */
  fovDeg?: number;
}

/** Chosen once, when a `WeatherSystem` is made. */
export interface WeatherOptions {
  /** 'classic' (default) or 'fine': many shorter, thinner streaks of varied brightness, for rain seen from eye height. */
  rainStyle?: 'classic' | 'fine';
  /** Maximum active headlight cones that brighten drawn rain drops (default 2, 0 disables the scatter shader code). */
  headlightCones?: number;
  /** Split each car headlight slot into two distinct left/right headlamp cones (default false; true for cars, false for boat searchlight). */
  twinCones?: boolean;
}

/** Brightness (0.16 to 1.1, mostly faint) and length (0.45 to 0.9) for each fine drop. Not from `Math.random`, which a seeded game counts on. */
function rainVariation(drops: number): Float32Array {
  const out = new Float32Array(drops * 2);
  for (let i = 0; i < drops; i++) {
    const h1 = Math.imul((i + 1) ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
    const h2 = Math.imul(h1 ^ (h1 >>> 13), 0xc2b2ae35) >>> 0;
    out[i * 2] = 0.16 + Math.pow(((h1 ^ (h1 >>> 16)) >>> 0) / 4294967296, 1.9) * 0.94;
    out[i * 2 + 1] = 0.45 + (((h2 ^ (h2 >>> 16)) >>> 0) / 4294967296) * 0.45;
  }
  return out;
}

export class WeatherSystem {
  mode: WeatherMode = 'clear';
  rainIntensity = 0;
  snowIntensity = 0;
  wetness = 0;
  /** Slowly accumulating (and melting) snow cover 0..1 for ground shaders. */
  snowCover = 0;
  lightningFlash = 0;

  private readonly rainCount: number;
  private readonly rainBox = 44;
  private readonly rainHeight = 26;
  private readonly rainSeeds: Float32Array;
  /** Streak head positions (xyz per drop; w: a splash ring's radius, 0 for a streak). */
  private readonly rainPositions: Float32Array;
  /** Streak width (m) and colour; the drops' fall phase seeds (ground view). */
  private readonly uRainWidth = uniform(0.024);
  /** Ground view: streak width per metre from the eye (a constant ~2 px on screen, near drops or far). */
  private readonly uRainPx = uniform(0);
  private readonly uRainColor = uniform(new THREE.Color(0.8, 0.88, 1.0));
  private readonly rainPhase: Float32Array;
  private readonly rainAttr: THREE.InstancedBufferAttribute;
  private readonly rainGeo: THREE.BufferGeometry;
  private readonly rainMat: THREE.MeshBasicNodeMaterial;
  private readonly uRainOpacity = uniform(0);
  /** Streak vector head → tail: (−slantX, −length, −slantZ). */
  private readonly uRainStreak = uniform(new THREE.Vector3(0, -1, 0));
  /** Instanced camera-facing rain streak quads. */
  readonly rainMesh: THREE.InstancedMesh;

  private readonly snowCount: number;
  private readonly snowSeeds: Float32Array;
  private readonly snowPositions: Float32Array;
  private readonly snow: PointSpriteCloud;
  /** Instanced camera-facing snow-flake sprites. */
  readonly snowMesh: THREE.InstancedMesh;

  /** v6.6.2: drops and flakes drawn ({@link setDensity}), of the pool's `rainDrops` / `snowFlakes`. */
  private rainActive: number;
  private snowActive: number;
  private lightningTimer = 5.0;
  private simTime = 0;
  private driftX = 0;
  private driftZ = 0;
  private rainFall = 0;
  /** Set by {@link drive}: an outside weather cycle owns the intensities (the mode's easing is skipped). */
  private driven = false;

  private readonly fine: boolean;
  private readonly twinCones: boolean;
  private readonly scatter: HeadlightScatterUniforms | null;

  constructor(scene: THREE.Scene, rainDrops = 480, snowFlakes = 360, opts: WeatherOptions = {}) {
    const fine = (this.fine = opts.rainStyle === 'fine');
    this.twinCones = !!opts.twinCones;
    const coneCap = opts.headlightCones ?? MAX_SCATTER_CONES_PHONE;
    this.scatter = coneCap > 0 ? createHeadlightScatterUniforms(coneCap) : null;
    // Drops and flakes start in the same places each time: a picture of the rain can be taken again.
    const random = new SeededRandom();
    this.rainCount = rainDrops;
    this.rainSeeds = new Float32Array(rainDrops * 3);
    this.rainPositions = new Float32Array(rainDrops * 4);
    this.rainPhase = new Float32Array(rainDrops);
    for (let i = 0; i < rainDrops; i++) {
      this.rainSeeds[i * 3] = (random.next() - 0.5) * this.rainBox;
      this.rainSeeds[i * 3 + 1] = random.next() * this.rainHeight;
      this.rainSeeds[i * 3 + 2] = (random.next() - 0.5) * this.rainBox;
      this.rainPhase[i] = random.next();
    }
    this.rainGeo = new THREE.PlaneGeometry(1, 1);
    this.rainAttr = new THREE.InstancedBufferAttribute(this.rainPositions, 4).setUsage(THREE.DynamicDrawUsage);
    this.rainGeo.setAttribute('aRainHead', this.rainAttr);
    if (fine) this.rainGeo.setAttribute('aRainVar', new THREE.InstancedBufferAttribute(rainVariation(rainDrops), 2));
    this.rainMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.rainMat.name = 'rain streaks';
    // Camera-facing streaks & ground splash rings need only one transparent pass instead of splitting BackSide/FrontSide.
    this.rainMat.forceSinglePass = true;
    keepSceneVelocity(this.rainMat);
    this.rainMat.lights = false;
    this.rainMat.fog = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const head = attribute<'vec4'>('aRainHead', 'vec4') as any;
    /** Each drop's own brightness and length. */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rainVar = fine ? (attribute<'vec2'>('aRainVar', 'vec2') as any) : null;
    const streak = this.uRainStreak;
    const opacity = this.uRainOpacity;
    const t = positionGeometry.y.add(0.5); // 0 tail … 1 head
    const ringR = head.w;
    this.rainMat.positionNode = Fn(() => {
      // Point along the streak (tail → head), widened along the camera's right axis.
      const trail = streak.mul(float(1).sub(t));
      const along = head.xyz.add(rainVar ? trail.mul(rainVar.y) : trail);
      // Widened across the streak as seen (seen end-on from above, a streak along the camera's right would vanish).
      const across = normalize(cross(streak, cameraPosition.sub(along)).add(billboardCorner(vec3(0, 0, 0), vec2(1e-3, 0))));
      const away = length(cameraPosition.sub(along));
      // Near drops get no wider than three or four pixels, or they'd be planks. Twin-cone rain uses razor-thin streaks.
      const width = fine
        ? clamp(away.mul(0.00145), 0.0065, 0.028)
        : this.twinCones
          ? min(this.uRainWidth, away.mul(0.0024)).add(this.uRainPx.mul(away))
          : min(this.uRainWidth, away.mul(0.0044)).add(this.uRainPx.mul(away));
      const drop = along.add(across.mul(positionGeometry.x.mul(width)));
      // A splash ring: the quad flat on the ground round it.
      const ring = head.xyz.add((vec3 as any)(positionGeometry.x.mul(ringR).mul(2), 0, positionGeometry.y.mul(ringR).mul(-2))); // eslint-disable-line @typescript-eslint/no-explicit-any
      return select(ringR.greaterThan(0), ring, drop);
    })();
    this.rainMat.colorNode = Fn(() => {
      const across = abs(uv().x.mul(2).sub(1));
      // A drop right at the lens would be a white bar across the picture: it fades out over the last few metres.
      const clear = smoothstep(fine ? 3.5 : 1, fine ? 9 : 4, length(cameraPosition.sub(positionWorld)));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const streakA: any = rainVar
        ? smoothstep(0, 0.65, float(1).sub(across)).mul(smoothstep(0, 0.28, t)).mul(mix(float(0.2), float(1.15), t)).mul(opacity).mul(clear).mul(rainVar.x)
        : float(1).sub(across).mul(mix(float(0.15), float(2.0), t)).mul(opacity).mul(clear);
      // Thin, faint and fading as it grows (0.06 → 0.27 m): big white rings read as bubbles at night.
      const r = length(uv().mul(2).sub(1));
      const k = r.sub(0.75).mul(9);
      const fade = float(1).sub(ringR.sub(0.06).div(0.21)).clamp(0, 1);
      const ringA = exp(k.mul(k).negate()).mul(fade).mul(0.33).mul(opacity.mul(2.2));
      const baseA = select(ringR.greaterThan(0), ringA, streakA);
      if (!this.scatter) return vec4(this.uRainColor, baseA);
      const lit = headlightScatterNode(positionWorld, this.scatter, { twinHalfWidth: this.twinCones ? 0.78 : 0 });
      const litCore = float(1).sub(across).mul(mix(float(0.32), float(1.0), t));
      const nearFade = smoothstep(0.5, 2.4, length(cameraPosition.sub(positionWorld)));
      if (this.twinCones) {
        // Keep unlit night drops nearly lost in the dark so only drops inside the twin headlight beams blaze brightly.
        const darkMul = mix(float(1.0), float(0.12), clamp(this.scatter.uGain, 0.0, 1.0));
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const dimBaseA: any = select(ringR.greaterThan(0), ringA, streakA.mul(darkMul));
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const litBoostA: any = litCore.mul(lit.boost).mul(max(float(0.75), opacity.mul(3.2))).mul(nearFade);
        const amb = vec3(this.uRainColor.r, this.uRainColor.g, this.uRainColor.b);
        const rgb = min(amb.mul(darkMul).add(lit.rgb.mul(2.35)), vec3(HEADLIGHT_SCATTER_MAX_RGB + 0.55));
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const litA: any = min(max(dimBaseA, litBoostA), float(HEADLIGHT_SCATTER_MAX_ALPHA));
        return vec4(rgb, select(lit.boost.greaterThan(0.001), litA, dimBaseA));
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const litBoostA: any = litCore.mul(lit.boost).mul(opacity.mul(3.4)).mul(nearFade);
      const rgb = min(vec3(this.uRainColor.r, this.uRainColor.g, this.uRainColor.b).add(lit.rgb.mul(2.15)), vec3(HEADLIGHT_SCATTER_MAX_RGB + 0.45));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const litA: any = min(max(baseA, litBoostA), float(HEADLIGHT_SCATTER_MAX_ALPHA));
      return vec4(rgb, select(lit.boost.greaterThan(0.001), litA, baseA));
    })();
    this.rainMesh = new THREE.InstancedMesh(this.rainGeo, this.rainMat, rainDrops);
    this.rainMesh.name = 'rain';
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;

    this.snowCount = snowFlakes;
    this.snowSeeds = new Float32Array(snowFlakes * 3);
    for (let i = 0; i < snowFlakes; i++) {
      this.snowSeeds[i * 3] = (random.next() - 0.5) * this.rainBox;
      this.snowSeeds[i * 3 + 1] = random.next() * this.rainHeight;
      this.snowSeeds[i * 3 + 2] = (random.next() - 0.5) * this.rainBox;
    }
    this.snow = new PointSpriteCloud(Math.max(1, snowFlakes), { color: 0xeff6ff, size: 0.075, opacity: 0 });
    this.snowPositions = this.snow.positions;
    this.snowMesh = this.snow.mesh;
    this.snowMesh.name = 'snow';
    this.snowMesh.visible = false;

    this.rainActive = rainDrops;
    this.snowActive = snowFlakes;
    scene.add(this.rainMesh, this.snowMesh);
  }

  /** v6.6.2: draw this share (0..1) of the pool's rain drops and snow flakes (a quality tier's weather). */
  setDensity(share: number): void {
    const k = Math.max(0, Math.min(1, share));
    this.rainActive = Math.max(1, Math.round(this.rainCount * k));
    this.snowActive = Math.max(1, Math.round(this.snowCount * k));
    this.rainMesh.count = this.rainActive;
    this.snow.count = this.snowActive;
  }

  /**
   * Brighten already-drawn rain drops inside up to `headlightCones` (default 2) headlight/searchlight cones.
   * Zero new particles and zero new draws; soft-clamped against fog + lamp-halo whiteout.
   */
  setHeadlightCones(cones: readonly HeadlightScatterCone[], options?: { gain?: number; fog?: number }): void {
    this.scatter?.setCones(cones, options);
  }

  setMode(mode: WeatherMode, instant = false): void {
    this.mode = mode;
    if (instant) {
      this.rainIntensity = mode === 'storm' ? 1.0 : mode === 'rain' ? 0.65 : 0;
      this.snowIntensity = mode === 'snow' ? 0.9 : 0;
      this.wetness = mode === 'storm' ? 1.0 : mode === 'rain' ? 0.75 : 0;
    }
  }

  /**
   * Drive the intensities from an outside weather cycle (e.g. `WeatherCycle`): how hard it rains and snows (0..1),
   * how wet the ground is and how much snow lies on it. From then on `update` only animates the drops and flakes
   * (and the storm's lightning while `mode` is 'storm'); `null` hands the intensities back to `setMode`'s easing.
   */
  drive(s: { rain: number; snow: number; wetness: number; cover: number } | null): void {
    this.driven = s !== null;
    if (!s) return;
    this.rainIntensity = s.rain;
    this.snowIntensity = s.snow;
    this.wetness = s.wetness;
    this.snowCover = s.cover;
  }

  update(dt: number, cameraPos: THREE.Vector3, windX = 1.5, windZ = 0.5, view: WeatherViewOptions = {}): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);
    this.simTime += safeDt;
    if (!this.driven) this.easeToMode(safeDt);
    // Integrate displacement so a gust after a long drive doesn't jump every drop.
    this.driftX += windX * safeDt;
    this.driftZ += windZ * safeDt;
    this.rainFall += (26 + this.rainIntensity * 10) * safeDt;

    // Storm lightning flash envelope
    if (this.mode === 'storm') {
      this.lightningTimer -= safeDt;
      if (this.lightningTimer <= 0) {
        this.lightningFlash = 1.0;
        this.lightningTimer = 4.5 + Math.random() * 6.5;
      }
    }
    this.lightningFlash = Math.max(0, this.lightningFlash - safeDt * 4.5);
    const night = view.night ?? 0;
    if (view.ground) {
      const k = 0.62 - 0.3 * night;
      this.uRainColor.value.setRGB(k * 1.25, k * 1.25 * 1.06, Math.min(1, k * 1.25 * 1.18));
      this.animateOverGround(view.ground, cameraPos, windX, windZ, view);
    } else {
      if (this.fine) {
        const k = 0.88 - 0.16 * night;
        this.uRainColor.value.setRGB(k * 0.84, k * 0.91, k);
      } else if (this.twinCones) {
        // Thin streaks nearly lost in the dark so only drops passing through headlight cones light up cleanly.
        const k = 1.0 - 0.84 * night;
        this.uRainColor.value.setRGB(0.76 * k, 0.85 * k, 0.98 * k);
      } else {
        // Dim unlit night rain so drops inside headlight / searchlight cones stand out cleanly.
        const k = 1.0 - 0.62 * night;
        this.uRainColor.value.setRGB(0.76 * k, 0.85 * k, 0.98 * k);
      }
      this.uRainWidth.value = this.twinCones ? 0.014 : 0.036;
      this.uRainPx.value = 0;
      this.snow.size.value = 0.075;
      this.animate(cameraPos, windX, windZ);
    }
  }

  /** The top-down view: rain over the visible ground (see {@link WeatherViewOptions.ground}). */
  private animateOverGround(g: WeatherGround, cameraPos: THREE.Vector3, windX: number, windZ: number, view: WeatherViewOptions): void {
    const margin = 6;
    const bx = g.minX - margin;
    const bz = g.minZ - margin;
    const bw = g.maxX - g.minX + margin * 2;
    const bd = g.maxZ - g.minZ + margin * 2;
    const top = Math.max(6, Math.min(26, cameraPos.y - 4));
    // A pixel at the ground's distance, m (streaks ~2 px wide, flakes ~5 px).
    const px = (2 * Math.tan(((view.fovDeg ?? 40) * Math.PI) / 360) * Math.max(4, cameraPos.y)) / Math.max(240, view.heightPx ?? 720);
    const wrap = (v: number, o: number, span: number) => o + (((v - o) % span) + span) % span;
    const t = this.simTime;
    if (this.rainIntensity > 0.01) {
      this.rainMesh.visible = true;
      this.uRainOpacity.value = 0.42 * Math.min(1, this.rainIntensity * 1.4);
      // ~2.2 px wide whatever the drop's distance (`px` is a pixel at the ground's distance).
      this.uRainWidth.value = 0;
      this.uRainPx.value = (px * 2.2) / Math.max(4, cameraPos.y);
      // Fewer drops when light (the original's count follows the intensity).
      const n = Math.max(1, Math.min(this.rainActive, Math.ceil(this.rainActive * Math.min(1, this.rainIntensity))));
      this.rainMesh.count = n;
      for (let i = 0; i < n; i++) {
        const sx = this.rainSeeds[i * 3] / this.rainBox + 0.5;
        const sy = this.rainSeeds[i * 3 + 1] / this.rainHeight;
        const sz = this.rainSeeds[i * 3 + 2] / this.rainBox + 0.5;
        const b = i * 4;
        if (i % 10 === 3) {
          // A splash ring popping somewhere new every 0.32–0.57 s.
          const period = 0.32 + sz * 0.25;
          const ph = t / period + this.rainPhase[i] * 17;
          const cycle = Math.floor(ph);
          const k = ph - cycle;
          this.rainPositions[b] = bx + hash01(cycle * 12.9898 + sy * 78.233) * bw;
          this.rainPositions[b + 1] = 0.06;
          this.rainPositions[b + 2] = bz + hash01(cycle * 39.3468 + sx * 11.135) * bd;
          this.rainPositions[b + 3] = 0.06 + k * 0.21;
          continue;
        }
        const fall = (top / 26) * (0.85 + sz * 0.3);
        const phase = (t / fall + this.rainPhase[i] * 9.7) % 1;
        const air = phase * fall;
        this.rainPositions[b] = wrap(sx * bw + windX * air, bx, bw);
        this.rainPositions[b + 1] = top * (1 - phase);
        this.rainPositions[b + 2] = wrap(sy * bd + windZ * air, bz, bd);
        this.rainPositions[b + 3] = 0;
      }
      // Head → tail: where the drop was 0.05 s ago (1.3 m up, back against the wind).
      this.uRainStreak.value.set(-windX * 0.05, 26 * 0.05, -windZ * 0.05);
      this.rainAttr.needsUpdate = true;
    } else {
      this.rainMesh.visible = false;
    }
    if (this.snowIntensity > 0.01) {
      this.snowMesh.visible = true;
      this.snow.opacity.value = 0.85 * Math.min(1, this.snowIntensity * 1.2);
      this.snow.size.value = px * 5.5;
      const n = Math.max(1, Math.min(this.snowActive, Math.ceil(this.snowActive * Math.min(1, this.snowIntensity))));
      this.snow.count = n;
      for (let i = 0; i < n; i++) {
        const sx = this.snowSeeds[i * 3] / this.rainBox + 0.5;
        const sy = this.snowSeeds[i * 3 + 1] / this.rainHeight;
        const sz = this.snowSeeds[i * 3 + 2] / this.rainBox + 0.5;
        const fall = (top / 1.8) * (0.8 + sz * 0.4);
        const phase = (t / fall + sz * 9.7) % 1;
        const air = phase * fall;
        const sway = Math.sin(t * (0.9 + sy) + sx * 40) * 0.7;
        this.snowPositions[i * 3] = wrap(sx * bw + windX * 0.35 * air + sway, bx, bw);
        this.snowPositions[i * 3 + 1] = top * (1 - phase);
        this.snowPositions[i * 3 + 2] = wrap(sy * bd + windZ * 0.35 * air + sway * 0.5, bz, bd);
      }
      this.snow.commit();
    } else {
      this.snowMesh.visible = false;
    }
  }

  private easeToMode(safeDt: number): void {
    const targetRain = this.mode === 'storm' ? 1.0 : this.mode === 'rain' ? 0.65 : 0;
    const targetSnow = this.mode === 'snow' ? 0.9 : 0;
    const targetWet = this.mode === 'storm' ? 1.0 : this.mode === 'rain' ? 0.8 : 0;

    this.rainIntensity += (targetRain - this.rainIntensity) * Math.min(1, safeDt * 2.2);
    this.snowIntensity += (targetSnow - this.snowIntensity) * Math.min(1, safeDt * 2.2);
    this.wetness += (targetWet - this.wetness) * Math.min(1, safeDt * (targetWet > this.wetness ? 0.65 : 0.25));
    const targetCover = this.mode === 'snow' ? 1 : 0;
    this.snowCover += (targetCover - this.snowCover) * Math.min(1, safeDt * (targetCover > this.snowCover ? 0.12 : 0.2));
  }

  private animate(cameraPos: THREE.Vector3, windX: number, windZ: number): void {
    const { fine } = this;
    const half = this.rainBox * 0.5;
    const wrap = (v: number, center: number, span: number) => {
      let d = (v - center) % span;
      if (d < -span * 0.5) d += span;
      if (d > span * 0.5) d -= span;
      return center + d;
    };

    if (this.rainIntensity > 0.02) {
      this.rainMesh.visible = true;
      this.rainMesh.count = this.rainActive;
      this.snow.count = this.snowActive;
      this.uRainOpacity.value = (fine ? 0.44 : 0.36) * this.rainIntensity;
      const slantX = windX * (fine ? 0.045 : 0.14);
      const slantZ = windZ * (fine ? 0.045 : 0.14);
      const len = fine ? 0.16 + this.rainIntensity * 0.14 : 0.82 + this.rainIntensity * 0.42;
      const box = fine ? 28 : this.twinCones ? 26 : this.rainBox;
      const height = fine ? 15 : this.twinCones ? 12 : this.rainHeight;
      const useConeBox = this.twinCones && this.scatter && this.scatter.uGain.value > 0.01;
      const c0p = useConeBox ? this.scatter!.uPosRange[0].value : null;
      const c0d = useConeBox ? this.scatter!.uDirCos[0].value : null;
      const anchorX = c0p && c0d && c0p.w > 0 ? c0p.x + c0d.x * 10 : cameraPos.x;
      const anchorZ = c0p && c0d && c0p.w > 0 ? c0p.z + c0d.z * 10 : cameraPos.z;
      const yMin = fine
        ? cameraPos.y - 3.5
        : c0p && c0p.w > 0
          ? Math.max(-0.2, c0p.y - 1.2)
          : cameraPos.y - 4.2;
      const seedScale = box / this.rainBox;
      const yScale = height / this.rainHeight;

      for (let i = 0; i < this.rainActive; i++) {
        const sx = this.rainSeeds[i * 3] * seedScale + this.driftX * (fine ? 1.15 : 1.4);
        const sy = this.rainSeeds[i * 3 + 1] * yScale - this.rainFall * (fine ? 0.85 : 1);
        const sz = this.rainSeeds[i * 3 + 2] * seedScale + this.driftZ * (fine ? 1.15 : 1.4);
        const x = wrap(sx, anchorX, box);
        const z = wrap(sz, anchorZ, box);
        let y = (sy - yMin) % height;
        if (y < 0) y += height;
        y += yMin;

        const b = i * 4;
        this.rainPositions[b] = x;
        this.rainPositions[b + 1] = y;
        this.rainPositions[b + 2] = z;
        this.rainPositions[b + 3] = 0;
      }
      this.uRainStreak.value.set(-slantX, -len, -slantZ);
      this.rainAttr.needsUpdate = true;
    } else {
      this.rainMesh.visible = false;
    }

    if (this.snowIntensity > 0.02) {
      this.snowMesh.visible = true;
      this.snow.count = this.snowActive;
      this.snow.opacity.value = 0.85 * this.snowIntensity;
      const yMin = cameraPos.y - 6;
      for (let i = 0; i < this.snowActive; i++) {
        const sx = this.snowSeeds[i * 3] + this.driftX * 0.65 + Math.sin(this.simTime * 1.5 + i) * 0.8;
        const sy = this.snowSeeds[i * 3 + 1] - this.simTime * 2.4;
        const sz = this.snowSeeds[i * 3 + 2] + this.driftZ * 0.65 + Math.cos(this.simTime * 1.2 + i * 0.7) * 0.8;
        const x = wrap(sx, cameraPos.x, half * 2);
        const z = wrap(sz, cameraPos.z, half * 2);
        let y = (sy - yMin) % this.rainHeight;
        if (y < 0) y += this.rainHeight;
        y += yMin;

        this.snowPositions[i * 3] = x;
        this.snowPositions[i * 3 + 1] = y;
        this.snowPositions[i * 3 + 2] = z;
      }
      this.snow.commit();
    } else {
      this.snowMesh.visible = false;
    }
  }

  dispose(): void {
    this.rainMesh.removeFromParent();
    this.rainGeo.dispose();
    this.rainMat.dispose();
    this.snow.dispose();
  }
}

/** `fract(sin(n) * 43758.5453)` (Curbside's splash-ring placement hash). */
function hash01(n: number): number {
  const v = Math.sin(n) * 43758.5453;
  return v - Math.floor(v);
}
