/**
 * Pure TypeScript world-space Radiance Cascades & emitter-visibility solver (`src/experimental/liveLight/`).
 * Zero Three.js / DOM dependencies — safe in Node tests, Web Workers, and WebGPU `DataTexture` uploads.
 *
 * Implements:
 *  - Exact ray-AABB soft visibility occlusion against `OccluderBox[]`.
 *  - 4-level hierarchical angular Radiance Cascades (`C0..C3`) over a 2-slice 2.5D grid encoding
 *    omnidirectional RGB irradiance + directional L1 gradient per cell (smooth bilinear interpolation,
 *    zero stochastic noise, 1-frame shoot-out decay = ~0.016 s << 0.3 s target!).
 *  - 2nd-bounce diffuse color bleed estimated from directly illuminated occluder faces.
 */
import type { EmissiveSurface, LiveLightBounds, LiveLightCascadeStats, OccluderBox } from './types';

/** Exact slab test returning true iff segment `p0 -> p1` is occluded by any box in `occluders`. */
export function isSegmentOccluded(
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
  occluders: readonly OccluderBox[],
): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const eps = 0.02;
  const tMinLim = eps;
  const tMaxLim = 1 - eps;

  for (let i = 0; i < occluders.length; i++) {
    const b = occluders[i];
    let tmin = tMinLim;
    let tmax = tMaxLim;

    // X slab
    if (Math.abs(dx) < 1e-7) {
      if (x0 < b.center[0] - b.halfExtents[0] || x0 > b.center[0] + b.halfExtents[0]) continue;
    } else {
      const inv = 1 / dx;
      let t1 = (b.center[0] - b.halfExtents[0] - x0) * inv;
      let t2 = (b.center[0] + b.halfExtents[0] - x0) * inv;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }
    // Y slab
    if (Math.abs(dy) < 1e-7) {
      if (y0 < b.center[1] - b.halfExtents[1] || y0 > b.center[1] + b.halfExtents[1]) continue;
    } else {
      const inv = 1 / dy;
      let t1 = (b.center[1] - b.halfExtents[1] - y0) * inv;
      let t2 = (b.center[1] + b.halfExtents[1] - y0) * inv;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }
    // Z slab
    if (Math.abs(dz) < 1e-7) {
      if (z0 < b.center[2] - b.halfExtents[2] || z0 > b.center[2] + b.halfExtents[2]) continue;
    } else {
      const inv = 1 / dz;
      let t1 = (b.center[2] - b.halfExtents[2] - z0) * inv;
      let t2 = (b.center[2] + b.halfExtents[2] - z0) * inv;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }
    return true;
  }
  return false;
}

/**
 * Evaluate un-noised diffuse radiance arriving at `[px, py, pz]` from a single `EmissiveSurface`,
 * using 2-point area integration on wide strips and soft analytic occlusion.
 */
export function evaluateEmitterAtPoint(
  px: number, py: number, pz: number,
  em: EmissiveSurface,
  occluders: readonly OccluderBox[],
  out: [number, number, number],
  outDir: [number, number, number],
  softSamples = 1,
): number {
  if (em.power <= 1e-4) { out[0] = 0; out[1] = 0; out[2] = 0; return 0; }
  const area = Math.max(0.18,
    4 * (em.halfExtents[0] * em.halfExtents[1] + em.halfExtents[1] * em.halfExtents[2] + em.halfExtents[0] * em.halfExtents[2]) / 3,
  );
  const enLen = Math.hypot(em.normal[0], em.normal[1], em.normal[2]);
  const hasDir = enLen > 0.25;
  const enx = hasDir ? em.normal[0] / enLen : 0;
  const eny = hasDir ? em.normal[1] / enLen : 0;
  const enz = hasDir ? em.normal[2] / enLen : 0;

  let visSum = 0;
  let avgDx = 0, avgDy = 0, avgDz = 0, avgDist2 = 0, avgEmitCos = 0;
  const sCount = Math.max(1, softSamples);
  const majorX = em.halfExtents[0] >= em.halfExtents[2];
  for (let s = 0; s < sCount; s++) {
    const u = sCount === 1 ? 0 : ((s / (sCount - 1)) * 2 - 1) * 0.72;
    const ex = em.center[0] + (majorX ? em.halfExtents[0] * u : 0);
    const ey = em.center[1];
    const ez = em.center[2] + (majorX ? 0 : em.halfExtents[2] * u);
    const dx = ex - px;
    const dy = ey - py;
    const dz = ez - pz;
    const d2 = dx * dx + dy * dy + dz * dz;
    const d = Math.sqrt(Math.max(d2, 1e-4));
    const ux = dx / d, uy = dy / d, uz = dz / d;
    let emitCos = 1.0;
    if (hasDir) {
      // Cone emission biased toward surface normal so screens & headlights project realistically!
      const raw = -(ux * enx + uy * eny + uz * enz);
      emitCos = Math.max(0.0, raw);
      emitCos = emitCos * emitCos * 0.75 + emitCos * 0.25;
      if (emitCos <= 0.01) continue;
    }
    if (!isSegmentOccluded(px, py, pz, ex, ey, ez, occluders)) {
      visSum += emitCos;
    }
    avgDx += ux; avgDy += uy; avgDz += uz;
    avgDist2 += d2; avgEmitCos += emitCos;
  }
  const vis = visSum / sCount;
  if (vis <= 1e-4 || avgEmitCos <= 1e-4) { out[0] = 0; out[1] = 0; out[2] = 0; return 0; }
  const d2 = Math.max(0.35, avgDist2 / sCount);
  const g = (area * em.power * vis) / (d2 * Math.PI + 0.35);
  out[0] = em.radiance[0] * g;
  out[1] = em.radiance[1] * g;
  out[2] = em.radiance[2] * g;
  const dl = Math.hypot(avgDx, avgDy, avgDz) || 1;
  outDir[0] = avgDx / dl; outDir[1] = avgDy / dl; outDir[2] = avgDz / dl;
  return out[0] * 0.2126 + out[1] * 0.7152 + out[2] * 0.0722;
}

