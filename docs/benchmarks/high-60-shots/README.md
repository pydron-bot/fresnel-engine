# Job 38 — Curbside `high` Performance Pass (`feat/high-60`)

Measured on a Quadro P1000 (`1280×720`, `tier=high`, `seed=17`, `view=chase`, Vulkan WebGPU timestamp queries + WebGL 2).
No features were switched off and no visual detail, reach, or softness was lowered.

> **Host load note:** Unrelated background CPU jobs ran on the host throughout this session (`load average: 5.0–13.1` on 6 cores; final `step4c` capture ran at `7.1–13.1`). WebGPU `timestampQueryPool` reports silicon GPU ms directly (stable within `±0.03 ms` across runs). Wall-clock `fps`/`p50`/`p95` include CPU scheduling jitter under that contention (and screenshot readbacks during motion captures).

## GPU frame time by step (WebGPU `high`, `1280×720`, ms)

| View | Baseline (`adfcbce2`) | Step 1 (`568bdfab`) | Step 2 (`7c5b7275` + `1d8aa3b0`) | Step 3 (`26d05a5d`) | Step 4 (`bfb6abc7`) | Final (`f10eee6d`) | Total Saved |
|---|---:|---:|---:|---:|---:|---:|---:|
| `city_rain_night` | `15.04` | `14.85` (`-0.19`) | `13.27` (`-1.58`) | `13.27` (`0.00`) | `13.11` (`-0.16`) | **`13.21`** (`+0.10`) | **`-1.83 ms` (`-12.2%`)** |
| `city_day_chase` | `14.14` | `14.07` (`-0.07`) | `12.66` (`-1.41`) | `12.59` (`-0.07`) | `12.42` (`-0.17`) | **`12.47`** (`+0.05`) | **`-1.67 ms` (`-11.8%`)** |
| `northpass_day_chase` | `13.85` | `13.86` (`+0.01`) | `11.53` (`-2.33`) | `11.16` (`-0.37`) | `10.84` (`-0.32`) | **`10.83`** (`-0.01`) | **`-3.02 ms` (`-21.8%`)** |
| `lowkey_day_chase` | `11.38` | `11.38` (`0.00`) | `10.04` (`-1.34`) | `10.05` (`+0.01`) | `9.87` (`-0.18`) | **`9.88`** (`+0.01`) | **`-1.50 ms` (`-13.2%`)** |
| `palmera_day_chase` | `11.18` | `11.21` (`+0.03`) | `9.57` (`-1.64`) | `9.50` (`-0.07`) | `9.37` (`-0.13`) | **`9.34`** (`-0.03`) | **`-1.84 ms` (`-16.5%`)** |

*(The `+0.05–0.10 ms` between `bfb6abc7` and `f10eee6d` is the restored additive brake pools, neon underglow, headlight cones, wet tail smears, shop halos, building contact AO, and car shadows in The City — caught in full-size visual inspection and restored above depth-writing paving.)*

In driving motion on `f10eee6d` (4 frames each, `W` held across intersections and hills, `0` console errors, `0` shader compiles during play):
- `city_rain_night` WebGPU: **`12.68 ms` GPU** (`318` draws, `752k` tris, `32.4 fps`, `p50=33.3 / p95=50.1` wall-clock under host contention)
- `northpass_day` WebGPU: **`10.13 ms` GPU** (`287` draws, `1,018k` tris, `34.7 fps`, `p50=33.3 / p95=50.0`, `102 km/h`)
- `lowkey_day` WebGPU: **`10.00 ms` GPU** (`347` draws, `744k` tris, `32.2 fps`, `p50=33.3 / p95=50.1`)
- `northpass_day` WebGL 2: `0` errors (`273` draws, `976k` tris, `27.1 fps`, `105 km/h`, tire skid ribbons crisp over the asphalt)

## Pass breakdown — baseline → final `f10eee6d` (WebGPU `high`, ms)

| View | `scenePass` (`r:3:7`) | `prePass` (`r:1:4`) | `ShadowMap` | Draws | Total Triangles |
|---|---:|---:|---:|---:|---:|
| `city_rain_night` | `8.48` → **`7.00`** | `1.88` → **`1.53`** | `1.11` → `1.11` | `325` → `327` | `1.03M` → `1.04M` |
| `city_day_chase` | `7.72` → **`6.29`** | `1.81` → **`1.58`** | `1.04` → `1.05` | `346` → `345` | `1.10M` → `1.10M` |
| `northpass_day_chase` | `7.75` → **`5.00`** | `1.83` → **`1.56`** | `0.84` → `0.84` | `329` → `343` | `1.59M` → **`1.25M`** |
| `lowkey_day_chase` | `5.58` → **`4.23`** | `1.40` → **`1.26`** | `0.97` → `0.97` | `379` → `377` | `1.11M` → `1.11M` |
| `palmera_day_chase` | `5.36` → **`3.69`** | `1.21` → **`1.04`** | `1.00` → `1.01` | `261` → `262` | `1.25M` → `1.26M` |

