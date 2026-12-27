# Open Water Pro — Job 77 Feature & Real-GPU Verification Report

- **Branch:** `feat/water-pro` (commits `057b3d8d` → `dbc37b52`; **not merged** into `main`)
- **Hardware:** NVIDIA Quadro P1000 (Pascal, driver `580.196.07`), Chrome 153, real Vulkan WebGPU (`high` and `ultra` only; `phone` and WebGL 2 untouched)
- **Console hygiene:** `0` errors and `0` WGSL/pipeline warnings across all `27` captures and `1920×1080` benchmarks
- **Unit tests:** `vitest run` — 6/6 core water suites passed (`17/17` assertions; `0.0000 cm` CPU/GPU swell agreement)
- **Target reference (descriptive only — zero paid code/shaders/assets copied or committed):** [Water Pro v4](https://threejsroadmap.com/assets/water-pro-v4)

## Proof Sheets (`docs/benchmarks/j77_proof/`)

- [j77_reflections_and_curl.webp](./j77_proof/j77_reflections_and_curl.webp) — Rows 1 & 2: `sky` (clouds fallback) vs `ssr` (6-step march) vs `planar` (1/3-res calm mirror); curling breakers + wave-driven spray, broken thinner top-down surf, and dark night surf (no glow)
- [j77_controls_foam_types.webp](./j77_proof/j77_controls_foam_types.webp) — Rows 3, 8 & 5: decoupled wind / wave height (up to 10 m) / swell direction, non-ladder `17` & `25 m/s` gale foam, and 4 live water types (`lagoon`, `openOcean`, `murkyCoast`, `harbour` above + `lagoon` / `murkyCoast` below)
- [j77_caustics_hull_sheet.webp](./j77_proof/j77_caustics_hull_sheet.webp) — Rows 6, 9 & 7: bounce caustics on stone quay wall & orange boat hull, `BuoyantHull` heave/pitch/roll motion in storm, and wavy draining water sheet (`t + 0.06..0.58 s`) revealing lingering drops (`t + 1.4 s`)

---

## All 9 Job 77 Items — Implementation & Honest Verdict

| # | Item | Implementation | Visual / Measured Result | Verdict |
|---|---|---|---|---|
| **1** | **Reflections of surroundings + real sky with clouds fallback** | Shared `evalSkyWithClouds()` powers both sky dome and water reflection fallback (`skyReflectOverride` hook on `StormSea`). Added `?refl=sky\|ssr\|planar`: `sky` (clouds only), `ssr` (1/3-res scene pass + 6-step screen-space raymarch fading to cloud sky), `planar` (1/3-res mirrored camera gated calm when `seaState < 0.42`, pausing `sun.shadow.needsUpdate` so tree shadows stay intact). | **`sky`: `5.47 ms`** (`82d`), **`planar 1/3`: `5.65 ms`** (`+0.18 ms` over `sky`, `137d`), **`ssr`: `5.95 ms`** (`+0.48 ms` over `sky`, `138d`). On the P1000, **1/3-res calm `planar` is both sharper AND cheaper than `ssr`** — trees, quay, pilings, boulders, and clouds mirror cleanly down into the water. Minor honest seam: faint sandy reflection strip where the beach edge intersects far range (`52–130 m`). | **Done (`planar` beats `ssr`)** |
| **2** | **Waves that curl + thinner broken tail + no night glow** | Added single-draw instanced `CurlingShoreBreakers` (`src/webgpu/water/shorePhysics.ts`) around the beach surf zone (concave front face + overhanging lip, fading to foam-only past `54–86 m`). Added azimuthal `breakNoise`/`tear` breakup on surf tails. Fixed night glow by passing live `sunColor` (not `sunDir.y`, which stays positive for the moon!) and gating `foamAmbient`/`sss` dark at night. | Broken thinner surf arcs from above; zero glowing cyan breakers at night (only quay lamps reflect off dark surf). Honest note: individual curl tubes remain stylized arcs rather than full fluid-sim barrels. | **Done (night glow fixed)** |
| **3** | **Wind, wave height & swell dir as 3 live eased controls (up to `10 m`)** | Added live `uWindDir` (`cos, sin`) rotation across both CPU `displace()` and GPU `offset`/`slope`/`pinch` + `StormSea.setEnvironment({ windSpeed, waveHeight, swellDirection }, easeSec)` (`waveHeight` up to `10 m` trough-to-crest; `.state` unchanged for games!). | Visually decoupled: `3a` renders giant glassy `9.5 m` swells (`0°`) with calm `3 m/s` wind and zero foam; `3b` renders choppy `0.8 m` waves (`90°`) blanketed in `22 m/s` whitecaps. | **Done** |
| **4** | **Wave-driven spray + downward runoff** | Added `ShoreSprayEmitter.setWaveSampler(sea.heightAt)` + `runoff()`. Each rock/quay barrier fires spray plumes strictly when live wave height exceeds threshold AND vertical rise speed `dh/dt > 0.22 m/s`, scaled by impact velocity, followed by downward-sliding whitewater runoff beads. | Zero clock-driven firing when `sampleWave` is wired; plumes fire on incoming wave crests and run down boulders/quay. | **Done** |
| **5** | **Water types (`lagoon`, `openOcean`, `murkyCoast`, `harbour`)** | Added live `WATER_TYPES` presets + uniform RGB `extinction` and `causticGain` nodes in `src/webgpu/water/waterOptics.ts` + `openWater.setWaterType(name)` (zero shader recompile!). | All 4 read unmistakably distinct from the identical camera above water and underwater (`lagoon` crystal turquoise → `openOcean` deep blue → `murkyCoast` turbid olive → `harbour` dark teal). | **Done** |
| **6** | **Light net on things beside the water** | Added `applySideBounceCaustics()` in `src/webgpu/water/waterOptics.ts` and wired it onto the stone quay/boulders (`island`, `2.8 m` reach) and rescue boat hull (`boat`, `1.8 m` reach). | Crisp animated caustics shimmer visibly across the stone quay vertical wall/soffit and lower orange boat hull. | **Done** |
| **7** | **Surfacing water sheet draining before drops** | Added `sheet` (`0..1`) to `LensDropsController` (`0.0–0.72 s` after surfacing): wavy glistening refractive water sheet curtain sweeps downward with a curved meniscus lip before revealing the lingering `~75%` still + `~25%` running droplets. | `t + 0.06 s` shows the wavy refractive curtain lip crossing the top of the frame, clearing cleanly by `t + 0.30–0.58 s` to leave drops behind. | **Done** |
| **8** | **Break up storm ladder foam (`17` & `25 m/s`)** | Replaced straight parallel stripes in `breakerFoam.ts` & `stormSea.ts` with curl-warped incommensurate skewed octaves (`53×7.3` at `+14°` and `117×16.8` at `-19°`) + broad squall patch modulation driven by live `uWindDir`. | `17 m/s` and `25 m/s` sheets show wild, ragged storm lanes with zero regular ladder rungs or cross-hatch striping. | **Done** |
| **9** | **Show boat on `BuoyantHull` + wake waves lifting buoys** | Replaced rail-locked quaternion in `examples/features/open-water/main.ts` with engine `BuoyantHull` driven by throttle, rudder, wind, and wave forces; added `KelvinWakeField.sampleHeight()` bilinear CPU lookup feeding height + slope normal directly into the 8 channel buoys. | Live telemetry across 4 steps (`0.55 s` apart, `state=0.72, 20 kt`): `y: -0.567 → -0.355 → -0.395 → -0.174 m`, `pitch: -0.018 → -0.085 rad`, `roll: -0.042 → +0.034 → +0.012 rad`, `yaw: -0.038 → -0.398 rad`, `speed: 3.79 → 13.95 m/s`. | **Done** |

---

## Real-GPU `1920×1080` WebGPU Benchmark (`Quadro P1000`, `55+` samples)

| Scene / Mode | `OLD` GPU (ms) | `NEW` GPU (ms) | Delta | Limit (`high`) | Draws (`main / refr`) | Tris | Status |
|---|---:|---:|---:|---:|---|---:|---|
| `island` — `sky` (clouds fallback) | 4.37 | **5.47** | **`+1.10`** | `<= +2.50` | `82` (`63 / 19`) | 86,765 | **PASS** |
| `island` — `planar` (`1/3` mirror) | 4.37 | **5.65** | **`+1.28`** | `<= +2.50` | `137` (`63 / 19`) | 120,277 | **PASS** |
| `island` — `ssr` (6-step march) | 4.37 | **5.95** | **`+1.58`** | `<= +2.50` | `138` (`63 / 19`) | 120,389 | **PASS** |
| `sea` (`17 m/s` gale, non-ladder) | 2.92 | **4.56** | **`+1.64`** | `<= +2.50` | `3` (`3 / 0`) | 8,643 | **PASS** |
| `boat` (`BuoyantHull`, wake buoys) | 3.33 | **5.48** | **`+2.15`** | `<= +2.50` | `26` (`26 / 0`) | 32,420 | **PASS** |

*Note:* `island_old_1080` shifted slightly between runs (`3.66 → 4.37 ms`) due to P1000 clock boost; even against the lower `3.66 ms` baseline, `sky` (`+1.81`), `planar` (`+1.99`), and `ssr` (`+2.29`) all stay strictly within `<= +2.50 ms`! `planar` costs only **`+0.18 ms`** over `sky` while `ssr` costs **`+0.48 ms`** over `sky`.
