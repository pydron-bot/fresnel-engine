# Job 39 — Analytic Headlights, Blackout & "LIGHTS OUT" (`feat/blackout`)

Branched from `origin/feat/wake-polish` (`9949ef8b`) with `origin/feat/high-60` (`09176ae4`) merged in (`85c0f95b`), keeping both paving/ground-lift optimizations and wake polish intact.

Measured on a Quadro P1000 (`FRESNEL_GPU=1`, Vulkan WebGPU timestamp queries + WebGL 2, `seed=17`, `hour=23.25`, `view=chase`).

> **Host load note:** Background CPU load on the host averaged `~4–6` on 6 cores during capture; WebGPU `timestampQueryPool` reports GPU silicon ms directly (stable within `±0.04 ms`).

## Slot caps per quality tier

| Tier | Analytic headlight slots (`HEADLIGHT_SLOTS = 6`) | Volumetric air cones (`MAX_CONES = 12`) | Player shadow-casting `SpotLight` |
| --- | ---: | ---: | --- |
| `phone` | `3` | `≤ 6` (1 instanced draw) | Off |
| `low` / `medium` | `4` | `≤ 8` (1 instanced draw) | Off |
| `high` / `ultra` | `6` | `≤ 12` (1 instanced draw) | On (`512×512`, `4.2` high / `2.8` low; `?nospot=1` disables) |

## Cost on Quadro P1000 (`city_rain_night`, WebGPU)

| Case | `0` slots active | All tier slots full (low) | All tier slots full (high beam) | Delta (all full vs `0`) | Draws | Triangles | Pipelines compiled in play | Errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `high` (`1280×720`, w/ `playerBeamSpot`) | `20.28 ms` (med `20.27`) | `20.24 ms` (med `20.24`, `6` slots) | `20.34 ms` | **`±0.04 ms`** | `378` / `375` | `1.48M` / `1.58M` | **`0`** | **`0`** |
| `high` (`1280×720`, `?nospot=1`) | `18.60 ms` | `18.62 ms` (`6` slots) | — | **`+0.02 ms`** | `324` | `999,896` | **`0`** | **`0`** |
| `phone` (`844×390`, `≤ 165 d / ≤ 310k t`) | `3.92 ms` (med `3.90`) | `3.92 ms` (med `3.92`, `3` slots) | `3.92 ms` | **`+0.00 ms`** | **`109`–`113`** | **`201,146`–`202,871`** | **`0`** | **`0`** |

- **`playerBeamSpot` (`high`/`ultra` only):** costs `+1.62 ms` (`18.62 → 20.24 ms`), `+54` draws, and `+477k` tris on `high` for real shadow-casting beams; off on `phone`.
- **Pass breakdown vs `feat/high-60` (`f10eee6d`, `13.21 ms`):** `r:1:4` pre-pass stays identical (`1.50` vs `1.53 ms`) and `r:4:8` shadow pass stays identical (`1.10` vs `1.11 ms`). With `?nospot=1` and `hl0`, `r:3:7` (`scenePass`) reads `12.47 ms` vs `7.00 ms` on `feat/high-60` (`+5.47 ms`), likely Pascal GP107 register pressure from adding `feHeadlightTerm`/`headlightWetStreak` inside every lit material's `emissiveNode` combined with `feat/wake-polish` shader additions (`islandGround.ts`). Hoisting `anyOutage` out of the `streetLight` inner loop and replacing `pow()` with multiplies shaved `~0.17 ms`.

## What was built

1. **Analytic headlights (`src/world/worldLight.ts`, `examples/curbside-city/headlightCones.ts`):**
   - Dual-lamp term (`emissive += albedo × light`, no extra draws/compiles in play), player guaranteed slot 0, low/high beam horizontal cut-off (`46 m` / `64 m`), smooth crossfade hand-off, smashed left/right mask, full 3D car orientation (flipped car shines where it points), wet-road streaks, and Storm Rescue–style volumetric air cones in 1 instanced draw (`MAX_CONES = 12`, hidden by day).
   - High beams toggle with **`KeyL`** (`KeyH` stays bound to menu).
