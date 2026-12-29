/**
 * Standalone gold-first rubbed-in arrival shader helper (`sơn mài` lacquer reveal).
 * Zero imports from any game or rules code — ready to move directly to `src/`.
 */
import { cos, sin, smoothstep, uniform, type NodeRepresentation } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface LacquerArrival {
  readonly uReveal: ReturnType<typeof uniform<number>>;
  readonly uRadius: ReturnType<typeof uniform<number>>;
  /** Set arrival progress in `[0, 1]` (0 = obsidian dark, 0.3–0.6 = gold leaf leading edge, 1 = lacquer color). */
  set(t01: number): void;
  /** Update reveal radius (e.g. `Math.hypot(halfW, halfH) + 2`) so 1.0 clears every corner of any room size. */
  setRadius(radius: number): void;
  /** Compute `{ revealGold, revealColor, arrivalGoldRim }` masks at world position `wp`. */
  sample(wp: N): { revealGold: N; revealColor: N; arrivalGoldRim: N };
}

/**
 * Exact beloved gold-first rubbed-in arrival formula:
 * brushed gold leaf expands organically across the dark lacquer ground, then the painted color
 * rubs through behind the gold leading rim (finishing 100% clean lacquer at `t01 = 1.0`).
 */
export function createLacquerArrival(initial = 1.0, initialRadius = 28.0): LacquerArrival {
  const uReveal = uniform(initial);
  const uRadius = uniform(initialRadius);
  return {
    uReveal,
    uRadius,
    set(t01: number) {
      uReveal.value = Math.max(0, Math.min(1, t01));
    },
    setRadius(radius: number) {
      uRadius.value = Math.max(6, radius);
    },
    sample(wp: N) {
      const warp: N = sin(wp.x.mul(0.85).add(wp.z.mul(1.1))).mul(0.08)
        .add(cos(wp.x.mul(1.9).sub(wp.z.mul(1.4))).mul(0.04));
      const rDist: N = wp.xz.length().div(uRadius).add(warp);
      const revealGold: N = smoothstep(rDist.sub(0.18), rDist.add(0.04), uReveal.mul(1.62));
      const revealColor: N = smoothstep(rDist.sub(0.04), rDist.add(0.14), uReveal.mul(1.38));
      const arrivalGoldRim: N = revealGold.sub(revealColor).max(0);
      return { revealGold, revealColor, arrivalGoldRim };
    },
  };
}

export type { NodeRepresentation };
