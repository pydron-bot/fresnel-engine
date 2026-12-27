# Job 85 — Under the Bridges: Fixes & Honest Verdict (`feat/baked-light`)

> The part in Curbside (`?bakedLight=1`) did not go into the game, for the reasons below. How baked light is now: [the guide](../roadmap/baked-light.md).

- **Branch:** `feat/baked-light` (not merged into `main`)
- **Hardware:** NVIDIA Quadro P1000 (Chrome 153, Vulkan WebGPU, fixed `1280×720`, `--disable-gpu-vsync --disable-frame-rate-limit`, `governor=0`, `renderScale = 1.0`, `0` errors)

## 1. Three Fixes Applied (`examples/curbside-city/resort/material.ts`, `game.ts`)
1. **Box-interior probe fade:** changed `smoothstep(max+4, max-2)` to fade strictly **inside** each grid box (`pxFade ≤ 20 m`, `pzFade ≤ 18 m`, `pyTopFade ≤ 5.5 m` inside `max.y`) and trimmed `lampScale` (`1.75 → 0.95` night, `1.1 → 0.42` dusk, `0.18 → 0.0` noon).
2. **Replaced Curbside's own ambient sky/hemi fill where baked GI covers:** dimmed diffuse albedo `c` by `mix(1, mix(0.62, 0.84, night), cover)` and trimmed `uSkyColor`/`uNoonBounceColor` so **noon is NOT brighter than before**:
   - `Bridge-3` Noon mean luminance: `231.5` (`OFF`) → **`215.4` (`ON`)** (`-16.1`).
   - `Skyway` Noon mean luminance: `180.0` (`OFF`) → **`173.1` (`ON`)** (`-6.9`).
3. **Blue Skyway neon strip preserved:** gated baked probe GI by `nonEmit = 1 - clamp(is('neon') + is('lamp') + is('glass') + is('pool'), 0, 1)`. The cyan-blue strip along the Skyway deck now stays **100% pure blue** at night!

## 2. Fixed-Res `OFF → ON → OFF` GPU Timing (`1280×720`, `gov = false`, `0` errors)

| View | `OFF` (1) | **`ON`** | `OFF` (2) | Note |
|---|---:|---:|---:|---|
| Skyway tower (`noon`) | 11.439 ms | **8.475 ms** | 7.971 ms | `+0.50 ms` vs warm `OFF2` |
| Skyway tower (`night`) | 8.886 ms | **8.487 ms** | — | `-0.40 ms` |
| BELOW Skyway (`noon`) | 7.931 ms | **6.809 ms** | — | flat / noise |
| BELOW Skyway (`dusk`) | 6.922 ms | **7.383 ms** | — | `+0.46 ms` |
| BELOW Skyway (`night`) | 7.390 ms | **7.211 ms** | — | `-0.18 ms` |
| BELOW Bridge-3 (`noon`) | 8.193 ms | **8.629 ms** | 8.750 ms | `+0.16 ms` vs avg `OFF` |
| BELOW Bridge-3 (`dusk`) | 9.579 ms | **9.516 ms** | — | `-0.06 ms` |
| BELOW Bridge-3 (`night`) | 10.092 ms | **9.666 ms** | — | `-0.43 ms` |
| BELOW Pier (`night`) | 8.127 ms | **7.545 ms** | — | `-0.58 ms` |

## 3. Honest Visual Verdict (Proof Sheets)
- [j85_skyway_tower_and_under.webp](./j85_proof/j85_skyway_tower_and_under.webp)
- [j85_bridge_and_pier_under.webp](./j85_proof/j85_bridge_and_pier_under.webp)

**Straight answer: baked light is NOT worth it for Palmera's open-air bridges, Skyway, or pier.**
1. **BELOW Bridge-3 (noon, dusk, night):** `OFF` and `ON` are **barely distinguishable**. Curbside's existing sky fill and canal water already prevent dark silhouettes; baked light adds only a subtle cool shift at noon and barely perceptible warmth under the arch at night.
2. **BELOW Pier-neck (night):** `OFF` and `ON` are **almost identical** — only a faint warm tint appears on two foreground pilings.
3. **BELOW Skyway (noon, dusk, night):** Noon and dusk show almost no difference. At night, the piers under the viaduct pick up warm lamp glow (and the blue neon strip now stays pure blue!), **but** the transition from baked `y ≤ 14.5 m` to unbaked tower above still leaves a noticeable yellow-to-blue shift halfway up the tall cable-stayed pylon leg.

**Where baked light IS worth keeping (`feat/baked-light` @ `ce786ab0`):** enclosed or semi-enclosed interiors blocked from direct sky/sun — **arcades, parking garages, tunnels, and rooms** (exactly like the Job 82 lab room where `OFF` is pitch-black and `ON` produces natural bounce across walls, floor, rug, table, and people at `+0.01 ms` GPU and `53 KB` gzip).
