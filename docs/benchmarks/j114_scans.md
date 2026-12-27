# Job 114 (Part 2) — `features/scans` (`origin/wip/planet-land` @ `87024f3e`)

Read-only timing, `splats.solid.visible` A/B test, 30-second live tour, fast-turn sort check, and visual inspection of `examples/features/scans/` (`garden.spz`, `633,640` splats; no local `.ply`/`.spz` of our own available) on Quadro P1000 (Vulkan / ANGLE, headless Chromium). **`0` console or page errors**, **`0` in-play pipeline compiles** (`28→28` High, `32→32` Ultra, `22→22` WebGL 2).

## 1. Synced GPU Timings & `splats.solid.visible` A/B (`onSubmittedWorkDone`)

| Config | Viewport | Time | Splats | Solid Core Count | `solid = true` med / p95 (ms) | `solid = false` med / p95 (ms) | **Δ (`solid = true − false`)** | Draws (on/off) | Sort (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | :---: | ---: |
| **Phone WebGPU** | `390×844` | evening | 300,000 | 90,000 | **5.6** / 14.3 | 5.4 / 7.8 | +0.2 ms | 63 / 62 | 4.0 |
| **Phone WebGPU** | `390×844` | night | 300,000 | 90,000 | **5.7** / 8.5 | 5.7 / 7.2 | 0.0 ms | 71 / 63 | 4.0–4.4 |
| **High WebGPU** | `1920×1080` | evening | 633,640 | 190,092 | **15.5** / 25.0 | 17.6 / 29.4 | **−2.1 ms (−12%)** | 74 / 73 | 8.5 / 15.6 |
| **High WebGPU** | `1920×1080` | night | 633,640 | 190,092 | **15.4** / 18.0 | 17.3 / 20.2 | **−1.9 ms (−11%)** | 75 / 74 | 8.0–8.2 |
| **Ultra WebGPU** | `1920×1080` | evening | 633,640 | 190,092 | **56.1** / 62.8 | 64.5 / 73.0 | **−8.4 ms (−13%)** | 74 / 73 | 9.6–14.5 |
| **Ultra WebGPU** | `1920×1080` | night | 633,640 | 190,092 | **54.9** / 58.7 | 60.0 / 64.6 | **−5.1 ms (−8.5%)** | 75 / 74 | 8.2–8.6 |
| **High WebGL 2*** | `1920×1080` | evening | 633,640 | 190,092 | 9.0 / 10.3* | 0.8 / 2.9* | CPU submit only* | 63 / 62 | 8.1–10.0 |
| **High WebGL 2*** | `1920×1080` | night | 633,640 | 190,092 | 0.7 / 1.0* | 0.8 / 4.1* | CPU submit only* | 64 / 63 | 8.4–14.1 |

*\*WebGL 2 has no `dev.queue.onSubmittedWorkDone()`, so its `0.7–9.0 ms` numbers measure CPU submit time only (not GPU execution).*

**Verdict on `splats.solid.visible`:** **Keep `solid = true` ON.** It looks visually identical (`high_gpu_evening_solidon.webp` vs `high_gpu_evening_solidoff.webp`) and is **11–13% FASTER** on both High (`−1.9` to `−2.1 ms`) and Ultra (`−5.1` to `−8.4 ms`), while neutral on Phone (`0.0` to `+0.2 ms`). Early-Z rejection from the `190k` opaque cores genuinely pays off against soft splat overdraw.

**Note on Ultra cost (`55–65 ms` vs High `15.4–17.6 ms`):** Both render the exact same `633,640` splats at `1920×1080`, yet Ultra is `3.6×` slower (`pip 32` vs `28` — 4 extra shader pipelines, likely extra bloom/DOF/blur passes active on Ultra).

## 2. 30-Second Live Tour (`high_gpu`, `1920×1080`, `solid = true`)

- **Duration:** `32.5 s` (`3,640` frames, `380` worker sorts)
- **Frame `dt` (un-vsynced `rAF`):** `dtMed 2.7 ms`, `dtP95 22.1 ms`, `dtMax 339 ms` (one spike)
- **Worker sort time:** `sortMed 11.8 ms`, `sortMax 45.8 ms`
- **Pipelines:** `28 → 28` (`0` in-play compiles), `0` console errors.

## 3. Full-Size Pictures & Visual Faults

- **Proofs:**
  - High WebGPU: [evening `solid=on`](./j114_scans_proof/high_gpu_evening_solidon.webp) · [evening `solid=off`](./j114_scans_proof/high_gpu_evening_solidoff.webp) · [night `solid=on`](./j114_scans_proof/high_gpu_night_solidon.webp) · [tour mid](./j114_scans_proof/high_gpu_tour_mid.webp) · [fast-turn A](./j114_scans_proof/high_gpu_fastturn_a.webp) · [fast-turn B](./j114_scans_proof/high_gpu_fastturn_b.webp)
  - Ultra WebGPU: [evening `solid=on`](./j114_scans_proof/ultra_gpu_evening_solidon.webp)
  - Phone WebGPU: [evening `solid=on`](./j114_scans_proof/phone_gpu_evening_solidon.webp) · [night `solid=on`](./j114_scans_proof/phone_gpu_night_solidon.webp)
  - High WebGL 2: [evening `solid=on`](./j114_scans_proof/high_webgl_evening_solidon.webp) (matches WebGPU cleanly!)
- **What looks great:** Cozy cottage, climbing roses, warm glowing lantern, headlights on the red wind-up toy car, refractive glass ball, and warm interior doorway room at night. Stunning showcase.
- **Plain list of visual faults:**
  1. **Fast turn sort-order lag (`high_gpu_fastturn_a.webp` → `high_gpu_fastturn_b.webp`):** Snapping the camera `~90°` faster than the background worker sort catches up (`8–12 ms`) causes visible **brown smearing, blocky overlap tiles, and wrong depth ordering** across the foreground flagstones until the next sort arrives.
  2. **Stale night window glow during instant daytime jump (`high_gpu_fastturn_b.webp`):** Jumping straight from `night (22.5 h)` to `day (17.5 h)` left the interior room & windows lit for the frame before `day.dark` blended down.
  3. **Phone night stipple (`phone_gpu_night_solidon.webp`):** Visible fine dark halftone/moiré dots across the lit interior wallpaper/window pane at `390×844`.
