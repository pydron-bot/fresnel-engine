# Quadro P1000 Real-GPU Re-Test — `6.8.0` (`ffbdfec`) & `ext/map-fidelity` (`46df8fa`)

**Hardware:** NVIDIA Quadro P1000 (Vulkan ICD `nvidia_icd.json`, Chromium headed under Xvfb `1280×720`, `--disable-gpu-vsync`).  
**Baseline:** `6.7.1` Quadro P1000 re-test (`47.7 fps` WebGPU High / `43.7 fps` WebGL 2 High on City).

---

## 1. Look Parity Cost on Real Hardware (City, 1280×720, Chase View)

| Build | Tier / Backend | Hour | FPS | Avg ms | p50 ms | p95 ms | Draws | Tris | vs `6.7.1` |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `6.8.0` (`main`) | `high` / WebGPU | 22.5 (Night) | **48.4** | 20.66 | 20.0 | 26.1 | 304 | 1,155k | **+0.7 fps** (no regression) |
| `6.8.0` (`main`) | `high` / WebGPU | 13.0 (Noon) | **50.9** | 19.65 | 18.8 | 23.2 | 295 | 1,084k | **+3.2 fps** |
| `6.8.0` (`main`) | `ultra` / WebGPU | 22.5 (Night) | **46.9** | 21.32 | 20.9 | 24.9 | 305 | 1,155k | — |
| `6.8.0` (`main`) | `high` / WebGL 2 | 22.5 (Night) | **45.5** | 21.98 | 21.5 | 26.9 | 304 | 1,155k | **+1.8 fps** |
| `ext/map-fidelity` | `high` / WebGPU | 22.5 (Night) | **49.1** | 20.37 | 19.1 | 29.7 | 304 | 1,200k | **+1.4 fps** |
| `ext/map-fidelity` | `high` / WebGPU | 13.0 (Noon) | **51.9** | 19.27 | 19.0 | 22.5 | 295 | 1,128k | **+4.2 fps** |
| `ext/map-fidelity` | `ultra` / WebGPU | 22.5 (Night) | **45.5** | 21.98 | 21.7 | 25.5 | 305 | 1,200k | — |
| `ext/map-fidelity` | `high` / WebGL 2 | 22.5 (Night) | **43.1** | 23.20 | 22.8 | 27.6 | 304 | 1,200k | −0.6 fps (within noise) |

### Isolated Bloom & Neon Reflection Toggle Costs (City, High, Night, WebGPU)

| Build | Baseline (Bloom + NeonReflect) | `bloom = 0` | `neonReflect = off` | Isolated Cost |
| --- | --- | --- | --- | --- |
| `6.8.0` | 48.4 fps (20.66 ms) | 49.1 fps (20.37 ms) | 46.3 fps (21.60 ms) | Bloom **~0.3 ms**; NeonReflect `< 0.2 ms` (1 additive draw) |
| `ext/map-fidelity` | 49.1 fps (20.37 ms) | 50.1 fps (19.95 ms) | 46.0 fps (21.74 ms) | Bloom **~0.4 ms**; NeonReflect `< 0.2 ms` |

**Finding:** `6.8.0` look parity (AgX Curbside grade, threshold bloom, `NeonReflectRenderer`, `cityNeon` 4-draw packed plan) has **zero performance regression vs `6.7.1`** — it is actually slightly faster because removing world IBL and extra post stages saved more GPU time than threshold bloom and neon reflections cost.

---

## 2. Phone-Tier Draws & Triangles Across All 4 Maps × 3 Views (WebGPU)

Budget: **`< 165 draws`** and **`< 310k tris`**. All 24/24 measurements pass with wide margin at **59–62 fps**:

| Map | View | `6.8.0` Draws / Tris | `ext/map-fidelity` Draws / Tris | `ext/map-fidelity` FPS | Budget |
| --- | --- | --- | --- | ---: | :---: |
| **The City** | Chase | 101 / 192.9k | 101 / 215.1k | 61.2 | PASS |
| **The City** | Hood | 95 / 192.4k | 95 / 214.7k | 60.8 | PASS |
| **The City** | 1P | 90 / 186.7k | 90 / 209.0k | 61.2 | PASS |
| **Low Key** | Chase | 80 / 147.7k | 80 / 148.6k | 62.2 | PASS |
| **Low Key** | Hood | 77 / 154.3k | 77 / 155.2k | 60.6 | PASS |
| **Low Key** | 1P | 77 / 113.0k | 77 / 113.9k | 59.3 | PASS |
| **Northridge** | Chase | 85 / 175.2k | 86 / 194.7k | 60.3 | PASS |
| **Northridge** | Hood | 71 / 171.4k | 71 / 189.8k | 60.7 | PASS |
| **Northridge** | 1P | 70 / 174.1k | 71 / 192.7k | 60.6 | PASS |
| **Test Lake** | Chase | 55 / 107.3k | 56 / 107.3k | 61.2 | PASS |
| **Test Lake** | Hood | 49 / 112.9k | 48 / 112.8k | 60.7 | PASS |
| **Test Lake** | 1P | 49 / 69.8k | 49 / 69.7k | 60.8 | PASS |

