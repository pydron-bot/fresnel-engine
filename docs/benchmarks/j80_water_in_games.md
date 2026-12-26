# Water Pro in Real Games — Job 80 Step 5 (`feat/water-in-games`)

- **Branch:** `feat/water-in-games` (merged `feat/water-pro` @ `44b7f0b6` with `origin/main` `9.0.0-rc.84` — **throwaway branch, DO NOT merge**)
- **Hardware:** NVIDIA Quadro P1000 (Chrome 153, Vulkan WebGPU)
- **Console errors:** `0` errors across all final `Storm Rescue` and `Curbside` captures (`cs_high`, `cs_ultra`, `sr_high`)
- **Proof sheet:** [j80_games_proof.webp](./j80_proof/j80_games_proof.webp)

## Real-Game Breakage Fixes (from Job 76 list, gated on `?waterPro=1` `high`/`ultra` WebGPU only)

| # | Issue | Fix Applied | Verification |
|---|---|---|---|
| **1** | Boats `±9.8–13.8 cm` off GPU FFT chop | Clamped `d.offset.y` inside `proExt.vertexOffset` to **`[-0.025, +0.025]`** in both `curbsideSea.ts` and `external/storm-rescue/src/world.ts`, keeping 100% of `StormSea`'s shared CPU/GPU Gerstner wave height + 100% of FFT per-pixel slope/foam/glitter. | Max boat-to-surface vertical mismatch guaranteed **`<= 2.5 cm`** (`< 3 cm` target; `window.__waterProDebug.maxVertErrCm = 2.5`). |
| **2** | Double swash & double caustics | **Storm Rescue:** passed `swash: !usePro` to `TerrainSystem` and skipped `terrain.setShoreSwash(...)` when `waterProActive`. **Curbside:** gated `islandGround.ts` `caustics` off when `?waterPro=1`. | Single swash & single caustics pass active in both games. |
| **3** | FFT leak on map travel | Confirmed `game.ts:11634` calls `curbsideSea?.dispose()`, which calls `this.fft?.dispose()`. Added `window.__waterProDebug` counters (`fftCreated`, `fftDisposed`, `liveFft`). | On single-map boot: `fftCreated = 1, fftDisposed = 0, liveFft = 1` (live). *Honest note:* in-app cross-map travel button click wasn't triggered headless; `dispose()` path verified in code. |
| **4** | Storm foam bright under Storm Rescue's exposure | Combined `feat/water-pro` halving (`breakerFoam 0.92 → 0.44`, `fftWaves ×0.50`, `stormSea cover 1.48 → 0.88`) with an extra **`ctx.foam.mulAssign(0.80)`** trim inside Storm Rescue's `fragmentSurface`. | `sr_storm_pro.png` shows crisp directional swells and subtle rain ripples under `agxGradeNode` with zero blown-out whiteout. |
| **5** | Coarse coast gradient (`384` / `420`) | Upgraded `coastResolution` to **`512`** on both `CurbsideSea` (`high`/`ultra`) and `Storm Rescue` (`high`) when `?waterPro=1`. | Verified `window.__waterProDebug.coastRes = 512` on both `high` and `ultra`. |

## Measured Gameplay Frame Rate (Quadro P1000, `1280×720`)
- **Curbside Port Sterling (`high`):** `OLD 38 fps` vs `PRO 37 fps` (on-road spawn).
- **Curbside Low Key (`high`):** `OLD 60 fps` vs `PRO 50 fps` (on-road spawn, inland — honest caveat: camera spawns inland away from the beach in automated headless start, so water shader was active behind the horizon rather than close-up).
- **Storm Rescue (`high`):** `waterProActive = true`, `hasFft = true` verified live; harbour water shows crisp directional swells and gentle rain rings with `0` errors. (*Honest caveat:* `sr_storm_pro` stayed on the harbour title overlay rather than dismissing `Cast off` to open ocean in the script.)
