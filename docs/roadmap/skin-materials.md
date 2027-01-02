# Job 399 · Multi-Material Skin Micro-Detail & Static Prop Depth (`feat/skin-materials`)

Built from `origin/main` (`7dca0a081`, release 124). **Off by default everywhere, zero game files touched, zero vertex layout changes, and zero shipped-shader drift.**

## What was built (`src/materials/`)

- **Part A — Fine detail for each material (`applySkinMicroDetail`, `tileSheet.ts`, `weightMap.ts`):**
  - Shared deterministic seamless **4×2 tile atlas** (`1024×512` RGBA8, `256×256` per tile): `knit`, `canvas`, `leather`, `skin_pores`, `short_fur`, `worn_wood`, `cast_iron`, `brushed_metal`. Packed `(nx, ny, roughnessDelta, height)`. Periodic border-to-interior gradient ratio: `0.82–1.42` across all 8 tiles (`knit` `1.00`, `canvas` `1.01`, `leather` `0.99`, `worn_wood` `1.02`).
  - Normalized **512×512 RGBA weight map** (`buildWeightMap` + `WEIGHT_CLASSIFIERS.{robot,worker,animal,forklift,boat}`): channels sum to `255` per texel.
  - Physical UV-to-metres scaling (`estimateMetersPerUvUnit`) so tile size in metres stays consistent across UV islands.
  - Runtime TSL patch on existing `MeshStandardMaterial` / `MeshStandardNodeMaterial` (`normalNode` + `roughnessNode` only): **Reoriented Normal Mapping (RNM)** over the model's existing normal map, uniform derivatives computed outside divergent `If()` with explicit `.level(lod)` inset atlas fetches (zero mip bleed, zero WGSL uniformity errors), smooth fade between `1.2 m` and `4.5 m` (skipping all 4 tile fetches beyond `fadeEndMeters`), **zero extra vertex attributes / pipelines / materials / passes**.
  - **Phone bake path (`bakeMicroDetailIntoNormalMap`)**: bakes RNM detail + nudged ORM roughness directly into a `2048×2048` texture offline or once at load — zero shader cost on phones.
- **Part B — Parallax depth for rigid things (`applyDeepPropRelief`):**
  - Reuses the cotangent-frame 10-step POM + midpoint refine + 4-step grazing self-shadowing from `src/experimental/deepSurfaces/` directly over a prop's own GLB textures and Poisson-integrated height map (`deriveHeightFromNormalMap` / `buildPropHeightTexture`).
  - **Refuses `THREE.SkinnedMesh`** (no swimming skin on people/animals), **skipped on `tier: 'phone'`**, **zero vertex layout changes** (`dFdx`/`dFdy` cotangent basis).
  - Grazing silhouette taper (`smoothstep(0.36, 0.72, |N·V|)`) with conservative depths (`0.009` boat, `0.007` forklift) prevents UV-island edge tearing on sharp forklift corners and cylindrical boat fenders.
- **Runnable example & docs:** `examples/features/skin-materials/{index.html,main.ts}`, registered in `vite.config.ts`, documented in `docs/materials-skin.md`.

## Visual inspection (`docs/proof/j399/`, Quadro P1000 WebGPU `pascal`, low side sunlight, `0` errors / `0` `pipeline creation failed`)

