/**
 * Deferred neon and shop-window lights (`?neonLight=1`, High and Ultra on WebGPU only; off by default).
 *
 * Sources come straight from `CityNeon.sources` (`cityNeon.ts`: `[x, z, height, length, r, g, b]` linear RGB).
 * Only The City builds `cityNeon`; other towns (`lowkey`, `northridge`, `testlake`, `sterling`, `northpass`, `palmera`)
 * have no `cityNeon` and are left out for now (zero sources, `active = 0`).
 *
 * Combined with `deferredHeadlightsNode` inside `carHeadlights.ts` `light()` so `src/world/worldLight.ts`
 * (`deferredHeadlightsNode` and `night-drive`) stays completely untouched. Runs independently of
 * `worldLight.headlightActive`, so signs still light walls, people and cars when no headlight is on.
 * Sirens and blasts already light materials via `worldLight.ts` and are never included here.
 *
 * Fixed `NEON_SLOTS = 8` uniform slots with a `count` uniform (`4` on High, `8` on Ultra, `0` elsewhere) and
 * an `active` uniform (`0`/`1`), so day/night, blackouts, town switches and High↔Ultra changes never compile
 * a pipeline in play.
 */
import * as THREE from 'three/webgpu';
import {
  Break,
  Fn,
  If,
  Loop,
  dot,
  float,
  getViewPosition,
  inverseSqrt,
  length,
  max,
  min,
  screenUV,
  smoothstep,
  uniform,
  uniformArray,
  vec3,
  vec4,
} from 'three/tsl';
import { worldLight } from '../../src/kits/urban/index';
import type { QualityTier } from '../../src/core/quality';

/** TSL graphs mix node types; typed loosely like `cityNeon.ts` and `worldLight.ts`. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Maximum deferred neon slots compiled into the pass (Ultra cap). */
export const NEON_SLOTS = 8;
/** Nearest active neon lights on High. */
export const NEON_HIGH_COUNT = 4;
/** Nearest active neon lights on Ultra. */
export const NEON_ULTRA_COUNT = 8;
/** Maximum 3D distance (m) from the focus at which a sign can claim a slot. */
export const NEON_MAX_DIST = 48;
/**
 * Hysteresis factor applied to squared distance for signs that already hold a slot.
 * Lower values resist swapping more strongly when standing/jittering between two equidistant signs.
 */
export const NEON_HOLD_HYSTERESIS = 0.55;
/** Slot hand-off fade rate (per second; ~0.22 s full ramp so nothing pops). */
export const NEON_FADE_RATE = 4.5;
/** Power-grid fade rate (per second) so even instant `setPowerCut` transitions fade smoothly to 0. */
export const NEON_POWER_FADE_RATE = 6.0;
/**
 * Deferred irradiance gain tuned alongside `NEON_HALO_FADE` so night pavement brightness under a shop sign
 * stays close to the original additive pool (within ~5% on typical night asphalt lit ~0.08 before neon)
 * while walls, people and cars take the sign's colour.
 */
export const NEON_LIGHT_GAIN = 10.5;
/**
 * Fraction of the painted additive halo in `cityNeon.ts` dimmed under an active deferred neon light
 * so the pavement is not double-counted (scales linearly with the light's smooth fade weight).
 */
export const NEON_HALO_FADE = 0.82;

/** Stride of `CityNeon.sources`: `[x, z, height, length, r, g, b]`. */
export const NEON_SOURCE_STRIDE = 7;

/** Active neon slot cap for a quality tier (`4` High, `8` Ultra, `0` elsewhere). */
export function neonLightCap(tier: QualityTier): number {
  return tier === 'ultra' ? NEON_ULTRA_COUNT : tier === 'high' ? NEON_HIGH_COUNT : 0;
}

