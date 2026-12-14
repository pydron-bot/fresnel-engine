/**
 * Dynamic Weather & Precipitation System (`WeatherSystem`) for Fresnel Engine:
 *  - Modes: 'clear' | 'rain' | 'storm' | 'snow' with smooth wetness & intensity transitions
 *  - Camera-wrapped toroidal rain streaks and snow flurries (1 instanced draw call each)
 *  - Procedural storm lightning flash timer & shared `wetness` / `snowCover` scalars for wet / snowy ground shaders
 *  - WebGPU/TSL: rain streaks are camera-facing instanced quads stretched along the wind-slanted fall direction
 *    (`MeshBasicNodeMaterial`, fading towards the tail); snow is a `PointSpriteCloud` with world-space flake size.
 */
import * as THREE from 'three/webgpu';
import { attribute, float, Fn, mix, positionGeometry, uniform, vec2, vec4 } from 'three/tsl';
import { billboardCorner, PointSpriteCloud } from './particles';
import { keepSceneVelocity } from '../webgpu/post/velocity';

export type WeatherMode = 'clear' | 'rain' | 'storm' | 'snow';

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
  /** Streak head positions (xyz per drop). */
  private readonly rainPositions: Float32Array;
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

  constructor(scene: THREE.Scene, rainDrops = 480, snowFlakes = 360) {
    this.rainCount = rainDrops;
    this.rainSeeds = new Float32Array(rainDrops * 3);
    this.rainPositions = new Float32Array(rainDrops * 3);
    for (let i = 0; i < rainDrops; i++) {
      this.rainSeeds[i * 3] = (Math.random() - 0.5) * this.rainBox;
      this.rainSeeds[i * 3 + 1] = Math.random() * this.rainHeight;
      this.rainSeeds[i * 3 + 2] = (Math.random() - 0.5) * this.rainBox;
    }
    this.rainGeo = new THREE.PlaneGeometry(1, 1);
    this.rainAttr = new THREE.InstancedBufferAttribute(this.rainPositions, 3).setUsage(THREE.DynamicDrawUsage);
    this.rainGeo.setAttribute('aRainHead', this.rainAttr);
    this.rainMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    this.rainMat.name = 'rain streaks';
    keepSceneVelocity(this.rainMat);
    this.rainMat.lights = false;
    this.rainMat.fog = false;
    const head = attribute<'vec3'>('aRainHead', 'vec3');
    const streak = this.uRainStreak;
    const opacity = this.uRainOpacity;
    const t = positionGeometry.y.add(0.5); // 0 tail … 1 head
    this.rainMat.positionNode = Fn(() => {
      // Point along the streak (tail → head), widened along the camera's right axis.
      const along = head.add(streak.mul(float(1).sub(t)));
      return billboardCorner(along, vec2(positionGeometry.x.mul(0.024), 0));
    })();
    this.rainMat.colorNode = vec4(0.8, 0.88, 1.0, mix(float(0.15), float(2.0), t).mul(opacity));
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

  setMode(mode: WeatherMode, instant = false): void {
    this.mode = mode;
    if (instant) {
      this.rainIntensity = mode === 'storm' ? 1.0 : mode === 'rain' ? 0.65 : 0;
      this.snowIntensity = mode === 'snow' ? 0.9 : 0;
      this.wetness = mode === 'storm' ? 1.0 : mode === 'rain' ? 0.75 : 0;
    }
  }

  update(dt: number, cameraPos: THREE.Vector3, windX = 1.5, windZ = 0.5): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    this.simTime += safeDt;

    const targetRain = this.mode === 'storm' ? 1.0 : this.mode === 'rain' ? 0.65 : 0;
    const targetSnow = this.mode === 'snow' ? 0.9 : 0;
    const targetWet = this.mode === 'storm' ? 1.0 : this.mode === 'rain' ? 0.8 : 0;

    this.rainIntensity += (targetRain - this.rainIntensity) * Math.min(1, safeDt * 2.2);
    this.snowIntensity += (targetSnow - this.snowIntensity) * Math.min(1, safeDt * 2.2);
    this.wetness += (targetWet - this.wetness) * Math.min(1, safeDt * (targetWet > this.wetness ? 0.65 : 0.25));
    const targetCover = this.mode === 'snow' ? 1 : 0;
    this.snowCover += (targetCover - this.snowCover) * Math.min(1, safeDt * (targetCover > this.snowCover ? 0.12 : 0.2));

    // Storm lightning flash envelope
    if (this.mode === 'storm') {
      this.lightningTimer -= safeDt;
      if (this.lightningTimer <= 0) {
        this.lightningFlash = 1.0;
        this.lightningTimer = 4.5 + Math.random() * 6.5;
      }
    }
    this.lightningFlash = Math.max(0, this.lightningFlash - safeDt * 4.5);

    const half = this.rainBox * 0.5;
    const wrap = (v: number, center: number, span: number) => {
      let d = (v - center) % span;
      if (d < -span * 0.5) d += span;
      if (d > span * 0.5) d -= span;
      return center + d;
    };

    if (this.rainIntensity > 0.02) {
      this.rainMesh.visible = true;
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

        const b = i * 3;
        this.rainPositions[b] = x;
        this.rainPositions[b + 1] = y;
        this.rainPositions[b + 2] = z;
      }
      this.uRainStreak.value.set(-slantX, -len, -slantZ);
      this.rainAttr.needsUpdate = true;
    } else {
      this.rainMesh.visible = false;
    }

    if (this.snowIntensity > 0.02) {
      this.snowMesh.visible = true;
      this.snow.opacity.value = 0.85 * this.snowIntensity;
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
