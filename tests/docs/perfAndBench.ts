/**
 * Compiled documentation snippets — Tier-Sized Pools & `bench:ci` Scenarios (`docs/GUIDE.md` §13.10–§13.12).
 * Typechecked by `npm run typecheck` and `tests/docsSnippets.test.ts`.
 */
import {
  QualityManager,
  BenchScenarioRunner,
  FrameRing,
  type QualityTier,
  type BenchScenarioDef,
} from 'fresnel-engine';

/** §13.10 — Tier-sized pool budgets driven by `QualityManager` (`core`). */
export function snippetTierSizedPools() {
  const CAR_POOL_BY_TIER: Record<QualityTier, number> = {
    phone: 62,
    low: 72,
    medium: 96,
    high: 120,
    ultra: 140,
  };
  let maxCars = CAR_POOL_BY_TIER.phone;
  const qm = new QualityManager({
    initial: 'phone',
    onChange: (tier) => {
      maxCars = CAR_POOL_BY_TIER[tier];
    },
  });
  return { qm, maxCars };
}

/** §13.12 — Registering a custom scenario with `BenchScenarioRunner` (`core`). */
export function snippetBenchScenario() {
  const ring = new FrameRing(120);
  ring.push(16.6);

  interface MyCtx {
    setFirstPerson(): void;
  }
  const fpview: BenchScenarioDef<MyCtx> = {
    name: 'fpview',
    duration: 2.0,
    steps: [{ at: 0, label: 'switch-1p', run: (ctx) => ctx.setFirstPerson() }],
  };
  const runner = new BenchScenarioRunner<MyCtx, { frames: number }>({
    ctx: { setFirstPerson: () => {} },
    beginMeasure: () => {},
    frame: () => {},
    endMeasure: () => ({ frames: ring.count }),
  });
  return { ring, fpview, runner };
}