export interface NeonLightSource {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly length: number;
  readonly reach: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/** Light reach (m) derived from a tube/sign's length. */
export function neonLightReach(tubeLength: number): number {
  return Math.min(24, Math.max(11, 10 + Math.max(0, tubeLength) * 0.85));
}

/**
 * Unpack `CityNeon.sources` (`[x, z, height, length, r, g, b]`) into structured light entries.
 * Filters out invalid or completely dark entries.
 */
export function extractNeonLightSources(packed: Float32Array | null | undefined): NeonLightSource[] {
  if (!packed || packed.length < NEON_SOURCE_STRIDE) return [];
  const out: NeonLightSource[] = [];
  const count = Math.floor(packed.length / NEON_SOURCE_STRIDE);
  for (let i = 0; i < count; i++) {
    const o = i * NEON_SOURCE_STRIDE;
    const x = packed[o];
    const z = packed[o + 1];
    const y = packed[o + 2];
    const len = packed[o + 3];
    const r = packed[o + 4];
    const g = packed[o + 5];
    const b = packed[o + 6];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) || r + g + b <= 1e-4) continue;
    out.push({
      id: i,
      x,
      y,
      z,
      length: Number.isFinite(len) ? Math.max(0, len) : 0,
      reach: neonLightReach(Number.isFinite(len) ? len : 0),
      r: Math.max(0, r),
      g: Math.max(0, g),
      b: Math.max(0, b),
    });
  }
  return out;
}

export interface NeonSlotState {
  id: number;
  weight: number;
  power: number;
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  reach: number;
}

/** Pure CPU mirror of `deferredNeonLightsNode` for one active light slot (for tests and brightness checks). */
export function evalNeonLight(
  wx: number, wy: number, wz: number,
  nx: number, ny: number, nz: number,
  sx: number, sy: number, sz: number,
  reach: number,
  eff: number,
): number {
  if (eff <= 0 || reach <= 0) return 0;
  const dx = sx - wx;
  const dy = sy - wy;
  const dz = sz - wz;
  const d2 = dx * dx + dy * dy + dz * dz;
  const r2 = reach * reach;
  if (d2 >= r2) return 0;
  const invD = 1 / Math.sqrt(Math.max(d2, 1e-4));
  const ndl = Math.max(0, (nx * dx + ny * dy + nz * dz) * invD) * 0.85 + 0.15;
  const rf = 1 - d2 / r2;
  return (rf * rf / (d2 + 4.0)) * ndl * eff * NEON_LIGHT_GAIN;
}

/** Pure CPU mirror of `neonHaloFadeNode` multiplier (`1` = full halo, `1 - NEON_HALO_FADE` = fully replaced by deferred light). */
export function evalNeonHaloScale(
  wx: number, wy: number, wz: number,
  slots: readonly Pick<NeonSlotState, 'x' | 'y' | 'z' | 'weight' | 'power'>[],
  cap: number,
): number {
  let dim = 0;
  const n = Math.min(cap, slots.length);
  for (let i = 0; i < n; i++) {
    const st = slots[i];
    const eff = st.weight * st.power;
    if (eff <= 0.005) continue;
    const d = Math.hypot(wx - st.x, wy - st.y, wz - st.z);
    const t = Math.max(0, Math.min(1, (d - 2.8) / (7.5 - 2.8)));
    const smooth = t * t * (3 - 2 * t);
    const k = eff * (1 - smooth);
    if (k > dim) dim = k;
  }
  return 1 - dim * NEON_HALO_FADE;
}

/** Uniform bundle shared between `deferredNeonLightsNode` and `cityNeon.ts` `haloMaterial` (when `?neonLight=1` is active). */
export interface NeonHaloFade {
  readonly pos: N;
  readonly count: N;
  readonly active: N;
}

export interface NeonLightUniforms extends NeonHaloFade {
  readonly col: N;
}

export type NeonPowerQuery = (x: number, z: number) => number;

const alwaysPowered: NeonPowerQuery = () => 1;

/**
 * Selects the nearest `cap` neon sources with hysteresis and smooth fade-in/out weights, and fades each
 * slot's power contribution smoothly toward `powerOf(x, z)`. Zero allocations per frame once sources are set.
 */
