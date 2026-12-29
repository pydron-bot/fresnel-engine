/**
 * Pure TypeScript screen-size RT budget scheduler & reflection/portal math (`src/experimental/portals/budget.ts`).
 * Zero Three.js / DOM imports — safe in Node tests, workers, and WebGPU/WebGL runtimes.
 */
import type { PortalBudgetStats, PortalDrawPlan, PortalKind, PortalTier, PortalViewDesc } from './types';

export const PORTAL_RES_BUCKETS = [64, 128, 192, 256, 384, 512] as const;

export function getPortalBudgetLimits(tier: PortalTier): {
  maxDrawsPerFrame: number;
  maxPixelsPerFrame: number;
  maxResPx: number;
} {
  if (tier === 'phone') {
    return { maxDrawsPerFrame: 1, maxPixelsPerFrame: 256 * 256, maxResPx: 256 };
  }
  return { maxDrawsPerFrame: 3, maxPixelsPerFrame: 512 * 512 + 2 * 256 * 256, maxResPx: 512 };
}

/** Quantize desired pixel dimension proportional to `sqrt(screenFraction)` into a reusable RT bucket. */
export function pickPortalResolution(screenFraction: number, viewportMaxPx: number, tier: PortalTier): number {
  const { maxResPx } = getPortalBudgetLimits(tier);
  const clampedFrac = Math.max(0, Math.min(1, screenFraction));
  const raw = Math.sqrt(clampedFrac) * Math.min(viewportMaxPx, maxResPx * 1.45);
  let chosen: number = PORTAL_RES_BUCKETS[0];
  for (const b of PORTAL_RES_BUCKETS) {
    if (b <= maxResPx && b >= raw * 0.72) { chosen = b; break; }
    if (b <= maxResPx) chosen = b;
  }
  return chosen;
}

const DEFAULT_WEIGHT: Readonly<Record<PortalKind, number>> = {
  door: 2.2,
  mirror: 1.5,
  camera: 1.0,
};

/**
 * Fair round-robin + screen-size budget scheduler:
 *   - Every view is drawn **as large as it is seen** (`pickPortalResolution`).
 *   - When more views are visible than fit in one frame's draw/pixel budget, neglected views accumulate
 *     staleness priority and update **in turn** so none freezes permanently!
 */
export class PortalBudgetScheduler {
  tier: PortalTier;
  private readonly lastDrawn = new Map<string, number>();
  private readonly lastRes = new Map<string, number>();
  private frame = 0;

  constructor(tier: PortalTier = 'high') {
    this.tier = tier;
  }

  planFrame(
    views: readonly PortalViewDesc[],
    viewportMaxPx = 1280,
  ): { toDraw: PortalDrawPlan[]; stats: PortalBudgetStats } {
    this.frame++;
    const limits = getPortalBudgetLimits(this.tier);
    const visible = views.filter((v) => v.visible && v.screenFraction > 0.002);

    const candidates: PortalDrawPlan[] = visible.map((v) => {
      const targetPx = pickPortalResolution(v.screenFraction, viewportMaxPx, this.tier);
      const prev = this.lastDrawn.get(v.id);
      const age = prev === undefined ? 100 : Math.min(20, this.frame - prev);
      const w = v.weight ?? DEFAULT_WEIGHT[v.kind];
      const distBias = 1 / (1 + Math.max(0, v.distance) * 0.04);
      const score = w * (0.25 + v.screenFraction * 4.0) * distBias * (1 + age * 0.85);
      return { id: v.id, kind: v.kind, targetPx, score };
    });

    candidates.sort((a, b) => b.score - a.score);

    const toDraw: PortalDrawPlan[] = [];
    let pxSum = 0;
    for (const c of candidates) {
      if (toDraw.length >= limits.maxDrawsPerFrame) break;
      const cost = c.targetPx * c.targetPx;
      // Always allow the #1 most important view even if budget is tight
      if (toDraw.length > 0 && pxSum + cost > limits.maxPixelsPerFrame) continue;
      toDraw.push(c);
      pxSum += cost;
      this.lastDrawn.set(c.id, this.frame);
      this.lastRes.set(c.id, c.targetPx);
    }

    const resolutions: Record<string, number> = {};
    for (const v of views) {
      resolutions[v.id] = this.lastRes.get(v.id) ?? pickPortalResolution(v.screenFraction, viewportMaxPx, this.tier);
    }

    return {
      toDraw,
      stats: {
        totalViews: views.length,
        visibleViews: visible.length,
        drawnThisFrame: toDraw.length,
        maxDrawsPerFrame: limits.maxDrawsPerFrame,
        totalPixelsDrawn: pxSum,
        maxPixelsPerFrame: limits.maxPixelsPerFrame,
        resolutions,
      },
    };
  }
}

/** Reflect a point across a plane `(planePoint, unitNormal)` for true planar mirror cameras. */
export function reflectPointAcrossPlane(
  p: readonly [number, number, number],
  planePoint: readonly [number, number, number],
  unitNormal: readonly [number, number, number],
): [number, number, number] {
  const dx = p[0] - planePoint[0];
  const dy = p[1] - planePoint[1];
  const dz = p[2] - planePoint[2];
  const dist = dx * unitNormal[0] + dy * unitNormal[1] + dz * unitNormal[2];
  return [
    p[0] - 2 * dist * unitNormal[0],
    p[1] - 2 * dist * unitNormal[1],
    p[2] - 2 * dist * unitNormal[2],
  ];
}

/** Transform viewer position smoothly through a doorway linking World A -> World B! */
export function transformThroughDoor(
  camPos: readonly [number, number, number],
  srcDoorPos: readonly [number, number, number],
  dstDoorPos: readonly [number, number, number],
): [number, number, number] {
  return [
    camPos[0] - srcDoorPos[0] + dstDoorPos[0],
    camPos[1] - srcDoorPos[1] + dstDoorPos[1],
    camPos[2] - srcDoorPos[2] + dstDoorPos[2],
  ];
}
