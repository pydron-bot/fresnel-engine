# One Set of Shaders for All Towns — Measured Study (Job 341)

Branch: `feat/one-shader-set` (from `origin/wip/release-119-merge` @ `28bbfe37c`).

> **Hardware note:** All pipeline compile times and trial renders were measured on a **Quadro P1000** (`nvidia / pascal`, Linux Vulkan WebGPU via `FRESNEL_GPU=1 xvfb-run -a`, `--disable-gpu-shader-disk-cache`, after an `85.3 ms` warm-up pipeline) and WebGL 2. **A Quadro P1000 is not an iPhone.** Nothing in Curbside is changed or switched on by default.

## 1. Current phone shader book (`examples/public/assets/curbside/shaders/phone.json`)

- **Total pipelines in book:** `313` across `14` levels (`7` towns × `float32-filterable` + `~no-float32-filterable`).
- **Union across the 7 towns (`float32-filterable`):** **`202` pipelines**, **`3,074,526` WGSL chars**.
- **Shared by all 7 towns:** **`81` pipelines**, **`669,119` WGSL chars** (`21.8%` of code).
- **Town-specific:** **`121` pipelines**, **`2,405,407` WGSL chars** (`78.2%` of code).
- *(Every town has identical counts with and without `float32-filterable` in this book.)*

| Town | Pipelines (f32 / no-f32) | Unique to this town only |
| --- | ---: | ---: |
| `city` | `122 / 122` | `30` |
| `sterling` | `110 / 110` | `13` |
| `palmera` | `112 / 112` | `17` |
| `lowkey` | `102 / 102` | `4` |
| `northridge` | `104 / 104` | `7` |
| `northpass` | `113 / 113` | `12` |
| `testlake` | `100 / 100` | `7` |

### Pairwise shared pipelines (`7 × 7`, `float32-filterable`)

| | `city` | `sterling` | `palmera` | `lowkey` | `northridge` | `northpass` | `testlake` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **`city`** | `122` | `90` | `89` | `89` | `85` | `88` | `83` |
| **`sterling`** | `90` | `110` | `92` | `92` | `90` | `91` | `89` |
| **`palmera`** | `89` | `92` | `112` | `91` | `88` | `92` | `86` |
| **`lowkey`** | `89` | `92` | `91` | `102` | `88` | `90` | `92` |
| **`northridge`** | `85` | `90` | `88` | `88` | `104` | `96` | `86` |
| **`northpass`** | `88` | `91` | `92` | `90` | `96` | `113` | `87` |
| **`testlake`** | `83` | `89` | `86` | `92` | `86` | `87` | `100` |

## 2. Why the `121` non-universal pipelines differ

Measured across the `121` pipelines not shared by all 7 towns (`phone.json` statement-level diff):

- **Hardcoded atlas / map bounds written into WGSL**
  - `tree_impostor` (`75, 189, 221, 266, 289` — `5` pipelines, `83,405` chars): `189` (`sterling, palmera`), `221` (`lowkey, testlake`), `266` (`northridge`), and `289` (`northpass`) differ by **one single statement**: `atlas.step` (`1/9`, `1/12`, `1/15`, `1/18`) and `atlas.cell` baked as literals in `src/webgpu/foliage/foliageField.ts:758-761`. (`city` `75` additionally has a different uniform bind slot order.)
  - `mountainLand` (`224 [lowkey]` `30,416 B` vs `305 [testlake]` `30,407 B`): differ by **one single statement**: `vec2(minX, minZ)` & `vec2(cols * CANOPY_CELL, rows * CANOPY_CELL)` baked into `examples/curbside-city/island/mountainLand.ts:86`.
- **Compile-time `if` feature switches in the sky dome (`sky.ts`, `7` pipelines, `texture_3d`)**
  - `85 [city]`, `244 [sterling]`, `225 [lowkey]`, `192 [palmera]`, `268 [northridge]`, `291 [northpass]`, `306 [testlake]`: `own?.show === 'reef-dusk'`, `own?.show === 'meteors'`, `own?.show === 'aurora'`, `own?.dark`, and `own?.skyline?.chimneys` (`vec3(1, 0.09, 0.025)` beacon at `sky.ts:480`). `85` vs `244` vs `225` differ by only 1–2 statements.
- **Road & paving variants (`road_paveGlow`, `8` pipelines, `354,642` chars; `island_lines`, `9` pipelines, `264,715` chars)**
  - `81, 82, 83` (`city`), `241` (`sterling`), `195` (`palmera`), `222` (`lowkey, testlake`), `271` (`northridge`), `293` (`northpass`) each compile different combinations of `texture_2d` bindings (`7..10` maps), district pavement modes (`streets`/`walks`/`decks`), and road marking branches (`islLine`).
- **World-noise PBR & material layout variations (`large_worldNoise_pbr` `11`, `med_worldNoise` `32`, `other` `46`, `tiny_unlit_depth` `10`)**
  - Feature flags present across the `121` non-universal pipelines: `shadow` (`57`), `alphaTest` (`26`), `cullDiff` (`23`), `blend` (`17`), `frontFace` (`14`), `wet` (`8`), `tex3d` (`7`). `fog` (`0` separate `fog` token diffs — Three.js fog uniformized cleanly where used).

