# Job 65 v3 — Discrete 3D Cumulus Heaps (`feat/curbside-clouds`)

## Problem Diagnosed
In Job 65 v2 (`74acf366`), lowering `cloudCoverage` to `0.27–0.34` subtracted `COVERAGE_OFFSETS ≈ -0.58..-0.50` from `clouds.ts`'s broad period-2/3 continent weather map (`weatherScale = 14.5 km`), thinning the entire cloud deck into faint streaks and wispy tips — and multiplying Port Sterling's `'Layered stratus'` (`cloudType: 0.16`) left almost nothing visible at noon. Non-zero `midCov` (`0.025–0.04`) and `cirrus` (`0.22–0.30×`) added streaks instead of clean blue gaps.

## Changes Made
1. **Shared engine (`src/webgpu/sky/cachedSkyClouds.ts`, opt-in `fairWeatherHeaps`):**
   - Added `bakeCumulusHeapMap()` baking a deterministic tileable `256² RGBA8` discrete cumulus-cluster weather map (`cells: 5, fillChance: 0.88, weatherScale: 15.2 km, radius: 0.044–0.072`, 1 dominant turret + 2–3 asymmetric flanking daughter lobes, periodic gap enforcement `minDist = 1.72 × (rA + rB)`). Openings between clouds are `R = 0` clear blue lanes, never a negative bias thinning the sheet.
   - Added `setHeapMix(mix)` (`uHeapMix` uniform + `metaHeapMix` cut guard) blending smoothly from discrete fair-weather heaps (`1.0`) to `CloudSystem`'s existing continuous overcast weather map (`0.0`) during rain/snow/storm.
   - Added `sampleHeapDensity()` with crisp flat LCL condensation base (`h < 0.085`), contrast-stretched two-octave 3D `shapeTex` carving (`0.68 × fbmA + 0.32 × fbmB`), an inner bottom-shelf `coreFloor` (`h < 0.36, heapCov > 0.62, 0.38`) preventing blue donut holes when viewed from underneath, upper-flank detail erosion (`0.14 → 0.28`), and opaque core extinction (`0.044 × density`).
   - When `uHeapMix > 0`, deepened heap underside shading (`sunOD × 1.65`, `oct2` `0.28 → 0.10`, `vertAo` floor `0.27 → 0.18`, `selfAo` floor `0.38 → 0.28`) so sunlit tops stay bright while flat bottoms read cool slate-grey. Softened `IGN` jitter (`0.35`) to eliminate 1-step flank stippling.
2. **Curbside (`examples/curbside-city/sky3d.ts`, WebGPU `high`/`ultra` only):**
   - Enabled `fairWeatherHeaps: true`, raised panorama resolution from `1024×320` to `1536×384` (`24` balanced strips, `13.75 MiB` VRAM total), `lowSteps: 56`, `midSteps: 18`, and tightened `sampleRing` radius (`0.85 → 0.65` texel).
   - Fair weather (`wetOvercast = 0`): `mid.density = 0.00` (keeps `midOn = 1` for zero-cut transitions), `cirrus = 0.00` at noon (`0.03` at sunset), `density = 2.05` (`1.95` at sunset), `altitude = 1260–1320 m`, `depth = 1200–1380 m` (Port Sterling included — no longer erased by flat `cloudType: 0.16`).
   - Faded `dayCrisp` completely off by `sunY = 0.36` (`~21°`, previously `0.17` kept it 98% on at `hour = 18.35`!), so 1 h before sunset (`sunY = 0.335`) illuminates the exact same heaps with warm amber-gold side-lighting.
   - `crispShadowDay` tuned to `(0.16, 0.22, 0.36)` with `crispSunDay = (1.06, 1.11, 1.18)` to keep noon tops crisp white and bases cool slate-grey under Curbside's rose-tinted AgX grade.
   - Storm/rain (`?rain=storm`) smoothly reaches `heapMix = 0.00, mid.density = 1.15, cirrus = 0.24, towering = 1.0`.

`phone`, `low`, `medium`, WebGL 2, and `src/webgpu/sky/clouds.ts` are untouched.

## Proof Sheets (Quadro P1000, Chrome 153 Vulkan WebGPU, `1920×1080`, low camera `+18°`)
- **Noon (`hour = 12.5, sunY = 0.882, camY = +0.31`)** — `docs/benchmarks/j65v3_proof/j65v3_noon_5places.webp` (LEFT: `origin/main` `5ecc03f2` painted, RIGHT: `feat/curbside-clouds` `v3r7`): 8–13 separate heaps per frame across all 5 places (The City ~12, Port Sterling ~13, Low Key ~9, Palmera ~13, Northridge ~8), wide blue sky gaps, flat grey bases, bright white tops, hard edges, zero streaks (`mid.density = 0.00, cirrus = 0.00`).
- **1 h before sunset (`hour = 18.35, sunY = 0.335, camY = +0.31`)** — `docs/benchmarks/j65v3_proof/j65v3_sunset1h_5places.webp`: the exact same heaps lit warm amber-gold from the side against cool violet-grey undersides across all 5 places (`mid.density = 0.00, cirrus = 0.03`).
- **Storm / rain (`?rain=storm, heapMix = 0.00, mid.density = 1.15, cirrus = 0.24, towering = 1.0`)** — `docs/benchmarks/j65v3_proof/j65v3_rain_check.webp`: full brooding 3D storm overcast on The City and Port Sterling.

## Measurements (`high` WebGPU, `v3r7` / `v3r6rain`)
| Metric | Value |
|---|---|
| Console / page errors | `0` across all 12 captures (`5 noon + 5 sunset + 2 storm`) |
| Panorama memory | `14,417,920` B (`13.75 MiB`: `3 × 1536×384 RGBA16F + 256² RGBA8`) |
| `cachedSkyClouds` load / compile | `101.7 ms` load / `157.8 ms` compile (`v3r7`); `118.2 ms` / `214.3 ms` (`v3r6rain`) |
| 24-strip full sky cycle | `0.32–0.60 s` fair weather; `0.51–0.59 s` storm |
| On-screen HUD FPS (`1920×1080`) | `~55–74 fps` fair weather (vs `~50–72 fps` on `main` painted), `~38–48 fps` storm |

## Honest Caveats
- Plugging the overhead blue donut hole seen in earlier rounds (`coreFloor`) slightly smoothed the silhouette of the single closest overhead cloud (cleaner, solid clay/cumulus look that matches Curbside's stylized world, though slightly less jaggedly cauliflower than `v3r5`).
- In `?rain=storm`, `sky3d` + full rain runs heavier than `main` painted storm (`~38–48` vs `~51–64 fps` at `1920×1080` on P1000).
- The `cachedSkyClouds` discrete heap field is separate from `clouds.ts`'s continent map used by `shadowRT`; ground cloud shadows remain soft/subtle overhead maps.
- Merged `origin/main` (`5ecc03f2`, `9.0.0-rc.79`) cleanly into `feat/curbside-clouds` (`008ce132`) before making these changes.
