# Curbside Loading & Travel (`origin/wip/loading` `a50b1881` vs `origin/main` `9c433e3c`) — Quadro P1000

- **Date:** 2026-12-24
- **Branches compared:** `origin/wip/loading` at `a50b1881` (`Merge branch 'wip/travel' into wip/loading`, containing `5a8fae22` `Merge main (9.0.0-rc.58) into travel`) vs `origin/main` at `9c433e3c` (`9.0.0-rc.58`, Curbside `0.99.32`). Measurement only — **no prototype or Curbside code edited or brought onto `feat/tether-aaa`**.
- **Hardware / Browser:** NVIDIA Quadro P1000 (`4096 MiB`, Vulkan `1.4.312`), Playwright Chromium `153.0.8010.12` (`FRESNEL_GPU=1`, `xvfb-run -a`). `KHR_parallel_shader_compile`: `false`; `EXT_disjoint_timer_query_webgl2`: `true`.
- **Build finding (`typecheck` failure):** `origin/wip/loading` (`a50b1881`) fails `npm run build:demo` during `typecheck` with:
  ```text
  examples/curbside-city/game.ts:9697:5 - error TS2304: Cannot find name 'districtBanner'.
  ```
  `d456d6e9` (on `main` `rc.58`) removed `districtBanner`, while `26de06be` (on `wip/travel`) added `districtBanner.classList.remove('show');` inside `carryOn`; the merge left that orphaned line. Measured using `npm run build:site` (which skips `typecheck`) without repairing it. `origin/main` (`9c433e3c`) built cleanly via `npm run build:demo`.

## 1. Cold Loads (`city` & `northridge`, `tier=high`, 24 interleaved runs)

3 rounds × 2 builds (`main`, `loading`) × 2 maps (`city`, `northridge`) × 2 renderers (`webgpu`, `webgl`), `1280×720`, `seed=17`, fresh browser context per run, `30 s` active driving after boot. Values are medians with `(min–max)`.

| Renderer | Map | Build | Total (ms) | `prewarm` (ms) | `mainBuild` (ms) | Longest task (ms) | Long tasks | Pipelines | `shared` | `builds reused` | Play `p50 / p95 / p99 / max` (ms) | `inPlay` | Errs / Warns |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|:---:|
| WebGPU | `city` | `main` (`9c433e3c`) | 24,511 (24,347–25,141) | 17,628 (17,382–18,012) | 16,997 (16,595–17,417) | 2,369 (2,362–2,370) | 93 | 412 | 59 | 197 | 16.7 / 33.4 / 33.5 / 50.1 | 0 | 0 / 2 |
| WebGPU | `city` | `loading` (`a50b1881`) | **14,385** (14,307–14,626) | **7,193** (7,131–7,388) | **6,877** (6,746–6,983) | 2,504 (2,496–2,508) | **46** | 295 | 37 | **359** | 16.7 / 33.4 / 33.4 / 50.1 | 0 | 0 / 2 |
| WebGL 2 | `city` | `main` (`9c433e3c`) | 36,174 (35,853–36,439) | 29,377 (28,992–29,634) | 28,486 (28,147–28,758) | 2,325 (2,315–2,359) | 144 | 780 | 0 | 0 | 33.3 / 33.4 / 50.0 / 66.7 | 0 | 0 / 0 |
| WebGL 2 | `city` | `loading` (`a50b1881`) | **17,360** (17,081–17,690) | **10,173** (9,991–10,511) | **8,313** (8,288–8,446) | 2,468 (2,454–2,493) | **59** | 308 | 0 | **308** | **16.7** / 33.4 / **33.4** / **50.0** | 0 | 0 / 0 |
| WebGPU | `northridge` | `main` (`9c433e3c`) | 28,193 (27,980–28,257) | 21,897 (21,735–21,916) | 21,069 (20,999–21,176) | 2,141 (2,132–2,157) | 109 | 388 | 61 | 362 | 16.7 / 33.3 / 33.4 / 50.1 | 0 | 0 / 1 |
| WebGPU | `northridge` | `loading` (`a50b1881`) | **13,014** (12,944–13,069) | **6,496** (6,476–6,585) | **6,181** (6,141–6,234) | 2,229 (2,219–2,242) | **44** | 278 | 39 | **680** | 16.7 / **16.8** / 33.3 / 50.0 | 0 | 0 / 1 |
| WebGL 2 | `northridge` | `main` (`9c433e3c`) | 46,385 (46,250–46,449) | 40,277 (40,155–40,323) | 39,143 (39,018–39,187) | 2,126 (2,120–2,135) | 189 | 1,085 | 0 | 0 | 16.7 / 33.4 / 33.4 / 50.1 | 0 | 0 / 0 |
| WebGL 2 | `northridge` | `loading` (`a50b1881`) | **16,721** (16,666–16,839) | **10,337** (10,240–10,487) | **8,458** (8,420–8,529) | 2,214 (2,210–2,233) | **59** | 291 | 0 | **617** | 16.7 / 33.3 / 33.4 / 50.1 | 0 | 0 / 0 |

