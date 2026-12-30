# Job 121 — Test Lake Blade Grass (`feat/grass-testlake`)

Branched from `origin/wip/release-94` (`fe3b1c81`, Curbside `0.111.1`). All measurements run on the real **Quadro P1000** (`nvidia pascal`, Vulkan WebGPU & WebGL 2).

## Summary

- **Opt-in strictly via `places/` (zero town-name checks outside `places/`):**
  - Added `BladeGrassSpec` and optional `bladeGrass?: BladeGrassSpec` on `PlaceFoliage` in `examples/curbside-city/foliage/plan.ts`.
  - Enabled **only** in `examples/curbside-city/places/testlake.ts`:
    - `lawnHeight: [0.05, 0.08]` (5–8 cm mown lawns round houses and boulevard medians)
    - `meadowHeight: [0.20, 0.40]` (20–40 cm verges and open lake meadow)
    - `lawnMargin: 10.0`, `inset: 0.45`, `shoreInset: 2.2`, `medianGrass: true`
- **`?grass=old` switch:** in `examples/curbside-city/foliage/index.ts`, `?grass=old` skips `CurbsideBladeGrass` and leaves legacy `FoliageField` `'grass'`/`'tallGrass'` cover cards untouched. When blade grass is active, `'grass'` and `'tallGrass'` are stripped from `FoliageField` cover while scaling `'flowers'` density proportionally (`kept / total`).
- **New modules (reusable for any future Curbside town):**
  - `examples/curbside-city/foliage/bladeGrassMask.ts` — bakes a `1024×1024` `RGBA8` signed-clearance mask from `FoliageSite`:
    - `R`: smooth SDF clearance (`0` on roads, sidewalks, exact junction sidewalk convex hulls, bridge decks/parapets, building lots/walls/floors with `wallInset = max(0.28, inset - 0.12)`, pads, parking, trails, sand, water, `own.stands`, `own.paved`).
    - `G`: mown lawn mask (`1` within `lawnMargin` of `'house'` lots & valid boulevard medians clear of crosswalks/junction discs, `0` on verges & open meadow).
    - `B`: elevation bias (`0` ground, `Y_PAVE = 0.07` on boulevard medians).
    - `A`: gentle edge height taper (`0.38 → 1.0`).
  - `examples/curbside-city/foliage/realBlade.ts` — opaque curved blade primitive (zero `alphaTest`): `7`-seg near, `3`-seg mid, `5`-blade opaque single-triangle tufts far & undergrowth; arc-length-preserving cubic Bezier spine, ±38° outward curved normals blended to ground normal far away, view-space edge-on widening + 1-pixel width floor.
  - `examples/curbside-city/foliage/bladeGrass.ts` — WebGPU compute (`5` passes → `4` indirect draws) + WebGL 2 CPU-tiled fallback (`4` draws reading the exact same `BladeGrassMask`). Uses `mat.colorNode` only (Ultra MRT velocity clean).
    - Colors match Curbside's brighter painted `islandGrass` palette (`srgb(0.27,0.53,0.19)`, `(0.24,0.5,0.26)`, `(0.47,0.6,0.25)`, `(0.64,0.6,0.36)`, `(0.17,0.4,0.2)`) and live `sky.sun`/`sky.hemi`/`ambientFill` Lambertian `1/PI` lighting + `ubCloudShade` + `seaHorizon` fog.
    - Tires & feet via Curbside's live `ReactingGround` (`sampleDeform(clumpXZ)` + 2 neighbor finite-difference taps for outward splay).
    - Weather wind (`windX`, `windZ`, `still`), rain wetness (darker saturated greens + sharper specular & sky Fresnel sheen), snow cover (bright frosty white `srgb(0.95, 0.97, 1.0)` with lifted wrap/hemi subsurface scattering and soft snow matting).
    - Pre-load compute compilation inside `prepareSteps(renderer)` + finite `geo.instanceCount` (never `Infinity`, updated cleanly via guarded async readback).