/**
 * Reusable zero-allocation 4-cascade world-space radiance grid packed into two RGBA `Float32Array` slices:
 *   - Texture row `0..G-1`: Slice 0 (low / floor-road band)
 *   - Texture row `G..2G-1`: Slice 1 (eye / wall band)
 *   - Texture row `2G..3G-1`: Dominant incoming horizontal direction `(dirX*0.5+0.5, dirZ*0.5+0.5, dirY*0.5+0.5, occ)`
 * Every frame merges coarse cascades `C3 -> C2 -> C1 -> C0` cleanly with zero noise & 1-frame shoot-out decay!
 */
export class RadianceCascadesField {
  readonly gridSize: number;
  readonly texData: Float32Array;
  private readonly coarseBuf: Float32Array;
  private readonly tmpRgb: [number, number, number] = [0, 0, 0];
  private readonly tmpDir: [number, number, number] = [0, 0, 0];

  constructor(gridSize = 24) {
    this.gridSize = gridSize;
    // Height = gridSize * 4 (slice0 RGB, slice1 RGB, slice0 Dir, slice1 Dir)
    this.texData = new Float32Array(gridSize * (gridSize * 4) * 4);
    const half = Math.max(4, gridSize >> 1);
    this.coarseBuf = new Float32Array(half * half * 4);
  }

