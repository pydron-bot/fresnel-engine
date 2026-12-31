/**
 * Fresnel Engine — `WaterDisturbers` (`src/webgpu/water/disturbers.ts`):
 *
 * Generic multi-body water disturbance simulation built on the engine's `WakeField` (`water.ts`) and
 * `OceanWakeSource` (`ocean.ts`) so ANY moving body (car, person, sphere, boat) displaces water on
 * both lake and ocean surfaces, on BOTH WebGPU and WebGL 2:
 * - Volume-conserving sphere displacement ("add water where the body leaves, remove water where it
 *   enters") adapted from `github.com/jeantimex/webgpu-water` (`moveSphere` pass, MIT licence,
 *   Copyright (c) 2026 Su).
 * - 2D wave-equation height + decaying foam simulation snapped to whole texels around the focus
 *   point (reprojected on shift), uploaded into a half-float `DataTexture` (`128²` on high/ultra, `64²`
 *   on phone/low: half floats filter linearly everywhere, 32-bit floats need an optional feature on
 *   WebGPU and an extension on WebGL 2) so it runs identically on WebGPU and WebGL 2 with zero
 *   compute-shader stalls. Idle (no bodies, the field settled) it does no work and uploads nothing.
 * - Tier-capped body count (`phone: 4`, `low: 6`, `medium: 10`, `high: 16`, `ultra: 24`).
 * - Splash & wake event hooks (`onSplash`) firing when a body plunges into water (`entry`) or
 *   ploughs through it at speed (`wake`).
 */
import * as THREE from 'three/webgpu';
import { texture, uniform } from 'three/tsl';
import type { QualityTier } from '../../core/quality';
import type { WakeField } from './water';
import type { OceanWakeSource } from './ocean';

/** Max simultaneous tracked water-disturbing bodies per quality tier. */
export const WATER_DISTURBER_CAPS: Record<QualityTier, number> = {
  phone: 4,
  low: 6,
  medium: 10,
  high: 16,
  ultra: 24,
};

export interface WaterBodyInput {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  /** Optional water surface height at `(x, z)` (defaults to `waterY` option, `0`). */
  waterY?: number;
}

export interface WaterSplashEvent {
  id: string;
  x: number;
  y: number;
  z: number;
  intensity: number;
  kind: 'entry' | 'wake';
}

export interface WaterDisturbersOptions {
  tier?: QualityTier;
  /** World-space span covered by the wake field in metres (default `48`). */
  span?: number;
  /** Default water surface elevation in metres (default `0`). */
  waterY?: number;
  /** Wave propagation damping per step (default `0.982`). */
  damping?: number;
}

interface TrackedBody {
  x: number;
  y: number;
  z: number;
  radius: number;
  wasSubmerged: boolean;
  wakeCooldown: number;
}

/**
 * Volume of a sphere of radius `r` centered at `(cx, cy, cz)` intersecting a vertical column at `(px, pz)`
 * below `waterY` (after `webgpu-water` `volumeInSphere`, Copyright (c) 2026 Su, MIT).
 */
export function volumeInSphere(
  px: number, pz: number,
  cx: number, cy: number, cz: number,
  r: number,
  waterY = 0,
): number {
  const dx = px - cx;
  const dz = pz - cz;
  const d2 = dx * dx + dz * dz;
  const r2 = r * r;
  if (d2 >= r2) return 0;
  const halfChord = Math.sqrt(r2 - d2);
  const top = Math.min(waterY, cy + halfChord);
  const bot = cy - halfChord;
  return Math.max(0, top - bot);
}

/** 1.0 as a half float. */
const HALF_ONE = THREE.DataUtils.toHalfFloat(1);

export class WaterDisturbers {
  readonly tier: QualityTier;
  readonly maxBodies: number;
  readonly res: number;
  readonly span: number;
  readonly waterY: number;
  readonly texture: THREE.DataTexture;
  readonly wake: WakeField;

