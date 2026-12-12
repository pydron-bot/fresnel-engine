/**
 * Dynamic Weather & Precipitation System (`WeatherSystem`) for Fresnel Engine:
 *  - Modes: 'clear' | 'rain' | 'storm' | 'snow' with smooth wetness & intensity transitions
 *  - Camera-wrapped toroidal rain streaks (1 LineSegments draw call) and snow flurries (1 Points draw call)
 *  - Procedural storm lightning flash timer & shared `wetness` scalar for wet pavement/puddle shaders
 */
import * as THREE from 'three';

export type WeatherMode = 'clear' | 'rain' | 'storm' | 'snow';

export class WeatherSystem {
  mode: WeatherMode = 'clear';
  rainIntensity = 0;
  snowIntensity = 0;
  wetness = 0;
  lightningFlash = 0;

  private readonly rainCount: number;
  private readonly rainBox = 44;
  private readonly rainHeight = 26;
  private readonly rainSeeds: Float32Array;
  private readonly rainPositions: Float32Array;
  private readonly rainGeo: THREE.BufferGeometry;
  private readonly rainMat: THREE.LineBasicMaterial;
  readonly rainMesh: THREE.LineSegments;

  private readonly snowCount: number;
  private readonly snowSeeds: Float32Array;
  private readonly snowPositions: Float32Array;
  private readonly snowGeo: THREE.BufferGeometry;
  private readonly snowMat: THREE.PointsMaterial;
  readonly snowMesh: THREE.Points;

  private lightningTimer = 5.0;
  private simTime = 0;

  constructor(scene: THREE.Scene, rainDrops = 480, snowFlakes = 360) {
    this.rainCount = rainDrops;
    this.rainSeeds = new Float32Array(rainDrops * 3);
    this.rainPositions = new Float32Array(rainDrops * 6);
    for (let i = 0; i < rainDrops; i++) {
      this.rainSeeds[i * 3] = (Math.random() - 0.5) * this.rainBox;
      this.rainSeeds[i * 3 + 1] = Math.random() * this.rainHeight;
      this.rainSeeds[i * 3 + 2] = (Math.random() - 0.5) * this.rainBox;
    }
    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMat = new THREE.LineBasicMaterial({ color: 0xb9d7f5, transparent: true, opacity: 0, depthWrite: false });
    this.rainMesh = new THREE.LineSegments(this.rainGeo, this.rainMat);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;

    this.snowCount = snowFlakes;
    this.snowSeeds = new Float32Array(snowFlakes * 3);
    this.snowPositions = new Float32Array(snowFlakes * 3);
    for (let i = 0; i < snowFlakes; i++) {
      this.snowSeeds[i * 3] = (Math.random() - 0.5) * this.rainBox;
      this.snowSeeds[i * 3 + 1] = Math.random() * this.rainHeight;
      this.snowSeeds[i * 3 + 2] = (Math.random() - 0.5) * this.rainBox;
    }
    this.snowGeo = new THREE.BufferGeometry();
    this.snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3));
    this.snowMat = new THREE.PointsMaterial({ color: 0xeff6ff, size: 0.19, transparent: true, opacity: 0, depthWrite: false });
    this.snowMesh = new THREE.Points(this.snowGeo, this.snowMat);
    this.snowMesh.frustumCulled = false;
    this.snowMesh.visible = false;

    scene.add(this.rainMesh, this.snowMesh);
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
      this.rainMat.opacity = 0.36 * this.rainIntensity;
      const fall = 26 + this.rainIntensity * 10;
      const slantX = windX * 0.14;
      const slantZ = windZ * 0.14;
      const len = 0.72 + this.rainIntensity * 0.35;
      const yMin = cameraPos.y - 6;

      for (let i = 0; i < this.rainCount; i++) {
        const sx = this.rainSeeds[i * 3] + this.simTime * windX * 1.4;
        const sy = this.rainSeeds[i * 3 + 1] - this.simTime * fall;
        const sz = this.rainSeeds[i * 3 + 2] + this.simTime * windZ * 1.4;
        const x = wrap(sx, cameraPos.x, this.rainBox);
        const z = wrap(sz, cameraPos.z, this.rainBox);
        let y = (sy - yMin) % this.rainHeight;
        if (y < 0) y += this.rainHeight;
        y += yMin;

        const b = i * 6;
        this.rainPositions[b] = x;
        this.rainPositions[b + 1] = y;
        this.rainPositions[b + 2] = z;
        this.rainPositions[b + 3] = x - slantX;
        this.rainPositions[b + 4] = y - len;
        this.rainPositions[b + 5] = z - slantZ;
      }
      this.rainGeo.attributes.position.needsUpdate = true;
    } else {
      this.rainMesh.visible = false;
    }

    if (this.snowIntensity > 0.02) {
      this.snowMesh.visible = true;
      this.snowMat.opacity = 0.85 * this.snowIntensity;
      const yMin = cameraPos.y - 6;
      for (let i = 0; i < this.snowCount; i++) {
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
      this.snowGeo.attributes.position.needsUpdate = true;
    } else {
      this.snowMesh.visible = false;
    }
  }

  dispose(): void {
    this.rainMesh.removeFromParent();
    this.rainGeo.dispose();
    this.rainMat.dispose();
    this.snowMesh.removeFromParent();
    this.snowGeo.dispose();
    this.snowMat.dispose();
  }
}
