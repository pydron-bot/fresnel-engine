# Job 442 — Release 130 Gather Branch (`feat/gather-130`)

Branched from **`origin/wip/train-129`** (`4c7ded799`, `package.json` `9.0.0-rc.129`) and merged all four approved branches cleanly:
1. **`origin/feat/texture-sizes`** (`8b3cd5330` — Job 435)
2. **`origin/feat/clothes-five`** (`a8529f593` — Job 436)
3. **`origin/feat/fire-smoke-4`** (`50383a4d3` — Job 437)
4. **`origin/feat/fewer-passes`** (`e9d6deaea` — Job 438)

**Verdict: READY FOR RELEASE 130.** Every branch is clearly beneficial and kept; zero regressions found. Also regenerated `scripts/api/api.json` and `scripts/codemod-7.0/symbol-map.json` so Job 435's new `estimateTextureBytes` export passes `tests/apiSurface.test.ts` and `tests/codemod70.test.ts`.

## Conflict & Overlap Check

- **File overlap vs `c75bb736c..origin/wip/train-129`:** **zero files** (`comm -12` returned empty). Nothing newer on `origin/wip/train-129` was overwritten or lost.
- **Merge conflicts onto `origin/wip/train-129`:** **zero conflicts** across all 4 merges (`28c143a57`, `1cf4df837`, `e874c8969`, `279df08d6`).
- **Internal conflict already resolved inside `feat/fire-smoke-4` (`50383a4d3`):** merging `feat/fire-smoke-3` (`3eef1aa59`) onto `c75bb736c` conflicted in `volumeMarch.ts` / `fireVolume.ts`; kept `compileAtOnce` from `train-129-mends`.

## Quadro P1000 WebGPU Results (Curbside `1920×1080`, `map=city`, `view=chase`)

`0` console errors and `pipeline creation failed = false` across every run.

| Check | `origin/wip/train-129` (Before) | `feat/gather-130` (After) | Δ |
|---|---:|---:|---:|
| **Day (`hour=13, rain=0`) GPU median** | `23.16 ms` | **`22.83 ms`** | **`-0.33 ms`** |
| **Day CPU frame median** | `35.3 ms` | **`34.2 ms`** | **`-1.1 ms`** |
| **Day `late layer: scene colour`** | `0.821 ms` | **`0.014 ms`** | **`-0.807 ms`** |
| **Day `bloom: level 0`** | `1.005 ms` | `1.423 ms` | `+0.418 ms` |
| **Wet Night (`hour=22, rain=0.85`) GPU median** | `26.82 ms` | **`24.96 ms`** | **`-1.86 ms`** |
| **Wet Night CPU frame median** | `38.4 ms` | **`34.5 ms`** | **`-3.9 ms`** |
| **Wet Night `late layer: scene colour`** | `0.825 ms` | **`0.014 ms`** | **`-0.811 ms`** |
| **Wet Night `bloom: level 0`** | `0.980 ms` | `1.452 ms` | `+0.472 ms` |
| **High pipelines / shaders** | `208 / 368` | **`208 / 368`** | **`0 / 0`** |
| **Phone pipelines / shaders (standalone 2× check)** | `157 / 535` | **`157 / 535`** | **`0 / 0`** |

*(Note: during the combined `before.json` / `after.json` batch, running Phone immediately after two 1080p contexts caught async compile mid-flight at `134/489` and `156/533`; standalone 2× checks confirmed both branches compile deterministically to `157 / 535`.)*

## Changed Files (37 total: 35 merged + 2 manifest updates)