  private readonly texData: Uint16Array;
  private hCurr: Float32Array;
  private hPrev: Float32Array;
  private hNext: Float32Array;
  private foam: Float32Array;
  /** Shift scratch (reused). */
  private scratch: Float32Array;
  private idle = true;
  private readonly damping: number;
  private readonly bodies = new Map<string, TrackedBody>();
  private readonly splashListeners: Array<(ev: WaterSplashEvent) => void> = [];
  private centerX = 0;
  private centerZ = 0;
  private readonly centerUniform = uniform(new THREE.Vector2(0, 0));
  private readonly activeUniform = uniform(0);

  constructor(o: WaterDisturbersOptions = {}) {
    this.tier = o.tier ?? 'high';
    this.maxBodies = WATER_DISTURBER_CAPS[this.tier];
    this.res = this.tier === 'phone' || this.tier === 'low' ? 64 : 128;
    this.span = o.span ?? 48;
    this.waterY = o.waterY ?? 0;
    this.damping = o.damping ?? 0.982;

    const n = this.res * this.res;
    this.hCurr = new Float32Array(n);
    this.hPrev = new Float32Array(n);
    this.hNext = new Float32Array(n);
    this.foam = new Float32Array(n);
    this.scratch = new Float32Array(n);
    this.texData = new Uint16Array(n * 4);

    this.texture = new THREE.DataTexture(this.texData, this.res, this.res, THREE.RGBAFormat, THREE.HalfFloatType);
    this.texture.name = `water: disturbers ${this.res}^2`;
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
    this.texture.userData.keepCpuData = true;

    this.wake = {
      textureNode: texture(this.texture),
      centerUniform: this.centerUniform,
      activeUniform: this.activeUniform,
      span: this.span,
    };
  }

  /** Number of currently tracked bodies (capped at `this.maxBodies`). */
  get activeBodyCount(): number {
    return this.bodies.size;
  }

  /** Subscribe to entry splash and high-speed wake events. Returns an unsubscribe function. */
  onSplash(cb: (ev: WaterSplashEvent) => void): () => void {
    this.splashListeners.push(cb);
    return () => {
      const idx = this.splashListeners.indexOf(cb);
      if (idx >= 0) this.splashListeners.splice(idx, 1);
    };
  }

  /** Return an `OceanWakeSource` view for `CrestOcean.createMesh({ wake })`. */
  asOceanWakeSource(): OceanWakeSource {
    const self = this;
    return {
      get texture() { return self.texture; },
      get originX() { return self.centerX; },
      set originX(v: number) { self.centerX = v; },
      get originZ() { return self.centerZ; },
      set originZ(v: number) { self.centerZ = v; },
      worldSize: this.span,
    };
  }

  /** Sample the current wake height (m) at world `(x, z)` (useful for buoyancy and tests). */
  sampleHeight(x: number, z: number): number {
    const u = (x - this.centerX) / this.span + 0.5;
    const v = (z - this.centerZ) / this.span + 0.5;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return 0;
    const c = Math.min(this.res - 1, Math.max(0, Math.floor(u * this.res)));
    const r = Math.min(this.res - 1, Math.max(0, Math.floor(v * this.res)));
    return this.hCurr[r * this.res + c];
  }

  /** Sample the current foam factor (`0..1`) at world `(x, z)`. */
  sampleFoam(x: number, z: number): number {
    const u = (x - this.centerX) / this.span + 0.5;
    const v = (z - this.centerZ) / this.span + 0.5;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return 0;
    const c = Math.min(this.res - 1, Math.max(0, Math.floor(u * this.res)));
    const r = Math.min(this.res - 1, Math.max(0, Math.floor(v * this.res)));
    return this.foam[r * this.res + c];
  }

