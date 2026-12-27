# Job 74 — Open Water Pro Fixes & Strict Audit (`feat/water-pro`)

All 7 items from the 2026-12-26 review on `feat/water-pro` (branched from `270f670b`; **not merged** — awaiting review). Zero paid code, shaders, textures, or pictures were copied or read from the target reference ([Water Pro v4](https://threejsroadmap.com/assets/water-pro-v4)).

## Proof Sheets (Quadro P1000, Chrome 153, Vulkan WebGPU + WebGL 2)

- **Exact same-camera `OLD` / `V1` (`270f670b`) / `NEW` (`1e4c1925`) triple compare:** `docs/benchmarks/j74_proof/j74_triple_compare.webp`
- **Noon `foam` vs `glitter` isolation + `lowsun`, `storm`, `night`:** `docs/benchmarks/j74_proof/j74_foam_glitter_moods.webp`
- **Textbook 19.47° Kelvin V-wake speed sweep (`5 / 15 / 30 kt` calm + normal sea `0.35` + `ultra`):** `docs/benchmarks/j74_proof/j74_kelvin_wake_sweep.webp`
- **Caustics depth-blur / shade comparison + 4-frame running refractive lens drops:** `docs/benchmarks/j74_proof/j74_caustics_drops_seq.webp`

*(0 console errors, 0 WGSL/GLSL warnings across all 22 `new` shots, 12 `v1`/`old` shots, and 37 benchmark runs.)*

## What Caused the `163`-Draw Island & `233 ms` (`150–167 ms`) Frame Spikes

1. **Draw count (`105 → 163`, `+58` draws):** `refractRT` previously rendered the **entire `scene`** a second time — including all 21 pine-cone meshes, 7 trunks, 2 lamp posts, 2 bulbs, 3 bollards, `deckCap`, sky dome, and **regenerating the `1024×1024` directional shadow map every pass** (`renderer.shadowMap.autoUpdate = true`).
   - **Fix (`f039ce3f`):** Separated dry-only props into `dryOnlyGroup` (hidden during `refractRT`), hid `skyMesh` during `refractRT`, and baked the static directional shadow map once (`shadowMap.autoUpdate = false`, refreshed when `applyTimeOfDay()` moves the sun).
   - **Result:** Island draws dropped **`163 → 98` draws** (**`-7` fewer than `old`'s `105` draws**!).
2. **`233 ms` / `150–167 ms` frames:** Caused by the first-frame `HalfFloatType` `refractRT` + double shadow-pass shader/pipeline compilation hitting the early `tick()` rolling window (plus an unguarded `performance.now()` vs `rAF` timestamp mismatch that even logged `-2.1 ms` once on `v1_boat_top`).
   - **Fix:** Fixed `lastNow = 0` initialization, added `mainDraws`/`refractDraws`/`compileMs` tracking, and pre-baked the shadow map + `refractRT` during `load.step('shaders')`.
   - **Result:** Island `p95` dropped from **`1,483–2,499 ms` → `33.3 ms`** at `1080p` (`med = 16.7 ms` / `60 fps`).

## Exact Hardware Benchmark (`Quadro P1000`, `timestamp-query`, 90 samples)

### `1920×1080` WebGPU (budget: `high <= +2.5 ms`, `ultra <= +5.0 ms`)

| Scene | Tier | Draws | Tris | Old GPU ms | New GPU ms | Delta | Frame med / p95 / max | Budget |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| `sea` | `phone` | `3` | `4k` | `3.02 ms` | `3.05 ms` | `+0.03 ms` | `16.7 / 16.8 / 83.3 ms` | Pass |
| `sea` | `high` | `3` | `8k` | `3.17 ms` | `4.26 ms` | `+1.09 ms` | `16.7 / 16.7 / 16.8 ms` | Pass (`<= +2.5 ms`) |
| `sea` | `ultra` | `3` | `11k` | `3.14 ms` | `3.96 ms` | `+0.82 ms` | `16.7 / 16.8 / 33.4 ms` | Pass (`<= +5.0 ms`) |
| `island` (+`refractRT`) | `high` | **`98`** *(was 163)* | `111k` | `3.38 ms` | `4.98 ms` | `+1.60 ms` | `16.7 / 33.3 / 50.0 ms` | Pass (`<= +2.5 ms`) |
| `boat` (`256` floaters) | `high` | `28` | `33k` | `3.27 ms` | `4.66 ms` | `+1.39 ms` | `16.7 / 33.4 / 33.4 ms` | Pass (`<= +2.5 ms`) |
| `boat` (`512` floaters) | `ultra` | `25` | `58k` | `3.27 ms` | `4.84 ms` | `+1.57 ms` | `16.7 / 16.7 / 16.8 ms` | Pass (`<= +5.0 ms`) |
| `underwater` | `high` | `60` *(was 91)* | `83k` | `3.35 ms` | `6.59 ms` | **`+3.24 ms`** | `16.7 / 16.8 / 16.8 ms` | **Over `+2.5 ms` at `1080p`** (18 wide overlapping additive crossed-plane light-shaft ribbons cause fill overdraw; `1280×720` is `+1.21 ms`) |

### `1280×720` WebGPU

- `sea`: `phone` `1.23 → 1.25 ms` (`+0.02`), `high` `1.49 → 2.93 ms` (`+1.44`), `ultra` `2.24 → 2.56 ms` (`+0.32`).
- `island`: `2.73 → 4.19 ms` (`+1.46`), `98d`, `p95 = 50 ms`.
- `boat`: `high` `1.81 → 2.65 ms` (`+0.84`), `ultra` `1.81 → 2.78 ms` (`+0.97`).
- `underwater`: `2.46 → 3.67 ms` (`+1.21`), `60d`, `p95 = 33.4 ms`.
- `drops` (live `lensRT` active): `76d`, `3.25 ms` GPU, `16.7 / 16.8 / 33.4 ms`.

### WebGL 2 Fallback (`1920×1080` and `1280×720`)

Every WebGL 2 `phone` and `high` run held **`16.7 ms` median (`60 fps`)**, **`0` errors**, `3–25` draws, `4k–33k` triangles.

## Strict Line-by-Line Comparison vs Goal (`Water Pro v4`, descriptive only)

| Feature | What the goal shows (described in words) | What our `NEW` picture shows beside it | Strict Verdict |
| --- | --- | --- | --- |
| **Open sea waves & detail** | Many wave sizes down to fine wind ripples; crisp peaks; smooth multi-scale chop. | 2–3 Stockham FFT cascades (`high` 2×128², `ultra` 256²+2×128²) deliver sharp multi-scale capillary ripples & zero repeating tiles (`j74_triple_compare.webp` row 1). Slight softness remains in the far mid-field vs ultra-high-res 512² FFT cascades. | **equal** *(close; goal has denser 512² micro-peaks)* |
| **Foam & sun glitter** | Thin lacy torn foam denser on breaking crests, thinning behind; sun glitter clearly distinct sparkles. | 3-scale torn foam (`j74_foam_glitter_moods.webp` top-middle) is now translucent, cool-cyan shaded in troughs, and free of V1's hard grey-white cut-outs; golden-white GGX glitter path (`top-right`) separates cleanly from foam. **However**, `storm` gale whitecaps and long wind-driven Langmuir streaks are still much sparser and thinner than the goal's dramatic foaming storm lanes. | **not yet** *(noon is clean & separated; storm foam/streaks still too sparse)* |
| **Horizon & low-tier glitter** | Goal shows a visible horizon step and white blobs on Low. | Smooth exponential sky-horizon fade and Dupuy-Bruneton variance→GGX roughness handoff across `phone`/`high`/`ultra` with no hard step and no Low blobs. | **better** |
| **Beach / shore breakers** | Thick foaming multi-line breakers, thin sheet running up & back, torn foam patches, drying wet sand. | Wet sand hugs the shoreline smoothly and soft turquoise refraction reads nicely, **but** our `island` beach shows only thin wispy breaker lines — no thick churning multi-line plunging/spilling whitewater sheet or curling wave lip like the goal. | **not yet** |
| **Rocks & quay / pier** | Waves break hard against rocks/pilings with dense foam collars, spray bursts, dark wet stone. | Wet stone darkening and quay night lamp reflections look great (`j74_foam_glitter_moods.webp`), **but** breaking collision collars & mist spray bursts are still modest billboard puffs compared to dense volumetric rock-smash spray. | **not yet** |
| **Clear shallows & bent bottom** | Weed and stones sharply visible through green water, bent by waves. | Half-res `refractRT` genuinely bends submerged sand/kelp/rock bases under stylized turquoise Beer-Lambert absorption in `98` draws (`-65` vs V1). | **equal** |
| **Caustics** | Fades with depth, blurs away from focus, varies in size/patches, vanishes in shade & cloud. | Sharpest near `~1.9 m`, clearly blurred/faded shallow & deep, organic cell-size warping & cloud patch modulation, **and completely gone under the quay overhang** (`j74_triple_compare.webp` row 2 & `j74_caustics_drops_seq.webp`). Still analytic waves rather than real-time photon-mapped caustics, and kelp/boulder cast caustics aren't individually ray-shadowed. | **equal** |
| **Boat & raised Kelvin V-wake** | Six-way floating, raised V-wake clearly visible from above, prop foam, bow spray, dry cockpit. | Textbook 19.47° V-wake now clearly visible from above at **`5`, `15`, and `30 kt` in calm water AND in a `0.35`–`0.42` choppy sea** (`j74_kelvin_wake_sweep.webp`), with clear dark gap between prop ribbon & V-arms, raised water ridge, and dry open cockpit. Showboat hull geometry is simple placeholder art, and bow spray is modest puffs rather than dramatic arcing sheets. | **equal** *(wake geometry itself clearly fixed)* |
| **Floating things (GPU)** | Hundreds of barrels, crates, rings driven on GPU. | `256` (`high`) / `512` (`ultra`) wave-riding barrels/crates/rings in **3 draw calls** synced to shared swell + live FFT displacement (`0.0000 cm` swell error). | **better** |
| **Under water (Snell & shafts)** | Bright Snell's window, soft volumetric sun shafts, marine snow, caustic floor. | Hard wedge top cuts are **completely gone** (`j74_triple_compare.webp` row 4) via crossed Gaussian ribbons, luminous Snell's window & TIR underside shine cleanly, teal distance fog kills the pale seam. **However**, `1080p` underwater costs **`+3.24 ms`** (over the `+2.5 ms` `high` budget due to 18 wide overlapping additive shafts), and showcase coral props are simple polyhedra. | **not yet** *(visuals much cleaner; `1080p` over `+2.5 ms` budget)* |
| **Split waterline & lens drops** | Clean split line + droplets bending the image behind them and running down. | Drops now **genuinely bend, magnify, and invert the sky/horizon/waves** behind them with slight chromatic dispersion and **visibly slide downward** across `t+0.4..1.6 s` with smoothly fading wet trails (`j74_caustics_drops_seq.webp`). Meniscus line is still an analytic near-plane wave curve rather than pixel-exact wave-mesh depth intersection. | **equal** *(drops clearly upgraded; meniscus still analytic)* |
| **Sky, night lamps, WebGL 2 & phone** | Single still sky picture, WebGPU only, no phone tier. | Dynamic noon / golden-hour / storm / night skies, quay lamp reflections, full WebGL 2 + `phone` tier fallback (`60 fps`), zero extra download for unrelated games. | **better** |

## Commits on `feat/water-pro` (Job 74)
- `c289b330` — torn 3-scale lit foam & crisp separated golden GGX sun glitter + `?show=foam|glitter`
- `afe8ed5e` — textbook 19.47° Kelvin V-wake with 5 / 15 / 30 kt scaling & dark prop-vs-arm gap
- `93b5376f` — depth-blurred, variable-size, cloud-modulated & shade-masked caustics
- `0fd0b04b` — crossed Gaussian soft volumetric light shafts underwater
- `4129c253` — real background-refracting running lens drops & `128² / 120 m` Kelvin wake field
- `f039ce3f` — `dryOnlyGroup` + static shadow bake (`island` `163 → 98` draws, `p95` `2.5 s → 33 ms`), `lensRT`, quay shade mask & `?knots=` / `?straight=` wake sweep
- `1e4c1925` — restore storm foam streaks, fade droplet trail tips cleanly inside cells & gate `lensRT` above water
- *(final commit)* — proof sheets & this report
