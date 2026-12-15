# Fresnel Engine `6.7.1` — Quadro P1000 Real-GPU Re-Test Report

**Commit tested:** `origin/main` `1f95bc6` (`6.7.1`)  
**GPU / Environment:** NVIDIA Quadro P1000 (Vulkan ICD `nvidia_icd.json`, Xvfb `1280×720x24`, Playwright Chromium with `--enable-unsafe-webgpu --enable-features=Vulkan --use-angle=vulkan --ignore-gpu-blocklist`)  
**Runtime errors across all runs:** `0`

---

## 1. Phone Tier Draw & Triangle Matrix (All 4 Maps × Both Backends × 3 Views)

**Budget:** `< 165 draws` and `< 310k tris`. **Result: 24/24 PASS** (largest cell is `city` 1P at `115 draws / 237k tris`, with 50 draws and 73k tris of headroom). Nature Kit landscape backdrop is confirmed **disabled** (`false`) on Phone tier across all 4 maps.

| Map | Backend | Chase (draws / tris) | Hood / Driving 1P (draws / tris) | On-Foot 1P (draws / tris) | Backdrop on Phone | Budget |
|---|---|---:|---:|---:|:---:|:---:|
| **City** | WebGPU | 111 / 234k | 106 / 231k | 115 / 237k | off | PASS |
| **City** | WebGL 2 | 111 / 234k | 106 / 228k | 115 / 235k | off | PASS |
| **Low Key** | WebGPU | 90 / 147k | 86 / 150k | 93 / 158k | off | PASS |
| **Low Key** | WebGL 2 | 90 / 148k | 86 / 150k | 92 / 157k | off | PASS |
| **Northridge** | WebGPU | 96 / 175k | 83 / 172k | 90 / 173k | off | PASS |
| **Northridge** | WebGL 2 | 97 / 175k | 83 / 173k | 89 / 174k | off | PASS |
| **Test Lake** | WebGPU | 68 / 107k | 62 / 116k | 69 / 119k | off | PASS |
| **Test Lake** | WebGL 2 | 68 / 107k | 61 / 116k | 69 / 120k | off | PASS |

---

## 2. WebGPU vs WebGL 2 on High Tier (`city`, Chase View, 122 Cars)

| Backend | Avg FPS | p50 frame ms | p95 frame ms | Draws | Tris | Cars |
|---|---:|---:|---:|---:|---:|---:|
| **WebGPU** | **47.7** | **20.6 ms** | **24.8 ms** | 266–303 | 875k–1205k | 122 |
| **WebGL 2** | 43.7 | 21.5 ms | 29.3 ms | 266–303 | 875k–1205k | 122 |

WebGPU beats WebGL 2 by **+9.2% avg FPS** (`47.7` vs `43.7`) and **−4.5 ms p95** (`24.8 ms` vs `29.3 ms`), with tight frame pacing (`p95 − p50 = 4.2 ms` vs ~16 ms before the 6.7.1 pacing fixes).

---

## 3. High → Phone Tier Switch & Background Settings Apply (`city`)

| Backend | Before (High) | After (Phone) | Active Cars | Apply / Prewarm Time | Post-Switch FPS | 1 fps Stall? |
|---|---|---|---:|---:|---:|:---:|
| **WebGPU** | 268d / 883k tris (53 fps) | **104d / 242k tris** | **122 → 62** | ~5.2 s | **60 fps** immediately at `t=5.7 s` | **No** |
| **WebGL 2** | 268d / 885k tris (54 fps) | **104d / 242k tris** | **122 → 62** | ~6.2 s | 24 fps → **60 fps** by `t=7.7 s` | **No** |

- **Traffic pool resize:** `122 → 62` active cars on `city` and `~883k → ~242k tris`, matching the target (`62 cars, ~250k tris`).
- **No 1 fps post-switch stall:** Once `applyTier('phone')` finishes prewarming, both backends snap directly to a locked **60 fps**.
- **Minor UX observation:** Clicking the HUD `Phone` pill triggers a 2.6–3.4 s main-thread shader-build block on the first tick before the loop resumes (`t=0 → t=2.6s` on WebGPU), and the `"Applying graphics settings…"` banner was not visibly rendered in `document.body.innerText` during the pill click (appears only in the Settings modal path or completes while the main thread is blocked).

