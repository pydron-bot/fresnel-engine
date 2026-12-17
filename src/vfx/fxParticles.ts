/**
 * Fresnel Engine — the effects particle batch (`src/vfx/fxParticles.ts`): every explosion, fire and smoke particle
 * in **one instanced draw**.
 *
 * One `InstancedMesh` of camera-facing quads whose single node material shades each instance by its kind (smoke,
 * fireball fire, flames, flash, sparks, embers, shock ring, debris chunks, heat haze): animated noise from a tileable
 * texture (`fxNoise.ts`, two scrolled lookups, no procedural noise), lit smoke (sun, sky ambient and the fire's own
 * glow from below), soft depth fade against the scene's depth (soft particles), and premultiplied output, so additive
 * light (`a = 0`) and occluding smoke (`a > 0`) blend in the same draw. Instances are sorted back to front every frame.
 * Proper alpha blending only: no dithering, no alpha hashing, no alpha test.
 *
 * Built for the post chain's late layer (`webgpu/post/lateLayer.ts`): the material reads the layer's scene depth (and
 * optionally its scene colour, for heat haze) and writes no velocity. The CPU side is a fixed pool (struct of arrays):
 * nothing is allocated after construction; when the pool is full the oldest-but-one slot in the ring is reused.
 */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraFar, cameraNear, cameraPosition, clamp, cos, cross, dot, exp, float, Fn, If, length, max, mix,
  normalize, perspectiveDepthToViewZ, positionGeometry, positionView, pow, screenUV, select, sin, smoothstep, sqrt, texture,
  uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { billboardCorner } from './particles';
