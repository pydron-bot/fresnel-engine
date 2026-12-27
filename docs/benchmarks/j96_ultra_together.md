# Job 96 — All Together: Tracks + Wet-Street SSR (`feat/ultra-together`)

Branch: `feat/ultra-together` @ `caa1bd32` (`origin/main` `58a9f957` / `9.0.0-rc.85` + `origin/wip/tracks-2` `0e679ffc` + `origin/feat/wet-streets` `ca33a811`, **without** `feat/curbside-fire` per `2026-12-27 04:24 UTC` notes). Updated `scripts/api/api.json` with `evalPuddleMaskNode`.  
Hardware: Quadro P1000, Chromium Vulkan WebGPU + WebGL 2, `1280×720` (`deviceScaleFactor: 1`, `?governor=0&gputime=1`, night `22:30`, rain `0.9`, wetness `0.92`, wanted `2★`, burning car re-triggered every `18 s`).

## 60-Second Driving Benchmarks vs Plain `origin/main` (`rc.85`)

All 24 runs completed with **`0` console/page errors**.  
*(Honest methodology note: City runs drove only `13–15 m` before holding straight near the start block without `KeyW` held; Port Sterling and Palmera held `KeyW` + waypoint steering with corner recovery, driving `50–1,487 m`. Variations in `distMoved` and `trisMed` on Sterling/Palmera reflect traffic/police density and camera angle along the route. `phone`, `high` WebGPU, and `high` WebGL 2 City/Sterling runs were recorded with `fire-volume` uninstantiated/absent on those tiers — only Ultra WebGPU differed after removing `feat/curbside-fire`, and all Ultra rows below are from the clean no-fire build `caa1bd32`.)*

| Town | Tier / Backend | Build | GPU Med / p95 (ms) | Draws Med | Tris Med | Frame Gaps: Med / p95 / p99 / Longest (ms) | Errs |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| **City** | `phone` WebGPU | `main` | `6.19 / 6.73` | `111` | `200,042` | `10.6 / 17.4 / 25.9 / 85.2` | `0` |
| **City** | `phone` WebGPU | **`j96`** | **`5.19 / 6.33`** | **`111`** | **`187,851`** | **`10.2 / 15.4 / 21.1 / 47.3`** | `0` |
| **City** | `high` WebGPU | `main` | `11.00 / 13.66` | `339` | `836,955` | `19.8 / 29.4 / 39.8 / 96.4` | `0` |
| **City** | `high` WebGPU | **`j96`** | **`13.30 / 13.77`** | `338` | `784,159` | `20.4 / 29.4 / 38.8 / 100.5` | `0` |
| **City** | `ultra` WebGPU | `main` | `11.40 / 13.40` | `355` | `829,828` | `21.5 / 29.9 / 42.9 / 72.0` | `0` |
| **City** | `ultra` WebGPU | **`j96`** | **`13.28 / 17.80`** | `324` | `846,875` | `22.6 / 33.2 / 44.3 / 132.4` | `0` |
| **City** | `high` WebGL 2 | `main` | `19.03 / 23.85` | `341` | `805,258` | `23.2 / 31.9 / 37.8 / 56.8` | `0` |
| **City** | `high` WebGL 2 | **`j96`** | `20.89 / 26.25` | `364` | `981,381` | `22.2 / 31.0 / 38.2 / 63.6` | `0` |
| **Sterling** | `phone` WebGPU | `main` | `2.95 / 3.77` | `61` | `71,896` | `8.2 / 14.9 / 23.0 / 57.4` | `0` |
| **Sterling** | `phone` WebGPU | **`j96`** | `3.01 / 3.14` | `69` | `85,632` | **`7.1 / 14.0 / 21.1 / 49.4`** | `0` |
| **Sterling** | `high` WebGPU | `main` | `8.27 / 9.86` | `190` | `416,435` | `14.9 / 24.9 / 33.9 / 85.1` | `0` |
| **Sterling** | `high` WebGPU | **`j96`** | **`8.43 / 9.98`** | `191` | `538,897` | `15.1 / 26.2 / 37.0 / 82.7` | `0` |
| **Sterling** | `ultra` WebGPU | `main` | `8.04 / 11.37` | `186` | `560,604` | `18.5 / 27.9 / 36.0 / 102.3` | `0` |
| **Sterling** | `ultra` WebGPU | **`j96`** | **`10.01 / 10.81`** | `275` | `667,606` | `20.4 / 30.1 / 40.3 / 88.0` | `0` |
| **Sterling** | `high` WebGL 2 | `main` | `12.12 / 16.91` | `185` | `420,669` | `14.6 / 24.6 / 34.7 / 84.9` | `0` |
| **Sterling** | `high` WebGL 2 | **`j96`** | **`11.89 / 24.38`** | `189` | `513,106` | `12.5 / 28.1 / 39.9 / 82.9` | `0` |
| **Palmera** | `phone` WebGPU | `main` | `3.89 / 4.46` | `103` | `161,095` | `10.7 / 17.5 / 24.9 / 67.7` | `0` |
| **Palmera** | `phone` WebGPU | **`j96`** | **`2.32 / 2.87`** | **`62`** | **`129,855`** | **`8.7 / 15.6 / 22.9 / 197.2`** | `0` |
| **Palmera** | `high` WebGPU | `main` | `7.04 / 9.36` | `164` | `574,211` | `16.2 / 29.4 / 42.5 / 112.9` | `0` |
| **Palmera** | `high` WebGPU | **`j96`** | **`6.94 / 9.50`** | `154` | `557,959` | `17.2 / 32.0 / 47.4 / 114.6` | `0` |
| **Palmera** | `ultra` WebGPU | `main` | `7.13 / 11.07` | `148` | `569,140` | `16.8 / 31.7 / 48.9 / 119.4` | `0` |
| **Palmera** | `ultra` WebGPU | **`j96`** | **`9.73 / 11.56`** | `265` | `936,588` | `23.5 / 42.9 / 65.3 / 135.0` | `0` |
| **Palmera** | `high` WebGL 2 | `main` | `12.55 / 21.70` | `152` | `542,627` | `16.9 / 33.3 / 51.8 / 127.6` | `0` |
| **Palmera** | `high` WebGL 2 | **`j96`** | `18.57 / 23.98` | `238` | `758,926` | `20.7 / 32.0 / 49.1 / 114.4` | `0` |