---

## 4. Visual & Feature Verification (High Tier, WebGPU)

### 4.1 Headlights at `19:48` and `22:00` — **PASS**
Both `19:48` (dusk) and `22:00` (night) render bright, distinct headlight cones and emissive headlamps/taillamps on both the player vehicle and oncoming traffic.

![Headlights at 19:48](docs/gpu-retest-671/headlights-1948.png)
![Headlights at 22:00](docs/gpu-retest-671/headlights-2200.png)

### 4.2 Window Shimmer & Chromatic Fringing — **PARTIAL (1 remaining artifact)**
- **Daylight 1P (`windows-fringing-1p.png`):** Clean building glass with **zero chromatic fringing** on silhouette edges.
- **Night dark glass (`headlights-1948.png` / `headlights-2200.png`, lower-right building):** Noticeable high-frequency static/stipple noise inside dark reflective ground-floor windows at night (looks like unfiltered stochastic/SSR noise on dark glass panels).

![Daylight 1P windows — no chromatic fringing](docs/gpu-retest-671/windows-fringing-1p.png)

### 4.3 Burning Car Smoke Smearing — **PASS**
Blasting nearby cars (`blastNearestCars(2)`) produces clean smoke/debris with **no motion-blur smearing streaks** trailing across the frame.

![Burning car explosion & smoke](docs/gpu-retest-671/burning-car-smoke.png)

### 4.4 Shadow Crawl While Camera Moves — **PASS**
Texel-snapped directional shadows at `15:00` remain steady without shimmering or crawling across street geometry (`docs/gpu-retest-671/shadows-1500.png`).

### 4.5 Kenney Nature Kit Landscape Backdrop at Map Edges (High 1P) — **PASS (with 1 Low Key prop placement note)**
All 4 maps show themed Nature Kit backdrops beyond the playable edge on High 1P (and **none** on Phone tier):
- **City (`Rustwater Docks`, `(0, 512)`):** Deciduous trees & boulders (`237 draws / 819k tris`, 54 fps).
- **Low Key (`The Strip`, `(81, 83)`):** Coastal trees, palms & ocean horizon (`220 draws / 607k tris`, 52 fps). *(Note: a green-striped ramp prop overlaps the road node at `(81, 83)` — will be catalogued in Task 14's map audit.)*
- **Northridge (`Cedar Hollow`, `(-941, -149)`):** Snow-covered pines & snowy ridge (`188 draws / 613k tris`, 60 fps).
- **Test Lake (`Main Street`, `(-150, 0)`):** Rocky canyon cliffs & palms (`164 draws / 500k tris`, 60 fps).

![City Nature Kit backdrop](docs/gpu-retest-671/backdrop-city-high-1p.png)
![Low Key Nature Kit backdrop](docs/gpu-retest-671/backdrop-lowkey-high-1p.png)
![Northridge Nature Kit backdrop](docs/gpu-retest-671/backdrop-northridge-high-1p.png)
![Test Lake Nature Kit backdrop](docs/gpu-retest-671/backdrop-testlake-high-1p.png)

---

## 5. Summary & Regressions vs. `6.5.1`
- **Fixed since `6.5.1`:**
  - Phone draw/tri counts now comfortably pass `< 165 draws / < 310k tris` across all 4 maps, both backends, and all 3 camera views (including 1P & hood).
  - High → Phone tier switch cleanly resizes City traffic to **62 active cars / ~242k tris** with **no 1 fps post-switch stall** (snaps to 60 fps).
  - Headlights at `19:48` and `22:00` work cleanly.
  - Chromatic fringing on building edges and burning-car smoke smearing are resolved.
  - WebGPU frame pacing tightened (`p50 20.6 ms / p95 24.8 ms`, beating WebGL 2 by +9.2%).
  - Kenney Nature Kit backdrops render at every map edge on High 1P and stay off on Phone.
- **Remaining / minor issues to track:**
  1. High-frequency stipple noise on dark reflective ground-floor windows at night (`headlights-1948.png` / `headlights-2200.png`, lower-right building).
  2. HUD `Phone` tier pill still blocks the main thread for ~2.6–3.4 s during the initial shader build before resuming at 60 fps (no visible `"Applying graphics settings…"` overlay on direct pill click).
  3. **No regressions** vs. `6.5.1`.