## What each commit did

1. **`568bdfab` (shared `src/webgpu/post/post.ts`) + `7c5b7275` (`examples/curbside-city/island/`):**
   - `installPrePassSlim()`: skips dead `emissiveNode` (street-lamp loops), `fogNode`, and `aoMap` in the normals pre-pass, plus `colorNode` for opt-in opaque materials tagged `userData.prePassSkipColor = true` (ground, paving, city zones, far woods — no `Discard` in `colorNode`). Shrank `curbside-paving-streets` pre-pass WGSL from `60,260 B` (`36` texture samples, `35` noise calls, `feLampTerm`) to zero noise/lamps.
   - `BilateralAoNode`: replaced 8 neighbor `getViewPosition(...).z` full `4×4` multiplies with `perspectiveDepthToViewZ` and skipped the 4-tap neighbor loop on sky / beyond `60 m` (where AO already fades to `1.0`).
2. **`1d8aa3b0` (`examples/curbside-city/island/islandLook.ts`, `islandPaving.ts`):**
   - Set `island-ground` `renderOrder = 0.2` and `island-paving` `renderOrder = 0.15` (after opaque buildings, cars, kerbs, trees at `0`, before `highway-verge` at `0.5`).
   - Reversed paving draw layers top-down (`L_DECK → L_JUNCTION → L_ROAD → L_ROAD_OTHER → L_PAD → L_WALK → L_FILL`) with `depthWrite = true` and `depthFunc = THREE.LessDepth`, plus small per-kind Y steps so draped intersections on `northpass` hills draw cleanly without Z-fighting.
   - Hide-test confirmation: `no_ground` in `city_rain_night` dropped from **`-1.57 ms` → `-0.03 ms`** (`98%` of wasted ground shading eliminated by early-Z); `no_paving` in `city_rain_night` dropped from **`-2.44 ms` → `-1.04 ms`**; `no_ground` in `northpass` dropped from **`-3.52 ms` → `-0.70 ms`**.
3. **`26d05a5d` (`examples/curbside-city/island/mountainLand.ts`, `islandGround.ts`, `game.ts`):**
   - Replaced flat `SORTED = 4000` bypass in `createFarWoods` (which drew all `11,000` crowns = `374k` tris unconditionally on `high` in both `scenePass` and `prePass`) with a static `4×4` frustum-culled spatial grid (`boundingSphere`, zero per-frame CPU uploads; `phone`/`low` keep the sorted single mesh). Cut **`340k` tris** in `northpass` (`1.59M → 1.25M`).
   - Cached `lift.heightNode` / `lift.normalNode` once in `mountainColour` and evaluated `landOnly` (`ruralGround` + `islandGrass`) lazily only where river bed, far canopy, steep rock, or snow don't already cover `100%` of the pixel.
4. **`bfb6abc7` (shared `src/world/puddles.ts`, `src/world/worldLight.ts`):**
   - Wrapped `puddleOverlayNode`'s emissive ripple + dual-`fbm` reflection block in `If(puddle.greaterThan(0.001), ...)` (exact zero when `puddle == 0`).
   - Sampled `worldLight.noise` (`generateMipmaps = false`) with explicit `.level(0)` — skipping derivative LOD lookups across `~35–56` noise calls per pixel and making conditional sampling WGSL-uniform safe (`-0.13` to `-0.32 ms` even on dry views).
5. **`f10eee6d` (`examples/curbside-city/` visual-inspection fixes):**
   - Widened `K_JUNCTION` Y step from `+6 mm` to **`+16 mm`** and `L_DECK` from `Y_PAVE + 0.01` to **`Y_PAVE + 0.025`** to eliminate a tiny white crosswalk sliver under the crossing grey car in `northpass_day_chase` caused by `WorldLift.drape()` chord deviation.
   - Because `island-paving` now writes depth (`K_WALK = 0.066`, `K_ROAD = 0.072`, `K_JUNCTION = 0.086`, `L_DECK = 0.095`), full-size comparison against `adfcbce2` caught ground-hugging Curbside overlays (`0.018–0.085`) being occluded behind the road — notably the bright rear brake/underglow pool, taxi headlight cone, wet tail smear, shop neon halos, building contact AO, car contact shadows, skid ribbons (`renderOrder = -1`), and decals. Lifted Curbside-only overlays cleanly above `paving` (leaving shared `src/vfx/carLights.ts` and `src/vfx/groundRibbons.ts` untouched):
     - `carFx.ts`: zero-alloc `liftedGlows` shim (`+0.055` only on `addFlat` with `y - liftFy < 0.2 || y < 0.2`), `shade.add` at `fy + 0.055`, `ribbons.heightAt` `+0.085` and `ribbons.mesh.renderOrder = 0.35`.
     - `cityNeon.ts`: building contacts `0.035 → 0.092`, shop/street neon halos `0.04/0.05 → 0.095`.
     - `curbsideFlourishes.ts`: brake pools `0.05 → 0.105`.
     - `worldFx.ts` / `island/signalGlows.ts`: ground washes `0.06/0.08 → 0.11`.
     - `carDamage.ts` / `weapons.ts`: scorch/bullet decals `0.045 → 0.08` (`+0.025` inside `Decals` = `0.105`).
     - `game.ts`: spray pads / payphone rings `0.06 → 0.10`, `aimLockRing` `0.08 → 0.105`, `heliSpotGroup` `0.085 → 0.11`, `carShadowMesh` `renderOrder = 0.55` and `groundY + 0.098`.