### Key deltas (`loading` vs `main`)
- **Total cold load:** WebGPU `city` **−41.3%**, WebGL 2 `city` **−52.0%**, WebGPU `northridge` **−53.8%**, WebGL 2 `northridge` **−64.0%**.
- **`prewarm`:** WebGPU `city` **−59.2%**, WebGL 2 `city` **−65.4%**, WebGPU `northridge` **−70.3%**, WebGL 2 `northridge` **−74.3%** (`mainBuild` **−59.5% to −78.4%**).
- **WebGL 2 `builds reused`:** jumped from **`0` → `308`** (`city`) and **`0` → `617`** (`northridge`), cutting WebGL 2 pipeline counts **−60.5%** (`780 → 308`) and **−73.2%** (`1,085 → 291`). (`compiled while building` was `289–304` on WebGPU `city`, `267–278` on WebGPU `northridge`, and `0` on WebGL 2 on both builds.)
- **Longest single task (`PerformanceObserver`):** slightly **higher** on `loading` (`+88 to +143 ms`, `+4.1% to +6.2%`), while total long-task count dropped **−50.5% to −68.8%** (`93 → 46`, `144 → 59`, `109 → 44`, `189 → 59`).
- **30 s driving:** **`0` mid-play pipeline compiles (`inPlay = 0`), `0` console errors, `0` page errors** across all 24 loads. WebGPU frame counts rose in every group (and HUD round-1 fps improved on the saved shots: `38 → 48 fps` WebGPU `city`, `33 → 43 fps` WebGL 2 `northridge`).
- **Warnings:** identical on `main` and `loading` — WebGPU `city` logged 2 (`Draw with a vertex count of 0 is unusual`, `Draw with an index count of 0 is unusual`), WebGPU `northridge` logged 1 (`Draw with an index count of 0 is unusual`), and WebGL 2 logged `0`.

## 2. Travel Probe (`scripts/travel-probe.mjs`)

### 2a. Follow-up on `origin/wip/loading` `b61a5832` (fixes `districtBanner`) — `24/24` legs passed

`origin/wip/loading` moved to `b61a5832` (`Merge branch 'wip/travel' into wip/loading`, adding `84c2daa2` stripped foliage-atlas capture, `bb1661b6` frame-pacer slow-frame step sizing, and `26b8a6f1` loop-road car framing, and removing the orphaned `districtBanner` line). `npm run typecheck` passed and `npm run build:site` succeeded cleanly.

- **Reliability:** **`24 / 24` crossings passed** across all 4 default-route configs (`webgpu phone`, `webgpu high`, `webgl phone`, `webgl high`): **`0` problems, `0` console/page errors, `0` mid-play compiles (`inPlay = 0`), `0` traffic hits.**
- **Comparison vs `origin/wip/travel` `7dbb35d4` (`CURBSIDE_TRAVEL_REPORT.md`):**