- **`j399_fishing-boat.jpg` (`m/UV = 2.94`, rigid):** At `0.6 m`, `Normal detail` sharpens wood fibers along the white strake and `With depth` adds crisp recessed plank-groove darkening and AO. Grazing fade eliminated the earlier fender-bottom black crack at `3.0 m`. **From `3.0 m`:** `As it is` vs `Normal detail` is barely distinguishable; `With depth` shows a mild shading-contrast shift and tighter crease occlusion under the blue rubbing strake.
- **`j399_forklift.jpg` (`m/UV = 0.59`, rigid):** At `0.6 m`, `Normal detail` adds clear pebbled cast-iron/powder-coat texture on the painted yellow body; `With depth` deepens the fender-to-hood step edge without seam tearing. **From `3.0 m`:** `Normal detail` is very subtle; `With depth` noticeably sharpens dark tire sidewall micro-contrast and deepens shadow creases. The Voronoi pattern reads slightly large on the inner vertical face at `0.6 m` due to the prop's non-uniform UV projection.
- **`j399_dock-robot.jpg` (`m/UV = 2.09`, skinned):** At `0.6 m`, `Normal detail` cleanly separates pebbled `cast_iron` orange armor plates from directional `brushed_metal` streaks on the bare steel waist ribs and shoulder cylinders. **From `3.0 m`:** practically identical to `As it is` (faded cleanly, zero shimmer).
- **`j399_dock-worker.jpg` (`m/UV = 1.71`, skinned):** At `0.6 m`, `Normal detail` reveals crisp plain-weave `canvas` cross-hatching across the vest and reflective bands plus vertical `knit` wool ribbing on the navy sweater hem and cuffs. **From `3.0 m`:** barely visible on the full-body frame.
- **`j399_harbor-dog.jpg` (`m/UV = 1.24`, skinned):** At `0.6 m`, `Normal detail` brings out directional combed `short_fur` across the golden coat and cream legs plus pebbled `leather` on the red collar. **From `3.0 m`:** indistinguishable from `As it is`.

## Quadro P1000 timings & JS heap (`docs/proof/j399/j399_metrics.json`, `39/39` rows, `0` errors / `0` `pf`)

| Model | High WebGPU `base` | High WebGPU `detail` | High WebGPU `depth` | High WebGL 2 `base / detail / depth` | Phone WebGPU `base / baked(2048)` | Phone WebGL 2 `base` |
| --- | --- | --- | --- | --- | --- | --- |
| `fishing-boat` | `1.4 / 2.2 ms` (`38.8 MB`) | `1.6 / 1.8 ms` (`80.9 MB`) | `1.5 / 2.1 ms` (`29.7 MB`) | `1.2 / 1.9 / 1.7 ms` | `1.4 / 1.5 ms` (`34.4 / 69.0 MB`) | `1.5 ms` |
| `forklift` | `1.8 / 2.2 ms` (`50.6 MB`) | `1.8 / 2.0 ms` (`38.8 MB`) | `1.8 / 2.0 ms` (`60.3 MB`) | `0.9 / 1.2 / 1.0 ms` | `1.1 / 1.0 ms` (`29.7 / 66.2 MB`) | `1.0 ms` |
| `dock-robot` | `1.6 / 2.6 ms` (`34.4 MB`) | `1.7 / 2.0 ms` (`24.9 MB`) | — (skinned) | `0.4 / 0.4 / — ms` | `0.9 / 1.4 ms` (`32.3 / 69.7 MB`) | `0.4 ms` |
| `dock-worker` | `1.7 / 2.5 ms` (`23.5 MB`) | `1.7 / 2.0 ms` (`27.7 MB`) | — (skinned) | `0.5 / 0.4 / — ms` | `0.8 / 1.4 ms` (`36.0 / 67.2 MB`) | `0.4 ms` |
| `harbor-dog` | `1.6 / 2.3 ms` (`24.9 MB`) | `1.6 / 3.3 ms` (`22.9 MB`) | — (skinned) | `1.0 / 0.8 / — ms` | `1.2 / 1.1 ms` (`29.5 / 69.3 MB`) | `0.9 ms` |

(Median / p95 frame times; `baked` heap reflects retaining the CPU-generated `2048×2048` normal+ORM arrays in memory during live baking — offline baking keeps runtime JS heap flat.)

## Shader book check (`vite.curbside.config.ts` + `curbside-shader-book.mjs --check --one`)

`SHADER_BOOK_RC=0` — **all 7 Curbside towns match `phone.json` 100% unchanged:**
- `city`: `122 of 122`
- `palmera`: `112 of 112`
- `lowkey`: `102 of 102`
- `sterling`: `112 of 112`
- `northridge`: `104 of 104`
- `northpass`: `113 of 113`
- `testlake`: `100 of 100`
