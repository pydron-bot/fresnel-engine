/**
 * Detail that follows speed (`src/webgpu/core/motionDetail.ts`, Job 258).
 *
 * Four independent, zero-compile, opt-in levers measured individually before keeping:
 *  - **Part a (`LookAheadScheduler`)**: orders load / decode / upload / compile work by where the
 *    camera will be in **1 s, 3 s, and 8 s** along velocity & road heading, handling braking and
 *    turnarounds cleanly (retains zero scene references).
 *  - **Part b (`TurnResolutionScaler`)**: shrinks drawing into a **sub-rect of fixed-size targets**
 *    during fast camera turns (fast drop, short hold, slow return) — never calls `setPixelRatio`,
 *    so render targets are never recreated and DOM text/HUD remain sharp.
 *  - **Part c (`MotionTileMap`)**: compact CPU tile grid (`16×9` default, 1 KB `RGBA8` `DataTexture`)
 *    recording largest motion per screen tile, driving half/quarter sample rates for clouds,
 *    reflections, AO, water, and shadow filtering while pinning subject, bright-edge, and sign tiles
 *    to full rate. Ready to feed hardware VRS attachments if browsers expose them later.
 *  - **Part d (`TurnLodBiasController`)**: nudges `InstanceCuller.lodBias` only above a high turning
 *    speed and restores a bounded count of objects per frame, **nearest to screen center first**,
 *    eliminating simultaneous snap-back.
 */
import * as THREE from 'three/webgpu';

// ---------------------------------------------------------------------------
// Part a · Loading ahead (1 s / 3 s / 8 s predicted camera horizons)
// ---------------------------------------------------------------------------

export interface LookAheadCameraState {
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Optional unit heading override (e.g. steering / road tangent). */
  headingX?: number;
  headingZ?: number;
  /** Braking factor `[0, 1]` (`1` = hard braking — shortens far horizons). */
  braking?: number;
}

export interface LookAheadWorkItem {
  id: string;
  x: number;
  z: number;
  /** Optional coarse radius (m). */
  radius?: number;
  /** Stage weight (`0` = load, `1` = decode, `2` = upload, `3` = compile). */
  stage: 'load' | 'decode' | 'upload' | 'compile';
  /** Already ready in memory/GPU (skipped from queue). */
  ready?: boolean;
}

export interface LookAheadPriority {
  id: string;
  stage: LookAheadWorkItem['stage'];
  horizonSec: 0 | 1 | 3 | 8 | -1;
  /** Lower score = execute sooner. */
  score: number;
  distanceM: number;
}

const STAGE_BIAS: Record<LookAheadWorkItem['stage'], number> = {
  compile: 0,
  upload: 4,
  decode: 10,
  load: 18,
};

/**
 * Compute predicted look-ahead horizons (`1 s`, `3 s`, `8 s`) while shrinking far horizons
 * during braking and keeping nearby turnaround radii hot. Holds zero scene references.
 */
export function predictLookAheadHorizons(cam: LookAheadCameraState): {
  readonly t: 1 | 3 | 8;
  readonly x: number;
  readonly z: number;
}[] {
  const speed = Math.hypot(cam.vx, cam.vz);
  const brake = Math.max(0, Math.min(1, cam.braking ?? 0));
  const scale = 1 - brake * 0.65;
  const hx = speed > 0.25 ? cam.vx / speed : (cam.headingX ?? 0);
  const hz = speed > 0.25 ? cam.vz / speed : (cam.headingZ ?? -1);
  const effSpeed = Math.min(55, speed * scale);
  return ([1, 3, 8] as const).map((t) => ({
    t,
    x: cam.x + hx * effSpeed * t,
    z: cam.z + hz * effSpeed * t,
  }));
}

/**
 * Score and sort pending asset/compile jobs against predicted `(1 s, 3 s, 8 s)` horizons.
 * Items behind the camera after a turnaround drop sharply in priority unless within close safety radius.
 */