- `docs/proof/j367/fire_smoke_before_after.jpg` — Proof sheet from `feat/fire-smoke-2` before/after comparison.
- `docs/proof/j367/fire_smoke_distances.jpg` — Proof sheet from `feat/fire-smoke-2` distance sweep.
- `docs/proof/j433/curbside_ultra_burning_car.jpg` — Curbside Ultra burning car proof from `feat/fire-smoke-3`.
- `docs/proof/j433/fire_blast_night_before_after.jpg` — Night explosion before/after proof from `feat/fire-smoke-3`.
- `docs/proof/j433/fire_distances_before_after.jpg` — Distance before/after proof from `feat/fire-smoke-3`.
- `docs/proof/j436/clothes_five_sheet.jpg` — `pleats` and `overcoat` (`Rest`/`Walk`/`Climb`/`Sit`) proof sheet from Job 436.
- `docs/proof/j437/fire_5dist_3moments.jpg` — 5 distances × 3 moments P1000 proof sheet from Job 437.
- `docs/proof/j438/fewer_passes_and_qao.jpg` — Late-layer gating and QAO comparison sheet from Job 438.
- `docs/roadmap/clothes-five.md` — Job 436 report documenting cloth speedups and stool placement.
- `docs/roadmap/fewer-passes.md` — Job 438 report naming the three `1920×1080` passes and idle gating savings.
- `docs/roadmap/fire-smoke-2.md` — Job 367/432 volumetric fire report.
- `docs/roadmap/fire-smoke-3.md` — Job 433 volumetric fire close-up and rim-detail report.
- `docs/roadmap/fire-smoke-4.md` — Job 437 final volumetric fire report and 5×3 timing table.
- `docs/roadmap/texture-sizes.md` — Job 435 report documenting `_getTextureMemorySize` root cause and upload audit.
- `examples/features/fire-volume/main.ts` — Lowered distance slider minimum from `8` to `2` m for close-up inspection.
- `examples/features/fire-volume/settings.ts` — Tuned `voxelSize: 0.22`, `maxVoxels: 48_000`, `raySteps: 44`.
- `examples/studio-person/street.ts` — Updated stool placement (`benchCenterZ = -0.26`, `seatedHipZ = -0.20`, `iterations: 2`) keeping Job 431 mends.
- `src/experimental/cloth/dress.ts` — Inline typed-array skinning, flat constraint arrays, `recomputeActiveNormals()`, single projection pass.
- `src/experimental/fireVolume/engine/VolumeSlices.ts` — Added `velocityField` texture binding (`@binding(10)`) to slice builder.
- `src/experimental/fireVolume/engine/shaders/fireEmission.ts` — Adjusted below-1800 K blackbody slope (`0.50`) to restore flames at `20/40 m`.
- `src/experimental/fireVolume/engine/shaders/lighting.ts` — Lowered `SMOKE_CUTOFF` from `0.05` to `0.036` for fuller smoke plumes.
- `src/experimental/fireVolume/engine/shaders/sceneVolume.ts` — Threaded `velocityField`, `velocityDivisor`, and time into `fireProMarch`.
- `src/experimental/fireVolume/engine/shaders/volumeBricks.ts` — Added outer-box `boxMargin` (`3.5` voxels) and missing-neighbor `1.5`-voxel edge fade.
- `src/experimental/fireVolume/engine/shaders/volumeMarch.ts` — Added rim cooling (`0.72`) and velocity-advected detail sampling during march.
- `src/experimental/fireVolume/engine/shaders/volumeSlices.ts` — Applied `fireProEdgeFade` and `fireProApplyDetail` inside the half-res slice loop.
- `src/experimental/fireVolume/fireVolume.ts` — Tuned `baseSootGlow: 0.28`, `baseBrightness: 1.45`, `baseSmokeDensity: 8.6`, `dissipation: 0.045` (keeping `compileAtOnce`).
- `src/experimental/fireVolume/library/SceneVolumeRenderer.ts` — Capped sliced pass at `1280×720` (`640×360` slices at 1080p) and passed `velocityField`.
- `src/vfx/effects.ts` — Added `sceneColorNeeded` getter and `needsDepthBuffer = !st.haze` (keeps Phone at `157`).
- `src/vfx/fxParticles.ts` — Tracked live `hazeCount` for `FxKind.HAZE` particles across emit, update, and clear.
- `src/webgpu/core/perfProbe.ts` — Replaced throwing 1-arg `_getTextureMemorySize` call with cached public `estimateTextureBytes`.
- `src/webgpu/post/lateLayer.ts` — Added `sceneColorNeeded` and `needsDepthBuffer` (default `true` for third-party/Phone parity).
- `src/webgpu/post/post.ts` — Shrunk idle `late layer: scene colour` copy to `1×1` when `sceneColorNeeded` and modifiers are idle.
- `tests/benchmark.test.ts` — Replaced stale 1-arg `_getTextureMemorySize` mock with real `1000×1000` texture bytes assertion.
- `tests/j435TextureSizes.test.ts` — Unit tests for `estimateTextureBytes`, cache invalidation, and real `uploadBytes` tracking.
- `tests/j438FewerPasses.test.ts` — Unit tests for tier `needsDepthBuffer` parity and live `hazeCount` / `sceneColorNeeded` gating.
- `scripts/api/api.json` — Regenerated API manifest (`npm run api`) for `estimateTextureBytes`.
- `scripts/codemod-7.0/symbol-map.json` — Regenerated symbol map (`build-map.mjs`) adding `estimateTextureBytes`.

## Verification

- **`npm run typecheck`** (all 3 `tsc` projects): **0 errors**.
- **`npx vitest run` (full suite):** `736/746` passed initially (`7,427/7,439` tests, `2` skipped). Of the `10` failures:
  - `2` were real manifest drift from Job 435's new `estimateTextureBytes` export (`tests/apiSurface.test.ts`, `tests/codemod70.test.ts`) — **fixed** by running `npm run api` and `node scripts/codemod-7.0/build-map.mjs`, both re-verified **`26/26` passed**.
  - `7` timed out under host CPU contention during the initial run — **all `7/7` passed** on clean re-run (`curbsideNearPeople`, `dmsRealism`, `liquids`, `studioStand`, `modelCommand` on parallel re-run; `nightTraffic` `12/12` and `vehicleRules` `5/5` on `--maxWorkers=1`).
  - `1` is the pre-existing Node `v20.20.2` `.ts` import limitation (`tests/tethered/landing.test.ts:536`: `ERR_UNKNOWN_FILE_EXTENSION ".ts"` on `protocol.ts`), unrelated to this branch.
- **Net unit test result (excluding the Node v20 `.ts` spawn test):** **`745/746` files green (`0` regressions).**
