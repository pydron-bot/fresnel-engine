# Job 73 — Open Water Pro Report (`feat/water-pro`)

Built directly on **`StormSea`** (`src/webgpu/water/stormSea.ts`) — no fourth sea class, zero paid code/shaders/assets inspected or copied, implemented purely from published papers (Tessendorf 2001, JONSWAP Hasselmann et al. 1973, Horvath 2015, Dupuy & Bruneton 2012, Schlick Fresnel, Beer-Lambert optics) and Fresnel Engine's own code.

Opt-in entry point: `fresnel-engine/experimental` (`src/experimental/openWaterPro.ts`). Guide: [docs/guides/open-water-pro.md](../guides/open-water-pro.md). Showcase: `examples/features/open-water/index.html`.

## Proof Sheets (NVIDIA Quadro P1000, Chrome 153, Vulkan WebGPU + WebGL 2)

- **Exact same-camera Old vs New (all 4 benchmark scenes):** `docs/benchmarks/j73_proof/j73_old_vs_new.webp`
- **Time of day, beach/top-down, night quay lamps, ultra & lens drops:** `docs/benchmarks/j73_proof/j73_scenes_moods.webp`
- **Waterline split, WebGL 2 fallbacks & 6-frame moving-camera strip:** `docs/benchmarks/j73_proof/j73_split_gl_strip.webp`
- **Baseline Storm Rescue & Curbside `rc.81` sheet:** `docs/benchmarks/j73_proof/j73_baseline_sheet.webp`

*(0 console errors, 0 WGSL/GLSL warnings across all 22 visual shots and all 33 benchmark configs.)*

## Bundle Size Check (Unrelated Games Must Not Download `openWaterPro`)

Baseline measured on `origin/main` `9.0.0-rc.81` (`e60b7c67`):

| Chunk | `rc.81` baseline | `feat/water-pro` | Delta |
| --- | ---: | ---: | ---: |
| `curbside` | `1,444.10 kB` | `1,444.17 kB` | `+0.07 kB` (optional `proExt` hook only) |
| `index` | `276.66 kB` | `276.66 kB` | `0.00 kB` |
| `gamePipeline` | `99.88 kB` | `99.88 kB` | `0.00 kB` |
| `tethered` | `152.92 kB` | `152.92 kB` | `0.00 kB` |
| `three-webgpu` | `729.42 kB` | `729.42 kB` | `0.00 kB` |
| `featOpenWater` (new showcase) | — | `49 kB` | opt-in only |

## CPU / GPU Wave Agreement (`tests/openWaterPro.test.ts`)

`StormSea` owns the long-wave Gerstner swell (`λ >= 5.3 m`); `FftWaveCascades` covers short mid/capillary detail (`0.06–21 m` via smooth `lambdaBandWeight`). All 8 water unit tests (`18/18` assertions) pass:

| Sea state | Shared swell max diff (`sample()` vs GPU formula) | Short FFT RMS height (unsampled capillary band) |
| ---: | ---: | ---: |
| `0.00` (calm) | **`0.0000 cm`** | `9.77 cm` |
| `0.45` (moderate) | **`0.0000 cm`** | `11.58 cm` |
| `1.00` (storm) | **`0.0000 cm`** | `13.80 cm` |

## Hardware Benchmark (Quadro P1000, Chrome 153, `timestamp-query`, 90 samples)

### `1920×1080` WebGPU (budget: `high <= +2.5 ms`, `ultra <= +5.0 ms`)

