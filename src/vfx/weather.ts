/**
 * Dynamic Weather & Precipitation System (`WeatherSystem`) for Fresnel Engine:
 *  - Modes: 'clear' | 'rain' | 'storm' | 'snow' with smooth wetness & intensity transitions
 *  - Camera-wrapped toroidal rain streaks and snow flurries (1 instanced draw call each)
 *  - Procedural storm lightning flash timer & shared `wetness` / `snowCover` scalars for wet / snowy ground shaders
 *  - WebGPU/TSL: rain streaks are camera-facing instanced quads stretched along the wind-slanted fall direction
 *    (`MeshBasicNodeMaterial`, fading towards the tail); snow is one instanced batch of soft dots: over a top-down
 *    view's ground the original's screen-sized flakes (1.6–3.8 px radius at 720 p, fading in and out of their fall),
 *    else world-sized (7.5 cm) round the camera.
 */
import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, cross, Discard, exp, float, Fn, length, mix, normalize, positionGeometry, select, smoothstep, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { billboardCorner } from './particles';
import { keepSceneVelocity } from '../webgpu/post/velocity';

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
  private readonly snow: SnowFlakes;
  /** Instanced camera-facing snow-flake sprites. */
  readonly snowMesh: THREE.InstancedMesh;

  /** v6.6.2: drops and flakes drawn ({@link setDensity}), of the pool's `rainDrops` / `snowFlakes`. */
  private rainActive: number;
  private snowActive: number;
  private lightningTimer = 5.0;
  private simTime = 0;
  /** Set by {@link drive}: an outside weather cycle owns the intensities (the mode's easing is skipped). */
  private driven = false;

  constructor(scene: THREE.Scene, rainDrops = 480, snowFlakes = 360) {
    this.rainCount = rainDrops;
    this.rainSeeds = new Float32Array(rainDrops * 3);
    this.rainPositions = new Float32Array(rainDrops * 4);
    this.rainPhase = new Float32Array(rainDrops);
    for (let i = 0; i < rainDrops; i++) {
      this.rainSeeds[i * 3] = (Math.random() - 0.5) * this.rainBox;
      this.rainSeeds[i * 3 + 1] = Math.random() * this.rainHeight;
      this.rainSeeds[i * 3 + 2] = (Math.random() - 0.5) * this.rainBox;
      this.rainPhase[i] = Math.random();
    }
    this.rainGeo = new THREE.PlaneGeometry(1, 1);
    this.rainAttr = new THREE.InstancedBufferAttribute(this.rainPositions, 4).setUsage(THREE.DynamicDrawUsage);
    this.rainGeo.setAttribute('aRainHead', this.rainAttr);
    this.rainMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.rainMat.name = 'rain streaks';
    keepSceneVelocity(this.rainMat);
    this.rainMat.lights = false;
    this.rainMat.fog = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const head = attribute<'vec4'>('aRainHead', 'vec4') as any;
    const streak = this.uRainStreak;
    const opacity = this.uRainOpacity;
    const t = positionGeometry.y.add(0.5); // 0 tail … 1 head
    const ringR = head.w;
    this.rainMat.positionNode = Fn(() => {
      // Point along the streak (tail → head), widened along the camera's right axis.
      const along = head.xyz.add(streak.mul(float(1).sub(t)));
      // Widened across the streak as seen (seen end-on from above, a streak along the camera's right would vanish).
      const across = normalize(cross(streak, cameraPosition.sub(along)).add(billboardCorner(vec3(0, 0, 0), vec2(1e-3, 0))));
      const width = this.uRainWidth.add(this.uRainPx.mul(length(cameraPosition.sub(along))));
      const drop = along.add(across.mul(positionGeometry.x.mul(width)));
      // A splash ring: the quad flat on the ground round it.
      const ring = head.xyz.add((vec3 as any)(positionGeometry.x.mul(ringR).mul(2), 0, positionGeometry.y.mul(ringR).mul(-2))); // eslint-disable-line @typescript-eslint/no-explicit-any
      return select(ringR.greaterThan(0), ring, drop);
    })();
    this.rainMat.colorNode = Fn(() => {
      const across = abs(uv().x.mul(2).sub(1));
      const streakA = float(1).sub(across).mul(mix(float(0.15), float(2.0), t)).mul(opacity);
      // Thin, faint and fading as it grows (0.06 → 0.27 m): big white rings read as bubbles at night.
      const r = length(uv().mul(2).sub(1));
      const k = r.sub(0.75).mul(9);
      const fade = float(1).sub(ringR.sub(0.06).div(0.21)).clamp(0, 1);
      const ringA = exp(k.mul(k).negate()).mul(fade).mul(0.33).mul(opacity.mul(2.2));
      return vec4(this.uRainColor, select(ringR.greaterThan(0), ringA, streakA));
    })();
    this.rainMesh = new THREE.InstancedMesh(this.rainGeo, this.rainMat, rainDrops);
    this.rainMesh.name = 'rain';
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;

    this.snowCount = snowFlakes;
    this.snowSeeds = new Float32Array(snowFlakes * 3);
    for (let i = 0; i < snowFlakes; i++) {
      this.snowSeeds[i * 3] = (Math.random() - 0.5) * this.rainBox;
      this.snowSeeds[i * 3 + 1] = Math.random() * this.rainHeight;
      this.snowSeeds[i * 3 + 2] = (Math.random() - 0.5) * this.rainBox;
    }
    this.snow = new SnowFlakes(Math.max(1, snowFlakes));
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
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    this.simTime += safeDt;
    if (!this.driven) this.easeToMode(safeDt);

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
      this.uRainColor.value.setRGB(0.8, 0.88, 1.0);
      this.uRainWidth.value = 0.024;
      this.uRainPx.value = 0;
      this.snow.size.value = 0.075;
      this.snow.pixel.value = 0;
      this.snow.color.value.setRGB(0.94, 0.96, 1);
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
      // The original's flakes: a dot 1.6–3.8 px in radius at 720 p (scaled with the buffer, not under 620 p), grey-white
      // dimming at night, fading in at the top of its fall and out at the bottom; the intensity sets how many fall.
      this.snow.opacity.value = 0.85;
      const h = Math.max(240, view.heightPx ?? 720);
      this.snow.pixel.value = ((2 * Math.tan(((view.fovDeg ?? 40) * Math.PI) / 360)) / h) * (Math.max(h, 620) / 720);
      const kc = 0.95 - 0.35 * (view.night ?? 0);
      this.snow.color.value.setRGB(kc, kc * 1.02, Math.min(1, kc * 1.06));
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
        const f = i * 4;
        this.snowPositions[f] = wrap(sx * bw + windX * 0.35 * air + sway, bx, bw);
        this.snowPositions[f + 1] = top * (1 - phase);
        this.snowPositions[f + 2] = wrap(sy * bd + windZ * 0.35 * air + sway * 0.5, bz, bd);
        this.snowPositions[f + 3] = smoothstep01(0, 0.06, phase) * (1 - smoothstep01(0.94, 1, phase)) * (0.6 + 0.4 * sx);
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
      this.uRainOpacity.value = 0.36 * this.rainIntensity;
      const fall = 26 + this.rainIntensity * 10;
      const slantX = windX * 0.14;
      const slantZ = windZ * 0.14;
      const len = 0.72 + this.rainIntensity * 0.35;
      const yMin = cameraPos.y - 6;

      for (let i = 0; i < this.rainActive; i++) {
        const sx = this.rainSeeds[i * 3] + this.simTime * windX * 1.4;
        const sy = this.rainSeeds[i * 3 + 1] - this.simTime * fall;
        const sz = this.rainSeeds[i * 3 + 2] + this.simTime * windZ * 1.4;
        const x = wrap(sx, cameraPos.x, this.rainBox);
        const z = wrap(sz, cameraPos.z, this.rainBox);
        let y = (sy - yMin) % this.rainHeight;
        if (y < 0) y += this.rainHeight;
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
      this.snow.pixel.value = 0;
      const yMin = cameraPos.y - 6;
      for (let i = 0; i < this.snowActive; i++) {
        const sx = this.snowSeeds[i * 3] + this.simTime * (windX * 0.65) + Math.sin(this.simTime * 1.5 + i) * 0.8;
        const sy = this.snowSeeds[i * 3 + 1] - this.simTime * 2.4;
        const sz = this.snowSeeds[i * 3 + 2] + this.simTime * (windZ * 0.65) + Math.cos(this.simTime * 1.2 + i * 0.7) * 0.8;
        const x = wrap(sx, cameraPos.x, half * 2);
        const z = wrap(sz, cameraPos.z, half * 2);
        let y = (sy - yMin) % this.rainHeight;
        if (y < 0) y += this.rainHeight;
        y += yMin;

        this.snowPositions[i * 4] = x;
        this.snowPositions[i * 4 + 1] = y;
        this.snowPositions[i * 4 + 2] = z;
        this.snowPositions[i * 4 + 3] = 1;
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

function smoothstep01(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * The snow batch: camera-facing soft dots, one instanced draw. Each flake carries its place and its fade (xyz, w) and
 * a fixed radius in pixels (`1.6 + 2.2 × seed`, the original's); with `pixel` > 0 (a pixel's size at 1 m) a flake is
 * that many pixels across at any distance, else `size` m.
 */
class SnowFlakes {
  readonly mesh: THREE.InstancedMesh;
  readonly positions: Float32Array;
  readonly opacity = uniform(0);
  readonly color = uniform(new THREE.Color(0xeff6ff));
  readonly size = uniform(0.075);
  readonly pixel = uniform(0);
  private readonly attr: THREE.InstancedBufferAttribute;
  private readonly material: THREE.MeshBasicNodeMaterial;

  constructor(maxCount: number) {
    const geo = new THREE.PlaneGeometry(1, 1);
    this.positions = new Float32Array(maxCount * 4);
    this.attr = new THREE.InstancedBufferAttribute(this.positions, 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aFlake', this.attr);
    const radii = new Float32Array(maxCount);
    for (let i = 0; i < maxCount; i++) radii[i] = 1.6 + 2.2 * Math.random();
    geo.setAttribute('aFlakePx', new THREE.InstancedBufferAttribute(radii, 1));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    keepSceneVelocity(mat);
    mat.name = 'snow flakes';
    mat.lights = false;
    mat.fog = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const flake = attribute<'vec4'>('aFlake', 'vec4') as any;
    const px = attribute<'float'>('aFlakePx', 'float');
    const d = length(cameraPosition.sub(flake.xyz));
    const size = select(this.pixel.greaterThan(0), px.mul(2).mul(this.pixel).mul(d), this.size);
    mat.positionNode = billboardCorner(flake.xyz, positionGeometry.xy.mul(size));
    mat.colorNode = Fn(() => {
      const r = length(uv().mul(2).sub(1));
      const a = float(1).sub(smoothstep(0.35, 1.0, r)).mul(flake.w).mul(this.opacity);
      Discard(a.lessThan(0.004));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return vec4(this.color as any, a);
    })();
    this.material = mat;
    this.mesh = new THREE.InstancedMesh(geo, mat, maxCount);
    this.mesh.frustumCulled = false;
    this.mesh.count = maxCount;
  }

  get count(): number {
    return this.mesh.count;
  }

  set count(n: number) {
    this.mesh.count = Math.max(0, Math.min(n, this.positions.length / 4));
  }

  commit(): void {
    this.attr.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/** `fract(sin(n) * 43758.5453)` (Curbside's splash-ring placement hash). */
function hash01(n: number): number {
  const v = Math.sin(n) * 43758.5453;
  return v - Math.floor(v);
}
