# Shader Tier-Change Stalls Fix — Before vs. After Report (`ext/stall-shaders`)

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

**Environment:** NVIDIA Quadro P1000 (Pascal, Vulkan via ANGLE), Chromium under `xvfb-run` at `1280×720`, `dist-demo/` built with `--sourcemap`.  
**Scenario:** City map (`?map=city&tier=high&view=chase`), click the HUD `Phone` pill, record Chrome CDP `Tracing` + `500 µs` V8 `Profiler` until `2.0 s` after `pipeline.tier === 'phone' && pipeline.isApplying === false`.  
**Trimmed summaries (< 100 KB):** `docs/stall-shaders/summary-webgpu.json`, `docs/stall-shaders/summary-webgl.json`.

---

## Root Causes & Changes

1. **Exponential TSL DAG explosion in `puddleOverlayNode` (`src/world/puddles.ts`):**
   - `puddle`, `w`, `cell`, `at`, `t`, `dVec`, `dLen`, `rippleRing`, `ripSlope`, `pN`, `pv`, and `pFres` lacked `.toVar()`, causing Three.js `NodeBuilder._getChildren()` to traverse the ripple/Fresnel sub-graph exponentially (~120× duplication).
   - Added `.toVar()` on all reused intermediates and extracted `puddleRippleFn` and `puddleSpecFn` as laid-out `TSL.Fn`s (`fePuddleRipple`, `fePuddleSpec`).
2. **Laid-out shared world-light & noise helpers (`src/world/worldLight.ts`, `src/world/lampStreaks.ts`):**
   - Extracted `worldNoiseUvFn` (`feWorldNoiseUv`, `.setLayout`) so every `worldNoise(p)` / `ubNoise(p)` call builds 3 TSL nodes instead of 16.
   - Merged the duplicate `lampOut(h.xy)` / `lampOut(h.zw)` loops in `streetLight` into one loop, and extracted `sirenTermFn`, `sirenShadeFn`, `blastTermFn`, and `lampGlintFn` as laid-out `TSL.Fn`s.
3. **Eliminated dead & duplicated sub-graphs in `curbside-island-ground` (`examples/curbside-city/island/cityGround.ts`, `islandGround.ts`):**
   - Replaced `cityYardColour`'s call to all 5 branches of `cityLot(..., float(0), ...)` with the direct 4-line `paved` (`kind === 0`) expression.
   - Restructured `islandGround.ts` so `landOnly` is instantiated once instead of twice (inland + shore).
4. **Split monolithic paving & city-zone shaders (`examples/curbside-city/island/islandPaving.ts`, `pavingNative.ts`, `cityGround.ts`, `islandLook.ts`):**
   - Split `island-paving` into multi-material draw groups preserving exact bottom-up primitive order: `curbside-paving-walks` (sidewalks/pads), `curbside-paving-streets` (City streets/junctions with merged base asphalt and native WGSL/GLSL pure-math helpers in `pavingNative.ts`), and `curbside-paving-decks` (non-city roads/causeways/decks, with `hasMedian` guarding `islandGrass` so maps without boulevard medians don't compile it).
   - Split `curbside-city-zones` (`cityGround.ts`) into `curbside-zones-park` and `curbside-zones-paved`.

---

## Before vs. After (Quadro P1000, High → Phone)

### WebGPU

| Metric | `6.14.0` (`docs/tier-freeze-fix`) | **`ext/stall-shaders`** | Delta |
|---|---:|---:|---:|
| **Longest main-thread task** | `1,366.9 ms` | **`173.7 ms`** | **`-87.3%`** |
| **Tasks `> 250 ms`** | `2` (`656.0 ms`, `1,366.9 ms`) | **`0`** | **Target `< 250 ms` met** |
| **Longest `rAF` gap** | `1,349.9 ms` | **`166.7 ms`** | **`-87.7%`** |
| **Total click → done time** | `6,474.1 ms` | **`4,671.4 ms`** | **`-27.8%`** |
| **Startup loading-screen prewarm** | `19,626.2 ms` | **`16,561.2 ms`** | **`-15.6%` (`-3.1 s`)** |

### WebGL 2

| Metric | `6.14.0` (`docs/tier-freeze-fix`) | **`ext/stall-shaders`** | Delta |
|---|---:|---:|---:|
| **Longest main-thread task** | `1,578.0 ms` | **`234.3 ms`** | **`-85.2%`** |
| **Tasks `> 250 ms`** | `2` (`734.2 ms`, `1,578.0 ms`) | **`0`** | **Target `< 250 ms` met** |
| **Longest `rAF` gap** | `1,566.6 ms` | **`216.6 ms`** | **`-86.2%`** |
| **Total click → done time** | `7,722.5 ms` | **`6,215.8 ms`** | **`-19.5%`** |
| **Startup loading-screen prewarm** | `24,792.3 ms` | **`22,869.8 ms`** | **`-7.8%` (`-1.9 s`)** |

---

## Visual Parity Check (4 Spots × Day / Night / Rain)

Captured 12 matched `1280×720` Vulkan WebGPU renders before (`6.14.0`) and after (`ext/stall-shaders`) across `city-street`, `city-shore`, `lowkey-beach`, and `northridge-road` at day (`13:00`, clear), night (`22:30`, clear), and rain (`21:30`, rain).

- Static ground, paving, crosswalks, double-yellow lines, kerbs, sidewalks, puddles, Lagarde ripple rings, neon reflections, and lamp streaks are visually identical across all 12 pairs (small `mean 2–6 / 255` residual in full-frame diffs comes only from live animated clouds, falling rain streaks, and unpaused ambient traffic).
- Side-by-side reference frames saved in `docs/stall-shaders/city-street-{day,rain}-{before,after}.png`.