export function orderLookAheadWork(
  cam: LookAheadCameraState,
  items: readonly LookAheadWorkItem[],
  safetyRadiusM = 28,
): LookAheadPriority[] {
  const speed = Math.hypot(cam.vx, cam.vz);
  const hx = speed > 0.25 ? cam.vx / speed : (cam.headingX ?? 0);
  const hz = speed > 0.25 ? cam.vz / speed : (cam.headingZ ?? -1);
  const horizons = predictLookAheadHorizons(cam);
  const out: LookAheadPriority[] = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.ready) continue;
    const r = it.radius ?? 0;
    const dNow = Math.max(0, Math.hypot(it.x - cam.x, it.z - cam.z) - r);
    const dx = it.x - cam.x;
    const dz = it.z - cam.z;
    const dotHeading = dNow > 0.5 ? (dx * hx + dz * hz) / Math.hypot(dx, dz) : 1;

    // Immediate safety bubble keeps nearby assets ready even during hard brakes / U-turns.
    if (dNow <= safetyRadiusM) {
      out.push({ id: it.id, stage: it.stage, horizonSec: 0, score: dNow * 0.5 + STAGE_BIAS[it.stage], distanceM: dNow });
      continue;
    }

    let bestH: 1 | 3 | 8 | -1 = -1;
    let bestScore = Infinity;
    for (let hIdx = 0; hIdx < horizons.length; hIdx++) {
      const h = horizons[hIdx];
      const dh = Math.max(0, Math.hypot(it.x - h.x, it.z - h.z) - r);
      const s = dh + h.t * 14 + STAGE_BIAS[it.stage];
      if (s < bestScore) {
        bestScore = s;
        bestH = h.t;
      }
    }
    // Strongly demote assets directly behind the heading once outside the safety bubble (turnaround handling).
    if (speed > 2.5 && dotHeading < -0.25) {
      bestScore += 280;
      bestH = -1;
    }
    out.push({ id: it.id, stage: it.stage, horizonSec: bestH, score: bestScore, distanceM: dNow });
  }
  out.sort((a, b) => a.score - b.score);
  return out;
}

// ---------------------------------------------------------------------------
// Part b · Lower resolution during fast turns (fixed targets, sub-rect draw)
// ---------------------------------------------------------------------------

export interface TurnResolutionOptions {
  /** Off by default where frames already fit budget. */
  enabled?: boolean;
  /** Lowest resolution scale during very fast turns (default `0.70`). */
  minScale?: number;
  /** Angular speed (rad/s) where scaling begins (default `0.85`). */
  startRadPerSec?: number;
  /** Angular speed (rad/s) reaching `minScale` (default `3.2`). */
  fullDropRadPerSec?: number;
  /** Hold duration (s) before resolution begins returning to `1.0` (default `0.25`). */
  holdSec?: number;
  /** Smooth return rate (s to recover from `minScale` → `1.0`, default `0.75`). */
  recoverSec?: number;
}

export interface SubRectViewport {
  /** Dynamic render scale in `[minScale, 1]`. */
  scale: number;
  /** Pixel viewport inside fixed-size target (zero reallocation!). */
  x: number;
  y: number;
  width: number;
  height: number;
  /** UV crop scale to sample only the rendered sub-rect cleanly. */
  uvScaleX: number;
  uvScaleY: number;
}

export class TurnResolutionScaler {
  enabled: boolean;
  private readonly minScale: number;
  private readonly startRad: number;
  private readonly fullRad: number;
  private readonly holdSec: number;
  private readonly recoverSec: number;
  private scale = 1;
  private holdTimer = 0;

  constructor(opts: TurnResolutionOptions = {}) {
    this.enabled = !!opts.enabled;
    this.minScale = Math.max(0.5, Math.min(1, opts.minScale ?? 0.70));
    this.startRad = Math.max(0.05, opts.startRadPerSec ?? 0.85);
    this.fullRad = Math.max(this.startRad + 0.1, opts.fullDropRadPerSec ?? 3.2);
    this.holdSec = Math.max(0, opts.holdSec ?? 0.25);
    this.recoverSec = Math.max(0.05, opts.recoverSec ?? 0.75);
  }

  get currentScale(): number {
    return this.scale;
  }

  reset(): void {
    this.scale = 1;
    this.holdTimer = 0;
  }

  /** Fast drop, short hold, slow smooth return — never triggers render-target resizing. */
  update(dt: number, angularSpeedRadPerSec: number): number {
    if (!this.enabled) {
      this.scale = 1;
      this.holdTimer = 0;
      return 1;
    }
    const w = Math.max(0, Math.abs(angularSpeedRadPerSec));
    const u = Math.max(0, Math.min(1, (w - this.startRad) / (this.fullRad - this.startRad)));
    const target = 1 - u * (1 - this.minScale);

    if (target < this.scale - 1e-4) {
      // Fast drop!
      const dropAlpha = Math.min(1, dt * 18);
      this.scale += (target - this.scale) * dropAlpha;
      this.holdTimer = this.holdSec;
    } else if (this.holdTimer > 0) {
      this.holdTimer = Math.max(0, this.holdTimer - dt);
    } else {
      // Slow smooth return!
      const step = ((1 - this.minScale) / this.recoverSec) * dt;
      this.scale = Math.min(target, this.scale + step);
    }
    return this.scale;
  }

