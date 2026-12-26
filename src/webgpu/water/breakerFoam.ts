/**
 * Fresnel Engine — Breaking foam, Langmuir wind streaks & barrier spray (`src/webgpu/water/breakerFoam.ts`):
 *
 * - **Langmuir streaks & torn foam (`applyBreakerFoam`):** stretches breaking-crest foam downwind into organic torn
 *   storm lanes (characteristic of real gale seas), keeps bright white bubble cores only on freshly breaking crests,
 *   and tears trailing foam into fine lacy veins before fading cleanly with distance.
 * - **Rock / quay collision spray (`ShoreSprayEmitter`):** one `InstancedMesh` draw call throwing parabolic misty
 *   spray plumes where steep waves hit registered rock/quay barriers or boat bows.
 */
import * as THREE from 'three/webgpu';
import { clamp, float, mix, pow, smoothstep, texture, vec2 } from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Pure CPU Langmuir streak weight (0..1) from sea state and alignment. */
export function langmuirStreakWeight(state: number, openWater: number): number {
  const s = Math.max(0, Math.min(1, state));
  const o = Math.max(0, Math.min(1, openWater));
  return Math.max(0, Math.min(1, ((s - 0.25) / 0.75) * o * 0.92));
}

/** Add wind-torn Langmuir storm streaks and rock/quay collision froth into `foamOut` (reuses `seaFoamTexture`). */
export function applyBreakerFoam(ctx: {
  foamTex: THREE.Texture;
  worldXZ: N;
  time: N;
  state: N;
  open: N;
  windDirX: number;
  windDirZ: number;
  foamOut: N;
}): void {
  const { worldXZ, time, state, open, windDirX, windDirZ, foamOut } = ctx;
  const fNode = texture(ctx.foamTex, vec2(0));
  // Wind-aligned coordinate frame so torn storm streaks run naturally downwind.
  const along = worldXZ.x.mul(windDirX).add(worldXZ.y.mul(windDirZ)).toVar();
  const across = worldXZ.y.mul(windDirX).sub(worldXZ.x.mul(windDirZ)).toVar();
  const warp = fNode.sample(vec2(along.div(42.0), across.div(11.5)).add(vec2(time.mul(-0.015), 0))).r.sub(0.5).mul(0.28);
  const sUv = vec2(along.div(68.0).add(time.mul(-0.024)), across.div(6.2).add(warp));
  const sTap = fNode.sample(sUv).toVar();
  const lace = fNode.sample(vec2(along.div(8.4).add(time.mul(-0.02)), across.div(5.6))).toVar();
  const streakMask = smoothstep(0.56, 0.88, sTap.r.mul(0.62).add(sTap.b.mul(0.38)));
  const tornVein = pow(clamp(lace.r.mul(0.58).add(lace.g.mul(0.42)), 0, 1), 1.25);
  const storm = smoothstep(0.34, 0.94, state).mul(open);
  // Separated wind-aligned lanes in gale seas (dark stormy troughs remain clearly open between lanes).
  foamOut.addAssign(streakMask.mul(tornVein.mul(0.65).add(0.35)).mul(storm).mul(0.54));
}

export interface SprayBarrier {
  x: number;
  z: number;
  /** Outward seaward unit normal `(nx, nz)` where waves strike the rock/quay. */
  nx: number;
  nz: number;
  /** Base height (m) and width (m) of the contact edge. */
  height: number;
  width: number;
  /** Optional random phase offset `[0, 1)`. */
  phase?: number;
}

interface Drop {
  active: boolean;
  age: number;
  life: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  size: number;
  grow: number;
}

/**
 * Single-draw instanced billboard spray system for waves smashing rocks, harbour quays, or boat bows.
 */
export class ShoreSprayEmitter {
  readonly mesh: THREE.InstancedMesh;
  readonly maxParticles: number;
  private readonly drops: Drop[];
  private readonly barriers: SprayBarrier[];
  private readonly dummy = new THREE.Object3D();
  private readonly colors: Float32Array;
  private cursor = 0;
  private accum = 0;
  private rng = 4219;