import { getFxNoiseTexture } from './fxNoise';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Particle kinds (the shader's branch per instance). */
export const FxKind = {
  SMOKE: 0,
  FIRE: 1,
  FLASH: 2,
  SPARK: 3,
  RING: 4,
  EMBER: 5,
  CHUNK: 6,
  FLAME: 7,
  HAZE: 8,
  /**
   * A drop of water (7.2.0: fountains, sprinklers): a short streak along its flight like a spark's, but lit and
   * occluding; its `heat` is the share of it that adds light instead (night spray lit from below), 0..1.
   */
  DROP: 9,
  /**
   * Steam (7.2.0: road vents): smoke's billowing noise and motion, but its tint is the colour it shows (the light round
   * it already in it, as the original's unlit soft puffs), not an albedo lit by the sun and sky.
   */
  STEAM: 10,
} as const;
export type FxKind = (typeof FxKind)[keyof typeof FxKind];

/**
 * One particle to emit. Reuse one object for every emit (the batch copies the fields): emitting allocates nothing.
 * Colours are linear RGB.
 */
export interface FxEmit {
  kind: FxKind;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Seconds. */
  life: number;
  /** Seconds before it appears (it does not move before). */
  delay: number;
  size0: number;
  size1: number;
  /** Linear tint (smoke albedo, spark / ember colour, chunk colour). */
  r: number; g: number; b: number;
  /** Peak opacity (smoke, chunks) or brightness (light kinds). */
  alpha: number;
  /** Velocity damping toward the air (1/s). */
  drag: number;
  /** Upward acceleration, m/s² (buoyancy; negative to fall). */
  lift: number;
  /** How strongly the wind carries it (0..1). */
  wind: number;
  /** Ground height for bouncing kinds (sparks, embers, chunks); -Infinity for none. */
  ground: number;
  /** Speed kept on a bounce (0 = stop). */
  bounce: number;
  /** Heat: fire temperature at birth, a smoke puff's underglow from the fire below, a chunk's burning glow (0..1). */
  heat: number;
  /** Spin speed, rad/s. */
  spin: number;
  /** Chunks: leave a smoke trail while flying. */
  trail: boolean;
}

/** A fresh emit description with neutral values (callers keep one and reuse it). */
export function fxEmit(): FxEmit {
  return {
    kind: FxKind.SMOKE, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, delay: 0, size0: 1, size1: 1,
    r: 0.5, g: 0.5, b: 0.5, alpha: 1, drag: 0, lift: 0, wind: 0, ground: -Infinity, bounce: 0, heat: 0, spin: 0, trail: false,
  };
}

export interface FxParticleBatchOptions {
  /** Pool size (instances). */
  capacity: number;
  /** Scene depth node (`LateLayer.sceneDepth`), sampled at `screenUV`. */
  sceneDepth: N;
  /** Scene colour node for heat haze (`LateLayer.sceneColor`), or null: haze particles then draw nothing. */
  sceneColor: N | null;
  /** Second noise lookup in the smoke and fire (higher tiers; default true). */
  detail?: boolean;
}

/** Lighting the smoke takes from the sky (set every frame, e.g. from `GameSky`). */
export interface FxLighting {
  /** Direction toward the sun / moon (world). */
  sunDir: THREE.Vector3;
  /** Sun / moon colour × intensity reaching the smoke (linear). */
  sunColor: THREE.Color;
  /** Sky ambient on the smoke (linear). */
  ambient: THREE.Color;
}

/** Soft-fade distance per kind, × the sprite's size (capped at `SOFT_MAX` m): wide for smoke, tight for hot cores. */
const SOFT_BY_KIND = [0.3, 0.12, 0.08, 0.04, 0.05, 0.05, 0.05, 0.12, 0.2, 0.04, 0.3];
const SOFT_MAX = 1.2;

export class FxParticleBatch {
  readonly mesh: THREE.InstancedMesh;
  readonly capacity: number;
  /** Wind the particles drift with (world XZ, m/s). */
  readonly wind = new THREE.Vector2();
  private readonly uTime = uniform(0);
  private readonly uSunView = uniform(new THREE.Vector3(0, 1, 0));
  private readonly uSunColor = uniform(new THREE.Color(1, 1, 1));
  private readonly uAmbient = uniform(new THREE.Color(0.3, 0.32, 0.36));
  // Pool (struct of arrays).
  private readonly px: Float32Array; private readonly py: Float32Array; private readonly pz: Float32Array;
  private readonly vx: Float32Array; private readonly vy: Float32Array; private readonly vz: Float32Array;
  private readonly age: Float32Array; private readonly life: Float32Array;
  private readonly s0: Float32Array; private readonly s1: Float32Array;
  private readonly cr: Float32Array; private readonly cg: Float32Array; private readonly cb: Float32Array; private readonly ca: Float32Array;
  private readonly drag: Float32Array; private readonly lift: Float32Array; private readonly windK: Float32Array;
  private readonly ground: Float32Array; private readonly bounce: Float32Array; private readonly heat: Float32Array;
  private readonly rot: Float32Array; private readonly spin: Float32Array; private readonly seed: Float32Array;
  private readonly kind: Uint8Array; private readonly alive: Uint8Array; private readonly trail: Float32Array;
  private readonly key: Uint32Array;
  // Instance data.
  private readonly aPos: Float32Array; private readonly aPar: Float32Array; private readonly aCol: Float32Array; private readonly aVel: Float32Array;
  private readonly attrs: THREE.InstancedBufferAttribute[];
  private cursor = 0;
  private live = 0;
  private drawn = 0;
  private seedCounter = 0;
  private readonly trailEmit = fxEmit();
  private readonly camPos = new THREE.Vector3();
  private readonly camFwd = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();

  constructor(o: FxParticleBatchOptions) {
    const n = (this.capacity = Math.max(16, Math.min(4096, Math.floor(o.capacity))));
    const f = () => new Float32Array(n);
    this.px = f(); this.py = f(); this.pz = f(); this.vx = f(); this.vy = f(); this.vz = f();
    this.age = f(); this.life = f(); this.s0 = f(); this.s1 = f();
    this.cr = f(); this.cg = f(); this.cb = f(); this.ca = f();
    this.drag = f(); this.lift = f(); this.windK = f(); this.ground = f(); this.bounce = f(); this.heat = f();
    this.rot = f(); this.spin = f(); this.seed = f(); this.trail = f();
    this.kind = new Uint8Array(n); this.alive = new Uint8Array(n); this.key = new Uint32Array(n);
    this.aPos = new Float32Array(n * 4); this.aPar = new Float32Array(n * 4); this.aCol = new Float32Array(n * 4); this.aVel = new Float32Array(n * 4);

    const geo = new THREE.PlaneGeometry(1, 1);
    geo.deleteAttribute('normal'); // unlit: keeps the pipeline at 7 vertex buffers of WebGPU's 8
    const mk = (arr: Float32Array, name: string) => {
      const a = new THREE.InstancedBufferAttribute(arr, 4).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    };
    this.attrs = [mk(this.aPos, 'aPos'), mk(this.aPar, 'aPar'), mk(this.aCol, 'aCol'), mk(this.aVel, 'aVel')];
    this.mesh = new THREE.InstancedMesh(geo, this.buildMaterial(o), n);
    this.mesh.name = 'vfx: particles';
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /** Live particles (including delayed ones). */
  get liveCount(): number {
    return this.live;
  }

  /** Instances drawn last update. */
  get drawnCount(): number {
    return this.drawn;
  }

  /** Smoke lighting for this frame (call before {@link update}). */
  setLighting(l: FxLighting, camera: THREE.Camera): void {
    this.uSunView.value.copy(l.sunDir).transformDirection(camera.matrixWorldInverse);
    this.uSunColor.value.copy(l.sunColor);
    this.uAmbient.value.copy(l.ambient);
  }

  /** Emit one particle (copies `e`). */
  emit(e: FxEmit): void {
    const n = this.capacity;
    let i = -1;
    for (let k = 0; k < n; k++) {
      const j = (this.cursor + k) % n;
      if (!this.alive[j]) { i = j; break; }
    }
    if (i < 0) i = this.cursor; // full: reuse the ring's next slot (the oldest, roughly)
    else this.live++;
    this.cursor = (i + 1) % n;
    this.alive[i] = 1;
    this.kind[i] = e.kind;
    this.px[i] = e.x; this.py[i] = e.y; this.pz[i] = e.z;
    this.vx[i] = e.vx; this.vy[i] = e.vy; this.vz[i] = e.vz;
    this.age[i] = -Math.max(0, e.delay);
    this.life[i] = Math.max(0.03, e.life);
    this.s0[i] = e.size0; this.s1[i] = e.size1;
    this.cr[i] = e.r; this.cg[i] = e.g; this.cb[i] = e.b; this.ca[i] = e.alpha;
    this.drag[i] = e.drag; this.lift[i] = e.lift; this.windK[i] = e.wind;
    this.ground[i] = e.ground; this.bounce[i] = e.bounce; this.heat[i] = e.heat;
    this.spin[i] = e.spin;
    this.trail[i] = e.trail ? 0.001 : -1;
    this.seedCounter = (this.seedCounter + 1) % 9973;
    const s = ((this.seedCounter * 0.618034) % 1 + 1) % 1;
    this.seed[i] = s;
    this.rot[i] = s * Math.PI * 2;
  }

  /** Kill every particle. */
  clear(): void {
    this.alive.fill(0);
    this.live = 0;
    this.drawn = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /** Simulate `dt` seconds and write the sorted instance data for `camera`. */
  update(dt: number, camera: THREE.Camera, time: number): void {
    this.uTime.value = time;
    const n = this.capacity;
    const wx = this.wind.x;
    const wz = this.wind.y;
    camera.getWorldPosition(this.camPos);
    camera.getWorldDirection(this.camFwd);
    const cx = this.camPos.x, cy = this.camPos.y, cz = this.camPos.z;
    const fx = this.camFwd.x, fy = this.camFwd.y, fz = this.camFwd.z;
    let count = 0;
    let live = 0;
    const te = this.trailEmit;
    for (let i = 0; i < n; i++) {
      if (!this.alive[i]) continue;
      let age = this.age[i] + dt;
      this.age[i] = age;
      if (age >= this.life[i]) { this.alive[i] = 0; continue; }
      live++;
      if (age < 0) continue;
      const k = this.kind[i];
      // Motion: damping toward the (wind-carried) air, lift, ground bounce.
      const wk = this.windK[i];
      const damp = Math.exp(-this.drag[i] * dt);
      const ax = wx * wk, az = wz * wk;
      this.vx[i] = ax + (this.vx[i] - ax) * damp;
      this.vz[i] = az + (this.vz[i] - az) * damp;
      this.vy[i] = (this.vy[i] + this.lift[i] * dt) * (k === FxKind.SMOKE || k === FxKind.STEAM || k === FxKind.FIRE || k === FxKind.FLAME ? damp : Math.exp(-this.drag[i] * 0.25 * dt));
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
      if (this.py[i] < this.ground[i]) {
        this.py[i] = this.ground[i];
        const b = this.bounce[i];
        if (this.vy[i] < -0.6 && b > 0) {
          this.vy[i] = -this.vy[i] * b;
          this.vx[i] *= 0.55;
          this.vz[i] *= 0.55;
        } else {
          this.vy[i] = 0;
          this.vx[i] *= Math.exp(-6 * dt);
          this.vz[i] *= Math.exp(-6 * dt);
        }
      }
      this.rot[i] += this.spin[i] * dt;
      // Burning debris leaves a smoke trail while it flies.
      if (this.trail[i] >= 0 && this.vx[i] * this.vx[i] + this.vy[i] * this.vy[i] + this.vz[i] * this.vz[i] > 4) {
        this.trail[i] += dt;
        if (this.trail[i] > 0.035) {
          this.trail[i] = 0;
          te.kind = FxKind.SMOKE; te.x = this.px[i]; te.y = this.py[i]; te.z = this.pz[i];
          te.vx = 0; te.vy = 0.3; te.vz = 0; te.life = 1.3; te.delay = 0; te.size0 = 0.45; te.size1 = 1.6;
          te.r = 0.05; te.g = 0.047; te.b = 0.044; te.alpha = 0.4; te.drag = 1.5; te.lift = 0.5; te.wind = 0.8;
          te.ground = -Infinity; te.bounce = 0; te.heat = 0; te.spin = 0.3; te.trail = false;
          this.emitTrail(te, i);
        }
      }
      // Appearance over life.
      const t = age / this.life[i];
      let size: number;
      let a: number;
      let heat = this.heat[i];
      if (k === FxKind.SMOKE || k === FxKind.STEAM || k === FxKind.HAZE) {
        const g = 1 - (1 - t) * (1 - t);
        size = this.s0[i] + (this.s1[i] - this.s0[i]) * g;
        a = Math.min(1, t / 0.1) * (1 - t) * (1 - t * 0.4);
        heat *= Math.max(0, 1 - t * 2.2);
      } else if (k === FxKind.FIRE || k === FxKind.FLAME) {
        const g = 1 - (1 - t) * (1 - t) * (1 - t);
        size = this.s0[i] + (this.s1[i] - this.s0[i]) * g;
        a = Math.min(1, t / 0.06) * (1 - t * t);
        heat *= 1 - t * 0.85; // cools toward soot
      } else if (k === FxKind.FLASH) {
        size = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
        a = (1 - t) * (1 - t);
      } else if (k === FxKind.RING) {
        const g = 1 - (1 - t) * (1 - t);
        size = this.s0[i] + (this.s1[i] - this.s0[i]) * g;
        a = (1 - t) * Math.min(1, t / 0.05);
        heat *= Math.max(0, 1 - t * 3);
      } else if (k === FxKind.DROP) {
        size = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
        a = Math.min(1, (1 - t) / 0.15);
      } else if (k === FxKind.CHUNK) {
        size = this.s0[i];
        a = Math.min(1, (1 - t) / 0.15);
        heat *= Math.max(0, 1 - t * 1.5);
      } else {
        size = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
        a = k === FxKind.EMBER ? Math.min(1, (1 - t) / 0.3) : (1 - t);
      }
      const o = count * 4;
      this.aPos[o] = this.px[i]; this.aPos[o + 1] = this.py[i]; this.aPos[o + 2] = this.pz[i]; this.aPos[o + 3] = size;
      this.aPar[o] = t; this.aPar[o + 1] = this.seed[i]; this.aPar[o + 2] = k; this.aPar[o + 3] = this.rot[i];
      this.aCol[o] = this.cr[i]; this.aCol[o + 1] = this.cg[i]; this.aCol[o + 2] = this.cb[i]; this.aCol[o + 3] = a * this.ca[i];
      this.aVel[o] = this.vx[i]; this.aVel[o + 1] = this.vy[i]; this.aVel[o + 2] = this.vz[i]; this.aVel[o + 3] = heat;
      // Sort key: far first (back to front), 20 bits of view depth over a 12-bit slot index.
      const d = (this.px[i] - cx) * fx + (this.py[i] - cy) * fy + (this.pz[i] - cz) * fz;
      const q = Math.max(0, Math.min(0xfffff, Math.round(d * 256)));
      this.key[count] = ((0xfffff - q) * 4096 + count) >>> 0;
      count++;
    }
    this.live = live;
    if (count > 1) this.sortInstances(count);
    this.drawn = count;
    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (count > 0) for (const a of this.attrs) { a.needsUpdate = true; a.clearUpdateRanges(); a.addUpdateRange(0, count * 4); }
  }

  /** Prewarm: draw one (invisible) instance so the pipeline compiles. Returns the undo. */
  forPrewarm(): () => void {
    const vis = this.mesh.visible;
    const cnt = this.mesh.count;
    if (cnt === 0) {
      this.aPos.fill(0, 0, 4);
      this.aCol.fill(0, 0, 4);
      for (const a of this.attrs) a.needsUpdate = true;
    }
    this.mesh.visible = true;
    this.mesh.count = Math.max(1, cnt);
    return () => { this.mesh.visible = vis; this.mesh.count = cnt; };
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }

  // The four instance arrays reordered by key (in place through the sorted keys; `tmpSort` holds one copy).
  private tmpSort: Float32Array | null = null;
  private sortInstances(count: number): void {
    const keys = this.key.subarray(0, count);
    keys.sort();
    const tmp = (this.tmpSort ??= new Float32Array(this.capacity * 4));
    for (const arr of [this.aPos, this.aPar, this.aCol, this.aVel]) {
      tmp.set(arr.subarray(0, count * 4));
      for (let j = 0; j < count; j++) {
        const src = (keys[j] & 4095) * 4;
        const dst = j * 4;
        arr[dst] = tmp[src]; arr[dst + 1] = tmp[src + 1]; arr[dst + 2] = tmp[src + 2]; arr[dst + 3] = tmp[src + 3];
      }
    }
  }

  private emitTrail(e: FxEmit, from: number): void {
    // Never take the emitting chunk's own slot.
    const c = this.cursor;
    if (c === from) this.cursor = (c + 1) % this.capacity;
    this.emit(e);
  }

  private buildMaterial(o: FxParticleBatchOptions): THREE.MeshBasicNodeMaterial {
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
    mat.name = 'vfx: particles';
    // Double-sided (the ground ring is seen from above and below) in one draw: transparent double-sided materials are
    // otherwise drawn twice (back faces, then front).
    mat.forceSinglePass = true;
    // Premultiplied "over" (the shader outputs rgb·a, a): additive light is a = 0. Custom blending, not
    // `premultipliedAlpha`, which would make the node material multiply rgb by a a second time.
    mat.blending = THREE.CustomBlending;
    mat.blendEquation = mat.blendEquationAlpha = THREE.AddEquation;
    mat.blendSrc = mat.blendSrcAlpha = THREE.OneFactor;
    mat.blendDst = mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    mat.lights = false;
    mat.fog = false;
    mat.toneMapped = false;
    const aPos = attribute<'vec4'>('aPos', 'vec4');
    const aPar = attribute<'vec4'>('aPar', 'vec4');
    const aCol = attribute<'vec4'>('aCol', 'vec4');
    const aVel = attribute<'vec4'>('aVel', 'vec4');
    const noise = texture(getFxNoiseTexture());
    const detail = o.detail !== false;
    const uTime = this.uTime;
    const uSunView = this.uSunView;
    const uSunColor = this.uSunColor as N;
    const uAmbient = this.uAmbient as N;
    const sceneDepth = o.sceneDepth;
    const sceneColor = o.sceneColor;

    mat.positionNode = Fn(() => {
      const kind = aPar.z;
      const size = aPos.w;
      const center = aPos.xyz;
      const corner = positionGeometry.xy;
      const c = cos(aPar.w), s = sin(aPar.w);
      // Billboard (smoke, fire, flash, embers, chunks, haze): spun in the view plane.
      const spun = vec2(corner.x.mul(c).sub(corner.y.mul(s)), corner.x.mul(s).add(corner.y.mul(c))).mul(size);
      const bill = billboardCorner(center, spun);
      // Flames: upright, stretched along their rise.
      const flame = billboardCorner(center, vec2(corner.x.mul(size), corner.y.mul(size).mul(1.9)).add(vec2(0, size.mul(0.45))));
      // Sparks: streaks along their velocity, as wide as `size`, as long as ~45 ms of travel.
      const v = aVel.xyz;
      const speed = length(v).max(1e-3);
      const axis = v.div(speed);
      const toCam = normalize(cameraPosition.sub(center));
      const side = normalize(cross(axis, toCam).add(vec3(1e-4, 0, 0)));
      const len = clamp(speed.mul(0.045), size.mul(2), float(1.6));
      const streak = center.add(axis.mul(corner.y.mul(len))).add(side.mul(corner.x.mul(size)));
      // Shock ring: flat on the ground plane.
      const ring = center.add(vec3(corner.x.mul(c).sub(corner.y.mul(s)), 0, corner.x.mul(s).add(corner.y.mul(c))).mul(size));
      const p = bill.toVar();
      If(kind.greaterThan(2.5).and(kind.lessThan(3.5)).or(kind.greaterThan(8.5).and(kind.lessThan(9.5))), () => { p.assign(streak); });
      If(kind.greaterThan(3.5).and(kind.lessThan(4.5)), () => { p.assign(ring); });
      If(kind.greaterThan(6.5).and(kind.lessThan(7.5)), () => { p.assign(flame); });
      return p;
    })();

    mat.colorNode = Fn(() => {
      // Everything shared by the branches is a variable assigned here: a node first built inside one `If` would be
      // assigned only in that branch, and the others would read it unset.
      const kind = aPar.z.toVar();
      const t = aPar.x.toVar();
      const seed = aPar.y.toVar();
      const tint = aCol.rgb.toVar();
      const a0 = aCol.w.toVar();
      const heat = aVel.w.toVar();
      const q = uv().sub(0.5).mul(2).toVar();
      const r = length(q).toVar();
      const out = vec4(0).toVar();
      const v4: N = vec4;
      // Two scrolled noise lookups (one on phone): the animated surface of smoke and fire.
      const nUv = uv().mul(0.62).add(vec2(seed.mul(0.71), seed.mul(0.37)));
      const n1 = noise.sample(nUv.add(vec2(0, t.mul(0.35).add(uTime.mul(0.03))))).r.toVar();
      const n2 = detail ? noise.sample(uv().mul(1.35).add(vec2(seed.mul(0.29), seed.mul(0.83))).add(vec2(uTime.mul(0.05), t.mul(-0.6)))).g.toVar() : float(0.5);
      const nn = n1.mul(0.62).add(n2.mul(0.38)).toVar();
      const edge = fallOff(0.72, 1.0, r).toVar(); // every kind is 0 at the quad's edge: no hard borders

      If(kind.lessThan(0.5).or(kind.greaterThan(9.5)), () => {
        // SMOKE (and STEAM, unlit): billowing density, lit like a sphere by the sun / moon and the sky, glowing from the fire below.
        const dens = fallOff(0.18, 1.0, r.add(nn.sub(0.5).mul(1.1))).mul(edge);
        const cR = cos(aPar.w), sR = sin(aPar.w);
        const qv = vec2(q.x.mul(cR).sub(q.y.mul(sR)), q.x.mul(sR).add(q.y.mul(cR)));
        const nz = sqrt(max(float(0), float(1).sub(r.mul(r)))).add(0.25);
        const nrm = normalize(vec3(qv.mul(1.1), nz).add(vec3(n1.sub(0.5), n2.sub(0.5), 0).mul(0.8)));
        const wrap = clamp(dot(nrm, uSunView).mul(0.6).add(0.4), 0, 1);
        const lit = select(kind.greaterThan(9.5), vec3(1), uAmbient.add(uSunColor.mul(pow(wrap, float(1.4)))));
        const glow = vec3(1.0, 0.38, 0.08).mul(heat.mul(1.8)).mul(clamp(float(0.65).sub(qv.y.mul(0.55)), 0, 1.2));
        const a = dens.mul(a0);
        out.assign(v4(tint.mul(lit).add(glow).mul(a), a));
      });
      If(kind.greaterThan(0.5).and(kind.lessThan(1.5)).or(kind.greaterThan(6.5).and(kind.lessThan(7.5))), () => {
        // FIRE (fireball) / FLAME: noise-eroded, temperature-ramped emission that cools to soot.
        const isFlame = kind.greaterThan(6.5);
        const vert = select(isFlame, float(1).sub(uv().y).mul(0.55), float(0));
        const core = float(1).sub(r).sub(vert);
        const m = smoothstep(t.mul(0.45).add(0.02), t.mul(0.45).add(0.4), core.mul(1.25).add(nn.sub(0.5).mul(1.15))).mul(edge);
        const temp = clamp(heat.mul(nn.mul(0.9).add(core.mul(0.7)).add(0.15)), 0, 1);
        const c1 = mix(vec3(0.32, 0.035, 0.0), vec3(1.0, 0.28, 0.035), smoothstep(0.0, 0.38, temp));
        const c2 = mix(c1, vec3(1.0, 0.68, 0.2), smoothstep(0.32, 0.68, temp));
        const c3 = mix(c2, vec3(1.0, 0.9, 0.7), smoothstep(0.82, 1.0, temp));
        const intensity = float(0.7).add(pow(temp, float(3)).mul(3.6));
        const soot = fallOff(0.12, 0.55, temp).mul(0.7).mul(m).mul(a0);
        const emit = c3.mul(intensity).mul(m).mul(a0);
        out.assign(v4(emit.add(vec3(0.02, 0.018, 0.016).mul(soot)), soot));
      });
      If(kind.greaterThan(1.5).and(kind.lessThan(2.5)), () => {
        // FLASH: blinding core in a wide warm halo; pure light.
        const g = exp(r.mul(r).mul(-4.5));
        const core = exp(r.mul(r).mul(-22));
        out.assign(v4(vec3(1.0, 0.8, 0.55).mul(g.mul(4)).add(vec3(1, 0.97, 0.9).mul(core.mul(18))).mul(a0).mul(edge), 0));
      });
      If(kind.greaterThan(2.5).and(kind.lessThan(3.5)), () => {
        // SPARK: a hot streak, brightest at its head.
        const across = exp(q.x.mul(q.x).mul(-7));
        const along = smoothstep(-1.0, 0.55, q.y).mul(fallOff(0.8, 1.0, q.y));
        out.assign(v4(tint.mul(across.mul(along).mul(a0).mul(7)), 0));
      });
      If(kind.greaterThan(3.5).and(kind.lessThan(4.5)), () => {
        // RING: the dust shock front, lit, with a hot inner rim while young.
        const band = exp(r.sub(0.78).div(0.11).pow(2).negate());
        const broken = band.mul(nn.mul(0.9).add(0.35));
        const lit = uAmbient.add(uSunColor.mul(0.55));
        const a = broken.mul(a0).mul(0.75).mul(edge);
        const hot = vec3(1.0, 0.5, 0.18).mul(heat.mul(band).mul(5));
        out.assign(v4(tint.mul(lit).mul(a).add(hot.mul(a0)), a));
      });
      If(kind.greaterThan(4.5).and(kind.lessThan(5.5)), () => {
        // EMBER: a flickering glowing speck.
        const g = exp(r.mul(r).mul(-7));
        const flick = sin(uTime.mul(23).add(seed.mul(61))).mul(0.3).add(0.7);
        out.assign(v4(tint.mul(g.mul(flick).mul(a0).mul(5)), 0));
      });
      If(kind.greaterThan(5.5).and(kind.lessThan(6.5)), () => {
        // CHUNK: a dark tumbling scrap with a glowing edge while it burns.
        const shape = fallOff(0.6, 0.78, r.add(n1.sub(0.5).mul(0.6)));
        const lit = uAmbient.add(uSunColor.mul(0.45));
        const glow = vec3(1.0, 0.35, 0.06).mul(heat.mul(smoothstep(0.55, 0.85, n2)).mul(6));
        const a = shape.mul(a0);
        out.assign(v4(tint.mul(lit).add(glow).mul(a), a));
      });
      If(kind.greaterThan(8.5).and(kind.lessThan(9.5)), () => {
        // DROP: a water streak, lit by the sky and the sun, part of it light added (`heat`) where it is lit from below.
        const across = exp(q.x.mul(q.x).mul(-5));
        const along = fallOff(0.55, 1.0, abs(q.y));
        const a = across.mul(along).mul(a0);
        const lit = uAmbient.add(uSunColor.mul(0.5));
        const add = clamp(heat, 0, 1);
        out.assign(v4(tint.mul(mix(lit, vec3(1.6), add)).mul(a), a.mul(float(1).sub(add))));
      });
      if (sceneColor) {
        If(kind.greaterThan(7.5).and(kind.lessThan(8.5)), () => {
          // HAZE: the scene behind, displaced by the noise (replaces what is under it, weighted by its mask).
          const m = fallOff(0.1, 1.0, r).mul(a0).mul(edge);
          const offs = vec2(n1.sub(0.5), n2.sub(0.5)).mul(0.022).mul(m);
          sceneColor.uvNode = screenUV.add(offs);
          out.assign(v4(sceneColor.rgb.mul(m), m));
        });
      }
      // Soft particles: fade where the quad meets the world (scene depth vs this fragment), and near the camera.
      const sceneZ = perspectiveDepthToViewZ(sceneDepth.r, cameraNear, cameraFar);
      const soft = clamp(aPos.w.mul(selectSoft(kind)), float(0.04), float(SOFT_MAX));
      const fade = clamp(positionView.z.sub(sceneZ).div(soft), 0, 1).mul(smoothstep(0.25, 1.4, positionView.z.negate()));
      return out.mul(fade);
    })();
    return mat;
  }
}

/** 1 below `a`, 0 above `b`, smooth between (`smoothstep` with `edge0 > edge1` is undefined in WGSL and GLSL). */
function fallOff(a: number, b: number, x: N): N {
  return float(1).sub(smoothstep(a, b, x));
}

/** Soft-fade distance factor (× size) per kind. */
function selectSoft(kind: N): N {
  let s: N = float(SOFT_BY_KIND[0]);
  for (let k = 1; k < SOFT_BY_KIND.length; k++) s = select(kind.greaterThan(k - 0.5), float(SOFT_BY_KIND[k]), s);
  return s;
}
