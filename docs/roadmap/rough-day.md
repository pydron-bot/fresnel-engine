# Job 378 — The Worst That Can Happen (`feat/rough-day`)

Branched from `origin/main` (`57587aea9`, release `9.0.0-rc.128`). Tested on **NVIDIA Quadro P1000** (Pascal, Vulkan WebGPU, `1280×720`) across all **4 games** and **10 feature pages** (`84` torture checks). Neither `sharedPipelines.ts` nor `shaderBeside.ts` was touched.

## What Was Tested

1. **`resize_200x`:** 200 alternating `setViewportSize` calls (`390×844`, `1280×720`, `800×600`, `1600×900`, `640×480`, `1280×720`), settled back at `1280×720`.
2. **`tab_hidden_10m`:** `document.hidden = true` + `visibilitychange`, advance `performance.now`/`Date.now` by `600,000 ms` (10 min), restore visibility.
3. **`gpu_lost_2x`:** Destroy the live `GPUDevice` (`device.destroy()`, `reason: "destroyed"`) twice ~1.2 s apart.
4. **`storage_denied`:** Replace `Storage.prototype` methods (`QuotaExceededError`) and `window.localStorage`/`sessionStorage` getters (`SecurityError`) before page load.
5. **`net_cut_midload`:** Abort every non-HTML network request after the first 8 responses (`net::ERR_INTERNET_DISCONNECTED`).
6. **`glb_truncated`:** Intercept every `.glb` response and truncate it to the first `50%` of bytes.

## What the Player Sees (Before → After Mends)

| Target | `resize_200x` | `tab_hidden_10m` | `gpu_lost_2x` | `storage_denied` | `net_cut_midload` | `glb_truncated` |
|---|---|---|---|---|---|---|
| **Curbside** | Alive, `0` errors | Auto-paused cleanly (*"Paused · Glass Heights · Resume"*) | Auto-reloaded cleanly (`59% Preparing the graphics`) | Alive, `0` errors | *Before:* stuck at `0% Loading the game…`. **After:** *"Could not load the game. Check your connection and reload."* + **Reload** button | Alive (`20` `.glb` cut), `0` errors |
| **Storm Rescue 1.5.0** | Alive, `0` errors | Alive, `0` errors | Auto-reloaded cleanly (*"Warming up the engines"*) | Alive, `0` errors | Under 8 total requests in bundled build (`ab=0`); stayed on title/intro | Plain error: *"Couldn’t load boat, coast, sea. Check the connection and reload."* |
| **TETHER** | Alive, `0` errors | Alive, `0` errors | Clean card: *"The picture stopped… [Try again] [Restart in simple graphics]"* | Alive, `0` errors | Unstyled buttons on white background in dev mode (`ab=42`, CSS aborted mid-load) | Alive (`33` `.glb` cut, `34` texture-blob console errors) |
| **Night Drive** | Alive, `0` errors | Alive, `0` errors | *Before:* **no `device.lost` handler** — HUD kept updating at 69 mph over destroyed device. **After:** *"The graphics stopped… [Load again]"*, `step()` halted | Alive (`1` pre-existing 404) | Plain message: *"The night drive could not start. Check the connection and try again"* | No `.glb` fetched (`h=0`); alive |
| **`fire-volume`** | Alive | Alive | *"The graphics stopped"* card | Alive | Stuck on HTML `#lab-loader` *"Loading…"* (module aborted before JS ran) | No `.glb` |
| **`clustered-lighting`** | Alive | Alive | *"The graphics stopped"* card | Alive | Stuck on HTML `#lab-loader` *"Loading…"* | No `.glb` |
| **`decals`** | Alive | Alive | *"The graphics stopped"* card | Alive | Stuck on HTML `#lab-loader` *"Loading…"* | No `.glb` |
| **`deep-surfaces`** | Alive | Alive | *Before:* **frozen silently** on dead frame (no card). **After:** *"The graphics stopped"* card | Alive | Stuck on HTML `#lab-loader` *"Loading…"* | No `.glb` |
| **`effects-system`** | Alive | Alive | *"The graphics stopped"* card | Alive | Stuck on HTML `#lab-loader` *"Loading…"* | No `.glb` |
| **`explosions`** | Alive | Alive | *"The graphics stopped"* card | Alive | Stuck on HTML `#lab-loader` *"Loading…"* | Alive (`1` `.glb` cut, `0` errors) |
| **`foliage-wind`** | Alive | Alive | *"The graphics stopped"* card | Alive | Stuck on HTML `#lab-loader` *"Loading…"* | No `.glb` |
| **`fracture`** | Alive | Alive | *"The graphics stopped"* card | Alive | Stuck on HTML `#lab-loader` *"Loading…"* | No `.glb` |
| **`animals`** | Alive | Alive | *"The graphics stopped"* card | Alive | Stuck on HTML `#lab-loader` *"Loading…"* | No `.glb` |
| **`cloth`** | Alive | Alive | *"The graphics stopped"* card | Alive | Stuck on HTML `#lab-loader` *"Loading…"* | No `.glb` |

Zero `pipeline creation failed` messages appeared across all 84 runs.

## Mends Made

1. **`watchGraphics()` called before `await renderer.init()` (8 feature pages silently froze on `reason: "destroyed"`):**
   - Root cause: `watchGraphics(renderer)` reads `renderer.backend.device?.lost`, which is `undefined` until `await renderer.init()` finishes. Calling it early skipped the `device.lost` promise listener completely.
   - Mended `examples/features/graphicsStopped.ts` to attach safely even if called before `init()` (wraps `renderer.init` once when `device?.lost` is absent, guarding against duplicate cards).
   - Moved `watchGraphics(renderer)` after `await renderer.init()` in all **8** affected pages: `deep-surfaces`, `film-camera`, `glass`, `live-light`, `many-shadows`, `portals`, `rt-trial`, and `weathering`.
2. **Night Drive missing device-loss handling (`examples/night-drive/main.ts`):**
   - Added `renderer.onDeviceLost` + `device.lost.then(...)` after `await renderer.init()`, stopping `step()` via `graphicsGone` and showing `showRendererLost()` (*"The graphics stopped"* + **Load again**).
3. **Curbside mid-load network failure fallback (`examples/curbside-city/index.html`):**
   - Added an inline capturing `error` listener for `<script>` / stylesheet `<link>` while `#cs-loader` is visible, replacing the stuck `0% Loading the game…` label with *"Could not load the game. Check your connection and reload."* and a **Reload** button.

## Verification

- **Unit/regression tests (`tests/j378RoughDay.test.ts`):** **5/5 passed** (`watchGraphics` after `init()` on `"destroyed"`, before `init()` with dedupe across `onDeviceLost` + `device.lost`, static audit across all `examples/features/*/main.ts`, Night Drive guard, Curbside fallback).
- **Quadro P1000 re-run (`deep-surfaces`, `night-drive`, `curbside`):** visually verified all 3 mended screenshots (`deep-surfaces` and `night-drive` show *"The graphics stopped"*, `curbside` shows the reload error & button).
- **Honest leftover notes:** Feature pages (`#lab-loader`) and dev-mode `examples/tethered/index.html` still have no inline `<script>` error listener if the initial module/CSS fetch dies before JS boots (in production Vite bundles, CSS/JS load atomically). `night-drive` logs `1–2` pre-existing `404 (Not Found)` messages during normal boot.