  constructor(barriers: SprayBarrier[], maxParticles = 220) {
    this.barriers = barriers;
    this.maxParticles = maxParticles;
    this.drops = Array.from({ length: maxParticles }, () => ({
      active: false, age: 0, life: 1, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, size: 0.4, grow: 1.5,
    }));
    this.colors = new Float32Array(maxParticles * 3);

    // Soft radial puff alpha map (CPU baked once, 32² RGBA8 — zero external download).
    const S = 32;
    const data = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = (x + 0.5) / S - 0.5;
        const dy = (y + 0.5) / S - 0.5;
        const r = Math.hypot(dx, dy) * 2;
        const a = Math.max(0, 1 - r * r);
        const o = (y * S + x) * 4;
        data[o] = 242; data[o + 1] = 248; data[o + 2] = 255;
        data[o + 3] = Math.round(a * a * 205);
      }
    }
    const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    tex.needsUpdate = true;

    const geom = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      opacity: 0.58,
      color: 0xffffff,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.InstancedMesh(geom, mat, maxParticles);
    this.mesh.name = 'openWater: shore spray';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
    this.dummy.position.set(0, -100, 0);
    this.dummy.scale.setScalar(0.001);
    this.dummy.updateMatrix();
    for (let i = 0; i < maxParticles; i++) this.mesh.setMatrixAt(i, this.dummy.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  private rand(): number {
    this.rng = (Math.imul(this.rng ^ (this.rng >>> 15), 2246822519) + 3266489917) >>> 0;
    return this.rng / 4294967296;
  }

  /** Manually burst spray at a world position (e.g. boat bow slamming a swell). */
  burst(x: number, y: number, z: number, nx: number, nz: number, count: number, power = 1.0): void {
    for (let i = 0; i < count; i++) {
      const d = this.drops[this.cursor];
      this.cursor = (this.cursor + 1) % this.maxParticles;
      const spread = (this.rand() - 0.5) * 1.4;
      d.active = true;
      d.age = 0;
      d.life = 0.75 + this.rand() * 0.85;
      d.x = x + (this.rand() - 0.5) * 0.9;
      d.y = y;
      d.z = z + (this.rand() - 0.5) * 0.9;
      d.vx = (nx * (1.2 + this.rand() * 2.2) - nz * spread) * power;
      d.vy = (3.4 + this.rand() * 3.8) * power;
      d.vz = (nz * (1.2 + this.rand() * 2.2) + nx * spread) * power;
      d.size = 0.65 + this.rand() * 0.75;
      d.grow = 1.6 + this.rand() * 1.4;
    }
  }

  update(dt: number, time: number, state: number, camera: THREE.Camera, sunTint = 1.0): void {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    const s = Math.max(0, Math.min(1, state));
    // Trigger rhythmic bursts as wave crests strike each boulder/quay barrier.
    this.accum += safeDt * (1 + s * 2.4);
    if (this.barriers.length > 0 && this.accum >= 0.08) {
      this.accum = 0;
      for (let i = 0; i < this.barriers.length; i++) {
        const b = this.barriers[i];
        const ph = (time * (0.38 + s * 0.25) + (b.phase ?? i * 0.37)) % 1;
        if (ph < 0.16 && this.rand() < (0.32 + 0.55 * s)) {
          const along = (this.rand() - 0.5) * b.width;
          this.burst(b.x - b.nz * along, b.height, b.z + b.nx * along, b.nx, b.nz, s > 0.5 ? 2 : 1, 0.55 + s * 0.78);
        }
      }
    }

    const q = camera.quaternion;
    const mat = this.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setRGB(sunTint * 0.94, sunTint * 0.97, sunTint);
    for (let i = 0; i < this.maxParticles; i++) {
      const d = this.drops[i];
      if (!d.active) {
        this.dummy.position.set(0, -100, 0);
        this.dummy.scale.setScalar(0.001);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      d.age += safeDt;
      if (d.age >= d.life) {
        d.active = false;
        this.dummy.position.set(0, -100, 0);
        this.dummy.scale.setScalar(0.001);
      } else {
        d.vy -= 8.8 * safeDt;
        d.vx *= 0.985;
        d.vz *= 0.985;
        d.x += d.vx * safeDt;
        d.y += d.vy * safeDt;
        d.z += d.vz * safeDt;
        const t = d.age / d.life;
        const fade = Math.sin(t * Math.PI);
        const sc = (d.size + d.grow * t) * Math.max(0.08, fade);
        this.dummy.position.set(d.x, d.y, d.z);
        this.dummy.quaternion.copy(q);
        this.dummy.scale.set(sc, sc, sc);
      }
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    void this.colors;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    const mat = this.mesh.material as THREE.MeshBasicMaterial;
    mat.map?.dispose();
    mat.dispose();
  }
}

/** Darken coastal rocks & quay masonry near sea level where splash/surge keeps stone glistening wet. */
export function applyWetRockAlbedo(
  baseCol: N,
  baseRough: N,
  worldY: N,
  state: N,
  waterLevel = 0,
): { color: N; roughness: N } {
  const splashTop = mix(float(0.65), float(2.15), state);
  const wet = float(1).sub(smoothstep(float(0.0), splashTop, worldY.sub(waterLevel)));
  return {
    color: baseCol.mul(mix(float(1.0), float(0.56), wet)),
    roughness: mix(baseRough, float(0.36), wet),
  };
}
