# Jobs 94 & 93 — Curbside Tracks Review Mends & Rear-Bumper Proofs

Branch: `feat/curbside-tracks`  
Hardware: Quadro P1000, Chromium Vulkan WebGPU + WebGL 2, `1280×720` (`deviceScaleFactor: 1`, `?governor=0`).

## Job 94 — All 12 Review Mends

1. **WebGL 2 Y-flip fixed (`src/webgpu/terrain/reactingGround.ts`):** Removed `yFlip`/`uYFlip`; both backends now write `cy = 1 - 2v` because three.js handles render-target sampling flip (`_flipYUniform`) on WebGL 2. Browser proof (`j94_probe.html`, `512×512` ortho, red marker at `world (12, -10)` → `px (358, 170)`):
   - **WebGPU:** frame 1 `(358.4, 170.9)` (`1062 px`, dist `0.98 px`) · after 7 decay passes `(359.5, 170.9)` (`482 px`, dist `1.75 px`) · after 15 m scroll away & back `(359.5, 170.9)` (`482 px`, dist `1.75 px`).
   - **WebGL 2:** frame 1 `(358.4, 170.9)` (`1062 px`, dist `0.98 px`) · after 7 decay passes `(359.5, 170.9)` (`481 px`, dist `1.75 px`) · after 15 m scroll away & back `(359.5, 170.9)` (`481 px`, dist `1.75 px`).