  /**
   * Step the water disturbance simulation for `bodies` centered near `(focusX, focusZ)`.
   * Caps processed bodies to `this.maxBodies` (nearest to focus).
   */
  step(dt: number, focusX: number, focusZ: number, bodies: readonly WaterBodyInput[]): void {
    const safeDt = Math.min(0.05, Math.max(1e-4, dt));
    const res = this.res;
    const cell = this.span / res;

    // 1. Snap center to whole texels and shift grid if focus moved
    const newCx = Math.round(focusX / cell) * cell;
    const newCz = Math.round(focusZ / cell) * cell;
    const shiftX = Math.round((newCx - this.centerX) / cell);
    const shiftZ = Math.round((newCz - this.centerZ) / cell);
    if (shiftX !== 0 || shiftZ !== 0) {
      this.shiftGrid(shiftX, shiftZ);
      this.centerX = newCx;
      this.centerZ = newCz;
    }
    this.centerUniform.value.set(this.centerX, this.centerZ);

    // Nothing in the water and the field settled: no work, no upload.
    if (bodies.length === 0 && this.idle) {
      this.bodies.clear();
      return;
    }

    // 2. Select up to `maxBodies` nearest bodies
    const selected = bodies.length <= this.maxBodies
      ? bodies
      : [...bodies]
          .sort((a, b) => Math.hypot(a.x - focusX, a.z - focusZ) - Math.hypot(b.x - focusX, b.z - focusZ))
          .slice(0, this.maxBodies);

    const seen = new Set<string>();
    const minX = this.centerX - this.span * 0.5;
    const minZ = this.centerZ - this.span * 0.5;

    // 3. Apply volume-conserving moveSphere displacement (+oldVolume - newVolume) & emit splash/wake hooks
    for (const b of selected) {
      seen.add(b.id);
      const wy = b.waterY ?? this.waterY;
      const submerged = b.y - b.radius < wy;
      const prev = this.bodies.get(b.id);
      if (!prev) {
        this.bodies.set(b.id, { x: b.x, y: b.y, z: b.z, radius: b.radius, wasSubmerged: submerged, wakeCooldown: 0 });
        continue;
      }

      const vy = (b.y - prev.y) / safeDt;
      const horizSpeed = Math.hypot(b.x - prev.x, b.z - prev.z) / safeDt;
      prev.wakeCooldown = Math.max(0, prev.wakeCooldown - safeDt);

      // Entry splash event when crossing into the water surface
      if (submerged && !prev.wasSubmerged && vy < -1.2) {
        this.emitSplash({ id: b.id, x: b.x, y: wy, z: b.z, intensity: Math.min(1, Math.abs(vy) / 10), kind: 'entry' });
      } else if (submerged && horizSpeed > 2.2 && prev.wakeCooldown <= 0) {
        prev.wakeCooldown = 0.14;
        this.emitSplash({ id: b.id, x: b.x, y: wy, z: b.z, intensity: Math.min(1, horizSpeed / 14), kind: 'wake' });
      }

      if (submerged || prev.wasSubmerged) {
        const bx0 = Math.min(prev.x, b.x) - Math.max(prev.radius, b.radius);
        const bx1 = Math.max(prev.x, b.x) + Math.max(prev.radius, b.radius);
        const bz0 = Math.min(prev.z, b.z) - Math.max(prev.radius, b.radius);
        const bz1 = Math.max(prev.z, b.z) + Math.max(prev.radius, b.radius);
        const c0 = Math.max(1, Math.floor((bx0 - minX) / cell));
        const c1 = Math.min(res - 2, Math.ceil((bx1 - minX) / cell));
        const r0 = Math.max(1, Math.floor((bz0 - minZ) / cell));
        const r1 = Math.min(res - 2, Math.ceil((bz1 - minZ) / cell));

        for (let r = r0; r <= r1; r++) {
          const pz = minZ + (r + 0.5) * cell;
          for (let c = c0; c <= c1; c++) {
            const px = minX + (c + 0.5) * cell;
            const oldVol = volumeInSphere(px, pz, prev.x, prev.y, prev.z, prev.radius, wy);
            const newVol = volumeInSphere(px, pz, b.x, b.y, b.z, b.radius, wy);
            const delta = (oldVol - newVol) * 0.35; // +where leaving, -where entering
            if (Math.abs(delta) > 1e-5) {
              const idx = r * res + c;
              this.hCurr[idx] = Math.max(-0.85, Math.min(0.85, this.hCurr[idx] + delta));
              this.foam[idx] = Math.min(1, this.foam[idx] + Math.abs(delta) * 2.2);
            }
          }
        }
      }

      prev.x = b.x; prev.y = b.y; prev.z = b.z;
      prev.radius = b.radius;
      prev.wasSubmerged = submerged;
    }

    for (const id of this.bodies.keys()) {
      if (!seen.has(id)) this.bodies.delete(id);
    }

    // 4. Step 2D wave equation + foam decay and pack into RGBA Float32 DataTexture (`r = hCurr, g = hPrev, b = foam`)
    const next = this.hNext;
    const foamDecay = Math.exp(-1.4 * safeDt);
    let maxEnergy = 0;

    for (let r = 1; r < res - 1; r++) {
      const row = r * res;
      for (let c = 1; c < res - 1; c++) {
        const i = row + c;
        const avg = (this.hCurr[i - 1] + this.hCurr[i + 1] + this.hCurr[i - res] + this.hCurr[i + res]) * 0.25;
        const h = (avg * 2 - this.hPrev[i]) * this.damping;
        next[i] = h;
        const f = this.foam[i] * foamDecay;
        this.foam[i] = f;
        maxEnergy = Math.max(maxEnergy, Math.abs(h), f);

        const o = i * 4;
        this.texData[o] = THREE.DataUtils.toHalfFloat(h);
        this.texData[o + 1] = THREE.DataUtils.toHalfFloat(this.hCurr[i]);
        this.texData[o + 2] = THREE.DataUtils.toHalfFloat(f);
        this.texData[o + 3] = HALF_ONE;
      }
    }

    // The rim stays calm (the reused buffer may hold an old step's values there).
    for (let k = 0; k < res; k++) {
      next[k] = 0;
      next[(res - 1) * res + k] = 0;
      next[k * res] = 0;
      next[k * res + res - 1] = 0;
    }
    // Ping-pong: the old previous buffer becomes the next step's scratch.
    this.hNext = this.hPrev;
    this.hPrev = this.hCurr;
    this.hCurr = next;
    this.activeUniform.value = maxEnergy > 1e-4 ? 1 : 0;
    this.idle = selected.length === 0 && maxEnergy <= 1e-4;
    this.texture.needsUpdate = true;
    this.texture.userData.keepCpuData = true;
  }

