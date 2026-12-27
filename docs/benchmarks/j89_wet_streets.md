# Job 89 — Real Reflections in Wet Streets (`feat/wet-streets`)

Branch: `feat/wet-streets` (branched from `origin/main` `65cd9db9`)  
Hardware: Quadro P1000, Chromium Vulkan WebGPU + WebGL 2, `1280×720` (`deviceScaleFactor: 1`, `?governor=0&gputime=1`).

## Summary

Implements Step 12 of `docs/roadmap/curbside-richer.md` on **WebGPU Ultra only** (`phone`, `low`, `medium`, `high`, and **WebGL 2** keep painted puddles and neon streaks unchanged picture-for-picture):

- **Shared puddle mask (`src/world/puddles.ts`, `examples/curbside-city/island/islandPaving.ts`):** Extracted `evalPuddleMaskNode(worldPosXZ, gutterNode, u, noise)` so colour, glow, SSR reflectivity, and roughness read the exact same mask.
- **Node-based roughness & replace blend (`src/webgpu/post/post.ts`):** `ssrSurfaceValues`/`ssrProgramCacheKey`/`SurfaceSsrNode` accept TSL node graph `userData.ssrRoughness` (`|srr...`) and boolean `userData.ssrReplace` (`|srp`, written into `surf.b`). Composite attenuates painted streets and neon streaks stronger where real SSR hits (`atten = mix(ws, clamp(ws * 1.65, 0, 0.94), sf.b) * sr.a`) and fades smoothly back as `sr.a → 0`.
- **Wet asphalt + rain-ring breakup (`islandPaving.ts`):** Wet asphalt gets torn long reflections (`roughness 0.29–0.43`); pooled puddles get crisp mirror reflections (`0.045`) broken by animated Lagarde rain rings reusing `ubHash` (zero extra textures).
- **Zero dry-street overhead:** Wrapped `reflectivity`/`ssrRoughness` inside `If(islandEnv.wetness.greaterThan(0.005))` and drove `pipeline.setSsr(...)` off `wetness > 0.005` (`RefinedSSRNode.active()` skips tracing completely when dry). Verified **`8.85 ms OFF → 8.31 ms ON`** (`208` vs `208` draws, `40` GPU timestamp samples) — **0.00 ms dry cost** (down from `+0.49 ms` before the early-out).
- **Prewarmed behind loader (`examples/curbside-city/curbsideLook.ts`, `game.ts`):** Added `curbsideRuntimeEffects(ssrOn)` while keeping `CURBSIDE_RUNTIME_EFFECTS` = `['motionBlur']`; **`APP_ERRORS []`, `COMPILE_WARNS []`** (zero play-time compiles).

## Why Ultra Only (Honest High Measurement)

| Config (`1280×720`, WebGPU) | OFF1 (ms) | ON (ms) | OFF2 (ms) | Δ GPU (ms) | Budget | Status |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| City `ultra` night rain (`renderScale: 0.9`) | `12.60` | `14.20` | `12.90` | **`+1.45`** | `<= 3.0` | PASS |
| Low Key `ultra` night rain | `10.23` | `12.09` | `10.40` | **`+1.78`** | `<= 3.0` | PASS |
| Palmera `ultra` night rain | `11.58` | `13.33` | `11.46` | **`+1.81`** | `<= 3.0` | PASS |
| Port Sterling `ultra` night rain | `9.51` | `11.05` | `9.60` | **`+1.49`** | `<= 3.0` | PASS |
| Northridge `ultra` night rain | `10.46` | `11.97` | `10.39` | **`+1.51`** | `<= 3.0` | PASS |
| City `high` night rain (`renderScale: 1.0`, measured before Ultra-only gate) | `12.43` | `15.10` | `12.62` | **`+2.58`** | `<= 1.5` | OVER (left OFF) |
| City `high` dusk rain (measured before Ultra-only gate) | `12.77` | `15.08` | `12.90` | **`+2.24`** | `<= 1.5` | OVER (left OFF) |
| City `high` day wet (measured before Ultra-only gate) | `11.45` | `13.77` | `11.52` | **`+2.28`** | `<= 1.5` | OVER (left OFF) |
| City `ultra` dry day (after `wetness > 0.005` early-out) | `8.85` | `8.31` | — | **`0.00`** | `~0.0` | PASS |
| City `phone` WebGPU night rain (guard) | — | `5.75` | — | — | `ssr: false` | PASS (`104` draws) |
| City `high` WebGL 2 night rain (guard) | — | `21.39` | — | — | `ssr: false` | PASS |

Because `high` runs at `renderScale: 1.0` (`+2.24` to `+2.58 ms` > `1.5 ms` budget) while `ultra` runs at `renderScale: 0.9` (`+1.45` to `+1.81 ms` < `3.0 ms` budget), `wetSsrForTier(t)` is gated strictly to **WebGPU `ultra` only**.

## Visual Proof Sheets

- [j89_5towns_ultra.webp](j89_proof/j89_5towns_ultra.webp): All five towns at night in rain (`OFF` vs `ON`). Neon signs (`LUNA`), glass hotels (Palmera), booth/crane (Port Sterling), mountain peaks (Northridge), palms, crosswalks, and red tail lights reflect crisply in puddles with zero double-vision streaks.
- [j89_high_moods_and_guards.webp](j89_proof/j89_high_moods_and_guards.webp): City `high` night rain, dusk rain, and daytime wet puddles (captured before gating High off), plus `phone` WebGPU and `high` WebGL 2 untouched guards.
- [j89_moving_sequence.webp](j89_proof/j89_moving_sequence.webp): 6-frame moving chase sequence on `ultra` and `high` showing zero crawling, zero swimming, and smooth fade as vehicles enter/leave view. *(Note: slight white headlight bloom haze near oncoming trucks in City matches existing `OFF` frames.)*

## Unit Tests

- `npx vitest run tests/wetGround.test.ts tests/curbsideDryRoads.test.ts tests/curbsideGradeWiring.test.ts`: **3 files, 21/21 passed**.
  Updated `tests/curbsideGradeWiring.test.ts` to assert Step 12 invariants (`CURBSIDE_RUNTIME_EFFECTS` unchanged, `phone`/WebGL 2 keep `ssr: false`, `wetSsrForTier` strictly WebGPU `ultra`, prewarmed before `setSsr`).
