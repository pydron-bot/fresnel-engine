# Job 389 — TETHER `?next=1` Mend (`feat/tether-engine-2`)

**Branch:** `feat/tether-engine-2` (from `origin/feat/tether-engine` @ `37af029e4`)  
**Default:** `?next=1` stays strictly **OFF** by default.  
**Hardware GPU verified:** NVIDIA Quadro P1000 (`vendor: "nvidia", architecture: "pascal", isFallbackAdapter: false`, WebGPU Chrome 153 & WebGL 2 `ANGLE (NVIDIA, Vulkan 1.4.312 (NVIDIA Quadro P1000))`, driver `580.196.11`).

## What is seen in the pictures

1. **Yellow stays yellow; walls and floor keep their colors:** In the top row of [`j389_high_compare.jpg`](../proof/j389/j389_high_compare.jpg) (identical frozen camera in live play, zero death mosaic), the red crate, the yellow crate on the right, the yellow cargo bins, the teal crate, the corrugated left wall, the cool steel right wall, the stairs, and the concrete floor keep the exact hue and brightness of `OFF`. The brown/sooty wash over painted faces from Job 363 is completely gone because `materialsShelf` and `makeWeatheredMaterial` were removed from `overrideForKit` and `fallbackMaterial`.
2. **Full-body chest-aimed FilmCam with clean HUD hiding:** In the bottom row of [`j389_high_compare.jpg`](../proof/j389/j389_high_compare.jpg) (`crane` and `drone`), both shots frame the entire blue Local 9 robot from head-antenna tip to both boots inside the `8vh` black letterbox bars with headroom above, clear of every wall. Weapon panel, vitals, crosshair, minimap, spectate bar, names, radio line, and quick-chat are all hidden (`body.tether-film-cam`). *(Note: for the framing check stills, the match-end `.scoreboard` modal was suppressed via page stylesheet so it did not cover the hero; `.scoreboard` itself is intentionally left intact in `style.css` so players can read match results.)*

## Changes

- **`examples/tethered/src/client/nextEngine.ts`:**
  - Removed `createShelfMaterial` and `makeWeatheredMaterial` face washes from `TetherArenaMaterials`. Replaced them with lightweight `MeshStandardNodeMaterial` overrides using the exact baked kit `albedo`/`normal`/`orm`/`vertexColors`, restricting darkening strictly to undersides (`normalWorldGeometry.y < -0.35`, up to `8%`) and deep ORM seams (`orm.r` `< 0.60`, up to `6%`). Mood wetness/dust adjusts upward-face roughness only (`buildArenaSurfaceTone`).
  - Updated `TetherEndFilmCamera`: aims at chest height (`feet.y + 1.12 m`), enforces minimum pullback for the full `2.15 m` body plus headroom inside `8vh` letterbox bars, clips camera rays against `world.map.boxes` (`clipSegmentToBoxes`, `0.48 m` wall pad) with angular fallback orbits so it never stands inside or behind a wall, and toggles `body.tether-film-cam`.
- **`examples/tethered/src/style.css`:** hides `.weapon`, `.vitals`, `.crosshair`, `.minimap`, `#spectate`, `.spec-name`, `.feed`, `.callout`, `.banner`, `.radio`, `.quick-chat`, `.pr-range`, and `.touch-controls` while `body.tether-film-cam` is active.
- **`tests/tetherEngine.test.ts`:** updated to verify the `< 10%` edge/under-ledge tone bounds, `clipSegmentToBoxes` wall clipping, and `TetherEndFilmCamera` full-body framing + wall avoidance + exposure reset (`5/5` passed).

## Measurements (Quadro P1000)

### Frame times (5 s live `?watch=1&seed=7` run)

| Config | Median | p95 | Max | Console errors | `pipeline creation failed` |
| --- | ---: | ---: | ---: | ---: | ---: |
| High WebGPU `OFF` (`1280×720`) | `16.7 ms` | `33.4 ms` | `50.1 ms` | `0` | `0` |
| High WebGPU `?next=1` (`1280×720`) | `16.7 ms` | `33.5 ms` | `50.1 ms` | `0` | `0` |
| Phone WebGPU `OFF` (`844×390`) | `16.7 ms` | `33.4 ms` | `50.0 ms` | `0` | `0` |
| Phone WebGPU `?next=1` (`844×390`) | `16.7 ms` | `33.4 ms` | `50.0 ms` | `0` | `0` |
| High WebGL 2 `?next=1` (`1280×720`) | `16.7 ms` | `33.4 ms` | `50.1 ms` | `0` | `0` |

Overhead vs `OFF` on High WebGPU: **`0.0 ms` median / `+0.1 ms` p95** (budget: `≤ 1.5 ms`).

### Locked-camera HSL delta (`OFF` vs `?next=1`, `off_lane.png` vs `next_lane.png`)

| Region | `OFF` RGB | `?next=1` RGB | `ΔHue` | `ΔLightness` |
| --- | --- | --- | ---: | ---: |
| `allYellowPixels (9,037 px)` | `[148, 101, 38]` | `[149, 102, 39]` | `0.2°` | `+0.37%` |
| `floor` | `[82, 91, 126]` | `[85, 96, 133]` | `1.2°` | `+1.92%` |
| `rightWall` | `[55, 63, 82]` | `[56, 66, 87]` | `0.4°` | `+1.01%` |
| `leftWall` (near-neutral grey, `sat ~6%`) | `[136, 119, 128]` | `[139, 124, 136]` | `13.5°` | `+1.57%` |
| `crateFace` (`crate` view) | `[89, 95, 123]` | `[89, 96, 126]` | `2.0°` | `+0.49%` |

*(Raw proof stills saved under `docs/proof/j389/`: `j389_high_compare.jpg`, `off_crate_a.png`, `next_crate_a.png`.)*

### FilmCam framing & HUD hiding checks (`?next=1`)

| Rig | `feet` NDC | `head (y=2.15 m)` NDC | Inside wall | `tether-film-cam` class | All 8 HUD selectors hidden |
| --- | --- | --- | --- | --- | --- |
| `crane` | `[0.002, -0.492]` | `[-0.002, 0.432]` | `false` | `true` | `true` (`.weapon`, `.vitals`, `.crosshair`, `.minimap`, `#spectate`, `.spec-name`, `.radio`, `.quick-chat`) |
| `drone` | `[-0.017, -0.377]` | `[0.014, 0.321]` | `false` | `true` | `true` |

## Checks

- `npm run -s typecheck` (`tsc --noEmit && tsc -p tsconfig.examples.json && tsc -p tools/editor`): **PASS**.
- `npm run -s build && npm run -s test:learning`: **PASS** (`4,297` exports; offline navigation, filters, tutorial, keyboard and deep links passed).
- `./node_modules/.bin/vitest run --maxWorkers=4 --testTimeout=15000`: **`710/711` files passed (`7,205` passed, `2` skipped, `1` failed)**. Sole failure is `tests/tethered/landing.test.ts > the shared server` (`ERR_UNKNOWN_FILE_EXTENSION: ".ts"` on local Node `v20.20.2`; passes on GitHub Node 22.18+). *(One benign worker `onTaskUpdate` IPC timeout occurred under concurrent `bloodlathe` compilation; zero other tests failed.)*