| Scene | Tier | Draws | Tris | VRAM (FFT+wake) | Old GPU ms | New GPU ms | Delta | Frame med / p95 / max | Budget |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| `sea` | `phone` | `3` | `4,069` | `0.00 MB` | `2.97 ms` | `2.98 ms` | **`+0.01 ms`** | `16.7 / 16.8 / 33.4 ms` | Pass |
| `sea` | `high` | `3` | `8,309` | `3.62 MB` | `3.14 ms` | `3.80 ms` | **`+0.66 ms`** | `16.7 / 16.8 / 16.8 ms` | Pass (`<= +2.5 ms`) |
| `sea` | `ultra` | `3` | `11,084` | `10.88 MB` | `2.95 ms` | `3.76 ms` | **`+0.81 ms`** | `16.7 / 33.3 / 99.9 ms` | Pass (`<= +5.0 ms`) |
| `island` (+`refractRT`) | `high` | `163` | `113,849` | `3.62 MB` | `3.32 ms` | `4.76 ms` | **`+1.44 ms`** | `16.7 / 83.4 / 100 ms` | Pass (`<= +2.5 ms`) |
| `boat` (256 floaters) | `high` | `28` | `32,895` | `3.70 MB` | `3.24 ms` | `4.44 ms` | **`+1.20 ms`** | `16.7 / 50.0 / 66.7 ms` | Pass (`<= +2.5 ms`) |
| `boat` (512 floaters) | `ultra` | `25` | `57,682` | `10.95 MB` | `3.24 ms` | `4.77 ms` | **`+1.53 ms`** | `16.7 / 33.3 / 33.4 ms` | Pass (`<= +5.0 ms`) |

### `1280×720` WebGPU

| Scene | Tier | Draws | Tris | Old GPU ms | New GPU ms | Delta | Frame med / p95 / max |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `sea` | `phone` | `3` | `4,069` | `1.22 ms` | `1.22 ms` | `+0.00 ms` | `16.7 / 16.7 / 33.4 ms` |
| `sea` | `high` | `3` | `8,309` | `1.30 ms` | `1.95 ms` | `+0.65 ms` | `16.7 / 33.4 / 116.6 ms` |
| `sea` | `ultra` | `3` | `11,084` | `2.07 ms` | `2.99 ms` | `+0.92 ms` | `16.7 / 33.3 / 33.4 ms` |
| `island` | `high` | `163` | `113,849` | `1.87 ms` | `2.72 ms` | `+0.85 ms` | `16.7 / 33.2 / 33.4 ms` |
| `boat` | `high` | `28` | `32,895` | `1.79 ms` | `2.51 ms` | `+0.72 ms` | `16.7 / 50.0 / 83.4 ms` |
| `boat` | `ultra` | `25` | `57,682` | `1.79 ms` | `2.68 ms` | `+0.89 ms` | `16.7 / 50.0 / 83.4 ms` |
| `underwater` | `high` | `61` | `84,933` | `1.86 ms` | `3.23 ms` | `+1.37 ms` | `16.7 / 50.1 / 66.7 ms` |

### WebGL 2 Fallback (`1920×1080` and `1280×720`)

All WebGL 2 configs ran at **`16.7 ms` median (`60 fps`)** with **`0` errors**, `0.00–0.07 MB` extra VRAM, `3–25` draws, and `4k–33k` triangles (well under `<= 165` draws / `<= 310k` tris). Hardware `timestamp-query` is WebGPU-only; frame times measured via `rAF`.

*Note on shader compile:* first frame in `island` with `refractRT` hit ~`1.2–1.5 s` during initial prewarm in un-settled captures even with `compileAsync`; after settle (`results_bench.json`), `p95` was `33.2–83.4 ms` with `0` compiles during play.

## Honest Goal Verdict Table (vs `Water Pro v4` public description)

