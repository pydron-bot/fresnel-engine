# Quality Comparison Pictures (`feat/quality-pictures`, Job 446)

Hardware WebGPU reference renders and timings for all **69** catalog feature pages under `examples/features/`, captured at `960 × 540` on **NVIDIA Quadro P1000** (`9.0.0-rc.129`, live `GpuTimer` via `b92ff17d`).

**The GPU times in this report are wrong, and are taken out of the pages' reports.** They were measured with three r188's timer, which counts the time the card waits between two passes ([found by Job 480](https://github.com/pydron-bot/fresnel-engine/blob/feat/pages-in-time/docs/roadmap/pages-in-time.md); mended in `GpuTimer` with rc.131). Don't choose work by them. The pictures, processor times and counts stand.

## Initial Audit (Before Job 446)

| Category | Count | Pages |
|---|---:|---|
| Hardware GPU pictures & timings (older `rc.113`/`rc.115`, `gpu: NONE`) | 15 | `clustered-lighting`, `deep-surfaces`, `dense-scenery`, `film-camera`, `fire-volume`, `fur`, `glass`, `grass`, `liquids`, `live-light`, `many-shadows`, `open-water`, `portals`, `rt-trial`, `weathering` |
| Software previews only (`0` GPU timings) | 52 | All other catalog WebGPU pages + `sound-studio` (Canvas 2D) |
| Neither picture nor timing | 2 | `measured-body`, `strand-hair` (both in `catalog.ts` & `compare/data.ts`, missing `meter()` wiring) |
| Unlisted folder (not in `catalog.ts`) | 1 | `skin-materials` (`examples/features/compare/` is the gallery itself) |

## Final Status (After Job 446)

- **Catalog coverage:** **69 / 69** pages captured on NVIDIA Quadro P1000 WebGPU (`examples/public/quality/index.json`).
  - **67 / 67** `THREE.WebGPURenderer` pages have live `gpu` timings in all 5 rows (`phone`, `low`, `medium`, `high`, `ultra`).
  - **`liquids`** (`cpu: 0.84–1.20 ms`): uses a raw WebGPU engine wrapper without passing a `THREE.WebGPURenderer` to `meter()` (`examples/features/liquids/main.ts:321`), so `gpu` is omitted.
  - **`sound-studio`**: Canvas 2D only (`gpu` omitted by design; whitelisted in `scripts/features-compare.mjs`).
- **Bundle size:** Trimmed the 77 heaviest `.webp` files at `sharp` `q=76, effort=6` from `27,372,096 B` (`26.10 MiB`) down to **`23,487,214 B` (`22.40 MiB`)**, comfortably below the `25 MiB` cap with zero visible artifacting (spot-checked `fur`, `weathering`, `open-water`). Every single picture is `< 150 KB`.
- **Credits:** Added `examples/public/quality/` attribution section to `ASSETS_CREDITS.md` (all renders originate from this repository's feature pages).

## `animals` GPU Timer Cross-Check

Comparing `report.json` against an independent raw per-render-pass timestamp probe on `animals` (`High`, `960 × 540`, Quadro P1000 WebGPU):

- `report.json` `gpu`: **`2.162 ms`** (5-tier range `2.162–3.840 ms` on first live capture; `1.9–2.9 ms` on steady re-check).
- Raw per-render-pass probe: **`1.416 ms` median / `1.582 ms` avg** (`min 1.408 ms`, `max 2.709 ms`).
- **Delta:** `+37%` avg / `+53%` med (outside ±20%) because `GpuTimer` spans the full frame including inter-pass bubbles, and `compare/measure.ts` begins recording at `700 ms` with a `0.9 / 0.1` EMA (catching early `2.7 ms` samples).

## Bugs & Polish Fixes Committed on `feat/quality-pictures`

1. **`buildings` (`src/experimental/buildings/history.ts`, `cottage.ts`):** Added optional `surfacePaints?: Paint[]` on `details()`; straw (`'reed'`) roofs now repair with lighter newer `'reed'` instead of dark `'iron'` (iron only on hard roofs). `tests/j446RoofRepair.test.ts` `3/3`, `buildingAges`/`cottage`/`cottageView` `16/16`.
2. **`active-ragdoll` (`examples/features/active-ragdoll/main.ts`):** Put `GridHelper` on `NO_DEPTH` layer (keeping `depthWrite: true`, as `depthWrite = false` hid `LineSegments` in r188 WebGPU), removing black GTAO speckles while keeping crisp lines; pulled camera to `(1.5, 3.4, 5.2)`.
3. **`animals` (`examples/features/animals/main.ts`):** Pulled lineup camera to `(10.0, 1.35, 4.65)` → `(0, 0.90, 4.65)` so deer, cow, and full horse fill `~40%` height.
4. **`scripts/features-compare.mjs`:** Added `html,body{overflow:hidden!important}` to capture CSS, removing the scrollbar from `roadmap`.
5. **`foliage-wind`, `explosions`, `material-sound`:** Adjusted sun direction/intensity on `foliage-wind`, pulled cameras tighter on `explosions` and `material-sound` (all 12 test objects cleanly inside frame).
6. **`night-streets` + `src/world/lampStreaks.ts`:** Visual inspection of the lowered camera caught hard horizontal cutoffs on wet-road streaks caused by `span = Math.min(28, ...)` centering each quad halfway between lamp head `h` and glint point `at`. Centered `18 × 18` quads directly on `(atX, 0.058, atZ)` (`lampHalos` + `street` `12/12` green; all cutoffs eliminated). Honest note: `night-streets` contains only a bare road plane, 6 lamp poles/bulbs, streaks, and steam vents — no buildings or cars exist on the page to reflect.
7. **`measured-body` & `strand-hair`:** Wired `meter()` (`../compare/measure`) into both pages.
   - Honest note on **`measured-body`**: all 3 bodies render cleanly side by side, slightly shifted right by `lab.insets()` while the control panel is hidden during screenshot capture.
   - Honest note on **`strand-hair`**: ribbons (Phone) vs full strand field (High/Ultra) captured; the experimental page currently shows forehead/crown bald patches and chin/neck-originating stray strands (no further strand-hair pass requested per `NOTES.md`).

## Heavy Pages Flagged for Job 480 (`>= 20 ms` GPU on any tier, `960 × 540`)

| Feature | Phone | Low | Medium | High | Ultra | Observation |
|---|---:|---:|---:|---:|---:|---|
| `many-shadows` | 489.2 | 447.7 | 486.5 | 173.2 | 181.0 | Extreme outlier across all tiers (Phone worse than High) — isolate alone first |
| `live-light` | 3.5 | 16.1 | 11.4 | 16.5 | 289.3 | Severe Ultra spike vs `16.5 ms` High |
| `evening-street` | 88.2 | 87.4 | 96.0 | 129.2 | 119.4 | Heavy on every tier incl. Phone |
| `burning` | 13.8 | 56.2 | 77.3 | 65.1 | 70.3 | Heavy on Low–Ultra |
| `roadmap` | 11.9 | 1.8 | 26.8 | 42.7 | 50.9 | Phone (`11.9`) > Low (`1.8`) — check busy moment & Med–Ultra cost |
| `storm` | 2.4 | 2.8 | 48.7 | 43.5 | 44.3 | Jump at Medium+ |
| `weathering` | 46.8 | 46.5 | 48.7 | 45.5 | 46.2 | Flat ~46 ms across every tier |
| `glass` | 35.3 | 44.7 | 38.7 | 41.1 | 40.6 | Flat ~35–45 ms across every tier |
| `portals` | 21.7 | 36.5 | 41.9 | 39.5 | 42.8 | Heavy across every tier |
| `furnishings` | 3.1 | 2.6 | 36.6 | 32.6 | 30.1 | Jump at Medium+ |
| `material-sound` | 4.0 | 21.7 | 22.5 | 24.2 | 23.5 | Jump at Low+ (check DPR / shadow map) |
| `rooms` | 20.6 | 22.3 | 21.9 | 20.1 | 22.4 | Flat ~20–22 ms across every tier |

## Bay 2-Minute Adaptive-Quality Test (`origin/wip/train-129` vs `origin/wip/train-130`)

`1280 × 720`, `?tier=high&governor=1&fps=1`, NVIDIA Quadro P1000 (hardware WebGPU, `pascal`, `fallback: false`, 120 s each, 2 s sampling, `0` errors on both):

| Train | Governor Source | Settled Level | Level Changes | CPU ms (med / max) | GPU ms (med / range) | FPS |
|---|---|---:|---|---:|---:|---:|
| `origin/wip/train-129` (`84bf450b8`) | `frame` (`GPU N/A`) | `0 / 5` | `0` (tail `[0×10]`) | `8.9 / 10.2` | `N/A` | `60` |
| `origin/wip/train-130` (`1fb2c5dca`) | **`gpu`** | `0 / 5` | `1` (`1 → 0` at `t=6 s`, tail `[0×10]`) | `8.1 / 9.9` | **`13.9`** (`11.1–14.3`) | `60` |

With the GPU timer restored in `train-130`, Bay switches cleanly from `src=frame` to `src=gpu`, steps down smoothly once from startup level `1` to `0` at `t = 6 s`, and holds steady at `60 FPS` with **zero oscillation** for the entire remaining 114 seconds.

## Full 69-Page Hardware GPU Timing Table (ms at `960 × 540`)

| Feature | Phone | Low | Medium | High | Ultra | Note |
|---|---:|---:|---:|---:|---:|---|
| `active-ragdoll` | 2.0 | 1.7 | 8.1 | 8.6 | 8.9 |  |
| `animals` | 2.4 | 2.3 | 2.9 | 1.9 | 2.5 | high≈medium |
| `animation` | 4.4 | 3.0 | 3.5 | 6.1 | 4.2 | high≈medium |
| `baked-light` | 2.4 | 4.0 | 2.3 | 4.7 | 4.5 | high≈medium |
| `buildings` | 2.1 | 2.9 | 2.5 | 3.1 | 2.4 | high≈medium |
| `burning` | 13.8 | 56.2 | 77.3 | 65.1 | 70.3 | high≈medium |
| `cloth` | 2.7 | 2.6 | 3.5 | 3.1 | 3.2 | high≈medium |
| `clustered-lighting` | 5.0 | 3.5 | 8.0 | 9.4 | 8.6 |  |
| `colour-grade` | 2.4 | 2.5 | 4.5 | 2.2 | 2.2 | high≈medium |
| `decals` | 5.4 | 6.4 | 5.1 | 4.5 | 3.9 | high≈medium |
| `deep-surfaces` | 2.1 | 3.7 | 3.2 | 3.6 | 3.4 | high≈medium |
| `dense-scenery` | 2.1 | 9.3 | 9.3 | 10.0 | 8.8 | high≈medium |
| `drawings` | 1.1 | 1.2 | 1.7 | 2.1 | 1.8 | high≈medium |
| `dream-passage` | 1.5 | 1.5 | 1.6 | 1.6 | 1.6 | high≈medium |
| `effects-system` | 1.5 | 2.9 | 3.5 | 3.9 | 3.2 |  |
| `evening-street` | 88.2 | 87.4 | 96.0 | 129.2 | 119.4 | high≈medium |
| `explosions` | 4.5 | 4.6 | 9.3 | 10.8 | 11.0 |  |
| `faces` | 2.4 | 3.1 | 3.7 | 3.0 | 2.8 | high≈medium |
| `film-camera` | 1.6 | 2.5 | 2.6 | 2.3 | 3.1 | high≈medium |
| `fire-volume` | 4.1 | 5.4 | 7.1 | 8.4 | 11.6 |  |
| `flocks` | 3.3 | 4.2 | 6.7 | 9.8 | 9.1 |  |
| `foliage-wind` | 6.2 | 6.1 | 6.5 | 7.1 | 7.2 | high≈medium |
| `fracture` | 3.6 | 3.5 | 3.1 | 3.6 | 5.0 |  |
| `fur` | 4.6 | 5.7 | 7.0 | 11.6 | 19.2 |  |
| `furnishings` | 3.1 | 2.6 | 36.6 | 32.6 | 30.1 | high≈medium |
| `game-feel` | 4.3 | 3.7 | 3.7 | 5.2 | 4.3 | high≈medium |
| `glass` | 35.3 | 44.7 | 38.7 | 41.1 | 40.6 | high≈medium |
| `grass` | 6.9 | 7.2 | 9.9 | 7.9 | 11.5 |  |
| `ground-tracks` | 5.8 | 8.1 | 10.9 | 11.2 | 13.6 |  |
| `hyper-foliage` | 6.4 | 4.2 | 4.0 | 4.2 | 4.5 | high≈medium |
| `lens-light` | 4.0 | 5.3 | 6.0 | 8.9 | 14.2 |  |
| `liquids` | — | — | — | — | — | CPU only (1.00 ms) |
| `listening-mix` | 3.4 | 3.6 | 3.3 | 3.5 | 4.1 | high≈medium |
| `live-light` | 3.5 | 16.1 | 11.4 | 16.5 | 289.3 | high≈medium |
| `living-sound` | 3.1 | 4.3 | 3.3 | 4.9 | 3.8 | high≈medium |
| `many-shadows` | 489.2 | 447.7 | 486.5 | 173.2 | 181.0 | high≈medium |
| `material-sound` | 4.0 | 21.7 | 22.5 | 24.2 | 23.5 | high≈medium |
| `materials` | 7.7 | 5.3 | 9.2 | 10.0 | 10.1 |  |
| `measured-body` | 2.9 | 2.1 | 2.1 | 3.4 | 2.4 | high≈medium |
| `night-streets` | 2.1 | 1.6 | 2.2 | 2.2 | 1.7 | high≈medium |
| `open-water` | 5.1 | 6.5 | 9.9 | 11.7 | 11.6 |  |
| `paper` | 2.0 | 2.3 | 1.9 | 2.0 | 2.0 | high≈medium |
| `physics` | 3.2 | 3.2 | 3.2 | 3.4 | 3.5 | high≈medium |
| `planet` | 7.8 | 5.5 | 7.5 | 8.3 | 5.7 | high≈medium |
| `portals` | 21.7 | 36.5 | 41.9 | 39.5 | 42.8 | high≈medium |
| `post-optics` | 6.2 | 6.3 | 11.2 | 10.2 | 8.8 |  |
| `rewind` | 5.0 | 5.3 | 6.4 | 7.9 | 6.9 | high≈medium |
| `roadmap` | 11.9 | 1.8 | 26.8 | 42.7 | 50.9 |  |
| `room-sound` | 1.7 | 1.8 | 2.1 | 3.0 | 2.8 | high≈medium |
| `rooms` | 20.6 | 22.3 | 21.9 | 20.1 | 22.4 | high≈medium |
| `ropes` | 4.7 | 3.0 | 3.6 | 2.6 | 5.5 | high≈medium |
| `rt-trial` | 3.5 | 2.6 | 3.3 | 2.4 | 8.6 | high≈medium |
| `scans` | 5.4 | 8.2 | 9.2 | 9.3 | 7.2 | high≈medium |
| `shadows-gi` | 6.4 | 6.4 | 9.2 | 16.8 | 9.3 |  |
| `sky-day-night` | 4.5 | 5.7 | 10.0 | 10.4 | 13.6 |  |
| `sound-space` | 3.7 | 5.4 | 6.4 | 4.9 | 2.8 | high≈medium |
| `sound-studio` | — | — | — | — | — | Canvas 2D |
| `storm` | 2.4 | 2.8 | 48.7 | 43.5 | 44.3 | high≈medium |
| `strand-hair` | 5.2 | 7.7 | 7.3 | 8.8 | 9.7 | high≈medium |
| `street-minds` | 2.9 | 2.6 | 2.0 | 2.1 | 2.8 | high≈medium |
| `subsurface` | 4.9 | 4.4 | 9.6 | 9.8 | 12.7 |  |
| `terrain` | 3.0 | 3.7 | 2.4 | 3.4 | 2.9 | high≈medium |
| `towns` | 2.4 | 3.3 | 3.1 | 2.6 | 3.0 | high≈medium |
| `tree-designer` | 3.0 | 6.0 | 4.8 | 5.3 | 7.6 | high≈medium |
| `vehicles` | 1.7 | 1.7 | 1.7 | 1.7 | 1.8 | high≈medium |
| `water-interaction` | 3.0 | 3.2 | 1.1 | 1.5 | 1.1 |  |
| `weather-wet-streets` | 2.3 | 2.3 | 1.4 | 2.3 | 1.2 | high≈medium |
| `weathering` | 46.8 | 46.5 | 48.7 | 45.5 | 46.2 | high≈medium |
| `world-roads` | 3.9 | 3.7 | 4.2 | 3.4 | 5.4 | high≈medium |
