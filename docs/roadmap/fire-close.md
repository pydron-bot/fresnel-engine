# Job 459 — Fire you can stand beside (`feat/fire-close`)

Rebased cleanly on `origin/wip/train-131` (`c2168d6ee`). Verified apples-to-apples on NVIDIA Quadro P1000 WebGPU (`1280×720`, `vox = 47,616`, `0.22 m` voxels, `0` console errors).

![Job 459 before/after, density-only, reference comparison, and Curbside smoke](../proof/j459/fire_close_sheet.jpg)

## Root causes found

1. **Stair-stepped missing-neighbor brick walls (caught via `?fireDensity=1`):**
   - `density_night_12m.png` on the first pass (`f368276b1`) showed razor-sharp 90° `8×8×8` (`1.76 m`) sparse brick faces and concave corners inside the union box — NOT just the outer box boundary. With `maxVoxels = 48_000` (93 bricks), low thinning let smoke pile into denied brick faces where `fadedSmoke` faded over only 1 brick and `fireProEdgeFade` tapered over `1.5` voxels (`0.33 m`).
   - **Fix (`cbced0f5e`):** expanded `fadedSmoke` (`src/experimental/fireVolume/engine/shaders/lighting.ts`, 30 Hz compute) to a **1.4-brick axial + 1-brick diagonal Euclidean SDF fade** to exact `0` at the outer cell (keeping `brick.y == 0` open), raised `PLUME_THINNING` (`0.65 → 1.45`), softened `baseSmokeDensity` (`5.2 → 3.4`), `shadowDensity` (`4.2 → 2.8`), and `smokeRate` (`1.45 → 0.85`). Removed all 6 per-sample `fireProPage(...)` lookups from `fireProEdgeFade` (`volumeBricks.ts`) — pure ALU outer-box taper, zero internal flame clipping.
2. **Flame ramp (caught visually against `before` and the reference photo):**
   - First pass (`f368276b1`) had a hard `foot` cliff + crushed body radiance + heavy `0.82/0.72` close-up rim erosion, causing a flat yellow pancake with a detached/missing flame at `6 m` night.
   - **Fix (`cbced0f5e`):** cliff-free `fireEmission.ts` ramp (`tipMask = smoothstep(0.04, 0.16, life)`, smooth `heat × life` curve, `3×` brighter body mid-tone) and softer `flameRim` (`0.82/0.72 → 0.46/0.38` in `volumeMarch.ts`). Night & 20 m flames now transition smoothly from white-yellow hot foot → vivid orange body → deep dark crimson tips → dark charcoal smoke.
3. **Curbside purple smoke ball:**
   - Added `neutralizeSmokeAmbient` / `neutralizeCurbsideSmokeSky` so cobalt sky-zenith lighting + Curbside's AgX grade do not tint soot purple (`smoke_day_2s.png` center RGB **`[101.0, 107.2, 113.7]`**, `smoke_night_2s.png` **`[7.4, 8.3, 11.6]`**), plus `smokeWeight = 0.0`, `liftForce = 1.0`, and `curbsidePlumeProfile` handover sprites (`4.2..15.5 s`).

## P1000 GPU timing (`1280×720`, 18 frames, `vox = 47,616` of `0.22 m`, `0` errors)

| Distance | Baseline (`c2168d6ee`) | Pass 1 (`f368276b1`) | Final (`cbced0f5e`) | Δ vs baseline |
| --- | ---: | ---: | ---: | ---: |
| `6 m` day | 13.478 ms | 13.786 ms | **13.362 ms** | **−0.116 ms** |
| `12 m` day | 13.209 ms | 13.168 ms | **12.977 ms** | **−0.232 ms** |

## Honest remaining caveats

- At `density_night_20m.png`, the right lobe still shows a soft rounded bulge (smooth `1.4`-brick fade, no hard upright wall).
- The 3 faint horizontal bands on the front of the test car box in `density_night_12m.png` occur where the un-collided `body` box intersects coarse `0.44 m` smoke cells.
- At `t = 3.2 s` in `beauty_day_6m.png` / `beauty_day_12m.png`, turbulence occasionally lifts a separate orange tongue briefly above the base foot (much less severe than `f368276b1`, and absent in `beauty_night_20m.png` / `beauty_night_12m.png`).
- In the standalone `CurbsideFx` blast test (no continuous wreck fire), the volumetric blast cleared by `5 s` and the `4.2..15.5 s` handover sprite puffs were very faint and drifted downwind off-center (`windX = 2.6 m/s`); worth revisiting with a live burning wreck in Curbside.

## Checks

- **Vitest:** 8/8 files, **97/97 tests passed** (`tests/j459FireClose.test.ts` 6/6, `fireVolume` 14/14, `fireVolumeLayer` 24/24, `fireVolumeTime` 28/28, `curbsideShaderBook` 8/8, `curbsideLowKeyLook` 1/1, `curbsideWorldFx1to1` 12/12, `curbsideBlast` 4/4).
- **Typecheck:** `npm run typecheck` exit 0 across all 3 projects.