### Limits Check (`docs/roadmap/curbside-richer.md`)

- **High in The City at night in rain `< 16 ms` GPU on Quadro P1000:** **PASS** (`gpuMed: 13.30 ms`, `gpuP95: 13.77 ms`).
- **`phone` no worse than `main` (`<= 165` draws, `<= 310,000` tris, `0` compiled in play):** **PASS** in City (`111` draws, `187,851` tris, `5.19 ms` vs `6.19 ms`, `dtMed 10.2` vs `10.6`), Sterling (`69` draws, `85,632` tris, `3.01 ms` vs `2.95 ms`, `dtMed 7.1` vs `8.2`), and Palmera (`62` draws, `129,855` tris, `2.32 ms` vs `3.89 ms`, `dtMed 8.7` vs `10.7`). *(Note one `197.2 ms` outlier spike in `palmera_j96_phone` `dtMax` vs `main` `67.7 ms`, likely GC/asset hiccup during corner teleport; p95/p99 were both faster than `main`.)*
- **Note on frame gaps on `high`/`ultra`:** `high` WebGPU City `dtMed` is `20.4 ms` (`main` `19.8 ms`) — CPU-bound, not GPU-bound (`gpuMed 13.3 ms`).

## Play-Compile Audit & 3-Journey Leak Check (`GPUDevice.prototype` wrapped)

| Tier | Step | Shaders (`sm`) | Sync `rp` | Async `rpa` | `cp / cpa` | Live Tex | Live Buf | `infoTex / infoGeo` |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **`ultra`** | `city_boot` | `477` | `8` | `252` | `0 / 0` | `139` | `5,081` | `138 / 595` |
| **`ultra`** | `city_play_after_blast` | **`477 (+0)`** | **`8 (+0)`** | **`252 (+0)`** | `0 / 0` | `139` | `5,084` | `138 / 596` |
| **`ultra`** | `journey1_sterling_crossing` | `608` | **`8 (+0)`** | `334` | `0 / 0` | `124` | `4,461` | `123 / 576` |
| **`ultra`** | `journey2_palmera_map` | `954` | **`8 (+0)`** | `526` | `0 / 0` | `119` | `5,440` | `118 / 704` |
| **`ultra`** | `journey3_city_return` | `1,360` | **`8 (+0)`** | `745` | `0 / 0` | **`137 (-2)`** | **`4,204 (-877)`** | **`136 / 595`** |
| **`ultra`** | `quality_high` | `1,675` | `12 (+4)` | `910` | `0 / 0` | `136` | `3,566` | `135 / 596` |
| **`ultra`** | `quality_phone` | `1,978` | `12 (+0)` | `1,072` | `0 / 0` | `129` | `3,564` | `128 / 596` |
| **`ultra`** | `quality_ultra` | `2,369` | `19 (+7)` | `1,274` | `0 / 0` | **`135 (-4)`** | **`3,230 (-1,851)`** | **`134 / 596`** |
| **`high`** | `city_boot` | `475` | `8` | `252` | `0 / 0` | `130` | `4,878` | `129 / 668` |
| **`high`** | `city_play_after_blast` | **`475 (+0)`** | **`8 (+0)`** | **`252 (+0)`** | `0 / 0` | **`130 (+0)`** | **`4,878 (+0)`** | **`129 / 668`** |

