# Job 358 — Chestnut Bob Strand Hair (Third Pass, `feat/strand-hair-3`)

Branched from `origin/feat/strand-hair-2` (`20cfee6c0`). All work is opt-in (`?hair=new`, default preset `bob` when enabled). **Phone keeps the old hair by default.**

## Changes

1. **Guides taken straight from Chestnut's sculpted bob (`examples/studio-person/hair.ts`):**
   - Extracted `emitBobLocks()` shared 1:1 with the existing mesh hair (old hair unchanged) and exported `bobLockGuides(segments = 16)` (40 sculpted locks with exact centerlines, frames, elliptical `(rx, ry)`, twist, side sign).
2. **Whole-scalp Poisson roots, wandering hairline, and baby hairs (`examples/studio-person/strandHairFit.ts`):**
   - `frontEdgeY()` wanders `4–8 mm` across the forehead and recedes at both temples.
   - `samplePoissonScalp(150)` covers the whole true `scalp()` mesh including the crown pole, paired to `best.center[bestJ]` using decaying parallel offset so roots stay inside the chin-length bob hem.
   - `sampleHairlineBabyRoots(30)` spawns short fine baby hairs (`9–22 mm`) inside the outer `10 mm` band at 1/3 density, sweeping up and back toward the temples with `25–39°` root lift.
   - `keepOutsideHead()` moves buried `hair.ts` tube roots onto the outer skull surface; `CHESTNUT_COLLIDERS.faceKeepOut` was lowered strictly below the forehead (`maxY: 0.025`, `minZ: 0.058`, previously `0.120` which violently split the forehead and caused `stretch: 3.42` -> **`0.0561`**).
   - `buildScalpCap(..., true)` tucks the feathered scalp cap slightly behind the front baby-hair rim (`vTuck = 0.14 + v * 0.86`) and adds a dark inner under-mantle matching `hair.ts`.
3. **Full cover, helical curl, and richer chestnut shading (`src/experimental/strandHair/`):**
   - Added `StrandHairMeshOptions` (`fullCover`, `taperFrom: 0.85`, `lockClump`, `curlPhaseLocked`, `ribbonWidth`, `segs`, per-tier counts, `babyHairCount`) and optional `restCurve`/`hairline` fields on `ScalpRoot`.
   - `fullCover` keeps full ribbon width and opacity (`subpxCov = 1.0`) up to `t = 0.85`, tapering only over `0.85..1.0`.
   - Helical curl radius stays in `[4.0, 4.6] mm` (within the `[4, 12] mm` requirement), phase-locked per clump (`curlPhaseLocked: true`), ramping smoothly in over `t ∈ [0.28, 0.62]`.
   - Lock cross-section spread stays horizontal + radial (`ox, oz` + capped `oy`) so no vertical offset drops strands below the sculpted chin-length hem.
   - `sim.ts` skips `faceKeepOut` on `hairline` baby hairs and boosts elastic rest-curve retention when `restCurve` is supplied (`stiffness: 0.96`).
   - `hairLight.ts` balances root-to-tip indirect `reach` (`0.54..0.96`) and tints the sheen slightly to remove grey-blonde blowout at the tips; melanin set to `[3.35, 0.88]` for rich dark chestnut.

## Strand & Geometry Counts

| Tier | Default | Guides (locks / Poisson / baby) | Body | Flyaways | Baby hairs | Total strands | Segs | Triangles | Guide tex | Static geo | Max stretch |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **High** | Old (opt-in `?hair=new`) | 220 (40 / 150 / 30) | 11,400 | 360 | 240 | **12,000** | 12 | 264,000 | 56.3 KB | 29.7 MB | 0.0561 |
| **Ultra** | Old (opt-in `?hair=new`) | 220 (40 / 150 / 30) | 19,200 | 360 | 240 | **19,800** | 14 | 514,800 | 56.3 KB | 57.2 MB | 0.0561 |
| **Phone** | **Old** (opt-in `?hair=new`) | 220 (40 / 150 / 30) | 2,560 | 160 | 80 | **2,800** | 8 | 39,200 | 56.3 KB | 4.6 MB | 0.0561 |

## Real-GPU Timings & Errors