export class NeonLightSlots {
  readonly slots: NeonSlotState[] = Array.from({ length: NEON_SLOTS }, () => ({
    id: -1, weight: 0, power: 0, x: 0, y: 0, z: 0, r: 0, g: 0, b: 0, reach: 14,
  }));
  private sources: readonly NeonLightSource[] = [];
  private maxSlots = 0;
  private activeCount = 0;
  private readonly want = new Int32Array(NEON_SLOTS).fill(-1);
  private readonly picked = new Int32Array(NEON_SLOTS).fill(-1);
  private readonly pickedPow = new Float32Array(NEON_SLOTS);
  private readonly wantPow = new Float32Array(NEON_SLOTS);
  private readonly maxDist2 = NEON_MAX_DIST * NEON_MAX_DIST;

  setSources(sources: readonly NeonLightSource[]): void {
    this.sources = sources;
    this.clear();
  }

  setCap(cap: number): void {
    const next = Math.max(0, Math.min(NEON_SLOTS, cap | 0));
    if (next === this.maxSlots) return;
    this.maxSlots = next;
    for (let s = next; s < NEON_SLOTS; s++) {
      const st = this.slots[s];
      st.id = -1;
      st.weight = 0;
      st.power = 0;
    }
  }

  get cap(): number {
    return this.maxSlots;
  }

  get active(): number {
    return this.activeCount;
  }

  clear(): void {
    for (let s = 0; s < NEON_SLOTS; s++) {
      const st = this.slots[s];
      st.id = -1;
      st.weight = 0;
      st.power = 0;
    }
    this.activeCount = 0;
  }

  /**
   * Update slot assignment and fade weights for one frame.
   * Returns how many slots currently emit light (`weight * power > 0.005`).
   */
  update(
    fx: number, fy: number, fz: number,
    dt: number,
    night: number,
    powerOf: NeonPowerQuery = alwaysPowered,
  ): number {
    const { slots, sources, want, picked, pickedPow, wantPow, maxSlots: cap } = this;
    if (night < 0.01 || cap === 0 || sources.length === 0) {
      this.activeCount = 0;
      for (let s = 0; s < NEON_SLOTS; s++) {
        slots[s].weight = 0;
        slots[s].power = 0;
        slots[s].id = -1;
      }
      return 0;
    }

    const safeDt = Math.max(0, dt);
    const weightStep = Math.min(1, safeDt * NEON_FADE_RATE);
    const powerStep = Math.min(1, safeDt * NEON_POWER_FADE_RATE);

    want.fill(-1);
    wantPow.fill(0);
    let pickedN = 0;

    // Pick up to `cap` nearest powered sources using hysteresis for any source already holding a slot.
    for (let pick = 0; pick < cap; pick++) {
      let bestIdx = -1;
      let bestScore = Infinity;
      let bestHeldSlot = -1;
      let bestPow = 0;
      for (let i = 0; i < sources.length; i++) {
        let already = false;
        for (let p = 0; p < pickedN; p++) {
          if (picked[p] === i) { already = true; break; }
        }
        if (already) continue;
        const s = sources[i];
        const dx = s.x - fx;
        const dy = s.y - fy;
        const dz = s.z - fz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= this.maxDist2) continue;

        let held = -1;
        for (let k = 0; k < cap; k++) {
          if (slots[k].id === s.id && want[k] < 0) { held = k; break; }
        }
        const score = d2 * (held < 0 ? 1 : NEON_HOLD_HYSTERESIS);
        if (score >= bestScore) continue;

        const pVal = Math.max(0, Math.min(1, powerOf(s.x, s.z)));
        if (pVal <= 0.005) continue;

        bestScore = score;
        bestIdx = i;
        bestHeldSlot = held;
        bestPow = pVal;
      }
      if (bestIdx < 0) break;
      picked[pickedN] = bestIdx;
      pickedPow[pickedN] = bestPow;
      pickedN++;
      if (bestHeldSlot >= 0) {
        want[bestHeldSlot] = bestIdx;
        wantPow[bestHeldSlot] = bestPow;
      }
    }