| Config | `7dbb35d4` worst `still` / `over` (ms) | `b61a5832` worst `still` / `over` (ms) | `7dbb35d4` `ready` (mean) | `b61a5832` `ready` (mean) | `7dbb35d4` `lowkey -> city` `prewarm` / `mainBuild` | `b61a5832` `lowkey -> city` `prewarm` / `mainBuild` | WebGL 2 `builds reused` (`lowkey -> city`) | `frame / prep` (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|:---:|
| WebGPU `phone` | `950` / `83` | `933` / `67` | `10–18 s` (`14.1 s`) | `12–18 s` (`15.3 s`) | `7,633–8,033` / `3,754–3,773` | `7,002` / `3,665` | n/a (`170`, `shared: 3`) | `17 / 17` |
| WebGPU `high` | `1,067` / `100` | `1,233` / `67` | `26–41 s` (`33.2 s`) | **`17–28 s`** (`23.2 s`) | `25,649–27,072` / `14,091–14,131` | **`13,506` / `6,488`** | n/a (`359`, `shared: 5`) | `17 / 17` |
| WebGL 2 `phone` | `933` / `83` | `917` / `67` | `21–32 s` (`25.5 s`) | **`12–19 s`** (`16.0 s`) | `19,021–19,210` / `10,847–10,956` | **`7,308` / `3,559`** | **`0` → `170`** (`cwb: 0 → 49`) | `17 / 17` |
| WebGL 2 `high` | `2,150` / `1,383` | **`1,250` / `83`** | `41–60 s` (`48.4 s`) | **`23–31 s`** (`27.3 s`) | `39,154–42,111` / `24,844–26,393` | **`16,818` / `8,555`** | **`0` → `308`** (`cwb: 0 → 136`) | **`17 / 17`** (was `17 / 17–50`) |

- **Big wins on WebGL 2:**
  - `builds reused` (`lowkey -> city`): **`0` → `170`** (`phone`) and **`0` → `308`** (`high`); `compiled while building` **`0` → `49`** (`phone`) and **`0` → `136`** (`high`).
  - `lowkey -> city` `prewarm` fell **−61.8%** on WebGL 2 `phone` (`19.0–19.2 s → 7.3 s`), **−58.6%** on WebGL 2 `high` (`39.2–42.1 s → 16.8 s`), and **−48.8%** on WebGPU `high` (`25.6–27.1 s → 13.5 s`).
  - WebGL 2 `high` hand-over `over` spikes (`1,317–1,383 ms`) disappeared completely (**max `83 ms`**, **−94.0%**), and `frameWhilePreparingMs` stayed **`17 ms` on all 24 legs** across all 4 configs.
- **Two remaining deterministic freezes on `b61a5832` (`high`):**
  1. **New since `7dbb35d4` (`rc.54`):** `new CurbsideFoliage(..., pipeline.tier)` (`examples/curbside-city/game.ts:3335`, added in `rc.57`) runs synchronously directly after `if (host.rest) await host.rest();` (`game.ts:3333`) with the previous `timer.lap` still at `(paint)` (`game.ts:2196`). On `high`, it causes a **`964–1,256 ms` freeze on every single leg** (`city to lowkey` jumped from `233–250 ms` on `7dbb35d4` to **`1,000 ms`** WebGPU / **`1,083 ms`** WebGL 2). `phone` stays low (`283–350 ms` on `lowkey`/`sterling` legs).
  2. **Still present from `7dbb35d4`:** `enhanceCurbsideVisualParity(...)` (`examples/curbside-city/curbsideWorld.ts:133`, called at `examples/curbside-city/game.ts:912` right after `timer.lap('(paint)')` and `await host.wait(place.kit())`) is still synchronous, causing the second `868–950 ms` freeze entering `city` and `northridge` (`lowkey to city` reports `1,231 ms after (paint), 868 ms after (paint)` on WebGPU `high`, and `1,256 ms after (paint), 886 ms after (paint)` on WebGL 2 `high`).
- **Per-leg summary (`b61a5832`):**
  - WebGPU `phone` (`maxTask: 27 ms`): `city -> lowkey` `317 (317/33)`, `lowkey -> northridge` `733 (733/67)`, `northridge -> lowkey` `300 (300/33)`, `lowkey -> city` `883 (883/50)`, `city -> sterling` `333 (333/33)`, `sterling -> city` `933 (933/33)`.
  - WebGPU `high` (`maxTask: 27 ms`): `city -> lowkey` `1,000 (1,000/50)`, `lowkey -> northridge` `1,067 (1,067/67)`, `northridge -> lowkey` `967 (967/67)`, `lowkey -> city` `1,233 (1,233/67)`, `city -> sterling` `1,167 (1,167/50)`, `sterling -> city` `1,233 (1,233/50)`.
  - WebGL 2 `phone` (`maxTask: 27 ms`): `city -> lowkey` `350 (350/33)`, `lowkey -> northridge` `733 (733/67)`, `northridge -> lowkey` `283 (283/33)`, `lowkey -> city` `883 (883/33)`, `city -> sterling` `350 (350/33)`, `sterling -> city` `917 (917/33)`.
  - WebGL 2 `high` (`maxTask: 31 ms`): `city -> lowkey` `1,083 (1,083/50)`, `lowkey -> northridge` `1,033 (1,033/83)`, `northridge -> lowkey` `1,000 (1,000/50)`, `lowkey -> city` `1,250 (1,250/83)`, `city -> sterling` `1,183 (1,183/50)`, `sterling -> city` `1,250 (1,250/50)`.
- **Console warnings:** WebGPU logged the same 2 zero-count `Draw` warnings; WebGL 2 `phone` logged `0`; WebGL 2 `high` logged 2 × `GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): Running out of reserved outsideRenderPass queueSerial. ending renderPass now.`.

### 2b. Earlier run on `a50b1881` (blocked by `districtBanner`)

- **Blocked at the very first crossing (`city to lowkey`) on every tested config** by the orphaned `districtBanner` line from the `rc.58` merge (`examples/curbside-city/game.ts:9697`):
  - `webgpu phone`: `city` loaded in `11 s`, threw `ReferenceError: districtBanner is not defined` inside `carryOn`, and stayed stuck at `{"map":"lowkey","busy":true,"next":null}` until the `420 s` timeout (`problems: 2`).
  - `webgpu high`: `city` loaded in `15 s`, threw the identical `ReferenceError: districtBanner is not defined`, and stayed stuck until the `420 s` timeout (`problems: 2`).
  - `webgl phone`: `city` loaded in `11 s` (down from `~23 s` on `7dbb35d4`!) and threw the identical `ReferenceError: districtBanner is not defined` (cancelled instead of waiting out the `420 s` timeout; `webgl high` was skipped because `carryOn` fails unconditionally across all renderers and tiers).
- **Cannot compare longest still moment or `lowkey -> city` `builds reused` yet** on `travel-probe.mjs` until `game.ts:9697` is fixed upstream (cold-load `builds reused` on WebGL 2 `high` already jumped from `0` to `308` / `617` as tabulated above).
- **Code check on `a50b1881`:** `enhanceCurbsideVisualParity(...)` (`examples/curbside-city/curbsideWorld.ts:133`, called at `examples/curbside-city/game.ts:912` right after `timer.lap('(paint)')` and `await host.wait(place.kit())`) is still synchronous with no `host.rest()` checkpoints, so the `733–1,067 ms` arrival freeze reported on `7dbb35d4` remains to be sliced.

## 3. Visual Comparison (Round 1, `1280×720`, `tier=high`, `seed=17`)

All 8 round-1 screenshots (`city` & `northridge` × WebGPU & WebGL 2 × `main` vs `loading`) were inspected. Sky, storefronts, signage (`LUNA`, `GLASS HEIGHTS`, `NORTHRIDGE`), awnings, near palms/broadleaf trees, far mountain treeline, shrubs, pedestrians, car shaders, shadows, exhaust smoke, and asphalt skid marks match identically across `main` and `loading`. The only visible differences are ambient traffic positions (due to faster boot timing) and the higher HUD fps counter.

Compact copies in `docs/benchmarks/tether-shots/`:
- `job15-main-webgpu-city.webp` vs `job15-loading-webgpu-city.webp`
- `job15-main-webgl-northridge.webp` vs `job15-loading-webgl-northridge.webp`

---

# Earlier Prototype Benchmark (`wip/load-p1000` `cc35ac7f`) — Quadro P1000

- **Date:** 2026-12-24
- **Prototype:** `origin/wip/load-p1000` at `cc35ac7f` (Curbside `v0.99.28`, unminified build via `npx vite build -c vite.curbside.config.ts --minify false`, served locally — measurement only, **no prototype code brought onto `feat/tether-aaa`**).
- **Hardware / Browser:** NVIDIA Quadro P1000 (Vulkan 1.4.312), Playwright Chromium `153.0.8010.12` (`xvfb-run -a`, `headless: false`), `1280×720`, `tier=high`, `seed=17`, `play=1&view=chase`.
- **Method:** 3 rounds × 2 maps (`city`, `northridge`) × 5 `(backend, lt)` configs = **30 cold loads** in mixed order, fresh persistent profile per run. `window.curbsideBootTimings` recorded before a `2 s` settle and **`30 s` of active play** (`KeyW` + `KeyD`/`KeyA` turns).
- **WebGL extensions reported by Chromium `153.0.8010.12` on Quadro P1000:**
  - `KHR_parallel_shader_compile`: **`false`**
  - `EXT_disjoint_timer_query_webgl2`: **`true`** (note: raw GPU timestamp queries were not exposed on `window.__fresnelPipeline` in this build, so GPU frame time is reported as `n/a`; HUD frame `ms` and `rAF` percentiles are reported below and show no regression — in fact slight speedups — under `gltwins`).
- **Errors across all 30 runs:** **`0` console errors, `0` page errors.**

## Summary (real NVIDIA Quadro P1000)

The prototype produces **massive, consistent cold-load wins on real hardware** with **zero visual defects** and **no play-time regression** (median and HUD frame times improved slightly in play):

| Renderer | Map | Flags (`&lt=`) | Boot median (min–max) | `prewarm` median (min–max) | `prewarm` delta | Pipelines | Builds reused | Play `p50 / p95 / p99 / max` (ms) | HUD snapshot (r1) | In-play compiles | Errors |
|---|---|---|---:|---:|---:|---:|---:|---|---|---:|---:|
| WebGPU | city | `(empty)` | 22,847 ms (22,844–24,006) | 15,776 ms (15,750–16,762) | — | 469 | 232 | 33.3 / 33.4 / 50.0 / 200.0 | 33 fps · 30.6 ms · 315 draws | none | 0 |
| WebGPU | city | `vtwins,cullprev,unlit` | **15,744 ms** (15,727–16,931) | **8,632 ms** (8,582–9,667) | **−45.3%** | 325 | 416 | **16.7** / 33.4 / **33.4** / 200.0 | 35 fps · 28.5 ms · 309 draws | none | 0 |
| WebGPU | northridge | `(empty)` | 24,151 ms (24,009–24,513) | 18,298 ms (18,297–18,651) | — | 399 | 422 | 16.7 / 33.4 / 33.4 / 200.0 | 38 fps · 26.5 ms · 302 draws | none | 0 |
| WebGPU | northridge | `vtwins,cullprev,unlit` | **12,984 ms** (12,854–13,385) | **7,274 ms** (7,126–7,546) | **−60.2%** | 264 | 781 | 16.7 / 33.4 / 33.4 / 183.4 | 42 fps · 23.7 ms · 292 draws | none | 0 |
| WebGL 2 | city | `(empty)` | 36,865 ms (36,657–36,873) | 29,787 ms (29,782–29,807) | — | 862 | 0 | 33.3 / 33.4 / 50.0 / 199.9 | 30 fps · 33.8 ms · 311 draws | none | 0 |
| WebGL 2 | city | `gltwins,unlit` | **21,126 ms** (20,970–22,327) | **14,099 ms** (13,980–15,263) | **−52.7%** | 338 | 365 | 33.2 / 33.4 / 50.0 / 183.2 | 34 fps · 29.4 ms · 315 draws | none | 0 |
| WebGL 2 | city | `gltwins,unlit,latelink` | **18,584 ms** (18,441–18,592) | **11,588 ms** (11,518–11,595) | **−61.1%** | 0* | 365 | 33.2 / 33.4 / 50.0 / 199.9 | 34 fps · 29.6 ms · 321 draws | none | 0 |
| WebGL 2 | northridge | `(empty)` | 43,696 ms (43,624–43,783) | 38,157 ms (38,073–38,199) | — | 1,128 | 0 | 33.3 / 66.7 / 150.0 / 233.3 | 31 fps · 31.8 ms · 298 draws | none | 0 |
| WebGL 2 | northridge | `gltwins,unlit` | **18,207 ms** (18,185–18,398) | **12,663 ms** (12,651–12,829) | **−66.8%** | 287 | 718 | 33.2 / 50.0 / 133.3 / 250.0 | 39 fps · 25.4 ms · 291 draws | none | 0 |
| WebGL 2 | northridge | `gltwins,unlit,latelink` | **16,237 ms** (16,121–16,489) | **10,732 ms** (10,613–10,860) | **−71.9%** | 0* | 718 | **16.7** / **33.4** / **33.4** / 200.1 | 40 fps · 25.1 ms · 293 draws | none | 0 |

\* With `latelink`, the logger prints `0 pipelines` because linking is deferred into the `compile wait` step (`1,089 ms` on `city`, `766 ms` on `northridge`).

## Round-1 `prewarm` Sub-Lines (`window.curbsideBootTimings`)

| Config | `prewarm` total | `main-thread build` | `compile wait` | `first frames` | `GPU finishing them` |
|---|---:|---:|---:|---:|---:|
| WebGPU `city` `(empty)` | 16,762 ms | 15,987 ms | 82 ms | 108 ms | 145 ms |
| WebGPU `city` `vtwins,cullprev,unlit` | 9,667 ms | 9,146 ms | 90 ms | 98 ms | 83 ms |
| WebGPU `northridge` `(empty)` | 18,651 ms | 18,029 ms | 4 ms | 131 ms | 24 ms |
| WebGPU `northridge` `vtwins,cullprev,unlit` | 7,546 ms | 7,191 ms | 6 ms | 119 ms | 34 ms |
| WebGL `city` `(empty)` | 29,807 ms | 27,003 ms | 0 ms | 157 ms | 1,958 ms |
| WebGL `city` `gltwins,unlit` | 15,263 ms | 13,920 ms | 0 ms | 139 ms | 744 ms |
| WebGL `city` `gltwins,unlit,latelink` | 11,518 ms | 9,274 ms | 1,089 ms | 136 ms | 781 ms |
| WebGL `northridge` `(empty)` | 38,199 ms | 34,523 ms | 0 ms | 190 ms | 2,599 ms |
| WebGL `northridge` `gltwins,unlit` | 12,829 ms | 11,737 ms | 0 ms | 163 ms | 621 ms |
| WebGL `northridge` `gltwins,unlit,latelink` | 10,613 ms | 8,906 ms | 766 ms | 160 ms | 572 ms |

## Visual Comparison (10 Round-1 Shots Inspected)

All 10 round-1 screenshots (`city` and `northridge`, WebGPU and WebGL 2, empty flags vs every tested flag set) were visually inspected during forward driving and turns:
- **Zero smeared or ghosted trees, cars, or pedestrians.**
- **Zero wrong shadows or missing objects** (vehicles, storefronts, decals, shadows, deer, pedestrians, tire smoke, and skid marks all match cleanly between baseline and prototype flags).
- Compact comparison copies are stored in `docs/benchmarks/tether-shots/`:
  - `proto-webgpu-northridge-base.webp` vs `proto-webgpu-northridge-twins.webp`
  - `proto-webgl-northridge-base.webp` vs `proto-webgl-northridge-latelink.webp`

## Caveats & Takeaway

- `wip/load-p1000` is based on Curbside `v0.99.28` (prior to `9.0.0-rc.57` foliage). Re-verify after rebasing onto `rc.57`+ foliage shaders.
- **Recommendation:** Worth landing! Moving instance matrices to vertex attributes (`vtwins`/`gltwins`) + `cullprev,unlit` + `latelink` cuts real-GPU `prewarm` by **45–60% on WebGPU** and **53–72% on WebGL 2** (total cold boot **−31% to −63%**) with **`0` errors**, **zero visual faults**, **no mid-play compiles**, and **slightly better in-play frame times**.
- Note: `KHR_parallel_shader_compile` is `false` in Chromium `153.0.8010.12` on Quadro P1000 ANGLE/Vulkan, yet `latelink` still saved **2.5 s** on `city` and **1.9 s** on `northridge` (`main-thread build` dropped `13.9 -> 9.3 s` and `11.7 -> 8.9 s`, paying only `1.1 s` / `0.8 s` in `compile wait`) because batch-compiling/linking shaders cuts driver overhead.