| Feature | Verdict | Evidence & honest gaps |
| --- | --- | --- |
| **Open sea (FFT waves & capillary detail)** | **equal** | Huge leap over `StormSea` (`j73_old_vs_new.webp` row 1): Stockham radix-2 FFT cascades (`47 m / 13.7 m` high, `53 m / 14.9 m / 4.3 m` ultra) deliver sharp multi-scale capillary crests, `+0.66 ms` GPU at 1080p, `0` tile repeats. Whitecaps are clean and readable though close-up crest foam could be slightly lacier on still shots. |
| **Horizon blending & low-tier glitter** | **better** | Seamless exponential sky-horizon fade (no hard horizon cut) and Dupuy-Bruneton variance→GGX roughness handoff eliminate white-blob aliasing and horizon shimmer across `phone`/`high`/`ultra`. |
| **Beach / shore refraction & wet sand** | **equal** | Snell shoreline bending, multi-line breakers, swash run-up, and drying dark wet sand hugging the waterline all look natural in `isl_new.png`, `isl_beach.png`, `isl_top.png`, and `strip_isl`. Still lacks real 3D curling plunging wave tubes. |
| **Rocks & quay collars / spray** | **equal** | Smooth granite boulders, quay coping/bollards, wet splash darkening, and instanced wave-hit spray plumes work cleanly. Spray billboards are simple soft puffs rather than volumetric mist. |
| **Clear shallows & bent refraction** | **better** (stylized) / **equal** | Half-res `refractRT` genuinely bends submerged sand/kelp/rock bases under crisp turquoise Beer-Lambert absorption (`isl_top.png`, `isl_new.png`) while keeping our stylized daylight colour palette. |
| **Caustics** | **equal** | Dual-layer chromatic RGB caustic webs dance across seabed/rocks/kelp in daylight and shut off cleanly at night (`isl_night.png`). Analytic wave-convergence rather than photon-traced FFT caustics. |
| **Boat, buoys, raised Kelvin V-wake & dry hull** | **equal** | Launch + 8 buoys read exact `StormSea.sample()` swell (`0.0000 cm` sync), `hullCutout` keeps open cockpit 100% dry, `KelvinWakeField` physically raises the 19.5° V-wake & bow ridge (`boat_top.png`). Simple showcase hull geometry and puff bow spray (not production game art). |
| **GPU wave-riding floaters** | **better** | `256` (`high`) / `512` (`ultra`) barrels, crates, and life rings in **3 draw calls** reading the shared Gerstner swell + live FFT displacement textures (`+1.20 ms` / `+1.53 ms` total including wake & boat). Zero CPU per-floater sync. |
| **Underwater (Snell's window, rays, marine snow)** | **not yet** | Snell's window + luminous turquoise TIR underside, floor caustics, teal distance fog, and marine snow all work cleanly (`j73_old_vs_new.webp` row 4). Marked **not yet** honestly because the additive god-ray cylinder top edges still show a faint horizontal cutoff near `y = 0` and showcase coral props are simple polyhedra. |
| **Split waterline & surfacing lens drops** | **not yet** | Delicate meniscus split (`split_new.png`) and jittered translucent teardrop runoff beads with specular glints (`drops_new.png`) work smoothly with zero scene-copy cost. Marked **not yet** honestly because the meniscus is an analytic near-plane wave curve rather than pixel-exact wave-mesh depth intersection, and droplets do not refract the background image. |
| **Dynamic sky, night lamps, WebGL 2 & phone tier** | **better** | Dynamic noon / golden-hour / storm / night lighting with quay lantern reflections (`isl_night.png`), full WebGL 2 + `phone` tier fallback (`60 fps`), zero extra download for games that don't import it. |

## Commits on `feat/water-pro`
- `b2d6c261` — Step 1: goal table & StormSea baseline sheet
- `14cefa99` — Step 2a: Stockham FFT cascades, `StormSea` pro hook & cm-sync test
- `a00c13e6` — Step 2b: shore refraction, shoaling breakers, swash & drying wet sand
- `6a831bbc` — Step 2c: breaking foam, Langmuir streaks, wet rock & barrier spray
- `399d7b63` — Step 2d: Beer-Lambert optics, chromatic caustics, SSS & refraction
- `9a52489a` — Step 2e: Snell window, light shafts, marine snow, split waterline & lens drops
- `39447be5` — Step 2f: Kelvin V-wake height field & hull cockpit cutout
- `f013c65c` — Step 2g: GPU wave-riding floaters synced to `StormSea` swell + FFT
- `93490662` — `OpenWaterPro` facade, experimental export, cm-sync test & guide
- `2b85caf0` — `examples/features/open-water` showcase (4 benchmark scenes & old/new switch)
- `506e1b42` — visual polish pass (foam, wet shore/rock, night caustics, god rays, meniscus & drops)
- *(final commit)* — proof sheets & this report