    // Assign unpinned newcomers into the remaining free slots.
    for (let p = 0, s = 0; p < pickedN; p++) {
      const idx = picked[p];
      let pinned = false;
      for (let k = 0; k < cap; k++) {
        if (want[k] === idx) { pinned = true; break; }
      }
      if (pinned) continue;
      while (s < cap && want[s] >= 0) s++;
      if (s >= cap) break;
      want[s] = idx;
      wantPow[s] = pickedPow[p];
    }

    let shining = 0;
    for (let s = 0; s < NEON_SLOTS; s++) {
      const st = slots[s];
      if (s >= cap) {
        st.id = -1;
        st.weight = 0;
        st.power = 0;
        continue;
      }
      const idx = want[s];
      const next = idx < 0 ? null : sources[idx];
      if (next && st.id === next.id) {
        st.x = next.x; st.y = next.y; st.z = next.z;
        st.r = next.r; st.g = next.g; st.b = next.b;
        st.reach = next.reach;
        st.weight = Math.min(1, st.weight + weightStep);
        const targetPow = wantPow[s];
        st.power += Math.max(-powerStep, Math.min(powerStep, targetPow - st.power));
      } else {
        // Fade the previous occupant out completely before letting a newcomer take this slot.
        if (st.id >= 0) {
          const targetPow = Math.max(0, Math.min(1, powerOf(st.x, st.z)));
          st.power += Math.max(-powerStep, Math.min(powerStep, targetPow - st.power));
          st.weight = Math.max(0, st.weight - weightStep);
        } else {
          st.weight = 0;
          st.power = 0;
        }
        if (st.weight === 0 || st.power <= 0.005) {
          if (next) {
            st.id = next.id;
            st.x = next.x; st.y = next.y; st.z = next.z;
            st.r = next.r; st.g = next.g; st.b = next.b;
            st.reach = next.reach;
            st.weight = weightStep;
            st.power = wantPow[s];
          } else {
            st.id = -1;
            st.weight = 0;
            st.power = 0;
          }
        }
      }
      if (st.weight * st.power > 0.005) shining++;
    }

    this.activeCount = shining;
    return shining;
  }
}

/**
 * Deferred neon and shop-window lighting pass (`vec4(rgb, 0)`), composed alongside `deferredHeadlightsNode`
 * in `carHeadlights.ts` `light()`. Does not depend on `worldLight.headlightActive`.
 */
export function deferredNeonLightsNode(
  depthTex: N,
  normalTex: N,
  uProjInv: N,
  uCamWorld: N,
  uniforms: NeonLightUniforms,
): N {
  return Fn(() => {
    const out = vec4(0, 0, 0, 0).toVar();
    const uv0 = screenUV.toVar();
    // Sample depth outside non-uniform branches so Tint/WGSL always accepts the pass.
    const d0 = depthTex.sample(uv0).r.toVar();
    If(worldLight.night.greaterThanEqual(0.01).and(uniforms.active.greaterThan(0)), () => {
      If(d0.lessThan(0.9995), () => {
        const nView = normalTex.sample(uv0).level(float(0)).rgb.toVar();
        const nLen2 = dot(nView, nView).toVar();
        If(nLen2.greaterThan(0.01), () => {
          const wp = uCamWorld.mul(vec4(getViewPosition(uv0, min(d0, float(0.9999)), uProjInv), 1.0)).xyz.toVar();
          const nW = uCamWorld.mul(vec4(nView.mul(inverseSqrt(nLen2)), 0.0)).xyz.toVar();
          const n = nW.mul(inverseSqrt(max(dot(nW, nW), float(1e-5)))).toVar();
          const col = vec3(0).toVar();
          Loop(NEON_SLOTS, ({ i }: { i: N }) => {
            If(i.greaterThanEqual(uniforms.count), () => {
              Break();
            });
            const p = (uniforms.pos.element(i) as N).toVar();
            If(p.w.greaterThan(0.005), () => {
              const c = (uniforms.col.element(i) as N).toVar();
              const toL = p.xyz.sub(wp).toVar();
              const d2 = dot(toL, toL).toVar();
              const r2 = c.w.mul(c.w).toVar();
              If(d2.lessThan(r2), () => {
                const invD = inverseSqrt(max(d2, float(1e-4)));
                const ndl = max(dot(n, toL.mul(invD)), float(0)).mul(0.85).add(0.15);
                const rf = float(1).sub(d2.div(r2));
                const att = rf.mul(rf).div(d2.add(4.0));
                col.addAssign(c.rgb.mul(att.mul(ndl).mul(p.w).mul(NEON_LIGHT_GAIN)));
              });
            });
          });
          out.assign(vec4(col.mul(worldLight.night), 0));
        });
      });
    });
    return out;
  })();
}