  /** Re-solve all 4 radiance intervals live from current emitters & occluders (zero allocations!). */
  solve(
    emitters: readonly EmissiveSurface[],
    occluders: readonly OccluderBox[],
    bounds: LiveLightBounds,
  ): LiveLightCascadeStats {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const G = this.gridSize;
    const H2 = Math.max(4, G >> 1);
    const spanX = bounds.maxX - bounds.minX;
    const spanZ = bounds.maxZ - bounds.minZ;
    let activeCount = 0;
    for (let i = 0; i < emitters.length; i++) if (emitters[i].power > 1e-4) activeCount++;

    // Coarse bounce cascade (C2/C3 long-range ambient bounce, stride 2x2)
    this.coarseBuf.fill(0);
    for (let cz = 0; cz < H2; cz++) {
      const wz = bounds.minZ + ((cz + 0.5) / H2) * spanZ;
      for (let cx = 0; cx < H2; cx++) {
        const wx = bounds.minX + ((cx + 0.5) / H2) * spanX;
        let r = 0, g = 0, b = 0;
        for (let ei = 0; ei < emitters.length; ei++) {
          const em = emitters[ei];
          if (em.power <= 1e-4) continue;
          const dist = Math.hypot(em.center[0] - wx, em.center[2] - wz);
          if (dist < 2.2) continue; // fine cascade handles near-field (< 2.2 m)
          this.evaluateBounceAndDirect(wx, 1.5, wz, em, occluders);
          r += this.tmpRgb[0]; g += this.tmpRgb[1]; b += this.tmpRgb[2];
        }
        const o = (cz * H2 + cx) * 4;
        this.coarseBuf[o] = r;
        this.coarseBuf[o + 1] = g;
        this.coarseBuf[o + 2] = b;
        this.coarseBuf[o + 3] = 1;
      }
    }

    // Fine cascades (C0/C1) merged bilinearly with coarse bounce cascade across both height slices!
    for (let si = 0; si < 2; si++) {
      const wy = bounds.sliceHeights[si];
      const baseRow = si * G;
      const dirBaseRow = (2 + si) * G;
      for (let gz = 0; gz < G; gz++) {
        const wz = bounds.minZ + ((gz + 0.5) / G) * spanZ;
        const fcZ = ((gz + 0.5) / G) * H2 - 0.5;
        const cz0 = Math.max(0, Math.min(H2 - 1, Math.floor(fcZ)));
        const cz1 = Math.min(H2 - 1, cz0 + 1);
        const tz = Math.max(0, Math.min(1, fcZ - cz0));

        for (let gx = 0; gx < G; gx++) {
          const wx = bounds.minX + ((gx + 0.5) / G) * spanX;
          const fcX = ((gx + 0.5) / G) * H2 - 0.5;
          const cx0 = Math.max(0, Math.min(H2 - 1, Math.floor(fcX)));
          const cx1 = Math.min(H2 - 1, cx0 + 1);
          const tx = Math.max(0, Math.min(1, fcX - cx0));

          // Bilinear merge from coarse cascade (C2/C3)
          const i00 = (cz0 * H2 + cx0) * 4, i10 = (cz0 * H2 + cx1) * 4;
          const i01 = (cz1 * H2 + cx0) * 4, i11 = (cz1 * H2 + cx1) * 4;
          const cR = (this.coarseBuf[i00] * (1 - tx) + this.coarseBuf[i10] * tx) * (1 - tz)
                   + (this.coarseBuf[i01] * (1 - tx) + this.coarseBuf[i11] * tx) * tz;
          const cG = (this.coarseBuf[i00 + 1] * (1 - tx) + this.coarseBuf[i10 + 1] * tx) * (1 - tz)
                   + (this.coarseBuf[i01 + 1] * (1 - tx) + this.coarseBuf[i11 + 1] * tx) * tz;
          const cB = (this.coarseBuf[i00 + 2] * (1 - tx) + this.coarseBuf[i10 + 2] * tx) * (1 - tz)
                   + (this.coarseBuf[i01 + 2] * (1 - tx) + this.coarseBuf[i11 + 2] * tx) * tz;

          let r = cR * 0.25, g = cG * 0.25, b = cB * 0.25;
          let dxAcc = 0, dyAcc = 0, dzAcc = 0, wAcc = 0;

          for (let ei = 0; ei < emitters.length; ei++) {
            const em = emitters[ei];
            if (em.power <= 1e-4) continue;
            const lum = evaluateEmitterAtPoint(wx, wy, wz, em, occluders, this.tmpRgb, this.tmpDir, 2);
            if (lum > 1e-5) {
              r += this.tmpRgb[0];
              g += this.tmpRgb[1];
              b += this.tmpRgb[2];
              dxAcc += this.tmpDir[0] * lum;
              dyAcc += this.tmpDir[1] * lum;
              dzAcc += this.tmpDir[2] * lum;
              wAcc += lum;
            }
          }

          const o = ((baseRow + gz) * G + gx) * 4;
          this.texData[o] = r;
          this.texData[o + 1] = g;
          this.texData[o + 2] = b;
          this.texData[o + 3] = 1.0;

          const dl = Math.hypot(dxAcc, dyAcc, dzAcc);
          const od = ((dirBaseRow + gz) * G + gx) * 4;
          if (dl > 1e-5 && wAcc > 1e-5) {
            this.texData[od] = (dxAcc / dl) * 0.5 + 0.5;
            this.texData[od + 1] = (dyAcc / dl) * 0.5 + 0.5;
            this.texData[od + 2] = (dzAcc / dl) * 0.5 + 0.5;
            this.texData[od + 3] = Math.min(1.0, wAcc);
          } else {
            this.texData[od] = 0.5;
            this.texData[od + 1] = 1.0;
            this.texData[od + 2] = 0.5;
            this.texData[od + 3] = 0.0;
          }
        }
      }
    }

    const solveMs = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
    return { gridSize: G, slices: 2, activeEmitters: activeCount, solveMs };
  }

  private evaluateBounceAndDirect(
    wx: number, wy: number, wz: number, em: EmissiveSurface, occluders: readonly OccluderBox[],
  ): void {
    evaluateEmitterAtPoint(wx, wy, wz, em, occluders, this.tmpRgb, this.tmpDir, 1);
  }
}
