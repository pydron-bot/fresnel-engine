# Baked Light Trial — Job 79 Report (`feat/baked-light`)

> The page, its scene and its file have changed since; [the guide](../roadmap/baked-light.md) says how it is now. The estimate for a whole town was never tried.

- **Branch:** `feat/baked-light` (branched from `origin/main` @ `65cd9db9`, `9.0.0-rc.84`; **not merged** into `main`)
- **Hardware:** NVIDIA Quadro P1000 (Pascal, driver `580.196.07`), Chrome 153, real Vulkan WebGPU + WebGL 2
- **Console hygiene:** `0` errors and `0` warnings across all `15` frames and `5` GPU benchmarks
- **Unit tests:** `vitest run tests/bakedLight.test.ts` — `4/4` passed (`582 ms`); `tsc --noEmit` — `0` errors
- **Determinism ("same scene, same bytes"):** `scripts/bake-light.mjs` ran twice independently on `examples/features/baked-light/trial-scene.json` (`1,650.8 ms` / `1,511.0 ms`), producing byte-identical SHA-256: **`8bb84ee0b85e3934bd7f7759d30c816d40848d6db5b1ca54818bc4ec087044b7`**
- **Trial file:** `examples/public/assets/baked/j79_trial.fblt` (`256×128` RGBA8 atlas + `128×64` bleed tint + `290` probes, `55` masked solid)
- **Showcase page:** `examples/features/baked-light/index.html` (same scene, same lights, toggle `baked=on|off`, `time=noon|dusk|night`, `blackout=0|1`, `probes=0|1`)

## Verdict: **GO on Format A** (single packed `RGBA8` atlas + solid-masked probes) · **NO-GO on Format B** (`4×RGB` lightmaps)

A full Palmera town (`palmera.json`: **`131` lots = `257,133 m²`**, **`7` piers = `20,198 m²`**, **`15` skyway/bridge/pier spans = `97,451 m²`** → **`374,782 m²` total built surfaces**, `204` lamps) **comfortably fits under both the `3 MB` download and `8 MB` VRAM limits** using **Format A**:

| Format (Palmera full-town estimate from measured `j79_trial.fblt` ratios) | Texel density | VRAM (chip) | Download (gzip-9) | Download (brotli-11) | Extra reads / draws | Limits (`<= 3 MB` dl / `<= 8 MB` VRAM) |
|---|---:|---:|---:|---:|---|---|
| **Trial file (`j79_trial.fblt`, room + bridge-3)** | ~0.18 m | `0.15 MB` raw | **`0.048 MB`** | **`0.033 MB`** | `1 / 0` | Measured actual |
| **Format A (`1024×1024` RGBA8 + `64×8×48` probes)** | `0.60 m` | **`4.19 MB`** | **`1.41 MB`** | **`0.99 MB`** | **`1 / 0`** | **PASS** (2–3× headroom!) |
| Format A + `512²` RGB bleed tint | `0.60 m` | **`4.94 MB`** | **`1.52 MB`** | ~`1.07 MB` | `2 / 0` | Exceeds 1-read limit (optional Ultra) |
| Format A (`2048×1024` RGBA8 + probes) | `0.42 m` | `8.19 MB` | `2.74 MB` | `1.91 MB` | `1 / 0` | Slightly over `8 MB` VRAM (Desktop/Ultra) |
| Format B (`4 × 1024×1024` full-RGB layers + probes) | `0.60 m` | **`16.19 MB`** | **`5.41 MB`** | ~`3.7 MB` | `4 / 0` | **FAIL** (2× over VRAM & over 3 MB dl) |

*Measured compression ratios from `j79_trial.fblt`:* `atlasGzipRatio = 0.333` (`131,072 → 43,665 B`), `atlasBrotliRatio = 0.230` (`30,183 B`), `tintGzip = 3,466 B` (`0.141×` of `24,576 B`).

## How Format A Handles Day Cycle, Blackouts & Zero Leaks

- **1 single `RGBA8` texture read per surface (`uv1`), 0 extra draws:**
  - `R` = sky visibility (multiplies live `skyColor`)
  - `G` = high/noon bounced sunlight (multiplies live `sunColor * noonWeight`)
  - `B` = low/dusk bounced sunlight (multiplies live `sunColor * duskWeight`)
  - `A` = lamp irradiance (multiplies live `lampColor * lampOn` — **blackout simply sets `lampOn = 0`** with zero shader recompile!)
- **Leak isolation & solid probe masking:** Real rays trace walls, floors, ceilings, bridge piers, and the concrete `bridge-3` deck (`51 × 21 m`, `y ∈ [4.2, 5.2]`). Above-deck (`py`) and under-deck (`ny`) use separate UV charts. Probes inside solid geometry (`55 / 290` in the trial) are flagged `solid = 1` and excluded from trilinear interpolation so bright top-deck sky never leaks down onto cars underneath.

## Real-GPU Benchmarks (Quadro P1000, `timestamp-query`)

| Config | `BAKED OFF` (ms) | `BAKED ON` (ms) | Delta (ms) | p95 (`ON`, ms) | Extra draws |
|---|---:|---:|---:|---:|---:|
| `1920×1080` WebGPU `high` (Palmera bridge, dusk) | 2.270 | **2.268** | **`~0.00`** | 2.560 | **0** |
| `1280×720` WebGPU `phone` (Palmera bridge, dusk) | 0.925 | **0.922** | **`~0.00`** | 1.211 | **0** |
| `1920×1080` WebGL 2 `high` (Palmera bridge, dusk) | — | **2.324** | — | 2.567 | **0** |

## Proof Sheets (`docs/benchmarks/j79_proof/`)

- [j79_room_compare.webp](./j79_proof/j79_room_compare.webp) — Furnished lab room across **Noon, Dusk, Night** (`OFF` vs `BAKED ON`): flat black ceiling/corners vs warm indirect bounce + lamp layer lighting the person via the 3D probe grid.
- [j79_bridge_compare.webp](./j79_proof/j79_bridge_compare.webp) — Palmera `bridge-3` underside across **Noon, Dusk, Night** (`OFF` vs `BAKED ON`), **Night Blackout (`lamps = 0`)**, and **3D probe grid** (`bridge_probes.png`).
- [j79_room_blackout.webp](./j79_proof/j79_room_blackout.webp) — Room Night **Lamps ON** vs **BLACKOUT** (same scene, zero recompile).

## Honest Caveats Found in the Trial

- Only the primary chart faces (room floor/ceiling/walls/table-top, bridge deck top/underside, canal ground below) carried `uv1` lightmaps in `trial-scene.json`; secondary meshes (red rug, table sides, person's head, pier inner faces) stayed unbaked and appear dark at night. A full Studio baker must auto-unwrap `uv1` for all static geometry.
- Minor 1-texel seam line shows along the room ceiling/wall edge because chart rects lacked `2 px` gutter dilation/bleed padding.
- In `bridge_probes.png`, probes flagged `solid = 1` sit inside the concrete deck slab so the red marker spheres are hidden inside the mesh while valid air probes show above and below the deck.
- Format A stores **scalar** indirect bounce terms (multiplied by live sun/sky/lamp colors and surface albedo), not full multi-bounce RGB hue bleed; adding a `512²` bleed tint costs `+0.75 MB` VRAM and `+0.11 MB` gzip but adds a 2nd texture read (so keep optional for Desktop/Ultra).
- Next steps (outside this trial): Web Worker + resumable chunked baking in Studio, automatic `uv1` packing with `2 px` dilation, GPU 3D texture lookup for probe grids, and doors/damage probe fallback.
