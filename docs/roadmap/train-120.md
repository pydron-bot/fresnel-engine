# Release 120 Graphics & Humanoid Train (Job 340)

Branch: `feat/engine-train-gpu-6` (base `origin/wip/release-119-merge` @ `6e96e1f10`, also merged `95f85aa94` for `burning` recovery & compare entries).

> **Hardware note:** All GPU timings and captures were taken on a **Quadro P1000** (`nvidia / pascal`, Chrome 153, Linux Vulkan WebGPU / WebGL 2). **A Quadro P1000 is not an iPhone.**

## What is new, what it costs, where to see it

All new visual/rig features stay **off by default** in every game (`tests/train120OffByDefault.test.ts` asserts zero forbidden imports in `curbside-city`, `tethered`, `night-drive`, and `external/storm-rescue/src`, plus `buildHumanoidRig` leaves helper joints off by default). `examples/curbside-city/` has **0** source changes relative to `origin/wip/release-119-merge`.

| Job | Branch / Commit | What is new | What it costs | Where to see it |
| --- | --- | --- | --- | --- |
| **314 (2nd look)** | `feat/game-feel-page` (`a8f2b1d2f`) | Courtyard rebuilt with merged engine-kit humanoids (player + wooden guard, backpack LEDs, guard visor/stick), multi-octave rolling grassy hills, and live `DesignedTree` + `grove` trees (`oak_medium`, `pine_large`, `bush_1`, fog `52..148`). | Example-only page cost; zero game cost. | `examples/features/game-feel/index.html` · `docs/proof/j314/j314_second_look_proof.jpg` |
| **318** | `feat/lean-road-shader` (`130a570e9`) | Shared `feWorldFbm` / `feNoiseAt` (`DualWorldLightNode` with `textureLoad` / `texelFetch`, `& 255` wrap) in `src/world/worldLight.ts`, plus rebuilt Curbside `phone.json` shader book. | Fragment WGSL shrank `-1.4` to `-3.4 KB` (`s6 → s10`: `41.5 → 36.6 ms` Tint parse, `-11.8%`). Honest trade-off: 12 L1-cached `textureLoad` fetches vs 3 hardware bilinear fetches per `feWorldFbm` call. | `src/world/worldLight.ts` · `docs/roadmap/lean-road-shader.md` · `examples/public/assets/curbside/shaders/phone.json` (14/14 levels, 557 pipelines, 4,743 KB) |
| **322** | `feat/burning` (`9c92ab1bc`, already in `6e96e1f10` + `95f85aa94`) | Burning sheet with neutral-lamp Step 1 proof, `sfxlab` fire flipbooks along burning edge, weak local firelight (`0.22`), shadow-acne fix, recovery card, and compare-catalog entry. | Example/experimental only (`off` in all games). | `examples/features/burning/index.html?autoBurn=1` |
| **330** | `feat/lag-other-games` (`67d3ae0c6`) | Paced sky / impostor / rolling probe PMREM bakes (`buildProbe` splits cube mip filtering across frames via `PROBE_STEP_SAMPLES`), `scripts/lag-probe.mjs`, and `recoveryKey` / updated stop card in `examples/tethered/src/main.ts`. | Zero extra draw cost; spreads PMREM filtering across multiple frames instead of one burst. | `src/webgpu/post/probe.ts` · `src/webgpu/game/environmentBake.ts` · `examples/features/{grass,lens-light,open-water}` · `examples/night-drive` · `examples/tethered` · `external/storm-rescue` |
| **331** | `feat/pmrem-single-copy` (`1e4ffd1c1`) | `CheckedEnvironment` releases idle staging/spare cubemaps after `gpuIdle(renderer)` instead of holding duplicate copies in VRAM. | Zero runtime shader cost; reclaims idle cubemap VRAM after publish. | `src/webgpu/core/checkedEnvironment.ts` · `src/webgpu/core/gpuIdle.ts` |
| **334** | `feat/helper-joints` (`0f81c3db0`, `92c19ca9e`) | Opt-in 26 procedural helper bones (twist distributors, elbow/knee bulges, shoulder/hip helpers) + `selectHelperPeople` budget selector. Off by default (`helpers: false`). | `0` cost when off; zero per-frame allocations when enabled on selected near people. | `src/assets/humanoid/helpers.ts` · `tests/helperJoints.test.ts` |
| **335** | `feat/clip-check` (`dfc40dbfd`, `1180ffd84`) | 6-side red clipping audit script (`scripts/clip-check.mjs`), self-test, and 9 Curbside GLB × 26 motion baseline table (`13/234` pairs > `15 mm`). | Tooling only (`0` runtime cost). | `scripts/clip-check.mjs` · `docs/proof/j335/` |
| **336** | `feat/video-motion` (`b965df14c`, `df0620c10`, `3264cb012`, `f8618c631`) | Video-to-humanoid retargeting tools (`scripts/video-motion/`) + JSON clips & proof loops for `sit`, `car` (outside `+0.55 m` sill, `< 1.415 m` roof rail), and `apple` (arm-only IK + apple parented to `handR` on grab). Zero raw video data, zero Curbside edits. | Tooling + proof assets only (`0` game runtime cost). | `scripts/video-motion/` · `docs/proof/j336/` |
| **339** | `feat/clip-mend` (`a825168c6`) | Opt-in `keepHandsOut` post-animation arm guard (5 elliptical capsules, asymmetric push-out smoothing). Cuts `clip-check` hits from **`13 / 234 → 0 / 234` (`0` new)**. | `0` cost when off; **`0.0145 ms/person`** (`tuna · Throw`) / **`0.0100 ms/person`** (`player · Idle`) when enabled. | `src/assets/humanoid/keepHandsOut.ts` · `docs/proof/j339/` · `tests/keepHandsOut.test.ts` |

