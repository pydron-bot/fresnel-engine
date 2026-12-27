# Job 70 — Five Small Lights (`feat/small-lights` from `origin/wip/rc80` @ `5721b1f1`)

Five small, independently revertible commits adding low-cost visual polish to Curbside with reusable engine modules:

1. `81a7cf2e` — **Rooms behind windows** (`src/world/interiorRoom.ts`, re-exported from `fresnel-engine/urban`, reused by `src/world/facadeRooms.ts`, wired into `examples/curbside-city/island/islandBuildings.ts` inside `If(anyGlass > 0.01)`). Parallax room boxes with floor/ceiling/walls, framed picture & shelves (`!small`), curtains/blinds, daylight falloff, warm lamp orbs, and flickering blue-cyan TVs (~14% of lit upper rooms). Zero extra geometry, draws, or texture reads.
2. `e3d7d102` — **Smooth dark skies** (`src/webgpu/post/dither.ts`, re-exported from `fresnel-engine/webgpu`, wired into `src/webgpu/post/post.ts` & `gamePipeline.ts` on all tiers). Triangular-PDF Interleaved Gradient Noise (`±1/255`) applied after output encoding and before `UnsignedByteType` AA/swapchain quantization to remove 8-bit sky banding. Zero extra passes, zero texture reads.
3. `289614ed` — **Rainbow opposite a low sun when rain ends, seldom** (`src/webgpu/sky/rainbow.ts`, re-exported from `fresnel-engine/webgpu`, reused in `src/webgpu/sky/atmosphere.ts`, wired into `examples/curbside-city/island/sky.ts` & `game.ts`). Physical 42° primary / 51° reversed secondary / Alexander's dark band guarded by `If(strength > 0.002)`; `RainbowChance` rolls once (`chance = 0.32`) per clearing low-sun shower.
4. `62e71d64` — **Halos round lamps in mist and rain** (`src/vfx/lampHalos.ts`, re-exported from `fresnel-engine`, wired into `examples/curbside-city/game.ts` via `carFxFrame.extraGlows`). Soft Mie halos around nearest lit lamps emitted into the existing `GlowSprites` batch (compact 1-sprite cap `28` on `phone`, 2-sprite cap `64` on `high`). Zero extra draw calls, zero texture reads, zero compiles in play.
5. `0dfdecb8` — **Snow that sparkles in Northridge and Northpass** (`src/world/snowSparkle.ts`, re-exported from `fresnel-engine/urban`, wired into `grassTsl.ts`, `mountainLand.ts`, `islandPaving.ts`). Pure integer PCG hash generating jittered circular diamond pinpoints (not flat square cells) with view-dependent Blinn-Phong glints that shift as the camera moves. Zero extra texture reads, draws, or geometry.

**Proof sheet:** [`j70_proof/j70_small_lights.webp`](j70_proof/j70_small_lights.webp)

## Isolated GPU ms Table (Quadro P1000, Chrome 153 Vulkan WebGPU)

Measured in steady state (after loading completed and pipeline compiles quieted to `0`), using WebGPU `timestamp-query` brackets across every render pass in each frame (`p50` ms, `n` = GPU sample count). All 5 features are disabled in the baseline (`?rooms=0&skydither=0&rainbow=0&halos=0&snowsparkle=0`) and toggled on one at a time.

| Feature | Scene / Condition | `phone` (`390×844`) base → on (Δ) | `high` (`1280×720`) base → on (Δ) | Extra Ground Texture Reads |
| --- | --- | ---: | ---: | ---: |
| 1. Rooms behind windows | Low Key · day (`12.5 h`) | `1.694 → 1.704` (`+0.010 ms`, n=42/48) | `9.778 → 9.762` (`-0.016 ms`, n=16/16) | 0 |
| 1. Rooms behind windows | Low Key · night (`22.0 h`) | `2.035 → 2.038` (`+0.003 ms`, n=43/36) | `10.411 → 10.407` (`-0.004 ms`, n=19/13) | 0 |
| 2. Smooth dark skies (dither) | Low Key · night (`22.0 h`) | `2.035 → 2.036` (`+0.001 ms`, n=43/40) | `10.411 → 10.418` (`+0.007 ms`, n=19/15) | 0 |
| 3. Rainbow (`?rainbow=1` forced on) | Low Key · sunset (`17.6 h`) | `1.678* → 1.729` (`+0.051 ms`, n=31/49) | `9.759 → 9.869` (`+0.110 ms`, n=13/14) | 0 |
| 4. Lamp halos in rain/mist | City · rain night (`22.0 h`) | `2.643 → 2.669` (`+0.026 ms`, n=28/35) | `13.130 → 13.101` (`-0.029 ms`, n=14/14) | 0 |
| 5. Snow sparkle | Northridge · snow (`13.5 h`) | `1.849 → 1.928` (`+0.079 ms`, n=54/47) | `9.755 → 10.041` (`+0.286 ms`, n=26/25) | 0 |

\* The initial `base_lowkey_sunset` (`phone`) run hit a one-off `4.29 ms` GPU clock-dip outlier; re-measuring cleanly gave `p50 = 1.678 ms` (`p95 = 1.729 ms`, `n = 31`). When the rainbow is inactive (most of the time), `If(strength > 0.002)` skips all bow math (`~0 ms`).

## Combined All-5-ON & `phone` Budget Verification

Budget limits for `phone`: `≤ 165` draws, `≤ 310,000` triangles, `0` compiles in play, `0` extra ground texture reads.

| Run | Tier | Draws (avg/max) | Tris (avg/max) | Compiles in Play | CPU p50 / p95 (ms) | GPU p50 / p95 (ms) | Errs |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `all5_city_day` | `phone` | `86 / 86` | `133,245 / 134,433` | `0` | `16.6 / 17.9` | `1.990 / 2.031` | `0` |
| `halos_city_rain_night` | `phone` | `98 / 98` | `160,335 / 162,997` | `0` | `16.6 / 17.7` | `2.669 / 2.693` | `0` |
| `all5_northridge_snow` | `phone` | `70 / 70` | `132,924 / 133,789` | `0` | `16.6 / 18.4` | `1.679 / 1.713` | `0` |
| `all5_city_day` | `high` | `336 / 338` | `946,299 / 958,434` | `0` | `16.9 / 18.4` | `11.667 / 11.728` | `0` |
| `all5_city_night` | `high` | `358 / 360` | `1,255,358 / 1,306,016` | `0` | `19.2 / 21.7` | `13.064 / 13.147` | `0` |

- **Zero extra texture reads anywhere** (`git diff origin/wip/rc80 | grep -E '^\+.*(texture\(|textureLoad\(|texture3D\()'`: none).
- **Zero compiles in play** and **zero console errors** across all 26 steady-state runs.
- **Note on Northpass snow:** Northpass sets `hasSnow: false` / `snowShare: 0`, so `?rain=snow` falls as rain there; high-altitude permanent snow on `mountainLand.ts` still receives `snowSparkle`, and valley snow sparkles whenever snow cover is present.
- **Note on snow sparkle tuning:** First capture used `7.5` cells/m flat squares, which showed visible mosaic tiles on the road; refined to jittered circular sub-pixel pinpoints (`16` + `31` cells/m, radius `0.16–0.17`, soft radial falloff) prior to the final table and proof sheet.
- **Visual proof caveat:** Moving-camera sparkle capture script sampled during load (`Preparing the graphics`), so camera-shift motion was verified by unit test (`tests/snowSparkle.test.ts` confirming glint intensities shift when view direction changes) and static Northridge chase captures (`nr_snow_sparkle_a.png`, `nr_snow_phone.png`).