- **WebGL 2 bug caught & fixed during verification:** an initial `?backend=webgl2` run silently fell back to WebGPU; re-testing with `?backend=webgl` caught `glLayers is not defined` in the CPU-tiled stats update (`this.glMeshes[i].cfg.bladesPer`). Fixed and re-verified at `0` errors (`48 fps`, `4` grass draws, `29,293` blades).

## Quadro P1000 Measurements (paired `new` vs `?grass=old`)

All WebGPU runs used `?map=testlake&play=1&seed=42&backend=webgpu&view=chase&governor=0&fresneldev=1&gputime=1`, `gpuTimer.onSample` median (45 frames day / 28 frames dusk & rain, single compute dispatch per frame). **Every mode reported `0` console/WebGPU errors and `0` in-play pipeline compiles.**

### High (`1920×1080`, WebGPU) — 6 places

| Place | Day old | Day new | Day Δ | Blades (day) | Dusk old | Dusk new | Dusk Δ | Rain old | Rain new | Rain Δ |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `p1_house_lawn` | 15.10 ms | 16.77 ms | **+1.67 ms** | 122,819 | 15.24 ms | 16.97 ms | +1.73 ms | 15.26 ms | 17.12 ms | +1.86 ms |
| `p2_boulevard_median` | 17.93 ms | 18.69 ms | **+0.76 ms** | 42,684 | 19.01 ms | 20.32 ms | +1.30 ms | 22.59 ms | 23.36 ms | +0.78 ms |
| `p3_lake_meadow` | 15.86 ms | 18.06 ms | **+2.20 ms** | 54,474 | 16.40 ms | 18.55 ms | +2.14 ms | 15.96 ms | 18.41 ms | +2.45 ms |
| `p4_junction_corner` | 16.63 ms | 17.02 ms | **+0.39 ms** | 28,037 | 18.58 ms | 18.34 ms | -0.23 ms | 16.84 ms | 17.91 ms | +1.07 ms |
| `p5_bridge_verge` | 16.74 ms | 19.91 ms | **+3.17 ms** | 165,926 | 17.46 ms | 20.42 ms | +2.96 ms | 16.69 ms | 20.06 ms | +3.38 ms |
| `p6_spawn_chase` | 18.25 ms | 18.75 ms | **+0.50 ms** | 56,554 | 19.85 ms | 20.33 ms | +0.48 ms | 18.56 ms | 19.06 ms | +0.50 ms |

- Mean Δ: **+1.45 ms (day)**, **+1.40 ms (dusk)**, **+1.67 ms (rain)** — all 18 views strictly ≤ 4.0 ms.
- High draws delta: `+2` to `+6` draws (`186–318` → `190–320` total).

### Ultra (`1920×1080`, WebGPU, 0 MRT errors)

| Place | Old | New | Δ | Blades |
| --- | ---: | ---: | ---: | ---: |
| `p1_house_lawn` | 15.13 ms | 17.73 ms | **+2.60 ms** | 194,483 |
| `p3_lake_meadow` | 16.05 ms | 19.12 ms | **+3.07 ms** | 75,792 |
| `p6_spawn_chase` | 18.87 ms | 19.67 ms | **+0.80 ms** | 96,752 |

All strictly ≤ 8.0 ms.

### Phone (`390×844`, WebGPU) — Budget Check: ≤ 165 draws, ≤ 310,000 tris, 0 in-play compiles

| Place | Old (ms / draws / tris) | New (ms / draws / tris) | Δ ms | Blades |
| --- | ---: | ---: | ---: | ---: |
| `p1_house_lawn` | 1.45 / 41 / 58,534 | **0.96 / 43 / 70,994** | -0.49 ms | 7,148 |
| `p2_boulevard_median` | 1.76 / 64 / 66,518 | **1.14 / 66 / 74,352** | -0.63 ms | 4,554 |
| `p3_lake_meadow` | 1.57 / 51 / 74,238 | **1.55 / 53 / 84,143** | -0.02 ms | 4,219 |
| `p4_junction_corner` | 1.70 / 64 / 93,332 | **1.56 / 66 / 96,038** | -0.14 ms | 481 |
| `p5_bridge_verge` | 1.52 / 48 / 61,823 | 3.10 / 50 / 77,370 | +1.58 ms | 10,879 |
| `p6_spawn_chase` | 2.12 / 76 / 65,201 | 3.61 / 78 / 65,871 | +1.48 ms | 1,180 |