2. **Zero play-time shader compiles (`reactingGround.ts`, `game.ts`):** Added `prepareSteps(renderer)` + `prepare(renderer)` calling `compileAhead` for all three offscreen passes (`clear`, `stamp`, `decay`) and awaited inside `prewarmCurbside` with rests for waiting towns. Browser hook counted **`playShaders: 0`, `playPipes: 0`** on **both WebGPU and WebGL 2** after `prepare()`.
3. **No overlay cost on Curbside (`reactingGround.ts`):** When `attachOverlay: false`, the standalone `256²` CPU noise generator, `DataTexture`, `PlaneGeometry`, and `MeshStandardNodeMaterial` are completely skipped.
4. **Uniform per-town ground kind (`reactingGround.ts`, `reactGroundHook.ts`, `game.ts`):** Added `fiveLane: false` + `setUniformKind(kind)` uniform driving both decay fade rates and stamp loose-ground softness (eliminating the lab's five 12 m world-`x` lanes). `lowkey` and `palmera` count as `sand`; `northpass`/`northridge` use `snow` when `snowCover > 0.14` and `gravel` otherwise; `city`/`sterling`/`testlake` use `grass`. Fixed `weather` TDZ on boot by passing initial `snowCover = 0` and updating live per frame.
5. **Under 3 KB/frame allocations (`trackEmitter.ts`, `game.ts`, `reactingGround.ts`):** Distance check runs before touching any pooled record; numeric slot IDs replace `${key}:${i}` strings, `[wx, wz]` tuples, and `offs` literals; `stampPool` + `scrollScratch` + scalar wrap splits replace per-stamp objects and split arrays. Measured with Node `--expose-gc` over 5,000 frames (59 moving actors, 454,905 stamps): **`248.79 bytes/frame`** (`0.24 KB/frame`, down from ~90 KB/frame; well under the `3 KB` target). *(Note: `origin/main` is still `9.0.0-rc.84`, so `scripts/curbside-counts.mjs` from `rc.85` is not yet on `main` to run directly.)*
6. **Accumulate slow motion below 13 km/h (`trackEmitter.ts`):** Stored wheel and hull positions only advance when a segment is actually stamped (`dist >= MIN_SEG = 0.06 m`) or jumps past `MAX_SEG = 5.5 m`. Tested in `tests/curbsideTracks.test.ts` at `0.02 m/frame` (~4.3 km/h).
7. **Shared `soft` surface & water mask (`islandGround.ts`, `coastGround.ts`, `cityGround.ts`, `islandLook.ts`, `game.ts`):**
   - `islandGround.ts`: single `islGroundSoft` value multiplied by `(1 - water)` across both `colour` and `mountainColour` (fixes Northpass lake/river tracks).
   - City concrete yards (`urban`), Palmera tiles/wave mosaic/boardwalk/asphalt (`coastGround.ts` `on`), and Port Sterling concrete apron (`!verge`) set `soft = 0`.
   - `city-zones` park material (`cityGround.ts`) receives tracks with `soft = 0` on basketball courts.
   - `playerFoot` skips stamping while `boats?.aboard` is true.
8. **Window-edge clip before wrapping (`reactingGround.ts`):** Clamps stamp AABB to `[origX, origX + windowSize] × [origZ, origZ + windowSize]` before toroidal wrap; probe confirmed **`wrapLeakCount: 0`** on both backends.
9. **Idle decay rest (`reactingGround.ts`):** Tracks `dirtyTimeRemaining`; removes forced `lastDecayRun > 0.5` pass. Probe confirmed **`idleDecays: 0`** across 20 ticks on an empty map.
10. **Contact gate `<= 0.3 m` above bare land (`game.ts`):** Vehicles require `!airborne`, `y <= 0.3`, `citySurfaceHeight <= 0.3`, and `lift.height - lift.ground <= 0.3`; pedestrians/officers also require `pierHeight <= 0.3` and `!playerSwimming`.
11. **Forget `pc`/`pf` & car-swap reset (`trackEmitter.ts`, `game.ts`):** Forgets `pc` while on foot, forgets `pf` while driving, and increments player car tag on vehicle archetype change (tested in `tests/curbsideTracks.test.ts`).
12. **`tests/apiSurface.test.ts` fixed (`src/webgpu/index.ts`):** Removed `export * from './terrain/reactingGround';`.

## Unit Tests & Typecheck

- `npx vitest run tests/apiSurface.test.ts tests/reactingGround.test.ts tests/curbsideTracks.test.ts`: **3 files, 20/20 passed** (`apiSurface` 12/12, `curbsideTracks` 4/4, `reactingGround` 4/4).
- `tsc --noEmit`: 0 errors in modified engine/Curbside files.

## Job 93 — Rear-Bumper Player-Height Proof Sheets

All shots taken with Curbside's own chase camera (`camDotFwd = -8.62 m` behind rear bumper, `ERRORS []`):

- [j93_snow_dirt_rear.webp](j93_proof/j93_snow_dirt_rear.webp): Northridge snow (`high` day 216 draws, `phone` day 64 draws, `high` night headlights 236 draws, `snow: 0.88`), Northpass paved road (note: `northpass.ts` sets `snowShare: 0`, so Northpass is an autumn forest map that never snows naturally), Northridge dirt (`high` day 162 draws), and Low Key ocean water (zero tracks in water).
- [j93_beach_sterling_city.webp](j93_proof/j93_beach_sterling_city.webp): Low Key ocean water checks (`high` day/night, `phone` day, WebGL 2 — zero tracks in water), Port Sterling harbour quay water (`zero` tracks in water), Port Sterling grassy lot/verge (`high` day — crisp twin tracks), and City paved street (`high` day — zero tracks on dry asphalt).
- [j93_sand_park_meadow.webp](j93_proof/j93_sand_park_meadow.webp): Dry Low Key beach sand (`high` day 349 draws, `phone` day 87 draws, `high` night headlights 307 draws, **WebGL 2 `high` day 351 draws — pixel-identical to WebGPU**), Northpass autumn meadow (`high` day — crisp twin tracks), and City park (`high` day — tracks under flower bed; camera sat behind a park tree trunk).

## Merge Readiness

`origin/main` is still `9.0.0-rc.84` (not `9.0.0-rc.85` yet), so `main` was not merged here as instructed.