## Verification

- `npm run typecheck`: **PASS** (`0` errors)
- `npx vitest run tests/mapIslandLook1to1.test.ts tests/highwayDressing.test.ts tests/curbsidePalmera.test.ts tests/curbsidePhase6.test.ts tests/phase6ModuleFixes.test.ts tests/phase6More1to1.test.ts tests/curbsideFlourishesAndTouch.test.ts`: **7/7 files, 91/91 tests PASS**
- `npx vite build`: **PASS** (`22.90s`)

## WebGL 2 `high` verification (`1280×720`, `0` errors)

All 5 views match baseline visually with zero errors, zero Z-fighting, and zero missing overlays (`load average: 7.9–13.1` on 6 cores during capture):

| View | Baseline (`fps`, `p50/p95`) | Final `f10eee6d` (`fps`, `p50/p95`) | Triangles | Errors |
|---|---:|---:|---:|---:|
| `city_rain_night` | `40.8`, `16.7 / 33.4` | `40.3`, `16.8 / 33.4` | `1,029,352` | `0` |
| `city_day_chase` | `34.5`, `33.3 / 33.4` | `41.8`, `16.7 / 33.4` | `1,098,610` | `0` |
| `northpass_day_chase` | `41.1`, `16.7 / 33.4` | `40.1`, `16.8 / 33.4` | `1,246,510` | `0` |
| `lowkey_day_chase` | `35.4`, `33.3 / 33.4` | `39.9`, `33.2 / 33.4` | `1,093,472` | `0` |
| `palmera_day_chase` | `41.4`, `16.7 / 33.4` | `44.9`, `16.7 / 33.4` | `1,231,307` | `0` |

*(WebGL 2 wall-clock `p50` snaps between `16.7 ms` and `33.3 ms` on 60 Hz VSync; because unrelated host CPU jobs saturated the machine at load `7.9–13.1`, WebGL 2 wall-clock deltas include scheduling jitter and should be re-checked on an idle host.)*

## What stays too dear (not worth lowering quality or adding complex machinery)

- **Post chain + AO + SMAA + Bloom + Late layer (`~3.8–4.0 ms` fixed at `1280×720`):** `GTAONode.AO` (`0.75–0.96 ms`), `AO denoise H+V` (`0.38 ms`), `SMAA` (`source` `0.36` + `edges` `0.15` + `weights` `0.36–0.41` + inline blend `0.26` = `1.14–1.19 ms`), `late layer: scene colour` (`0.38 ms`), `late layer` VFX (`0.16 ms`), `bloom` (`0.58 ms`). All belong to `high` tier's visual spec.
- **`ShadowMap` (`0.84–1.11 ms`, `466k–602k` tris):** All `147–165` traffic vehicles combined cost only `~0.19–0.20 ms` in `ShadowMap` (`city_rain_night`: `1.103 → 0.903 ms`; `northpass`: `0.843 → 0.654 ms`). Building a shadow-only per-instance frustum-culled twin would win only `~0.05–0.14 ms` for extra buffer/draw complexity.
- **Remaining `scenePass` shading:** `city_rain_night` net paving over `cityYardColour` is still `~0.82 ms` (`streetLight` + `lampGlints` + `roadSurfaceDetail` + `asphaltDetail`) and street fronts are `~0.47 ms`; `northpass` foliage is `~1.01 ms` and ground is `~0.70 ms`. Further cuts would require changing shader look or quality tiers.

## Matched screenshots

- `j38_city_rain_night_before_after.webp`
- `j38_city_day_before_after.webp`
- `j38_northpass_day_before_after.webp`
- `j38_lowkey_day_before_after.webp`
- `j38_palmera_day_before_after.webp`
- `j38_webgl_after_city_northpass.webp`
- `j38_motion_northpass_webgpu.webp`
- `j38_motion_city_lowkey_gl.webp`