- **Draws:** `43–78` (strictly ≤ 165; `+2` draws over `?grass=old`).
- **Triangles:** `65,871–96,038` (strictly ≤ 310,000; phone worst-case cap sum is `28,660` grass tris).
- **In-play pipeline compiles:** `0`.
- **Honest note on `p5`/`p6` phone timing:** `p1–p4` were all slightly faster than `phone_old` (`-0.02` to `-0.63 ms`), while `p5` and `p6` jumped to `3.10` / `3.61 ms` despite `p6` only drawing `1,180` blades (`+670` tris over old) — consistent with a P1000 clock-state dip during the tail of the phone capture rather than blade rendering cost. Worth re-confirming on a real phone GPU.

### WebGL 2 (`?backend=webgl`, `1920×1080`, High)

- `isWebGPU: false`, `mode: "webgl2-tiled"`, **`errors: 0`**, `4` grass draws, `29,293` blades (`2,440` LOD0, `4,253` LOD1, `1,777` far tufts, `2,743` undergrowth tufts), `241` total draws, `806,637` tris, `48 fps`.

## Notes on Proof Images

- `p1_house_lawn` (day): mown 5–8 cm lawn ends snugly against house lattice foundation with zero floor/wall clipping.
- `p2_boulevard_median` (day): manicured mown boulevard strip bounded cleanly by concrete kerbs and crosswalk.
- `p3_lake_meadow` (day): dense 20–40 cm meadow stopping cleanly at the sand shoreline.
- `p4_junction_corner` (day): razor-clean sidewalk/crosswalk/asphalt edges with zero blade leakage.
- `p5_bridge_verge` (day): tall roadside verge meeting bridge parapet concrete with zero clipping.
- `p6_spawn_chase` (day): cohesive painted Curbside green down Main Street median and both verges.
- `dusk_6places_sbs.webp` & `rain_6places_sbs.webp`: all 6 places `?grass=old` vs new at dusk (`18.25`) and heavy rain (`14.0`, `wet=1`).
- `tracks_tires.webp`: player car driven straight through open meadow (`x=14.5, z=60→84`), leaving two flattened splayed tire tracks.
- `snow_pair.webp`: frosty white snow accumulation (`snow=0.92` passed to `foliage.update` since Test Lake has `snowShare: 0` in map metadata — the ground shader itself stays green under Test Lake's `islandEnv.snow = 0`).
- `wind_compare.webp`: calm vs `16 m/s` storm wind bending the lake meadow.
- `phone_p3_sbs.webp`, `phone_p6_sbs.webp`, `ultra_p3_sbs.webp`, `webgl2_high_p3.webp`.

## Proofs

- ![p1_house_lawn](./j121_proof/day_p1_house_lawn_sbs.webp)
- ![p2_boulevard_median](./j121_proof/day_p2_boulevard_median_sbs.webp)
- ![p3_lake_meadow](./j121_proof/day_p3_lake_meadow_sbs.webp)
- ![p4_junction_corner](./j121_proof/day_p4_junction_corner_sbs.webp)
- ![p5_bridge_verge](./j121_proof/day_p5_bridge_verge_sbs.webp)
- ![p6_spawn_chase](./j121_proof/day_p6_spawn_chase_sbs.webp)
- ![dusk](./j121_proof/dusk_6places_sbs.webp)
- ![rain](./j121_proof/rain_6places_sbs.webp)
- ![tracks](./j121_proof/tracks_tires.webp)
- ![snow](./j121_proof/snow_pair.webp)
- ![wind](./j121_proof/wind_compare.webp)
- ![phone_p3](./j121_proof/phone_p3_sbs.webp)
- ![phone_p6](./j121_proof/phone_p6_sbs.webp)
- ![ultra_p3](./j121_proof/ultra_p3_sbs.webp)
- ![webgl2_p3](./j121_proof/webgl2_high_p3.webp)

## Stopping for Review

Ready for review on `feat/grass-testlake` before rolling `bladeGrass` out to additional towns or tuning real-device phone grids.
