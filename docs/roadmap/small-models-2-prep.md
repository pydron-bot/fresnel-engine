# Curbside second model group — prep (Job 485)

CPU-only preparation for the seven non-rival models in the `second` group (`scripts/assets/inventory.mjs`). Authored GLBs under `examples/public/assets/` and `scripts/assets/approved-models.json` remain untouched until close/far WebGPU and WebGL 2 verification completes on a GPU. Story rivals (`vex.glb`, `tuna.glb`, `pike.glb`) stay out per the Job 485 second-reader corrections until the owner decides on the carved replacements (`examples/curbside-city/characterProfile.ts:33`, `:125`).

## Verified load sites

| Model | Consumer / loader | Notes |
|---|---|---|
| `curbside/park.glb` | `examples/curbside-city/park.ts:710` (`buildParkSteps`, wired in `examples/curbside-city/places/northpass.ts:190`) | Normalized `Int16` (`5122`) positions and `Uint8` (`5121`) vertex colors; no float positions or normals. |
| `curbside/forest.glb` | `examples/curbside-city/island/islandLook.ts:308` (`NearModels.build(..., shapeForestModel)`); also `examples/curbside-city/canopy.ts:56` for `forestProps: true` maps (`northpass.ts:184`, `northridge.ts:186`, `palmera.ts:189`) | `examples/curbside-city/island/mountainRock.ts:44-127` hashes vertex positions (`Math.round(x * 7)` etc.) and reads `brink()`; kept in `exactPositions`. |
| `curbside/vehicles.glb` | `examples/curbside-city/coachwork.ts:95` via `loadFleet` at `examples/curbside-city/game.ts:845` (desktop preload) and `:3943` (fallback when `?detail=0` or if `coachwork.glb` fails or is incomplete). Direct loads: `examples/features/explosions/main.ts:76`, `examples/vfx-sfxlab/main.ts:98` | `src/assets/vehicleGlb.ts:173-236`, `examples/curbside-city/carFx.ts:328-329` (`src/vfx/carLights.ts:58,93`), and `examples/curbside-city/people/carDoor.ts:83` read wheels, seats, lamps, dimensions, and doors from geometry; kept in `exactPositions`. |
| `curbside/resort.glb` | `examples/curbside-city/resort/pieces.ts:126` (`placePieces`, wired in `examples/curbside-city/places/palmera.ts:191`) | Normalized `Int16` (`5122`) positions and `Uint8` (`5121`) vertex colors; no float positions or normals. |
| `curbside/canopy.glb` | `examples/curbside-city/canopy.ts:59` (`upgradeCanopy`, called at `examples/curbside-city/game.ts:4077` when `detail \|\| (useCoachwork && (!place.buildings.blocks \|\| !isPhoneTier))`) | Pure visual prop replacement via `PropInstancer.upgradeFromGlb`. |
| `curbside/harbor.glb` | `examples/curbside-city/sterling.ts:289` (`buildHarbor`, wired in `examples/curbside-city/places/sterling.ts:148`) | `sterling.ts:56-75` (`projectDockPaint`) tests exact bounds on `Box*`, `Ribs*` and `Freighter`; rounding `Gantry` also reaches `0.966 mm` (over the `0.5 mm` gate). Kept in `exactPositions`. |
| `curbside/rescue_seven.glb` | `examples/curbside-city/game.ts:3607` (`loadRescueSeven`, passed as `seven` at `:4377`, invoked lazily at `examples/curbside-city/curbsideBoats.ts:203,496`) | `examples/curbside-city/boatModels.ts:170` (`rescueSeven`) copies `position`/`normal`/`color` without coordinate thresholds. |

## Policy and tooling updates

