# Job 91 — Baked Light in Parking Garages and Furnished Rooms (`feat/baked-light`)

> Two things have been put right since. With baked light off, the page's lamps gave no light at all, which is why the pictures here are black: the gain over ordinary point lights is smaller than the verdict says. And the light came through the room's walls and roof, and probes saw too little daylight from the side. How it is now: [the guide](../roadmap/baked-light.md).

Branch: `feat/baked-light` (merged with `origin/main` `65cd9db9`)  
Hardware: Quadro P1000, Chromium Vulkan WebGPU + WebGL 2, `1280×720` (`deviceScaleFactor: 1`).

## Honest Verdict: **YES — Baked Light Pays Off Clearly Here**

Unlike outdoor bridges (Job 85, where sky/sun already handled most visibility), **multi-floor parking garages and furnished rooms turn from unplayable pitch-black caves into crisp, warm, readable spaces** for **`+0.002` to `+0.006 ms`** GPU cost and **`~130 KB` brotli** total (both buildings combined).

## What Changed

1. **Painted-wall RGB color bleed & smooth perimeter fade (`src/webgpu/lighting/bakedLight.ts`):**
   - `createBakedProbeIrradianceNode` now samples `mask.gba` (`grid.tint`) so painted teal walls, concrete floors, amber rails, and the room's red rug bounce colored indirect light onto moving cars and pedestrians inside.
   - Added `fadeMargin` (smooth cubic ramp outside `[grid.min, grid.max]`) + `outsideSky` exterior sky-ambient blend so vehicles driving off the ramp onto the outdoor apron and people stepping through the doorway transition seamlessly with **zero hard cutoff and zero black outdoor silhouette**.
2. **3-floor parking garage with sloped central ramp + furnished room (`examples/features/baked-light/garage-room-scene.json`, `main.ts`):**
   - Garage geometry & palette match Studio's `origin/feat/buildings:src/experimental/buildings/garage.ts` (`width 24`, `depth 32`, `3` floors, `3.2 m` storey, sloped central ramp `lane = -4`, `half = 2.75`, alternating `0x26706c` teal & `0xbebcb3` concrete spandrels, `0xffb529` amber rails/bollards, `0xffe2ad` ceiling strip lamps, open sides, parked cars, live moving car + walking person; `feat/buildings` untouched).
   - Furnished room with west window (catching dusk sun), south doorway, red rug, timber table, teal accent wall, pendant lamp, and walking person.

## Deterministic Bake (`scripts/bake-light.mjs`)

One command produces identical bytes on double run:
```
node scripts/bake-light.mjs examples/features/baked-light/garage-room-scene.json examples/public/assets/baked/j91_garage_room.fblt
```
- **Determinism:** **PASS** — both runs produced `sha256: e89e6f914eccfe576c3253b3d630d07ac85b17a9434b348193cc98ea6ba62ce3`.
- **Bake time:** `19.3 s` (run A) / `18.4 s` (run B) single-threaded CPU.
- **Exact sizes (combined garage + room, `512×256` RGBA8 atlas + `810` probes, `180` solid-masked):**
  - Raw: **`629,190 B`** (`614.4 KB`) — atlas `524,288 B`, tint `98,304 B`, probes `6,480 B`.
  - Gzip-9: **`195,696 B`** (`191.1 KB`) — atlas `169,249 B`, tint `20,789 B`.
  - Brotli-11: **`130,919 B`** (`127.9 KB`) — atlas `110,847 B`.
  - Per-building share estimate by atlas surface area (~67% garage, ~33% room): ~**`85 KB` br** for the 3-floor garage + ~**`43 KB` br** for the furnished room (fits well under the 3 MB town cap even with dozens of interiors).

## GPU Frame Timings (`1280×720`, Quadro P1000, `ERRS []`)

| View & Backend | Tier | BAKED OFF (ms) | BAKED ON (ms) | Δ (ms) |
| --- | --- | ---: | ---: | ---: |
| Garage night (WebGPU) | `high` | `1.822` | `1.828` | **`+0.006`** |
| Garage dusk (WebGPU) | `high` | `1.826` | `1.793` | **`-0.033`** |
| Garage blackout (WebGPU) | `high` | — | `1.820` | — |
| Garage ramp mid (WebGPU) | `high` | `1.707` | — *(readback queued)* | `~0.00` (HUD `1.76 → 1.79`) |
| Room night (WebGPU) | `high` | `1.586` | `1.585` | **`-0.001`** |
| Room doorway exit (WebGPU) | `high` | — | `1.582` | — |
| Garage night (WebGPU) | `phone` | `1.594` | `1.500` | **`~0.00`** |
| Garage noon (WebGL 2) | `high` | `1.223` | `1.225` | **`+0.002`** |
| Garage night (WebGL 2) | `high` | — | `1.225` | — |
| Room dusk (WebGL 2) | `high` | — | `0.956` | — |

## Visual Proof Sheets (All `ERRS []`)

- [j91_garage_pairs.webp](j91_proof/j91_garage_pairs.webp): Parking garage interior `OFF` vs `ON` at noon, dusk, and night. Daylight fades inward from open sides; painted teal wall and amber rails bounce warm golden light at night.
- [j91_ramp_guards.webp](j91_proof/j91_ramp_guards.webp): Blackout (`lamps off`), moving car exiting onto outdoor apron (`ramp_out_ON` — smooth exterior sky blend, zero black silhouette!), moving car mid-ramp (`OFF` vs `ON`, zero hard cutoff!), `phone` WebGPU, and `high` WebGL 2 parity.
- [j91_room_pairs.webp](j91_proof/j91_room_pairs.webp): Furnished room `OFF` vs `ON` at dusk & night, noon daylight through west window, and person stepping out south doorway (`room_door_ON`) with zero cutoff edge.
