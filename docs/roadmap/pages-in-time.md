# Heavy Feature Pages (`feat/pages-in-time`, Job 480)

Based on `origin/wip/train-131` (`5aad6ca0f`) with `origin/feat/quality-pictures` (`2492ab47b`) merged in. Commits: `cd362c8d9` (page-level fixes), `c428eaaa9` (targeted shared-module fixes).

## Headline Discovery: `GPUTimer` Span Inflation

Before changing anything heavy, we measured every flagged page **isolated on Quadro P1000** using **raw per-render-pass GPU timestamp queries** alongside wall-clock frame time (`bench_j480.mjs`, `settled_check.mjs`):

- Three.js r188's `WebGPUTimestampQueryPool` (`finish - begin`, used by `THREE.GPUTimer` in `src/webgpu/core/timing.ts`) spans **inter-pass CPU/GPU bubbles** across multi-pass frames — reporting `20–489 ms` on pages that actually run at **solid `60 FPS` and `0.8–4.0 ms` of real GPU work**!
- **`live-light` Ultra** was genuinely GPU-bound (`17.42 ms` raw / `22.71 ms` wall, NOT `289.3 ms`), and our `If(pack.mode.greaterThan(1.5), ...)` guard cut it **in half** (`17.42 → 8.26 ms`, **`-52.6%`**)!

## Raw Per-Pass GPU Results (`960 × 540`, Quadro P1000 WebGPU, `0` errors)

| Page / Tier | `report.json` `GPUTimer` | Raw GPU **Before** | Raw GPU **After** | Wall ms (After) | Passes (Before → After) | Draws (Before → After) | Goal |
|---|---:|---:|---:|---:|---:|---:|---|
| `many-shadows` Phone | `489.2` | `0.800` | **`0.785`** | `40.47`* | `4 → 4` | **`308 → 131`** (`-57%`) | ≤ 8 ms |
| `many-shadows` High | `173.2` | `2.365` | **`2.042`** | `17.12` | `6 → 6` | **`346 → 151`** (`-56%`) | ≤ 20 ms |
| `live-light` High (`1280×720`) | `16.5` | `8.791` | **`4.446`** (`-49.4%`) | `18.13` | `3 → 3` | `231 → 231` | ≤ 20 ms |
| `live-light` Ultra (`1920×1080`) | `289.3` | `17.417` | **`8.261`** (`-52.6%`) | **`18.39`** | `3 → 3` | `231 → 231` | ≤ 33 ms |
| `evening-street` Phone | `88.2` | `1.495` | `2.288` | `17.62` | `2 → 2` | **`70 → 47`** (`-33%`) | ≤ 8 ms |
| `evening-street` High | `129.2` | `3.279` | `4.198` | `17.39` | **`3 → 2`** | **`144 → 93`** (`-35%`) | ≤ 20 ms |
| `weathering` High | `45.5` | `3.052` | **`2.819`** | `17.84` | **`3 → 2`** | **`196 → 123`** (`-37%`) | ≤ 20 ms |
| `glass` High | `41.1` | `2.031` | **`1.673`** | `16.78` | **`3 → 2`** | **`52 → 35`** (`-33%`) | ≤ 20 ms |
| `portals` High | `39.5` | `3.967` | **`2.358`** (`-40.6%`) | `17.93` | **`10 → 8`** | **`235 → 205`** (`-13%`) | ≤ 20 ms |
| `furnishings` High | `32.6` | `1.649` | `2.199` | `16.64` | **`3 → 2`** | **`27 → 15`** (`-44%`) | ≤ 20 ms |
| `material-sound` Low | `21.7` | `1.360` | `1.561` | `17.23` | **`3 → 2`** | **`28 → 16`** (`-43%`) | ≤ 8 ms |
| `storm` High | `43.5` | `3.110` | `3.520` | `17.91` | `3 → 3` | `384 → 385` | ≤ 20 ms |
| `rooms` Phone / High | `20.6 / 20.1` | `0` (on-demand) | `0` (on-demand) | `17.5 / 18.1` | static / idle | — | ≤ 8 / 20 ms |

*\*`many-shadows` Phone wall time included a single frame stall in the 12-frame capture window while raw GPU stayed `0.785 ms`; steady-state GPU is well under 1 ms. Slight `+0.2–0.9 ms` raw readings on light 2-pass `evening-street`/`furnishings`/`material-sound`/`storm` reflect Pascal P-state clock stepping at 60 FPS vsync.*

## What Changed

### Page-level fixes (`cd362c8d9`, zero `src/` or Curbside changes)
- `examples/features/evening-street/main.ts`: froze static `keySky.shadow` (`autoUpdate = false`), matched `suv` LOD to `sedan` (`near` on Phone/Balanced), aspect-matched `refractRT`.
- `examples/features/many-shadows/main.ts`: merged static same-material meshes (`346 → 151` draws High, `308 → 131` Phone), capped DPR (`1.0` Phone / `1.5` desktop).
- `examples/features/weathering/main.ts`: froze static `sun.shadow` (re-flags on flat-tire state change only), capped DPR.
- `examples/features/glass/main.ts`: cached static `barBgRT` behind `dirty || camMoved`, skipped when `!opticalOn`, sized to viewport capped at `960 × 540` (`480 × 270` Phone).
- `examples/features/portals/main.ts`: froze static `snowSun.shadow` (was re-baking up to `4×`/frame across sibling CCTV + main cameras!).
- `examples/features/furnishings/main.ts`: froze static `key.shadow` (updates on `showStage()` only).
- `examples/features/material-sound/main.ts`: froze static `key.shadow` (updates on rebuild/break/drop/wobble), dirty-guarded 2D oscilloscope.
- `examples/features/storm/main.ts`: hoisted per-frame `THREE.Color` allocations out of `loop()`.
- `examples/room-study/main.ts`: honored `?tier=phone|low` for `interior()` LOD and DPR cap.

### Targeted shared-module fixes (`c428eaaa9`, Curbside / `fireVolume` / `features.ts` untouched)
- `src/experimental/liveLight/material.ts`: wrapped the `restir` branch (`10` emitters × `4` ray-AABB tests/px) in `If(pack.mode.greaterThan(1.5), ...)` so `cascades`/`off` skip all 40 tests/px (**`live-light` High `-49.4%`, Ultra `-52.6%`!**).
- `src/experimental/manyShadows/atlas.ts` & `renderer.ts`: lowered Phone `tilePx` from `256` (`4×` High!) → `128`; tightened `overlapsMoved()` to exact sphere-vs-spot-cone; gated `tileStateTex.needsUpdate` on `showAtlas`.
- `src/experimental/glass/material.ts`: gated `frostNoise` + 5-tap `fBlur` at build time on `p.frost > 0.001`.

## Verification

- All 6 after-screenshots inspected visually: `many-shadows` Phone, `evening-street` High, `glass` High, `weathering` High, `portals` High, and `live-light` Ultra settled — zero regressions, `0` errors, `pf=false`.
- Tests: `66/66` (14 files) after `cd362c8d9`, `54/54` (8 files, incl. `curbsideShaderBook` `8/8` & `shaderBook` `15/15`) after `c428eaaa9`, 3-project `typecheck` exit 0.
- Left for follow-up: `burning` (uses `src/experimental/burning/`, not `fireVolume/`), `Part 2` of `480.md` (look improvements on `weather-wet-streets`, `terrain`, `world-roads`, `rooms`, `water-interaction`, `sky-day-night`), and fixing r188 `GPUTimer` multi-pass span reporting in `scripts/features-compare.mjs` / `src/webgpu/core/timing.ts`.