## 3. Uniformization table (real P1000 5× median cold compile timings)

Representative `createRenderPipelineAsync` 5× median times on Quadro P1000 (`docs/proof/j341/j341_compile.json`):

| What becomes a uniform | Kinds saved (pipelines) | Chars saved (frag + vert) | P1000 compile s saved | Per-frame cost | Trial status |
| --- | ---: | ---: | ---: | --- | --- |
| **`FoliageField` impostor `atlas.step` + `atlas.cell`** (`189, 221, 266, 289 → 1`) | **`3`** (`4 → 1`; `4` w/ layout fix for `75`) | `~49,652` | **`0.67 s`** (`~222 ms × 3`) | Negligible (`2` uniform reads/impostor frag; `< 0.01 ms`) | **TRIALED (#1)** |
| **`Canopy.at()` map bounds `uRect`** (`224, 305 → 1`) | **`1`** (`2 → 1`) | `~32,991` | **`0.44 s`** (`424–457 ms`) | Negligible (`1` `vec4` uniform sub/div) | **TRIALED (#2)** |
| **`createIslandSky` `reef-dusk` / `meteors` flags** (`85, 225, 306 → 1`; `+1` w/ chimney beacon `244`) | **`2–3`** (`3 → 1`, up to `6` w/ aurora/dark) | `~18,946–56,000` | **`0.22 s`** (up to **`0.67 s`** all 7 towns) | Negligible (`2` multiplies + 1 trig/noise expr on sky dome pixels) | **TRIALED (#3)** |
| **Skyline `chimneys` beacon + `aurora` + `dark` flags** (`sky.ts`) | `3–4` | `~37,000` | `~0.35–0.45 s` (`~112 ms` ea) | Low (gated by `uNight > 0` / uniform branch on sky dome) | Recommended next |
| **`island_lines` marking/world-rect uniforms** (`9 → 2–3`) | `6–7` | `~190,000` | `~2.5–3.0 s` (`424.5 ms` ea) | Low–medium (shared road shader with branch/mask uniforms) | Needs design |
| **`road_paveGlow` fixed texture slot + district flags** (`8 → 1–2`) | `6–7` | `~300,000` | `~4.0–5.1 s` (`454–989 ms` ea) | Medium (10 fixed samplers vs 7–10 today; watch phone ALU/regs!) | High value, higher risk |
| **`large_worldNoise_pbr` & `med_worldNoise` slot canonicalization** (`43 → ~12`) | `~30` | `~700,000` | `~11–14 s` (`367–466 ms` ea) | Low–medium (fixed bind group layout + optional mask uniforms) | Biggest total win |
| **Material PSO canonicalization (`cull`, `blend`, `alphaTest`, `vertexColors`)** | `~12–20` | `~80,000` | `~1.0–2.5 s` (`49–367 ms` ea) | Zero to low (trade `alphaTest` / `vColor` for constant `1`) | Medium priority |

## 4. Three cheapest trials — pixel-identical proof (default `false`, nothing switched on)

1. **`src/webgpu/foliage/foliageField.ts`:** added optional `uniformAtlas?: boolean` (default `false`) to emit `uAtlasStep` (`vec2`) and `uAtlasCell` (`float`).
2. **`examples/curbside-city/island/mountainLand.ts`:** added `uRect` (`vec4`) and optional `uniformBounds = false` parameter on `Canopy.at(xz, uniformBounds)`.
3. **`examples/curbside-city/island/sky.ts`:** added optional `sharedSky?: boolean` (default `false`) on `IslandSkyExtras` to gate `reef-dusk` and `meteors` via `uReefOn` / `uMeteorsOn`.

### Verification (`docs/proof/j341/j341_trials_identical.jpg`, `docs/proof/j341/j341_trial_results.json`)

| Trial | `stdev` (non-blank check) | WebGPU (`nvidia / pascal`) `maxDiff` / `diffPx` | WebGL 2 `maxDiff` / `diffPx` |
| --- | ---: | --- | --- |
| `impostor-atlas` | `61.9` | **`0 / 255`** (`0` px) | **`0 / 255`** (`0` px) |
| `canopy-rect` | `75.6` | **`0 / 255`** (`0` px) | **`0 / 255`** (`0` px) |
| `sky-lowkey-reef-dusk` | `37.5` | **`0 / 255`** (`0` px) | **`0 / 255`** (`0` px) |
| `sky-testlake-meteors` | `28.3` | **`0 / 255`** (`0` px) | **`0 / 255`** (`0` px) |

*(WebGPU logged 1 unrelated `404` on favicon in the temp harness; WebGL 2 logged `0` errors.)*

**Stopping here per instructions ("Report before going further").** Recommended next step if approved: enable these 3 options behind a town-wide flag, add `chimneys`/`aurora`/`dark` uniforms in `sky.ts`, and rebuild `phone.json` once to confirm the `~1.5 s` P1000 savings and `~6–8` fewer unique pipelines across the 7 towns before tackling `road_paveGlow` / `worldNoise` canonicalization.