Measured with `launchGpuBrowser('vulkan')` on **`nvidia / pascal` (Quadro P1000, Chrome 153, WebGPU — not an iPhone)**, 6-frame GPU-fenced batches (`docs/proof/j358/j358_bench.json`):

| Tier | Condition | `cpuMedMs` | `baseGpuMedMs` | `totalGpuMedMs` | `hairGpuMs` | `sleeping` |
|---|---|---:|---:|---:|---:|---|
| High | rest | 6.8 ms | 4.07 ms | 5.92 ms | **1.85 ms** | `false` |
| High | wind (`4 m/s²`) | 7.2 ms | 3.88 ms | 6.75 ms | **2.87 ms** | `false` |
| Ultra | rest | 16.1 ms | 3.68 ms | 7.48 ms | **3.80 ms** | `false` |
| Ultra | wind (`4 m/s²`) | 8.5 ms | 3.50 ms | 8.13 ms | **4.63 ms** | `false` |
| Phone | rest | 7.5 ms | 2.92 ms | 3.12 ms | **0.20 ms** | `false` |
| Phone | wind (`4 m/s²`) | 10.6 ms | 2.08 ms | 3.37 ms | **1.28 ms** | `false` |

Console errors: **`0`**. Page errors: **`0`**. `pipeline creation failed`: **`0`**.

*Note: CPU simulation ran awake in the 6-frame window (`6.8–7.2 ms` on High). Also note High `rest` sits slightly above the `1.5 ms` target on Pascal (`1.85 ms` at `264k` tris with `256×256` depth shadow pass; `1.07 ms` in the prior run at `0.62 mm` width before the final crown-fill bump).*

## Proof Pictures — Honest One-Line Verdict per View

Sheets: `docs/proof/j358/j358_high_angles.jpg`, `docs/proof/j358/j358_high_top_hairline.jpg`, `docs/proof/j358/j358_phone_angles.jpg`, `docs/proof/j358/j358_phone_top_hairline.jpg`. Inspected full size.

- **High · Front:** Tie to slight edge for **old** — silhouette, chin-length hem, and chestnut color now match closely with livelier fine strands on `NEW`, while `OLD` keeps smoother brow-arch volume and a softer forehead `Roots` fade.
- **High · 3Q:** **New** slightly ahead on fine strand detail along the cheek waves; `OLD` stays cleaner across the left temple and brow curve.
- **High · Side:** **New** ahead on layered fiber texture and face-framing wisps breaking up the silhouette; `OLD` holds more rhythmic S-waves at the back hem.
- **High · Back:** **Old** slightly ahead — `NEW` matches density, chestnut warmth, and nape length with zero washed-out lower half, but reads straighter with softer S-wave valleys than `OLD`.
- **High · Top:** **Old** clearly wins — `NEW` still shows radial parting gaps over the dark scalp cap where locks diverge from the crown pole.
- **High · Hairline close:** **Old** clearly wins — `NEW` eliminates the flat shelf and adds swept baby hairs, but a faint widow's-peak cap smudge and sparser skin transition remain compared to `OLD`'s painted `Roots` patch.
- **Phone · All 6 views:** **Old** clearly wins — `2,800` strands at `1.60 mm` half-width look chunky with visible crown scalp gaps and faceted curves. **Phone keeps the old hair.**

## Conclusion & Recommendation

Huge improvement over pass 2 (`stretch: 3.42 -> 0.0561`, rich chestnut tone, matched chin-length bob outline, full cover down to `0.85`, zero errors), **but `NEW` does not yet beat `OLD` on `Top` or `Hairline close`**, so `studio-person` keeps the old hair by default (especially on Phone) and exposes the bob strands behind `?hair=new`. Next pass if wanted: fill the crown dome with tangential cross-over arcs instead of radial lock pulls, and blend the hairline baby hairs over a softer alpha feather.

## Verification

- `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck` — PASS
- `npx vitest run tests/strandHair.test.ts` — 6/6 PASS (includes `maxSegmentStretch() < 0.08` on `buildChestnutBobGuides` + `CHESTNUT_COLLIDERS`)
- `j358_proof.mjs` on real GPU (`nvidia / pascal`) — `0` errors, `0` `pipeline creation failed`.