  clear(): void {
    this.hCurr.fill(0);
    this.hPrev.fill(0);
    this.hNext.fill(0);
    this.idle = true;
    this.foam.fill(0);
    this.texData.fill(0);
    this.bodies.clear();
    this.activeUniform.value = 0;
    this.texture.needsUpdate = true;
    this.texture.userData.keepCpuData = true;
  }

  dispose(): void {
    this.texture.dispose();
  }

  private emitSplash(ev: WaterSplashEvent): void {
    for (const cb of this.splashListeners) cb(ev);
  }

  private shiftGrid(dx: number, dz: number): void {
    this.hCurr = this.shifted(this.hCurr, dx, dz);
    this.hPrev = this.shifted(this.hPrev, dx, dz);
    this.foam = this.shifted(this.foam, dx, dz);
  }

  /** `a` moved by (dx, dz) texels (what leaves the grid is dropped, what enters is calm); `a` becomes the scratch. */
  private shifted(a: Float32Array, dx: number, dz: number): Float32Array {
    const res = this.res;
    const out = this.scratch;
    out.fill(0);
    for (let r = 0; r < res; r++) {
      const sr = r + dz;
      if (sr < 0 || sr >= res) continue;
      for (let c = 0; c < res; c++) {
        const sc = c + dx;
        if (sc < 0 || sc >= res) continue;
        out[r * res + c] = a[sr * res + sc];
      }
    }
    this.scratch = a;
    return out;
  }
}