2. **District power grid blackout (`examples/curbside-city/powerGrid.ts`, `src/world/worldLight.ts`, `src/ai/traffic.ts`):**
   - Pre-allocated `16×16 RGBAFormat` `powerGrid` mask (`736×736 m` across all 5 City districts) so cached WebGPU/WebGL 2 bind groups update live.
   - Takes down street lamps, building windows, rooftop neon/signs, `LUNA`/`CAFE` signs, `GLASS HEIGHTS` arch, shopfronts, traffic lights (4-way FIFO stop fallback in `src/ai/traffic.ts`), searchlights, distant city lights, and `cityGlow` horizon/air haze block by block with flickers.
   - Scales `sky.hemi`, `sky.sun`, `ambientFill`, per-material `envMapIntensity` (since `worldSkylight` sets `material.envMap`), and `curbsideGrade` exposure so blackouts fall into deep moonlit navy with brighter stars while keeping silhouettes readable on a phone.
   - Police Station `(-103.96, 100.92)` and Hospital `(174.67, -37.33)` stay powered (`1.0`) on generators.
   - Pedestrians hold phone torches in dark blocks; emergency radio static / dying 60 Hz hum / transformer bangs / distant dog barks play during blackouts; `events/mishaps.ts` `power-cut` hooks transformer bang + flash on every map with street lamps.
3. **"LIGHTS OUT" mission (`b1-lightsout`, `examples/curbside-city/lightsOut.ts`, `story/curbsideJobs.ts`):**
   - 4 acts (`failing` → `chase` dark van with no headlights lit by beams + red reflectors → checkpoint → `restore` 5 districts saving Glass Heights for last → `finale`), `$6,000` reward, score, retry, and full teardown (`cleanup(reason)`) on all 7 exit paths (`passed`, `failed`, `left`, `arrested`, `wasted`, `mapChange`, `reload`).
4. **Shallow-water & wet rear brake wash (`src/vfx/glowSprites.ts`, `src/vfx/carLights.ts`, `examples/curbside-city/curbsideFlourishes.ts`):**
   - Added `GLOW.tailWash = 7` (opt-in `twinTail: true` in `carFx.ts`, leaving default `GLOW.beam` 1:1 tests untouched): two distinct lamps widening outward and dying shorter astern with animated world-space ripple breakup instead of one long straight-edged bar.
   - Over water (`waterAt`), `addBrakeGlows` dims the twin base wash and breaks it into staggered ripple patches behind each lamp.

## End-to-end "LIGHTS OUT" playthrough

Both WebGPU and WebGL 2 (`1280×720`, `tier=high`, `seed=17`, `0` console/page errors):
- Phases: `["failing", "chase", "restore", "finale", "passed"]`
- Generator islands during full blackout: `policeGen = 1`, `hospitalGen = 1`, `darkDowntown = 0`
- Score: `5477`
- Teardown after exit: `activeAfter = false`, `blackoutAfter = false`, `glowAfter = 1`
- WebGPU: `364` draws, `1,313,000` tris, `0` errors
- WebGL 2: `365` draws, `1,312,978` tris, `0` errors

## Contact sheets

| File | Description |
| --- | --- |
| `j39_high_ordinary_before_after.webp` | `high` ordinary night `0` vs `6` slots (low/high beam) + Police Station generator island |
| `j39_high_blackout_sequence.webp` | `high` blackout sequence: failing (`frac 0.35`) → chase (dark van `!`, torches, `glow 0.08`) → generator island → Glass Heights restore |
| `j39_phone_before_blackout.webp` | `phone` ordinary night `0` vs `3` slots → blackout chase → restore (`109–113` draws, `201k–203k` tris, `0` compiles) |
| `j39_phone_tailwash_water_wet.webp` | `phone` `lowkey` night `sedan` in sea (`f0–f3`): two short soft tail lamp pools, zero long straight red bar |

## Job 40 — Half-res deferred headlights, darker `high` blackout, underglow dimming, full mission series

### Root cause bisect (`city_rain_night`, WebGPU `high`, `1280×720`, Quadro P1000)

