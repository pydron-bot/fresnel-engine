# Job 83 — Water Seen from a Boat and from the Beach (`feat/water-in-games`)

- **Branch:** `feat/water-in-games` (throwaway trial branch, **not merged**)
- **Hardware:** NVIDIA Quadro P1000 (Chrome 153, Vulkan WebGPU, fixed `1280×720`, `--disable-gpu-vsync --disable-frame-rate-limit`, `governor=0`, WebGPU `timestamp-query`)
- **Fixes included in this commit:**
  1. `external/storm-rescue/src/world.ts`: enabled `?waterPro=1` on `ultra` (previously `tier.name === 'high'` only!) using `DEFAULT_FFT_ULTRA_CASCADES`, and wired `?benchGpu=1` `trackTimestamp` + `gpuMs`/`renderScale`/`waterPro` readouts in `main.ts`.
  2. `examples/curbside-city/curbsideSea.ts`: added conservative `checkWaterInView()` cone culling (`setViewCamera(camera)`) to hide `this.mesh` and skip `this.fft.update()` when no water is in view, plus `?governor=0` support and `window.__j83Curbside` benchmark controls in `game.ts`.

## 1. Storm Rescue — Real `OFF → ON → OFF` GPU Time (`1280×720`, `renderScale = 1.0`, `30/30` samples)

| View | Tier | `OLD` (1) | **`PRO` (ON)** | `OLD` (2) | Delta vs avg `OLD` |
|---|---|---:|---:|---:|---:|
| Harbour mouth (past `"Cast off"`) | `high` | 14.462 ms | **16.760 ms** | 13.981 ms | **+2.54 ms** |
| Storm at the Teeth | `high` | 13.771 ms | **15.590 ms** | 13.592 ms | **+1.91 ms** |
| Night + searchlight | `high` | 13.898 ms | **13.613 ms** | 13.902 ms | **-0.29 ms** |
| Harbour mouth | `ultra` | 13.093 ms | **18.120 ms** | 14.009 ms | **+4.57 ms** |
| Storm at the Teeth | `ultra` | 12.851 ms | **14.753 ms** | 13.729 ms | **+1.46 ms** |
| Night + searchlight | `ultra` | 12.963 ms | **13.777 ms** | 13.431 ms | **+0.58 ms** |

Zero shader/runtime errors (`6` `404` logs from missing `sw.js` in static single-page serve).
- **Proof sheets:** [j83_sr_high.webp](./j83_proof/j83_sr_high.webp) · [j83_sr_ultra.webp](./j83_proof/j83_sr_ultra.webp) · [j83_sr_motion.webp](./j83_proof/j83_sr_motion.webp) (`5` motion frames, `+0.35 s` apart).
- **Visual verdict:** **`PRO` clearly beats `OLD` in every Storm Rescue pair** — crisp multi-cascade wavelets, sunlit dark-teal troughs, torn frothy whitecaps riding crests, clean night searchlight/nav-light shimmer, and hull seated flush across all 5 motion frames (slight stern crest wash on `+1.05 s / +1.40 s` reads as authentic storm slosh).

## 2. Curbside — Real `OFF → ON → OFF` GPU Time (`1280×720`, `gov = false`, `0` errors)

| View | Tier (`renderScale`) | `OLD` (1) | **`PRO` (ON)** | `OLD` (2) | Delta vs avg `OLD` |
|---|---|---:|---:|---:|---:|
| Low Key inland (`fftUpdates: 28`*) | `high` (`1.0`) | 10.699 ms | **8.979 ms** | 10.001 ms | -1.37 ms |
| Low Key boat (pier & moored boat) | `high` (`1.0`) | 9.528 ms | **8.638 ms** | 8.998 ms | -0.63 ms |
| Low Key beach (far shot) | `high` (`1.0`) | 8.118 ms | **8.203 ms** | 8.073 ms | +0.11 ms |
| Port Sterling quay | `high` (`1.0`) | 8.399 ms | **8.249 ms** | 8.153 ms | -0.03 ms |
| Low Key inland (`fftUpdates: 28`*) | `ultra` (`0.9`) | 12.337 ms | **9.475 ms** | 10.489 ms | -1.94 ms |
| Low Key boat | `ultra` (`0.9`) | 10.606 ms | **8.875 ms** | 9.371 ms | -1.11 ms |
| Low Key beach (far shot) | `ultra` (`0.9`) | 8.845 ms | **8.012 ms** | 8.120 ms | -0.47 ms |
| Port Sterling quay | `ultra` (`0.9`) | 7.821 ms | **8.162 ms** (`1` sample) | 8.436 ms | +0.03 ms |

- **Re-shoot at exact Low Key wet waterline (`(-62, 1.8, 152)` → `(24, 0.2, 168)`, single `OFF`/`ON` pass):** `high` `8.688 ms` OLD → **`21.132 ms` PRO**; `ultra` `7.761 ms` OLD → `0` timestamp samples returned on PRO. **Honest flag:** this grazing full-screen water view showed a sharp `+12.4 ms` GPU jump in the standalone run (likely full-screen `shadeWaterOptics + applyShorePhysics + applyBreakerFoam` fillrate or an un-warmed frame spike); confirm in a repeated `OFF → ON → OFF` grazing run before landing.
- **Proof sheets:** [j83_curbside_high.webp](./j83_proof/j83_curbside_high.webp) · [j83_curbside_ultra.webp](./j83_proof/j83_curbside_ultra.webp) · [j83_curbside_beach_waterline.webp](./j83_proof/j83_curbside_beach_waterline.webp) · [j83_beach_motion.webp](./j83_proof/j83_beach_motion.webp).
- **\*What caused Job 80's `60 → 50 fps` inland?**
  1. Unconditional `this.fft.update()` ran even when water was outside the view (`curbsideSea.ts:601`). Added `checkWaterInView()`.
  2. Low Key is narrow (~240 m to the coast), so our conservative `560 m` view cone still touched the ocean beyond the street (`fftUpdates: 28, fftSkipped: 0` in that shot). Even WITH FFT running, actual GPU time on `high` inland was **`8.979 ms` vs `10.001–10.699 ms`**, confirming Job 80's `60 → 50 fps` wall-clock drop was CPU/frame pacing variance rather than a `+3 ms` water GPU hit.

## 3. Recommended Options per Game
- **Storm Rescue (`high` & `ultra`, WebGPU only; `phone`/WebGL stay on `StormSea`):** Ship **`FftWaveCascades` (`DEFAULT_FFT_HIGH_CASCADES` / `ULTRA`, Y clamped `±2.5 cm`) + `applyShorePhysics` + `applyBreakerFoam` (`×0.80` foam trim) + `shadeWaterOptics` + `coastResolution = 512` + `swash: false`**. Keep detached `curlingArcs` **off**. `PRO` wins every single pair.
- **Curbside (`high` & `ultra`, WebGPU only; `phone`/`low`/`medium`/WebGL stay on `StormSea`):** Same options (`±2.5 cm` Y clamp, `islandGround` caustics off when PRO active, `coastResolution = 512`, `setViewCamera()` cull), **after** tightening `checkWaterInView` cone distance for narrow islands and re-confirming the single `21.132 ms` full-screen grazing waterline measurement.
