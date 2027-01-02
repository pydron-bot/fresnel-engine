# Job 406 · Storm Rescue `?next=1` Fixes (`feat/storm-engine-3`)

Branched cleanly from `feat/storm-engine-2` @ `62c1e8ba3`. Fixes all 8 items from `NOTES.md`:

1. **Shore spray fires at storm strength (`external/storm-rescue/src/world.ts`):**
   - Previous breakwater offsets (`3.5 m` inside the rubble bank) saw **`0.0 cm`** wave swing; previous sea-stack offset (`s.r * 0.9`) saw **`1.6 cm`** max peak (below `breakerFoam.ts`'s `4 cm` threshold).
   - Moved breakwater barriers seaward to **`14.0 m`** (`stormSprayBarriers()`, `depth = 7.0 m`, `shelter = 1.00`, **`maxPeak = 191.3 cm` / `maxSwing = 359.7 cm`** at `sea = 0.85`), and sea-stack barriers windward to **`1.45 × r`** along `WIND` (**`maxPeak = 175.3 cm` / `maxRise = 171.7 cm/s`**).
   - Verified visually on Quadro P1000 WebGPU (`docs/proof/j406/breakwater_spray.png`, `activeNow: 100`, `peak: 156`, spray puff visible bursting against outer east breakwater face).
   - *Honest note:* `maxParticles = 160` is shared across all outer barriers + 6 sea stacks, so each breakwater segment shows only 1–2 soft puffs at a time.
2. **Torn wreck sail sinks/hides on Reload/Continue (`world.ts`, `rigging.ts`):**
   - `poseWreck()` now always updates `this.wreck.position` / `this.wreck.rotation` before setting `this.wreck.visible = g < 1`.
   - `StormRigging.syncWreckSail()` removes `wreckSailId` whenever `!world.wreck.visible || world.wreckGone >= 1` (re-adding it cleanly if `setWreck(false)` returns to title). Verified in `docs/proof/j406/wreck_gone_adrift.png` (`wreckVisible: false`, `wreckY: -10.25`, `cloths: 2`, zero floating sail).
3. **Lazy imports behind `?next=1` (`game.ts`, `world.ts`, `main.ts`):**
   - `game.ts` uses `import type { StormRigging } from './rigging'` + `await import('./rigging')` inside `attachRigging()` (called from `main.ts` only when `world.nextEnabled`).
   - `world.ts` uses `import type { ShoreSprayEmitter, SprayBarrier }` + `await import('fresnel-engine/experimental')` inside `if (nextEnabled)`.
4. **Shared cloth shader untouched unless opted in (`src/experimental/cloth/view.ts`):**
   - Added `tear?: boolean` to `ClothViewOptions` (default `false`). `alphaTest = 0.45`, `opacityNode`, and the `fray` color term are compiled **only** when `tear: true`. `StormRigging` passes `tear: true`.
5. **No undefined `smoothstep(1, 1, x)` (`src/experimental/cloth/view.ts`):**
   - Clamped lower edge to `float(1.0).sub(max(tearAmt.mul(0.72), 0.01))` so both edges stay strictly distinct even at `tearAmt === 0`.
6. **Rescue line stays off people stepping ashore (`rigging.ts`):**
   - Added `shouldAttachRescueLine(p)`: rejects `p.boarded`, requires `swim` / `hang` / (`move` with `p.float !== null && p.y < L.JETTY.deck - 0.5`).
7. **Mooring ropes attach after boat placement (`game.ts`, `main.ts`):**
   - Moved `StormRigging` creation out of `Game`'s constructor into `await game.attachRigging(scene)` after `this.boat.place(L.START, 0.5)` and `this.boat.present(0, 1, null)`. Verified calm mooring lines in `docs/proof/j406/title_moored.png`.
8. **Regression tests (`tests/stormEngine.test.ts`):**
   - Covers default vs `tear: true` `ClothView`, real `StormSea` + `ShoreSprayEmitter` firing (`peakActive > 0`), `shouldAttachRescueLine`, `poseWreck` non-early-return, lazy imports behind `?next=1`, and `boat.place` ordering.

## Checks
- `npx vitest run tests/stormEngine.test.ts` → **4/4 passed**
- `npx vitest run tests/cloth.test.ts` → **39/39 passed**
- `npx tsc --noEmit` → **exit 0**
- Quadro P1000 WebGPU proof (`docs/proof/j406/`): **`ERRORS: []`**