| Build | GPU ms | `r:3:7` (`scenePass`) | `r:1:4` (`prePass`) | `r:5:9` (output) | Draws | Tris | Notes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `feat/high-60` (`09176ae4`) | **`13.18`** | `7.008` | `1.516` | `0.275` | `323` | `999,608` | Baseline |
| `feat/wake-polish` (`9949ef8b`) | `15.24` | `8.677` | `1.898` | `0.275` | `323` | `999,586` | Before `high-60` merge (`+0.20 ms` vs `adfcbce2`) |
| `feat/blackout` Job 39 (`06dd9346`, `?nospot=1`) | `18.68` | `12.504` | `1.513` | `0.275` | `324` | `1,002,102` | Inline headlight loop caused `+5.50 ms` GP107 register pressure |
| Job 40 pass 1 (full-res deferred pre-bloom) | `14.21` | `7.145` | `1.515` | `0.275` | `325` | `1,015,616` | Extra full-res RGBA16F `copyOf` (`r:6:12 = 1.162 ms`) |
| Job 40 pass 2 (full-res deferred post-bloom) | `14.38` | `7.148` | `1.517` | `1.406` | `328` | `1,029,576` | Loop moved into full-res output pass (`r:5:9 = 1.406 ms`) |
| **Job 40 final (`HalfResLightNode`, `?nospot=1`)** | **`13.68`** | **`7.181`** | **`1.520`** | **`0.386`** | **`327`** | **`1,027,289`** | **`-5.00 ms` vs Job 39; `≤ 14.0 ms` (`+0.50 ms` vs `high-60` w/ 6 full slots!)** |

### Job 40 final measurements (`HalfResLightNode`, `0` compiles in play, `0` errors)

- **`high` (`?nospot=1`):** `hl0 = 13.66 ms` → `hl6 = 13.68 ms` (`+0.02 ms`), `327` draws, `1,027,289` tris, `0` compiles, `0` errors.
- **`high` (smart-gated `playerBeamSpot`, `far=36`, `autoUpdate=false`, active at night while moving / high-beam / blackout):** `ord0 = 13.67 ms`, `ord6 = 13.69 ms` (`327` draws, `1,027,321` tris), `ordHigh = 14.70 ms`, `fail = 15.47 ms`, **`chaseMove = 13.20 ms`** (`328` draws, `849,253` tris), `0` compiles, `0` errors.
- **`phone` (`844×390`, `3` slots):** `p0 = 2.92 ms` → `p3 = 2.93 ms` (`+0.01 ms`), `pBlk = 2.97 ms`, **`96`–`111` draws** (`≤ 165`), **`169,636`–`198,132` tris** (`≤ 310k`), `0` compiles, `0` errors.
- **WebGL 2 playthrough:** `["failing","chase","restore","finale","passed"]`, `policeGen=1`, `hospitalGen=1`, `darkDowntown=0`, `score=5477`, `activeAfter=false`, `blackoutAfter=false`, `glowAfter=1`, `0` errors.

### Job 40 visual fixes & contact sheets

- `high` blackout darkened (`blackoutDim 0.68`, `hemi 0.86`, `sun 0.58`, `ambientFill 0.90`, `envScale 0.88`, bloom threshold `+0.45`); magenta underglow dropped `0.54 → 0.22` and dims with `cityGlow`; ordinary night `headlightGain = 1.35` (`2.78×` full blackout) makes `0` vs `6` unmistakable; air cones boosted in blackout; `'LIGHTS OUT — High beams: H'` fixed to **`L`**.
- `j40_high_ord_contrast.webp`: ordinary night `0` vs `6` slots (low/high beam) + Police Station generator island.
- `j40_mission_series.webp`: Act 1 failing → Act 2 dark van spotted on dead avenue → Act 3 `RESTORE RUSTWATER DOCKS (1/5)` HUD + crisp beams → Act 4 `WATCH THE SKYLINE LIGHT UP` overhead 4-way crossing.
- `j40_phone_blackout.webp`: `phone` `0` vs `3` slots + dark blackout van (`2.97 ms`, `96` draws) + `high` moving chase (`13.20 ms`).
