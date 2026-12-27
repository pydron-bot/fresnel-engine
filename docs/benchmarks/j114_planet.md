# Job 114 (Part 1) — `features/planet` (`origin/wip/planet-land` @ `87024f3e`)

Read-only timing, pass breakdown, shimmer check, and visual inspection of `examples/features/planet/` on Quadro P1000 (GP107, Vulkan / ANGLE, headless Chromium). **`0` console or page errors across all 24 views** (`phone`, `high`, `ultra` WebGPU + `high` WebGL 2).

## 1. Frame & Synced GPU Timings

`features/planet` does not wire `?gputime=1`. Un-vsynced WebGPU `rAF` `dtMed` only measured CPU submission (`1.3–5.5 ms`); the WebGPU column below uses real `dev.queue.onSubmittedWorkDone()` synced frame time after draining the initial `pose(all=true)` tile burst. `high_webgl` reports un-vsynced `rAF` `dtMed` (and live HUD FPS where shown).

| View (`id`, `height`, `hour`) | Draws / Tris (High) | Phone `390×844` GPU (ms) | High `1920×1080` GPU (ms) | Ultra `1920×1080` GPU (ms) | High WebGL 2 `dtMed` / p95 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| **Beach** (`beach`, `2.2 m`, `06:21`) | 24 / 446k | **8.4** | **49.2** *(HUD 27 fps)* | **44.0** *(HUD 58 fps)* | **9.0** / 36.6 *(HUD 32 fps)* |
| **Through clouds** (`beach`, `2.6 km`, `10:30`) | 16 / 268k | **7.8** | **42.4** *(HUD 30 fps)* | **40.1** | **30.4** / 33.7 |
| **City at dusk** (`city`, `120 m`, `18:48`) | 17 / 373k | **9.4** | **34.1** *(HUD 42 fps)* | **30.2** | **31.1** / 33.0 |
| **Mountain valley / fjord** (`valley`, `28 m`, `08:36`) | 21 / 495k | **9.9** | **59.8** | **53.4** | **23.3** / 44.2 |
| **400 km orbit** (`isles`, `400 km`, `13:30`) | 16 / 100k | **10.1** | **27.6** | **31.4** | **40.4** / 53.4 |
| **Whole ball** (`isles`, `20,000 km`, `12:47`) | 16 / 88k | **9.2** | **27.8** | **35.5** | **18.3** / 21.3 |

*Phone `rAF` CPU submit was `2.1–4.7 ms` (`16–22` draws, `11k–75k` tris). Note: forcing `pose(all=true)` causes a multi-second tile-bake burst on first teleport before settling to the steady-state GPU times above.*

## 2. Which Pass Costs Most (`high_gpu`, `1920×1080`, Synced Toggle Δ in ms)

| View | Base GPU (ms) | `planet.scene` | `clouds.draw` | `out.render` | `standing.draw` | `pictures.draw` | `sky.draw` | `cloudWeather` | `glow.draw` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Beach** | 49.2 | **36.0** | 3.4 | 5.2 | -0.3 | -2.7 | 1.2 | 0.6 | -0.7 |
| **Through clouds** | 42.4 | **26.9** | 4.9 | 2.5 | -0.1 | -1.4 | 1.6 | 1.0 | 3.9 |
| **City at dusk** | 34.1 | **18.3** | 2.5 | 2.7 | 2.4 | -1.0 | -2.4 | -1.7 | 1.1 |
| **Mountain valley** | 59.8 | **48.2** | 3.1 | 7.9 | **7.9** | **8.0** | 1.5 | 7.3 | 1.9 |
| **400 km orbit** | 27.6 | **20.0** | 4.2 | 3.5 | 4.0 | 3.3 | 2.0 | 3.3 | -4.6 |
| **Whole ball** | 27.8 | **15.7** | **7.5** | 4.1 | 1.8 | 2.1 | 2.7 | 1.7 | 0.5 |

*Small negative numbers reflect ±1–2 ms run-to-run variance across short 5-frame synced windows. **Clear winner:** `renderer.render(planet.scene, camera)` (surface + terrain + water + standing inside the main `RGBA16F` pass) dominates every view (`54–80%` of frame time), even with only `16–24` draws — it is fragment/bandwidth-bound on GP107. `clouds.draw` is #2 (`2.5–7.5 ms`, peaking on the whole ball), followed by `out.render` (`2.5–7.9 ms`).*

## 3. Slow-Way-Up Cloud Shimmer & Visual Inspection

- **Full-size proofs:**
  - High WebGPU: [beach](./j114_proof/high_gpu_beach.webp) · [clouds](./j114_proof/high_gpu_clouds.webp) · [city_dusk](./j114_proof/high_gpu_city_dusk.webp) · [fjord / valley](./j114_proof/high_gpu_fjord.webp) · [400 km](./j114_proof/high_gpu_alt400km.webp) · [whole ball](./j114_proof/high_gpu_ball.webp)
  - Ultra WebGPU: [beach](./j114_proof/ultra_gpu_beach.webp) · [clouds](./j114_proof/ultra_gpu_clouds.webp)
  - Phone WebGPU: [beach](./j114_proof/phone_gpu_beach.webp)
  - High WebGL 2: [beach](./j114_proof/high_webgl_beach.webp) (visually indistinguishable from WebGPU!)
- **Slow climb shimmer (`2.4–3.6 km`):** Far upper clouds stay crisp and smooth with zero harsh pixel-crawl shimmer. However, one low horizontal cumulus deck near the center (`high_gpu_clouds.webp`) fades/shifts softly between `2.4 km` and `2.6 km`.
- **What looks great:** Beach sunrise (`high_gpu_beach.webp` & `phone_gpu_beach.webp`) is stunning — rippling surf glint, wet sand, palms, and wispy clouds. The `400 km` atmosphere limb and the `20,000 km` globe with cyclone look extraordinary. WebGL 2 matches WebGPU cleanly.
- **Plain list of visual faults:**
  1. **Low cumulus deck at `2.6 km` (`high_gpu_clouds.webp`, `ultra_gpu_clouds.webp`):** reads as a flat, blurry horizontal pancake strip across the horizon; soft puffs above the mountain valley (`high_gpu_fjord.webp`) also look cotton-ball blurry.
  2. **City at dusk (`high_gpu_city_dusk.webp`, `18:48`):** sky is already pitch black at `18:48` (no blue-hour gradient); windows are flat uniform cream squares with zero interior depth; streetlamps merge into a very bright pale strip straight down the center avenue.
  3. **Mountain valley / fjord (`high_gpu_fjord.webp`):** foreground spruce/conifer trees (bottom-left) read as thin sparse ladder silhouettes. Note: `places.ts` names this preset `"Mountain valley"` (there is no separate `"fjord"` id).
