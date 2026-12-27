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
import { clamp, float, If, mix, pow, sin, smoothstep, texture, vec2 } from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Pure CPU Langmuir streak weight (0..1) from sea state and alignment. */
export function langmuirStreakWeight(state: number, openWater: number): number {
  const s = Math.max(0, Math.min(1, state));
  const o = Math.max(0, Math.min(1, openWater));
  return Math.max(0, Math.min(1, ((s - 0.25) / 0.75) * o * 0.92));
}

/** Add domain-warped, non-periodic wind-torn Langmuir storm streaks into `foamOut` (reuses `seaFoamTexture`). */
export function applyBreakerFoam(ctx: {
  foamTex: THREE.Texture;
  worldXZ: N;
  time: N;
  state: N;
  open: N;
  windDirX: number;
  windDirZ: number;
  /** Optional live `vec2(cos, sin)` wind uniform so swell direction turns smoothly at runtime. */
  windDirNode?: N;
  foamOut: N;
}): void {
  const { worldXZ, time, state, open, windDirX, windDirZ, foamOut } = ctx;
  // Uniform early-out: zero foam texture taps across the entire sea during calm harbour weather (state <= 0.31).
  If(state.greaterThan(0.31), () => {
    const fNode = texture(ctx.foamTex, vec2(0));
    const wx = ctx.windDirNode ? ctx.windDirNode.x : float(windDirX);
    const wz = ctx.windDirNode ? ctx.windDirNode.y : float(windDirZ);
    // Wind-aligned coordinate frame with low-frequency curl warp & squall patchiness (breaks ladder stripes!).
    const along = worldXZ.x.mul(wx).add(worldXZ.y.mul(wz)).toVar();
    const across = worldXZ.y.mul(wx).sub(worldXZ.x.mul(wz)).toVar();
    const warp = fNode.sample(vec2(along.div(47.0), across.div(21.0)).add(vec2(time.mul(-0.012), 0))).r.sub(0.5).mul(0.85)
      .add(sin(along.mul(0.031).add(across.mul(0.047)).sub(time.mul(0.18))).mul(0.32)).toVar();
    // Two incommensurate skewed angles prevent regular cross-hatched ladder rungs in gales (17-25 m/s).
    const a1 = along.mul(0.97).add(across.mul(0.24)).toVar();
    const c1 = across.mul(0.97).sub(along.mul(0.24)).toVar();
    const sTap1 = fNode.sample(vec2(a1.div(53.0).add(time.mul(-0.022)), c1.div(7.3).add(warp))).toVar();
    const a2 = along.mul(0.94).sub(across.mul(0.33));
    const c2 = across.mul(0.94).add(along.mul(0.33));
    const sTap2 = fNode.sample(vec2(a2.div(117.0).add(time.mul(-0.015)), c2.div(16.8).sub(warp.mul(0.65)))).toVar();
    const squall = smoothstep(0.22, 0.78, fNode.sample(vec2(along.div(128.0).add(0.31), across.div(96.0).sub(0.19))).g).mul(0.65).add(0.35);
    const lace = fNode.sample(vec2(along.div(8.9).add(warp.mul(0.22)).add(time.mul(-0.02)), across.div(6.1))).toVar();
    const streakMask = smoothstep(0.58, 0.90, sTap1.r.mul(0.54).add(sTap2.b.mul(0.46))).mul(squall);
    const tornVein = pow(clamp(lace.r.mul(0.56).add(lace.g.mul(0.44)), 0, 1), 1.35);
    const storm = smoothstep(0.32, 0.92, state).mul(open);
    foamOut.addAssign(streakMask.mul(tornVein.mul(0.60).add(0.40)).mul(storm).mul(0.44));
  });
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
  private sampleWave: ((x: number, z: number, t: number) => number) | null = null;
  private readonly prevH: number[];
  private readonly cooldown: number[];

  constructor(barriers: SprayBarrier[], maxParticles = 220) {
    this.barriers = barriers;
    this.maxParticles = maxParticles;
    this.prevH = barriers.map(() => 0);
    this.cooldown = barriers.map(() => 0);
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

  /** Wire live wave-height sampler (`sea.heightAt`) so spray fires strictly when a wave actually hits a rock/quay. */
  setWaveSampler(fn: ((x: number, z: number, t: number) => number) | null): void {
    this.sampleWave = fn;
  }

  /** Emit slow downward-sliding whitewater runoff beads clinging to a wet boulder/quay face after a wave hit. */
  runoff(x: number, y: number, z: number, nx: number, nz: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const d = this.drops[this.cursor];
      this.cursor = (this.cursor + 1) % this.maxParticles;
      d.active = true;
      d.age = 0;
      d.life = 1.1 + this.rand() * 0.9;
      d.x = x + nx * 0.14 + (this.rand() - 0.5) * 1.1;
      d.y = y + this.rand() * 0.7;
      d.z = z + nz * 0.14 + (this.rand() - 0.5) * 1.1;
      d.vx = nx * (0.25 + this.rand() * 0.35);
      d.vy = -0.35 - this.rand() * 0.55;
      d.vz = nz * (0.25 + this.rand() * 0.35);
      d.size = 0.55 + this.rand() * 0.45;
      d.grow = 0.6;
    }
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
    // Wave-driven impacts when `sampleWave` is wired (height & upward speed dh/dt at each rock/quay/cliff!).
    if (this.barriers.length > 0 && this.sampleWave && safeDt > 0.001) {
      const hitThresh = 0.04 + (1 - s) * 0.10;
      for (let i = 0; i < this.barriers.length; i++) {
        const b = this.barriers[i];
        if (this.cooldown[i] > 0) this.cooldown[i] -= safeDt;
        const hNow = this.sampleWave(b.x, b.z, time);
        const dhdt = (hNow - this.prevH[i]) / safeDt;
        this.prevH[i] = hNow;
        if (hNow > hitThresh && dhdt > 0.22 && this.cooldown[i] <= 0) {
          const power = Math.min(1.65, 0.48 + dhdt * 0.52 + hNow * 0.45);
          const along = (this.rand() - 0.5) * b.width;
          const bx = b.x - b.nz * along, bz = b.z + b.nx * along;
          this.burst(bx, Math.max(b.height, hNow + 0.12), bz, b.nx, b.nz, Math.max(2, Math.round(power * 3)), power);
          this.runoff(bx, Math.max(b.height, hNow + 0.35), bz, b.nx, b.nz, 2);
          this.cooldown[i] = 0.32 + this.rand() * 0.22;
        }
      }
    } else if (this.barriers.length > 0) {
      // Fallback clock emitter when no wave sampler is provided.
      this.accum += safeDt * (1 + s * 2.4);
      if (this.accum >= 0.08) {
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