- `scripts/models-table.mjs`: changed `if (r === 'positions' && !preserve)` to `if (float && r === 'positions' && !preserve)`. Previously `park.glb` and `resort.glb` had their normalized `Int16` (`5122`) accessor `min`/`max` overwritten with raw integer ranges (e.g. `[-32767, -10636, -20967]`), violating glTF 2.0 and inflating bounding spheres 32,767×. All ten existing approved models use `Float32` (`5126`) positions, so their SHA-256 fingerprints stay identical.
- `scripts/assets/model-policy.mjs`: added `curbside/forest.glb`, `curbside/vehicles.glb`, and `curbside/harbor.glb` to `exactPositions` (six models total).
- `scripts/assets/inventory.mjs`: added named `groups.first` and `groups.second`, `selectedGroup()` (`--group=first|second`), `inGroup()`, and a `Curbside second group` section in `docs/roadmap/model-inventory.md`.
- `scripts/assets/measure.mjs`: accepts `--group=first` (default) or `--group=second`, writing `second-{phone,webgl,webgpu}.json` under `node_modules/.small-models/` so first-group measurements are not overwritten.
- `scripts/assets/decide.mjs`: accepts `--group=first` (default) or `--group=second`, reads the group's report files, writes `docs/roadmap/small-models-2.md` for `second`, preserves existing approved entries from other groups, and runs `checkTowns` on the merged plan.
- `tests/smallModels.test.ts`: extended the `exactPositions` list to all six models and added coverage for the seven `second`-group models (standard GLB validity, unchanged `extensionsRequired`/`nodes`/`materials`/`animations`/`skins`, exact normalized `Int16` bounds on `park.glb` and `resort.glb`, and total gzip savings ≥ 150 KB).

## Before / after byte measurements

Candidate GLBs were generated strictly into gitignored `node_modules/.small-models/rounded/` via `node scripts/assets/inventory.mjs --group=second` (gzip level 9). No files under `examples/public/assets/` were modified.

| Model | Policy | Raw before | Raw after | Raw saved | Gzip before | Gzip after | Gzip saved | Max pos diff (mm) | Unprotected gzip saved |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `curbside/park.glb` | Round (Int16 pos kept) | 702,788 | 697,696 | 5,092 | 281,319 | 228,665 | 52,654 | 0.000 | 52,654 |
| `curbside/forest.glb` | Keep positions | 843,216 | 794,068 | 49,148 | 187,632 | 152,741 | 34,891 | 0.000 (0.469 if rounded) | 48,847 |
| `curbside/vehicles.glb` | Keep positions | 1,587,164 | 1,469,432 | 117,732 | 200,758 | 157,264 | 43,494 | 0.000 (0.122 if rounded) | 48,214 |
| `curbside/resort.glb` | Round (Int16 pos kept) | 666,280 | 659,856 | 6,424 | 292,518 | 256,891 | 35,627 | 0.000 | 35,627 |
| `curbside/canopy.glb` | Round | 300,140 | 281,836 | 18,304 | 92,391 | 68,159 | 24,232 | 0.122 (`flame_tree`) | 24,232 |
| `curbside/harbor.glb` | Keep positions | 514,532 | 510,888 | 3,644 | 69,656 | 51,074 | 18,582 | 0.000 (0.966 if rounded) | 19,915 |
| `curbside/rescue_seven.glb` | Round | 259,604 | 259,016 | 588 | 130,571 | 117,050 | 13,521 | 0.122 (`boat`) | 13,521 |
| **Total (7 models)** | | **4,873,724** | **4,672,792** | **200,932** | **1,254,845** | **1,031,844** | **223,001** | **≤ 0.122** | **243,010** |

Total gzip saved is **223,001 bytes (217.77 KB)**, exceeding the **150 KB (153,600 bytes)** goal by **69,401 bytes**. Excluding the fallback-only `vehicles.glb`, the remaining six models still save **179,507 bytes (175.30 KB)**.

All 10 existing entries in `scripts/assets/approved-models.json` matched both their source and generated output SHA-256 digests without change.

## Staged `approved-models.json` additions (NOT yet applied)

Apply only via `node scripts/assets/decide.mjs --group=second` after every model passes load-time, WebGPU, WebGL 2, and added-view comparisons:

```json
{
  "curbside/park.glb": [
    "3071706d364d02012f822d0ff1ab27686f5a2a9491da9195aa91e97540d79d31",
    "33c6ddbec0e7e9ddee759195a5610a18df46177e8de4ffb66da2bc2c69cfcb3e"
  ],
  "curbside/forest.glb": [
    "06d89093611710630aa5ba15fed1ea7096870451517f7917bd28dc07c8d45623",
    "49234fa42cbbaae1c4bc613f729ade0718729ef9ed89d7861c04e43f6c727669"
  ],
  "curbside/vehicles.glb": [
    "2e4c0bbbd90589ceac242c1d0a1e79c876fe1fb1a75dc71a8c71df58bc12acf4",
    "20f1f335e37392d746cf9b0361d4ccc9e4134d519bee5be59abeaee939f8312f"
  ],
  "curbside/resort.glb": [
    "760244402df2f853ddc2ce461f5cd681cca1a49b2ebe4f2c5cacd8a09edd3cf1",
    "b24988a2cb8827947e6918d116cf3880917a2e452d67e73a1a9671b710ef0472"
  ],
  "curbside/canopy.glb": [
    "7314ee5ab796428fee37e0a57d6013564f30d4d427cfe2db87568e897fa7f8e6",
    "c307a4dae25f8589745eb3d2f32abcf33f4d4b01a7418d078f401804826d3cda"
  ],
  "curbside/harbor.glb": [
    "5a6a2f072b94d8e8bd24978b10204e1640bf9009510ebed74629947f259cd5b8",
    "2f12799c011137860a24ae94733254f0dc20d42146a40944cc620462c081232c"
  ],
  "curbside/rescue_seven.glb": [
    "919c4dbb1ec69fb807575ec9f98584e14250936539d3fc4ef2ccf2ccad3d001e",
    "f01909ee4c8b986d60bfd859f73b53d81fd1f6a23f4291928904ccdc63c4c687"
  ]
}
```

## GPU verification steps (next)

1. Generate the rounded candidates in the checkout holding the GPU, then run isolated phone load-time + close/far WebGL 2 and WebGPU comparisons (`rig.mjs` uses `0.5%` changed pixels, `0.2/255` mean error, `0.5 mm` max position error, and faster median total time):
   ```sh
   node scripts/assets/inventory.mjs --group=second
   node scripts/assets/measure.mjs --group=second
   ```
   Note: `canopy.glb` (9 roots), `harbor.glb` (23 roots), and `rescue_seven.glb` (3 roots) have roots stacked at the origin, so the far viewer shot overlaps those roots while the close shot isolates the largest mesh (`planter` primitive, `Freighter`, `boat`). Compare those alongside the in-game views below. `vehicles.glb` spreads its 25 roots along `+X`/`-X`.
2. Build the demo and run the full Curbside visual suite on the merged plan (10 existing + passing `second`-group models) across both renderers (`webgpu`, `webgl`):
   ```sh
   npm run build:demo
   node scripts/assets/decide.mjs --group=second
   ```
   Add `--resume` if interrupted. This writes `docs/roadmap/small-models-2.md` and updates `scripts/assets/approved-models.json` only after every Curbside scene passes within existing limits.
3. Without committing new CI reference images, capture direct before/after views between a copy of `dist-demo` with source `second`-group GLBs and a copy with the rounded `node_modules/.small-models/rounded/curbside/*.glb` files on both `webgpu` and `webgl` for:
   - Port Sterling pier and harbor (`?map=sterling`) — `harbor.glb`
   - Northpass park (`?map=northpass`) — `park.glb`
   - Palmera rides (`?map=palmera`) — `resort.glb`
   - Forest edge (`?map=northridge` or `?map=northpass`) — `forest.glb` and `canopy.glb`
   - Storm Rescue boat (`rescue_seven.glb`) near a rescue boat, and optional `?detail=0` spot check for fallback `vehicles.glb` (plus `canopy.glb` in desktop City).
