# Job 41 — Storm Rescue's sea in Curbside (`feat/curbside-sea`)

Hardware: **NVIDIA Quadro P1000** (`nvidia`, `pascal`, WebGPU & WebGL 2 via Vulkan ANGLE).
Baseline: `feat/blackout` @ `eeb6a517` (`dist-demo`).
After: `feat/curbside-sea` (branched from `eeb6a517`, merged `origin/feat/curbside-boats` @ `5ea999a8`).

## Architecture

- Shared engine (`src/webgpu/water/stormSea.ts`, all opt-in, defaults unchanged so Storm Rescue is bit-for-bit untouched):
  - `clipLand?: boolean` — drops vertices inland (`depth < -0.2 m`) smoothly to `-4.0 m` and renders `DoubleSide` with a soft deep-scatter underside tint so the sea never pokes through land, tunnels, or harbour walls, and underwater look-up views have no black cutouts.
  - `waveScale?: number` — scales wave height consistently on both CPU (`sample`/`heightAt`) and GPU (used at `0.35` on sheltered Test Lake).
  - `surfScale?: number` — narrows shoreline surf collar width/intensity on gentle sandy beaches (`0.34` beaches, `0.52` quays, `0.25` Test Lake).
  - `setFogRange(...)` — optional linear fog matching a host game's `THREE.Fog` and directional low-sun horizon colour (`seaHorizon.away` / `toward` / `sun`), removing any seam on every far plane (including phone 240–400 m).
  - `setFoam(field)` — swaps live wake `FoamField` texture/span/centre on tier changes without recompiling the shader.
  - `setLevelOffset(offsetY)` — shifts rendered sea elevation relative to camera space on `WorldLift` maps (Palmera), paired with `material.userData.unlifted = true` so waves never lift onto hills.
  - `setSurfaceTone(skyReflect, foamBright)` — balances daytime turquoise water against bright sky reflections and caps bright AgX foam blowout, while keeping full reflections at night.
- Curbside integration (`examples/curbside-city/curbsideSea.ts`):
  - One `StormSea` per coastal/flat-lake map (`city`, `lowkey`, `sterling`, `palmera`, `testlake`). `northridge` and `northpass` keep their sloping `mountainWater` rivers and lakes. `CrestOcean` removed everywhere (`livingCity.ts`).
  - `islandGround.ts` (`hasStormSea: true`) keeps beach sand, wet sand, shore rock, wrack, and sheen, skips flat sea shading, and discards `fd.x < -0.15` so wave troughs never clip or Z-fight against `y = 0`.
  - Pier pilings, bridge piles, and shore rocks clamp `depthAt` collars to `+0.14 m` (no vertex pits, clinging foam round pilings at zero extra draws).
  - Exposes `SeaField` (`seaField.ts`) backed directly by the live `StormSea` on `window.curbsideDemo.seaField`, ready for `feat/curbside-boats`.
  - Weather drives `sea.state` (`0.03–0.14` calm → `0.95` storm) and `sea.setRain`.
  - Street/quay/pier lamps (gated by `hasPower`) and up to 2 ambient boat mast lamps feed `sea.setLamps`; player headlights drive `sea.setSpot(0)`.
  - `FoamField` from `CurbsidePhase6World.wakes` feeds `StormSea` directly for cars, swimmers, moored boats, and buoys; bullet water impacts (`weapons.ts` `onWaterHit`) and blasts (`game.ts`) call `curbsideSea.splash(...)`.
  - Single-draw ring-grid sizing per tier: `phone` `104×48` (`9,880` tris, `detail: false`, `4` lamps), `low` `136×60`, `medium` `168×72`, `high` `216×92`, `ultra` `240×104`.

## Quadro P1000 timings (`before` `eeb6a517` vs `after` Round 2)

| Case | Backend | Before ms | After ms | Draws (Before → After) | Tris (Before → After) | Compiles in play | Errors |
|---|---|---:|---:|---:|---:|---:|---:|
| Low Key `phone` day | WebGPU | 10.7 | **9.6** (R1: 8.5) | 89 → 93 (`+0` static; replaces `CrestOcean`) | 94.7k → 85.9k | 0 | 0 |
| Low Key `phone` night | WebGPU | 9.5 | **8.9** (R1: 8.3) | 87 → 95 | 118.7k → 104.8k | 0 | 0 |
| Low Key `phone` storm | WebGPU | — | **9.5** | 84 | 88.6k | 0 | 0 |
| Low Key `high` day | WebGPU | 22.3 | **19.6** | 333 → 335 | 576.2k → 635.2k | 0 | 0 |
| Low Key `high` night | WebGPU | 24.6 | **22.1** (R1: 18.2) | 256 → 258 | 526.2k → 569.8k | 0 | 0 |
| Low Key `high` storm | WebGPU | — | **21.9** | 309 | 669.0k | 0 | 0 |
| Palmera `phone` day (R1) | WebGPU | 8.7 | **9.4** | 120 → 121 (**+1**) | 204.6k → 214.7k | 0 | 0 |
| Palmera `high` day | WebGPU | — | **24.3** | 415 | 1031.5k | 0 | 0 |
| City harbour `phone` day (R1) | WebGPU | 12.2 | **14.8** | 78 → 79 (**+1**) | 139.5k → 149.8k | 0 | 0 |
| City harbour `high` day | WebGPU | — | **33.1** | 293 | 671.7k | 0 | 0 |
| Port Sterling `high` day | WebGPU | — | **18.2** | 257 | 654.8k | 0 | 0 |
| Test Lake `high` day | WebGPU | — | **14.6** | 240 | 547.0k | 0 | 0 |
| Low Key `phone` day (R1) | WebGL 2 | — | **8.2** | 93 | 86.0k | 0 | 0 |
| Low Key `high` day | WebGL 2 | — | **21.1** | 335 | 635.0k | 0 | 0 |
| Palmera `high` day | WebGL 2 | — | **27.0** | 415 | 1032.0k | 0 | 0 |

All `phone` checks stay well inside `165` draws and `310,000` triangles, with `0` pipelines compiled in play and `0` console/shader errors across WebGPU and WebGL 2.

Note on Round 1 → Round 2 fixes:
- Palmera initially showed a raised sea wall because `WorldLift` lifted `StormSea` vertices onto the terrain (`+5.8 m`). Fixed with `material.userData.unlifted = true` and `sea.setLevelOffset(-lift.base)` (verified `liftBase = 1.806`, `seaY = -1.806`, canal `1.600` / `-1.600`).
- Round 1 daytime turquoise looked pale/lavender-washed with a wide milky beach surf band. Added opt-in `surfScale` and `setSurfaceTone(skyReflect, foamBright)`, keeping Storm Rescue unchanged.

## Sheets

- `j41_lowkey_moods.webp` — Low Key before vs after day, dusk, night (headlights + moon), storm, and pier aerial view.
- `j41_maps_day_night_storm.webp` — Palmera beach promenade + canal, City harbour day + night (headlight streak on waves), Port Sterling storm quay, Test Lake calm day.
- `j41_wake_phone_webgl.webp` — Low Key sinking car + swimming wake/splash sequence, phone day/storm, waterline (`y = 0.35`), and Palmera WebGL 2 parity.
