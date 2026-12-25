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