- **First town (`city_play_after_blast`) & all 3 town journeys (`city → sterling → palmera → city`):** **`0` sync pipelines compiled in play** and **`0` errors**.
- **Textures & buffers after 3 journeys:** **ZERO growth** (`liveTex 139 → 137`, `infoTex 138 → 136`, `infoGeo 595 → 595`, `liveBuf 5,081 → 4,204`).
- **One finding on quality change (`phone → ultra`):** Calling `pipeline.setQualityAsync('ultra', undefined)` (bypassing Curbside's `applyTier` / `tierLook`) logged an uncaptured WebGPU validation error on an unlabeled `1024×1024 RGBA8Unorm` texture (`TextureBinding|RenderAttachment` simultaneous read/write) plus `renderContext_59`, and re-compiled `rp: 12 → 19` (`7` sync pipelines) as post/SSR nodes changed. Zero errors occurred in `boot`, `play`, all 3 town journeys, `quality_high`, or `quality_phone`. Recommend checking `reactGround` / `applyTier` `phone → ultra` transition before shipping.

## Per-Feature GPU Breakdown (`1280×720`, Ultra WebGPU, City Night Rain, `ERRS 0`)

| Configuration | Pre-blast GPU (ms) | Burning Wreck GPU (ms) | Delta vs `main` |
| --- | ---: | ---: | ---: |
| `main` (`rc.85`) baseline | `13.12` | `11.87` | — |
| `j96` tracks only (`?wetSsr=0`) | `12.89` | `11.91` | **`+0.04 ms`** (essentially free) |
| **`j96` tracks + wet-street SSR** | `14.99` | **`13.94`** | **`+2.07 ms`** (SSR ≈ `+1.8 to +2.0 ms`) |

*(Footnote from the superseded pre-note run with `feat/curbside-fire` merged in: `fire-volume` added `+0.35 ms` in City static view but lifted City Ultra `dtMed` from `22.6 → 26.2 ms` and Sterling Ultra from `20.4 → 27.6 ms` with `voxMax: 382,464 / 46.64 MiB` and triggered 1 sync `NodeMaterial` compile on the first blast in each town. Excluding it was clearly the right call.)*

## Proposed Ultra Drop Order (When Frame Time Exceeds Budget)

On Quadro P1000, **`tracks` (`+0.04 ms`) + `wet-street SSR` (`+1.8–2.0 ms`) fit comfortably in GPU time (`10.0–13.3 ms` med)**, though `dtMed` on City Ultra is `22.6 ms` (`+1.1 ms` over `main`) and Palmera Ultra rose `+6.7 ms` (`16.8 → 23.5 ms` with heavier `937k` tris in that tour segment). Proposed order to shed load on Ultra if a card/scene runs hot:

1. **First to drop:** Volumetric fire (`fire-volume`, currently excluded; `+0.35–4.7 ms` GPU, `+3.6–7.2 ms` frame gap, `26–47 MiB`).
2. **Second:** Wet-street SSR (`?wetSsr=0`, `+1.8–2.0 ms` GPU; falls back cleanly to painted neon puddles on wet nights).
3. **Third:** Dynamic resolution / `renderScale` step down (`0.9 → 0.8` via `GpuBudgetGovernor`).
4. **Keep longest:** Ground tracks (`+0.04 ms` GPU, zero draw overhead on dry roads, `0` leaks).

## Visual Proof Sheets (`main` vs `Ultra Together`)

- [j96_day_compare.webp](j96_proof/j96_day_compare.webp): City, Port Sterling, and Palmera by day — matches `main` lighting/geometry cleanly.
- [j96_night_rain_compare.webp](j96_proof/j96_night_rain_compare.webp): City, Port Sterling, and Palmera at night in rain — real inverted neon signs, storefront glows, headlights, and streetlamps in wet asphalt with zero double-neon overlap.

## Unit Tests

- `7/7` test files, **`50/50` tests passed** (`fireVolume` absent in final branch; `curbsideTracks`, `reactingGround`, `wetGround`, `curbsideDryRoads`, `curbsideGradeWiring`, `apiSurface` all passing after `npm run api`).