## Train-only fixes

1. **`examples/public/assets/curbside/shaders/phone.json`:** unwrapped `257` double-stringified pipeline states left over from earlier partial retries, then recorded `testlake` (`100`) and `testlake~no-float32-filterable` (`100`) on the merged `worldLight.ts` build. Final book covers all **14 levels** (`557` pipelines, `4,743 KB`).
2. **`scripts/api/api.json`:** regenerated via `npm run api` (`+16` lines) so `tests/apiSurface.test.ts` passes.
3. **`tests/dependencyRules.test.ts`:** added `'assets/humanoid/helpers.ts'` to the humanoid kit allow-list alongside `rig.ts`.
4. **`tests/bayLighting.test.ts`:** updated rolling-probe assertion to step until `!probe.capturing` (checking `scene.environment === null` on every intermediate paced frame and truthy on completion) matching Job 330's stepped PMREM filter.
5. **`tests/train120OffByDefault.test.ts`:** guards default-off state in all games, default-off helper joints in `buildHumanoidRig`, and all 14 `phone.json` levels.

## Verification summary

- **`NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck`:** PASS (all 3 tsconfigs: root, `tsconfig.examples.json`, `tools/editor`).
- **Full `vitest` suite (703 files + `train120OffByDefault.test.ts`):**
  - Initial parallel run: `677 passed / 26 failed` (`7,135` passed / `29` failed).
  - Re-ran the 5 real failures after fixes (`apiSurface` 12/12, `dependencyRules` 6/6, `featureCompare` 8/8, `graphicsStopped` 3/3, `curbsideShaderBook` 8/8, `train120OffByDefault` 3/3, `bayLighting` 6/6) + `articulatedBody`, `dmsLearnedPolicy`, and all 17 CPU-contention timeout files with `--maxWorkers=2`: **`18/18` files (`308/308` tests) PASS**.
  - **Only remaining local failure:** `tests/tethered/landing.test.ts > the shared server > starts with plain node, lets a player in, and refuses a stranger’s page` fails on host `Node.js v20.20.2` (`ERR_UNKNOWN_FILE_EXTENSION: ".ts"`); passes on CI Node 22+.
- **Both-backend P1000 render smoke (`docs/proof/j340/j340_both_backends.jpg`):**
  - `curbside-city`, `burning`, `game-feel`, `grass`, `lens-light`, and `open-water` rendered full 3D frames cleanly on **both WebGPU and WebGL 2** (note: `grass` WebGL 2 uses the sparser non-compute fallback; `burning [webgpu]` logged one transient 404 on run 1 and `[]` on direct reload).
  - `night-drive` and `tethered` booted with **`0` console errors** on both WebGPU and WebGL 2 (captured at loading/landing screens inside the dev-server smoke script).
- **Curbside source diff:** `git diff --name-only origin/wip/release-119-merge..HEAD -- examples/curbside-city/` → empty (`0` files).

## Post-`5a4bb22bd` (`28bbfe37c`, r188 shader-sharing fix) bench results

Merged `origin/wip/release-119-merge` @ `28bbfe37c` cleanly (zero conflicts; `tests/instanceTwins.test.ts` `45/45`, `tests/curbsideShaderBook.test.ts` `8/8`, `tests/train120OffByDefault.test.ts` `3/3` PASS) and ran all four `pages.yml` high-tier benches on SwiftShader (`640×360`, `--quick --ci --budget=0`):

| Bench | Shaders written / Limit | Pipelines / Limit | After warm-up | Result |
| --- | ---: | ---: | ---: | --- |
| `webgpu-high-city` (`idle,combat,chase`) | **`255` / `300`** | **`203` / `335`** | `0` pipes, `0` builds | **PASS** (`benchmark clean`) |
| `webgpu-high-northridge` (`idle`) | **`212` / `255`** | **`171` / `300`** | `0` pipes, `0` builds | **PASS** (`benchmark clean`) |
| `webgl-high-city` (`idle`) | **`265` / `315`** | **`195` / `345`** | `0` pipes, `0` builds | **PASS** (`benchmark clean`) |
| `webgl-high-northridge` (`idle`) | **`223` / `265`** | **`165` / `330`** | `0` pipes, `0` builds | **PASS** (`benchmark clean`) |