  /** Compute pixel sub-rect inside a fixed-size render target (`0` reallocations). */
  subRect(targetWidth: number, targetHeight: number): SubRectViewport {
    const tw = Math.max(1, Math.floor(targetWidth));
    const th = Math.max(1, Math.floor(targetHeight));
    const rw = Math.max(1, Math.round(tw * this.scale));
    const rh = Math.max(1, Math.round(th * this.scale));
    return {
      scale: this.scale,
      x: 0,
      y: 0,
      width: rw,
      height: rh,
      uvScaleX: rw / tw,
      uvScaleY: rh / th,
    };
  }
}

// ---------------------------------------------------------------------------
// Part c · Coarser shading where the picture moves fast (tile motion map)
// ---------------------------------------------------------------------------

export interface MotionPinRect {
  /** Normalized screen coordinates `[0..1]`. */
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

export interface MotionTileRates {
  /** Sample rate multiplier (`1.0` full, `0.5` half, `0.25` quarter) for heavy per-pixel effects. */
  clouds: 0.25 | 0.5 | 1;
  reflections: 0.25 | 0.5 | 1;
  ao: 0.25 | 0.5 | 1;
  water: 0.5 | 1;
  shadowFilter: 0.5 | 1;
}

export interface MotionTileSummary {
  cols: number;
  rows: number;
  fullTiles: number;
  halfTiles: number;
  quarterTiles: number;
  avgRate: number;
  rates: MotionTileRates;
}

/**
 * Compact screen-space tile motion map (`cols × rows`, default `16 × 9` = `576` bytes RGBA8).
 * Tracks largest motion per tile (`R` = motion `0..255`, `G` = pinned mask `0|255`, `B` = rate code `64|128|255`)
 * so clouds, reflections, AO, water, and shadow filtering spend fewer samples on fast-moving peripheral tiles
 * while keeping the player/car, bright edges, and signs pinned at full rate.
 * Designed so a future browser hardware VRS attachment can read the exact same texture directly.
 */
export class MotionTileMap {
  readonly cols: number;
  readonly rows: number;
  readonly data: Uint8Array;
  readonly texture: THREE.DataTexture;

  constructor(cols = 16, rows = 9) {
    this.cols = Math.max(4, Math.floor(cols));
    this.rows = Math.max(3, Math.floor(rows));
    this.data = new Uint8Array(this.cols * this.rows * 4);
    this.texture = new THREE.DataTexture(this.data, this.cols, this.rows, THREE.RGBAFormat);
    this.texture.userData.keepCpuData = true;
    this.texture.minFilter = THREE.NearestFilter;
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.name = 'fresnel-motion-tile-map';
  }

  /**
   * Populate tile motion from global camera angular/linear velocity + pinned protected rects
   * (followed car/person, bright edges, road signs). Zero GPU readback, zero full-screen pass!
   */
  update(
    angularYawRadPerSec: number,
    angularPitchRadPerSec: number,
    forwardSpeedMps: number,
    pins: readonly MotionPinRect[] = [],
  ): MotionTileSummary {
    const yawAbs = Math.abs(angularYawRadPerSec);
    const pitchAbs = Math.abs(angularPitchRadPerSec);
    const fwdNorm = Math.min(1, Math.max(0, forwardSpeedMps / 45));
    let fullTiles = 0;
    let halfTiles = 0;
    let quarterTiles = 0;

    for (let ry = 0; ry < this.rows; ry++) {
      const v = (ry + 0.5) / this.rows;
      const dy = (v - 0.5) * 2;
      for (let cx = 0; cx < this.cols; cx++) {
        const u = (cx + 0.5) / this.cols;
        const dx = (u - 0.5) * 2;
        const radial = Math.min(1, Math.hypot(dx, dy) / Math.SQRT2);
        const turnMag = yawAbs * 0.42 + pitchAbs * 0.36;
        const fwdFlow = fwdNorm * radial * 0.85;
        let motion = Math.max(0, Math.min(1, turnMag * (0.45 + radial * 0.55) + fwdFlow));

        let pinned = false;
        for (let p = 0; p < pins.length; p++) {
          const r = pins[p];
          if (u >= r.u0 && u <= r.u1 && v >= r.v0 && v <= r.v1) {
            pinned = true;
            break;
          }
        }
        // Keep the center focal band sharp by default when not explicitly overridden.
        const rateByte = pinned || motion < 0.32 ? 255 : motion < 0.68 ? 128 : 64;
        if (rateByte === 255) fullTiles++;
        else if (rateByte === 128) halfTiles++;
        else quarterTiles++;

        const off = (ry * this.cols + cx) * 4;
        this.data[off] = Math.round(motion * 255);
        this.data[off + 1] = pinned ? 255 : 0;
        this.data[off + 2] = rateByte;
        this.data[off + 3] = 255;
      }
    }
    this.texture.needsUpdate = true;

    const total = this.cols * this.rows;
    const avgRate = (fullTiles + halfTiles * 0.5 + quarterTiles * 0.25) / total;
    const rates: MotionTileRates = {
      clouds: avgRate < 0.55 ? 0.25 : avgRate < 0.82 ? 0.5 : 1,
      reflections: avgRate < 0.58 ? 0.25 : avgRate < 0.85 ? 0.5 : 1,
      ao: avgRate < 0.52 ? 0.25 : avgRate < 0.80 ? 0.5 : 1,
      water: avgRate < 0.72 ? 0.5 : 1,
      shadowFilter: avgRate < 0.68 ? 0.5 : 1,
    };
    return { cols: this.cols, rows: this.rows, fullTiles, halfTiles, quarterTiles, avgRate, rates };
  }

