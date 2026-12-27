/**
 * Foam a gale tears into long streaks along the wind (`applyBreakerFoam`), and spray where waves hit rock or a bow
 * comes down (`ShoreSprayEmitter`).
 */
import * as THREE from 'three/webgpu';
import { attribute, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, float, If, length, mix, positionGeometry, pow, sin, smoothstep, texture, uniform, uv, varying, vec2, vec4 } from 'three/tsl';
import { seaFoamTexture } from './stormSea';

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
}

interface Drop {
  life: number;
  age: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  size: number;
  grow: number;
  seed: number;
}

/** Water thrown up where a wave meets a rock or a wall, or a bow comes down: one instanced draw of soft, torn patches. */
export class ShoreSprayEmitter {
  readonly mesh: THREE.InstancedMesh;
  readonly maxParticles: number;
  /** Patches in the air now. */
  active = 0;
  private readonly drops: Drop[];
  private readonly place: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly uLight = uniform(new THREE.Color(1, 1, 1));
  private rng = 4219;
  private sampleWave: ((x: number, z: number, t: number) => number) | null = null;
  private still = 0;
  private readonly prevH: Float64Array;
  private readonly cooldown: Float64Array;

  constructor(private readonly barriers: readonly SprayBarrier[], maxParticles = 220) {
    this.maxParticles = maxParticles;
    this.prevH = new Float64Array(barriers.length).fill(NaN);
    this.cooldown = new Float64Array(barriers.length);
    this.drops = Array.from({ length: maxParticles }, () => ({ life: 1, age: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, grow: 0, seed: 0 }));
    const g = new THREE.PlaneGeometry(1, 1);
    this.place = new THREE.InstancedBufferAttribute(new Float32Array(maxParticles * 4), 4);
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(maxParticles * 2), 2);
    this.place.setUsage(THREE.DynamicDrawUsage);
    this.look.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aPlace', this.place);
    g.setAttribute('aLook', this.look);

    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    m.name = 'sea: spray';
    m.lights = false;
    const place: N = attribute('aPlace', 'vec4'), look: N = attribute('aLook', 'vec2');
    // Turned to the camera, and about its own middle.
    const a: N = look.y.mul(6.283), c: N = cos(a), s: N = sin(a), q: N = positionGeometry.xy;
    const turned: N = vec2(q.x.mul(c).sub(q.y.mul(s)), q.x.mul(s).add(q.y.mul(c))).mul(place.w);
    m.vertexNode = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(place.xyz, 1)).add(vec4(turned, 0, 0)));
    const age: N = varying(look.x), seed: N = varying(look.y), at: N = uv().sub(0.5).mul(2);
    const r: N = length(at), torn: N = texture(seaFoamTexture(), uv().mul(0.42).add(vec2(seed.mul(7.3), seed.mul(3.1)))).r;
    // Thick at first, then only its drops.
    const body: N = smoothstep(1, 0.15, r).mul(smoothstep(age.mul(0.5).add(0.12), age.mul(0.35).add(0.72), torn));
    m.colorNode = this.uLight as N;
    m.opacityNode = body.mul(smoothstep(0, 0.08, age)).mul(smoothstep(1, 0.35, age)).mul(0.85);
    this.mesh = new THREE.InstancedMesh(g, m, maxParticles);
    this.mesh.name = 'sea: spray';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
    const one = new THREE.Matrix4();
    for (let i = 0; i < maxParticles; i++) this.mesh.setMatrixAt(i, one);
  }

  private rand(): number {
    this.rng = (Math.imul(this.rng ^ (this.rng >>> 15), 2246822519) + 3266489917) >>> 0;
    return this.rng / 4294967296;
  }

  /**
   * How high the sea stands at a place, in the world: a barrier throws spray only when a wave rises against it. `level`
   * is where that sea lies when it is still.
   */
  setWaveSampler(fn: ((x: number, z: number, t: number) => number) | null, level = 0): void {
    this.sampleWave = fn;
    this.still = level;
  }

  /** The light on the drops, linear. */
  setLight(sun: THREE.Color, sky: THREE.Color): void {
    this.uLight.value.copy(sun).multiplyScalar(0.55).add(sky);
  }

  /** Throw `count` patches up at a place, away along (nx, nz). `power` 1 is a good splash, a few metres high. */
  burst(x: number, y: number, z: number, nx: number, nz: number, count: number, power = 1): void {
    for (let i = 0; i < count; i++) {
      // With none free, the last one is thrown again.
      const d = this.drops[this.active < this.maxParticles ? this.active++ : this.maxParticles - 1];
      const side = (this.rand() - 0.5) * 1.6, out = 0.8 + this.rand() * 2.2, up = 2.2 + this.rand() * 3.6;
      d.age = 0;
      d.life = 0.7 + this.rand() * 0.8;
      d.x = x + (this.rand() - 0.5) * 0.9;
      d.y = y;
      d.z = z + (this.rand() - 0.5) * 0.9;
      d.vx = (nx * out - nz * side) * power;
      d.vy = up * power;
      d.vz = (nz * out + nx * side) * power;
      d.size = (0.5 + this.rand() * 0.7) * Math.sqrt(power);
      d.grow = 1.4 + this.rand() * 1.6;
      d.seed = this.rand();
    }
  }

  update(dt: number, time: number, state: number): void {
    const h = Math.min(0.05, Math.max(0, dt)), s = Math.max(0, Math.min(1, state));
    if (this.sampleWave && h > 0) {
      const enough = 0.04 + (1 - s) * 0.1;
      for (let i = 0; i < this.barriers.length; i++) {
        const b = this.barriers[i], now = this.sampleWave(b.x, b.z, time), rise = (now - this.prevH[i]) / h, over = now - this.still;
        this.prevH[i] = now;
        this.cooldown[i] -= h;
        // (The first time there is nothing to compare with.)
        if (!(rise > 0.22) || over < enough || this.cooldown[i] > 0) continue;
        this.cooldown[i] = 0.32 + this.rand() * 0.22;
        const power = Math.min(1.65, 0.48 + rise * 0.52 + over * 0.45), along = (this.rand() - 0.5) * b.width;
        this.burst(b.x - b.nz * along, Math.max(b.height, now + 0.12), b.z + b.nx * along, b.nx, b.nz, Math.round(3 + power * 4), power);
      }
    }
    const { place, look, drops } = this, drag = Math.exp(-0.9 * h);
    for (let i = 0; i < this.active; i++) {
      const d = drops[i];
      d.age += h;
      if (d.age < d.life) continue;
      // The last one takes its place.
      drops[i--] = drops[--this.active];
      drops[this.active] = d;
    }
    for (let i = 0; i < this.active; i++) {
      const d = drops[i], t = d.age / d.life;
      d.vy -= 8.8 * h;
      d.vx *= drag;
      d.vz *= drag;
      d.x += d.vx * h;
      d.y += d.vy * h;
      d.z += d.vz * h;
      place.setXYZW(i, d.x, d.y, d.z, d.size + d.grow * t);
      look.setXY(i, t, d.seed);
    }
    this.mesh.count = this.active;
    this.mesh.visible = this.active > 0;
    if (this.active) place.needsUpdate = look.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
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
