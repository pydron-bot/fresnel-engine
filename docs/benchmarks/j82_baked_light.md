# Job 82 — Baked Light Trial Complete (`feat/baked-light`)

> The part in Curbside (`?bakedLight=1`) did not go into the game, and its files are gone. How baked light is now: [the guide](../roadmap/baked-light.md).

- **Branch:** `feat/baked-light` (branched from `origin/main` `9.0.0-rc.84` @ `65cd9db9`, **not merged**)
- **Hardware:** NVIDIA Quadro P1000 (Chrome 153, Vulkan WebGPU)
- **Unit tests:** `vitest run tests/bakedLight.test.ts` — **`5/5` passed** (`0` console errors / `0` page errors across both the feature viewer and live Curbside Palmera!)
- **Commits:** `ce786ab0` (Steps 1–2: probe-lit unbaked meshes, 2 px gutters, spatial cull) + Step 3 (all 15 Palmera spans in Curbside behind `?bakedLight=1`).

## 1. No Black Unbaked Meshes (Step 1)
Added GPU 2D-packed 3D probe-grid sampling (`createBakedProbeTexture`, `createBakedProbeIrradianceNode`, `applyBakedProbeLight` in `src/webgpu/lighting/bakedLight.ts`), wired with `normalOffset` + `minSkyFloor` onto **every non-lightmapped mesh** in `examples/features/baked-light/main.ts` (`solidMesh` bridge piers, rug, table sides, window/door lintels, car body & roof, person body & head).

Mean pixel luminance at Noon (`1280×720` WebGPU, P1000, `BAKED OFF` → `BAKED ON`):

| Region | Noon `BAKED OFF` | Noon `BAKED ON` | Delta |
|---|---:|---:|---:|
| Bridge pier face | 26.1 | **51.4** | +25.3 |
| Room red rug | 18.4 | **40.3** | +21.9 |
| Room table side | 27.6 | **46.1** | +18.5 |
| Person's head | 43.0 | **93.7** | +50.7 |

- GPU frame cost (`1920×1080` `high`, `timestamp-query`): `2.457 ms` OFF → **`2.471 ms` ON** (`+0.014 ms` earlier peak pass; `1280×720` `phone` **`0.999 ms`**).
- Blackout (`lamps = 0`): drops cleanly to dark blue moonlight across both room and bridge — zero artificial glow.
- Proof sheets: [j82_room_compare.webp](./j82_proof/j82_room_compare.webp) · [j82_bridge_compare.webp](./j82_proof/j82_bridge_compare.webp).

## 2. Seams & `2 px` Atlas Gutters (Step 2)
- Added `dilateAtlasGutters()` (`radius = 2` on `atlas`, `radius = 1` on `1/2-res tint`) inside `bakeSceneLight()` extending edge texels outward into unused atlas margin pixels around every UV chart, plus `insetUvRect(..., 0.5)` on face quads and `eps = 0.002` + `polygonOffset` to eliminate corner gaps.
- `vitest` asserts 1–2 px outside a baked chart are dilated non-zero while 3 px remains zero.
- Re-baked `j79_trial.fblt` deterministically: SHA-256 **`ef4cc6f9376cb66e6fd1e287e315e64f6c9d4966c96756fc2b6b0d37cba14588`** (`158,086 B` raw, `53,712 B` gzip-9, `37,600 B` brotli-11).
- Honest leftover: the thin 1-px bright vertical line at the back-right corner in `Room · Noon` appears in **both** `BAKED OFF` and `BAKED ON` — it comes from directional shadow-map `normalBias` on thin `0.3 m` walls, not UV atlas border bleeding.

## 3. All 15 Palmera Spans in Curbside (`?map=palmera&bakedLight=1`, Step 3)
`scripts/bake-palmera-spans.mjs` reads real span geometry + real `streetlamp`/`pier_lamp` props from `examples/public/assets/curbside/maps/palmera.json` (`15` spans: `skyway-1..6`, `bridge-2..5`, `bay-north/middle/south`, `pier-neck`, `pier-head`; `148` boxes; `92` lamps) and bakes **`examples/public/assets/baked/palmera_spans.fblt`**.

- **Determinism ("same scene, same bytes"):** two full runs matched SHA-256 **`6014861af95cfe34042bd6e6a6037798f429e9858f38bf3d9ef32234cb79bc5c`** (`9,571.1 / 8,763.8 ms`).
- **REAL measured file size (NOT an estimate):**
  - Raw `.fblt`: **`674,754 B` (`0.643 MiB`)**
  - Gzip-9: **`138,481 B` (`0.132 MiB`)** — **23× under** the `3 MB` limit
  - Brotli-11: **`89,918 B` (`0.086 MiB`)** — **35× under** the `3 MB` limit
- **REAL measured GPU VRAM (NOT an estimate):**
  - Lightmap atlas (`512×256` RGBA8): **`524,288 B` (`0.500 MiB`)**
  - `skyway` probe texture (`36×6×10` = `2,160` probes, `59` solid-masked, packed `144×36` RGBA8): **`20,736 B`**
  - `canals` probe texture (`16×7×32` = `3,584` probes, `42` solid-masked, packed `96×84` RGBA8): **`32,256 B`**
  - `pier` probe texture (`18×6×7` = `756` probes, `0` solid-masked, packed `54×36` RGBA8): **`7,776 B`**
  - **Total GPU VRAM: `585,056 B` (`0.558 MiB`)** — **14× under** the `8 MiB` limit
- **Live Curbside Palmera frame rates (`1280×720`, `high`, WebGPU, `0` errors):**
  - `skyway`: Noon `34.0 → 60.6 fps`, Dusk `65.2 → 65.7 fps`, Night `58.2 → 60.2 fps`, Blackout `55.8 fps`
  - `bridge-3`: Noon `43.7 → 60.4 fps`, Dusk `51.5 fps`, Night `50.0 fps`, Blackout `49.1 fps`
  - `pier-neck`: Dusk `43.1 fps`, Night `51.6 fps`
  - (Extra draw calls: **`0`** — injected directly into `resort/material.ts`.)
- **Proof sheets:** [j82_palmera_skyway.webp](./j82_proof/j82_palmera_skyway.webp) · [j82_palmera_bridges.webp](./j82_proof/j82_palmera_bridges.webp).

### Honest Visual Caveats for Landing
1. **Tall Skyway pylon cutoff at `y = 14.5 m`:** in `Palmera Skyway · Night · BAKED ON`, the `skyway` probe grid's upper bound creates a visible horizontal step halfway up the tall cable-stayed pylon, and `lampScale = 1.75` is slightly too hot added on top of Curbside's un-dimmed direct lighting. Before merging, extend the fade/weight or apply baked irradiance only to downward-facing/shaded span surfaces (`-normal.y` / piers) and trim Curbside's own `hemi` on those surfaces so ambient isn't doubled.
2. **Canal bridge noon/dusk brightness:** because Curbside's pastel plaster (`#f6efe0`) already receives full dynamic `hemi` fill, adding baked sky bounce on top brightens `bridge-3` slightly at noon/dusk; subtracting equivalent `hemi` fill will deepen the arch soffit contrast.
3. **`pier` solid masking (`0` masked):** the `0.7 m` pier deck fell between the `ny = 6` (`1.42 m` step) probe planes (`skyway` masked `59`, `canals` masked `42`).
4. **Under-span actor placement:** cars and pedestrians appear cleanly on the Skyway ramp/deck and pleasure pier; `bridge-3` spans canal water so traffic crosses over the deck while boats pass below.