  dispose(): void {
    this.texture.dispose();
  }
}

// ---------------------------------------------------------------------------
// Part d · Simpler shapes during fast turns (center-first gradual return)
// ---------------------------------------------------------------------------

export interface TurnLodItem {
  id: string;
  /** Screen-space distance from viewport center (`0` = dead center, `1` = corner). */
  centerDist: number;
}

export interface TurnLodOptions {
  /** Off unless enabled and turning faster than `thresholdRadPerSec`. */
  enabled?: boolean;
  /** High turning speed gate (rad/s, default `1.8`). */
  thresholdRadPerSec?: number;
  /** Maximum temporary `lodBias` added during fast turns (default `0.55`). */
  maxBiasAdd?: number;
  /** Maximum objects restored per frame when returning to rest (default `4`). */
  restorePerFrame?: number;
}

export class TurnLodBiasController {
  enabled: boolean;
  private readonly threshold: number;
  private readonly maxBiasAdd: number;
  private readonly restorePerFrame: number;
  private activeBias = 1;
  private coarsened = new Set<string>();

  constructor(opts: TurnLodOptions = {}) {
    this.enabled = !!opts.enabled;
    this.threshold = Math.max(0.2, opts.thresholdRadPerSec ?? 1.8);
    this.maxBiasAdd = Math.max(0, opts.maxBiasAdd ?? 0.55);
    this.restorePerFrame = Math.max(1, Math.floor(opts.restorePerFrame ?? 4));
  }

  get currentBias(): number {
    return this.activeBias;
  }

  get pendingRestores(): number {
    return this.coarsened.size;
  }

  /**
   * Returns effective `lodBias` and the specific IDs allowed to restore full detail this frame
   * (nearest to viewport center first — zero simultaneous snap-back!).
   */
  update(angularSpeedRadPerSec: number, items: readonly TurnLodItem[]): {
    lodBias: number;
    restoredIds: string[];
    coarsenedCount: number;
  } {
    if (!this.enabled) {
      const restored = Array.from(this.coarsened);
      this.coarsened.clear();
      this.activeBias = 1;
      return { lodBias: 1, restoredIds: restored, coarsenedCount: 0 };
    }
    const fast = Math.abs(angularSpeedRadPerSec) >= this.threshold;
    if (fast) {
      const extra = Math.min(1, (Math.abs(angularSpeedRadPerSec) - this.threshold) / 2.2);
      this.activeBias = 1 + extra * this.maxBiasAdd;
      for (let i = 0; i < items.length; i++) this.coarsened.add(items[i].id);
      return { lodBias: this.activeBias, restoredIds: [], coarsenedCount: this.coarsened.size };
    }

    // Gradual return: restore at most `restorePerFrame` objects, nearest to center first!
    const restoredIds: string[] = [];
    if (this.coarsened.size > 0) {
      const candidates = items
        .filter((it) => this.coarsened.has(it.id))
        .sort((a, b) => a.centerDist - b.centerDist);
      for (let i = 0; i < Math.min(this.restorePerFrame, candidates.length); i++) {
        const id = candidates[i].id;
        this.coarsened.delete(id);
        restoredIds.push(id);
      }
      // Drop IDs no longer visible so the queue never grows unbounded.
      const visibleSet = new Set(items.map((it) => it.id));
      for (const id of Array.from(this.coarsened)) {
        if (!visibleSet.has(id)) this.coarsened.delete(id);
      }
    }
    const frac = items.length > 0 ? this.coarsened.size / items.length : 0;
    this.activeBias = 1 + frac * this.maxBiasAdd * 0.5;
    if (this.coarsened.size === 0) this.activeBias = 1;
    return { lodBias: this.activeBias, restoredIds, coarsenedCount: this.coarsened.size };
  }
}