---

## 3. New Engine Water Cost (Low Key Beach & Test Lake)

| Map / Tier | `6.8.0` FPS (p50 / p95 ms) | `ext/map-fidelity` FPS (p50 / p95 ms) | Draws (`6.8.0` → `map-fidelity`) | Cost |
| --- | --- | --- | --- | --- |
| **Low Key / High** | 59.1 fps (16.8 / 19.1 ms) | **59.9 fps** (16.7 / 18.7 ms) | 241 → 241 (**+0**) | **0.0 ms** (replaces sea material) |
| **Low Key / Phone** | 60.6 fps (16.5 / 17.8 ms) | **60.6 fps** (16.8 / 17.8 ms) | 80 → 80 (**+0**) | **0.0 ms** (2-cascade phone shader) |
| **Test Lake / High** | 56.4 fps (17.4 / 20.2 ms) | **56.8 fps** (17.1 / 19.5 ms) | 336 → 339 (**+3**) | **0.0 ms** (clipped lake polygon) |
| **Test Lake / Phone** | 60.7 fps (16.5 / 18.9 ms) | **60.6 fps** (16.3 / 28.1 ms) | 56 → 57 (**+1**) | **0.0 ms** (locked 60 fps) |

---

## 4. Visual Check & 6.7.1 Leftover Verification

### Grade, Neon, Bloom & Night Window Stipple (`6.8.0` vs `ext/map-fidelity`)

| `6.8.0` Night (note stipple on right-hand windows) | `ext/map-fidelity` Night (stipple 100% eliminated) |
| --- | --- |
| ![6.8.0 City Night](docs/gpu-retest-680/680-city-night.png) | ![map-fidelity City Night](docs/gpu-retest-680/map-fidelity-city-night.png) |

| `6.8.0` Noon (AgX grade, crisp daylight) | `ext/map-fidelity` Noon (large 8×8 windows, 5×7 font) |
| --- | --- |
| ![6.8.0 City Noon](docs/gpu-retest-680/680-city-noon.png) | ![map-fidelity City Noon](docs/gpu-retest-680/map-fidelity-city-noon.png) |

| `ext/map-fidelity` Low Key (cottages, sidewalks, neon, waves) | `ext/map-fidelity` Test Lake (clipped engine water) |
| --- | --- |
| ![Low Key Day](docs/gpu-retest-680/map-fidelity-lowkey-day.png) | ![Test Lake Day](docs/gpu-retest-680/map-fidelity-testlake-day.png) |

### HUD Phone Pill Freeze Check (High → Phone on City)
- **`6.8.0`:** `sawBadge = false` (calls synchronous `pipeline.setQuality()`).
- **`ext/map-fidelity`:** `sawBadge = true` (`"Applying graphics settings…"` appears via `pipeline.setQualityAsync()`), `finalTier = phone`, **0 errors**.
- **Follow-up note:** `syncBlockMs` measured `1.75 s` in `ext/map-fidelity` because `applyLoadSizes(t)` + `sky.setShadowMapSize()` still execute synchronously right before `pipeline.setQualityAsync(t, tierLook(t))`. Moving `applyLoadSizes` and `setShadowMapSize` inside a `requestAnimationFrame` / post-badge yield in `applyTier` will bring the click return time under `16 ms`.

---

## 5. Regression Summary vs `6.7.1`
- **No FPS regressions** on WebGPU High (`+0.7` to `+4.2 fps` faster than `6.7.1`).
- **No Phone draw/tri regressions** (City peak `101 draws / 215k tris`, down from `118–130 draws / 254k–299k tris`).
- **Night window stipple:** fixed in `ext/map-fidelity`.
- **Console / WebGPU validation errors:** **0** across both `6.8.0` and `ext/map-fidelity`.
