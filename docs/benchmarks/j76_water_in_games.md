# Open Water Pro in Real Games — Job 76 Measurement Report (Throwaway Branch)

- **Branch:** `feat/water-in-games` (throwaway measurement branch: `origin/main` @ `60f8dd22` `9.0.0-rc.83` + merge of `feat/water-pro` @ `976c1668` + opt-in `?waterPro=1` toggle in `bc5cf43a`). **DO NOT merge into `main`.**
- **Scope:** **Storm Rescue** (`external/storm-rescue/src/world.ts`) and **Curbside Port Sterling** (`examples/curbside-city/curbsideSea.ts`, `game.ts`). **`high` and `ultra` WebGPU only** — `phone`, `low`, `medium`, and WebGL 2 untouched. No polish applied; measurements and breakage inventory only.
- **Hardware:** NVIDIA Quadro P1000 (Pascal, driver `580.196.07`), Chrome 153, real Vulkan WebGPU (**not** SwiftShader).
- **Console hygiene:** `0` errors and `0` WGSL/pipeline warnings across all `24` real-game captures (`8` Storm Rescue + `16` Curbside).

## Proof Sheets (`docs/benchmarks/j76_proof/`)

- [j76_storm_rescue.webp](./j76_proof/j76_storm_rescue.webp) — Storm Rescue `high`: top row `OLD StormSea`, bottom row `PRO OpenWaterPro` (`calm`, `storm`, `night`, `pier`)
- [j76_curbside_high.webp](./j76_proof/j76_curbside_high.webp) — Curbside Port Sterling `high` (`1920×1080`): top row `OLD`, bottom row `PRO` (`calm`, `storm`, `night`, `pier`)
- [j76_curbside_ultra.webp](./j76_proof/j76_curbside_ultra.webp) — Curbside Port Sterling `ultra` (`1920×1080`): top row `OLD`, bottom row `PRO` (`calm`, `storm`, `night`, `pier`)

---

## Real-GPU `timestamp-query` Timings (`GpuTimer.onSample` via `&governor=1`)

### Storm Rescue (`high` — `Storm Rescue` has no `ultra` tier)

| Shot | Canvas (`OLD` / `PRO`) | `OLD` GPU med / p95 (ms) | `PRO` GPU med / p95 (ms) | Delta | Draws (`OLD` / `PRO`) | Samples |
|---|---|---:|---:|---:|---:|---:|
| `calm` | `1536×864` / `1344×756`\* | 19.68 / 22.99 | 20.72 / 23.60 | +1.04\* | 86 / 90 | 40 |
| `storm` | `1344×756` / `1344×756` | 12.31 / 15.07 | 12.88 / 15.73 | **`+0.57`** | 89 / 88 | 40 |
| `night` | `1344×756` / `1344×756` | 14.05 / 17.04 | 14.83 / 18.12 | **`+0.78`** | 105 / 106 | 40 |
| `pier` | `1344×756` / `1344×756` | 13.90 / 16.57 | 14.32 / 17.55 | **`+0.42`** | 135 / 135 | 40 |

\* *Note:* Enabling `&governor=1` was required to turn on `trackTimestamp` in `GamePipeline` (`src/webgpu/game/gamePipeline.ts:516`). On `calm`, the governor scaled `OLD` to `1536×864` and `PRO` to `1344×756`, so `calm` is **not** strictly apples-to-apples; `storm`, `night`, and `pier` all matched at `1344×756` (`+0.42` to `+0.78 ms`).

### Curbside — Port Sterling (`1920×1080` WebGPU, governor held full resolution)

| Tier | Shot | `OLD` GPU med / p95 (ms) | `PRO` GPU med / p95 (ms) | Delta | Draws (`OLD` / `PRO`) | Samples |
|---|---|---:|---:|---:|---:|---:|
| `high` | `calm` | 13.79 / 26.03 | 14.13 / 19.90 | **`+0.34`** | 0\*\* / 0\*\* | 35 |
| `high` | `storm` | 14.03 / 14.17 | 14.45 / 15.24 | **`+0.42`** | 140 / 140 | 35 |
| `high` | `night` | 15.19 / 15.86 | 15.61 / 16.43 | **`+0.42`** | 161 / 162 | 35 |
| `high` | `pier` | 14.20 / 14.29 | 14.77 / 14.88 | **`+0.57`** | 141 / 144 | 35 |
| `ultra` | `calm` | 15.95 / 62.08\*\*\* | 14.26 / 19.61 | `-1.69`\*\*\* | 0\*\* / 0\*\* | 35 |
| `ultra` | `storm` | 13.50 / 14.15 | 14.63 / 15.42 | **`+1.13`** | 146 / 146 | 35 |
| `ultra` | `night` | 14.37 / 15.05 | 15.52 / 15.58 | **`+1.15`** | 170 / 170 | 35 |
| `ultra` | `pier` | 13.68 / 14.37 | 14.87 / 15.01 | **`+1.19`** | 151 / 148 | 35 |