/**
 * Multiplier in `[1 - NEON_HALO_FADE, 1]` applied ONLY inside `cityNeon.ts` `haloMaterial` when `?neonLight=1`
 * is active on High/Ultra WebGPU. When `?neonLight=1` is off, `haloMaterial` does not call this at all.
 */
export function neonHaloFadeNode(worldPos: N, fade: NeonHaloFade): N {
  return Fn(() => {
    const dim = float(0).toVar();
    If(fade.active.greaterThan(0), () => {
      const wp = vec3(worldPos).toVar();
      Loop(NEON_SLOTS, ({ i }: { i: N }) => {
        If(i.greaterThanEqual(fade.count), () => {
          Break();
        });
        const p = (fade.pos.element(i) as N).toVar();
        If(p.w.greaterThan(0.005), () => {
          const d = length(wp.sub(p.xyz));
          const k = p.w.mul(float(1).sub(smoothstep(float(2.8), float(7.5), d)));
          dim.assign(max(dim, k));
        });
      });
    });
    return float(1).sub(dim.mul(NEON_HALO_FADE));
  })();
}

/**
 * Runtime controller owned by `CarHeadlights` only when `?neonLight=1` is enabled on WebGPU.
 * Owns its own uniforms (no global state shared across towns) and cleans up safely on town switch / dispose.
 */
export class NeonLights {
  readonly selector = new NeonLightSlots();
  readonly posValues = Array.from({ length: NEON_SLOTS }, () => new THREE.Vector4());
  readonly colValues = Array.from({ length: NEON_SLOTS }, () => new THREE.Vector4(0, 0, 0, 14));
  readonly uniforms: NeonLightUniforms;
  private disposed = false;

  constructor() {
    this.uniforms = {
      pos: uniformArray(this.posValues, 'vec4'),
      col: uniformArray(this.colValues, 'vec4'),
      count: uniform(0, 'int'),
      active: uniform(0),
    };
  }

  /** Shared uniform view passed into `cityNeon.ts` `haloMaterial` when `?neonLight=1` is on. */
  get haloFade(): NeonHaloFade {
    return this.uniforms;
  }

  setTier(tier: QualityTier): void {
    const cap = neonLightCap(tier);
    this.selector.setCap(cap);
    this.uniforms.count.value = cap;
    this.sync();
  }

  setSources(packed: Float32Array | null | undefined): void {
    this.selector.setSources(extractNeonLightSources(packed));
    this.sync();
  }

  node(depthTex: N, normalTex: N, uProjInv: N, uCamWorld: N): N {
    return deferredNeonLightsNode(depthTex, normalTex, uProjInv, uCamWorld, this.uniforms);
  }

  update(
    fx: number, fy: number, fz: number,
    dt: number,
    night: number,
    powerOf: NeonPowerQuery = alwaysPowered,
  ): number {
    if (this.disposed) return 0;
    const shining = this.selector.update(fx, fy, fz, dt, night, powerOf);
    this.sync();
    return shining;
  }

  private sync(): void {
    let any = 0;
    for (let i = 0; i < NEON_SLOTS; i++) {
      const st = this.selector.slots[i];
      const eff = st.weight * st.power;
      this.posValues[i].set(st.x, st.y, st.z, eff);
      this.colValues[i].set(st.r, st.g, st.b, st.reach);
      if (eff > 0.005) any = 1;
    }
    this.uniforms.active.value = any;
  }

  clear(): void {
    this.selector.clear();
    this.sync();
  }

  dispose(): void {
    this.disposed = true;
    this.selector.setSources([]);
    this.uniforms.count.value = 0;
    this.sync();
  }
}