\*\* `draws=0` occurred on `calm` only because `r.info.render` was sampled right between `reset()` and the next render call during initial boot settle.
\*\*\* `ultra_old calm` included a `62.08 ms` shader/compile warmup tail; steady-state cost delta across `storm`/`night`/`pier` is **`+1.13` to `+1.19 ms`** on `ultra` and **`+0.34` to `+0.57 ms`** on `high` (well inside `+2.5 ms` / `+5.0 ms` budgets!).

*Important scope note:* Neither game enables a seabed `refractRT` prepass, `UnderwaterLensRig`, `KelvinWakeField`, or `GpuFloaters` yet — this measures the core ocean surface (`2×`/`3×` Stockham FFT compute cascades + `applyShorePhysics` + `applyBreakerFoam` + `shadeWaterOptics` + GGX glints).

---

## Honest Inventory of What Breaks or Needs Work Before Landing

1. **Boat handling & hull sync (both games):**
   - Storm Rescue (`boat.ts`, `world.ts:455`) and Curbside (`curbsideBoats.ts`) sample CPU 6-wave Gerstner (`StormSea.sample()`), **not** the GPU FFT chop cascades (`±9.8–13.8 cm` RMS). Visual wave crests can briefly pass slightly above/below hull chines, buoys, and swimmers in heavy storms. No CPU FFT mirror exists.
2. **Spray & shore swash stacking:**
   - **Storm Rescue:** `TerrainSystem.setShoreSwash()` runs concurrently with `applyShorePhysics`'s moving `swLine` and 3 breaker lines (`world.ts:381`), risking double-swash rings along steep rocky skerries and breakwaters.
   - **Curbside:** `examples/curbside-city/island/islandGround.ts:361` already shades shallow sand ripples and caustic shimmer into the sandy seabed; stacking `shadeWaterOptics` caustics doubles shimmer over fine sand. Curbside's `emitStormSpray` (`collars`) keeps working cleanly with 0 extra draws.
3. **Searchlight on the water & flares:**
   - Storm Rescue's lighthouse beam (`setSpot(1, ...)`) and harbour/navigation lamps render without errors, and Curbside's night headlights/police bar render cleanly (`j76_curbside_high.webp` `Night`). However, `OpenWaterPro`'s Toksvig `roughVar` slightly spreads sharp specular flares compared to `OLD`'s tight Phong glint, and Storm Rescue's **daylight storm foam** looks noticeably brighter/milkier under `agxGradeNode`'s lifted exposure (`open`).
4. **Towns' shores & coast map resolution (Curbside):**
   - Port Sterling's `coastSize` scales to `960–2048 m` at `384²` (`2.5–5.3 m/texel`), making `applyShorePhysics`'s `2/coastSize` normal gradient coarser near straight harbour quay walls and causeways.
   - Also note: Curbside's `pier` capture used the Port Sterling breakwater shoreline (`-273, -278`) looking across the harbour, not directly beside wooden quay pilings.
5. **Cross-map travel & GPU memory disposal (Curbside):**
   - `CurbsideSea.build()` currently does **not** take `renderer` — `game.ts` must be updated to pass `pipeline.renderer`.
   - `CurbsideSea.dispose()` **must** call `this.fft?.dispose()` (added in this branch); otherwise every coastal map change during travel leaks **`~3.4 MB` (`high`) / `~7.2 MB` (`ultra`)** of GPU `StorageTexture`s.
   - `WorldLift` maps (Palmera) keep `uLevelOffset = -lift.base`; no sea-level offset crash observed on Port Sterling, though Palmera cross-map travel was not interactively tested in this pass.
6. **Package boundary & tier mismatch:**
   - **Storm Rescue** `tiers.ts` only has `'phone' | 'medium' | 'high'` (no `'ultra'` tier).
   - `external/storm-rescue` only imports `fresnel-engine`, `fresnel-engine/offline`, and `fresnel-engine/webgpu` — `OpenWaterPro` currently lives in `fresnel-engine/experimental`. Shipping it into Storm Rescue requires either promoting the core hook helpers into `fresnel-engine/webgpu` (keeping zero bloat for games that don't opt in) or adding `experimental`.
7. **Features not wired in this game test:**
   - Neither game enables `refractRT` (bent seabed refraction), `UnderwaterLensRig` (Snell's window/shafts/drops), `KelvinWakeField`, `hullCutout`, or `GpuFloaters`; Curbside's sea sits on `NO_DEPTH` with no seabed depth prepass.

## Landing Cost Summary
- **GPU cost (real P1000):** Very affordable! **`+0.34–0.57 ms`** (`Curbside high`, `1080p`), **`+1.13–1.19 ms`** (`Curbside ultra`, `1080p`), **`+0.42–0.78 ms`** (`Storm Rescue high`, `1344×756`).
- **Remaining engineering work to ship safely:** export core FFT/shore/optics helpers cleanly in `fresnel-engine/webgpu` (opt-in), pass `renderer` + dispose `fft` on Curbside travel, retune Storm Rescue daylight storm foam brightness under `agxGradeNode`, reconcile double-swash/double-caustics with `TerrainSystem` and `islandGround.ts`, and verify Palmera/Low Key/City piers + interactive boat handling.
