# Job 353 — Real Strand Hair v2 (`feat/strand-hair-2`)

Clean-room elastic-rod guide simulation, GPU-driven ribbon interpolation, dual-melanin Beer-Lambert pigmentation, dual-lobe R/TRT satin sheen (`HairLightingModel extends FurLightingModel`), and screen-space soft hair self-shadowing built on `origin/feat/strand-hair` (`56556b46d`) merged with `origin/main` (`ffb845afe`).

No external page or unlicensed hair code was consulted or copied. No existing games were modified. `src/experimental/fur/light.ts` is untouched.

## What Was Built

- **Guide simulation (`src/experimental/strandHair/sim.ts`):**
  - 220 elastic-rod guides × 16 segments in pure TypeScript (zero Three.js or DOM dependencies).
  - Per-guide rest curves encode wave amplitude/wavelength, crown whorl swirl, front/crown layering, coils, or ponytail gathering through the elastic tie ring (per-guide `tieSeg` from curved skull arc vs tail length).
  - Fixed `1/120` s substeps (capped at 6/frame), Verlet integration with speed clamping, oil cohesion between same-lock neighbors + slight charge repulsion, head-local ellipsoid and face keep-out rotation (matching `examples/studio-person/mesh.ts` exact pivot `xyz(0, 590, 1170)` so fast head turns never clip the skull), neck/throat/chest/shoulder capsules, and 3-iter PBD distance constraints (`2, 2, 6` sweeps).
  - Rest-sleep settling damper (`stillSubsteps >= 90` ramps damping smoothly when head/wind are idle; wakes immediately on any head move or wind input). Reaches `sleeping = true` with **`0` substeps, `0.00 ms` CPU, and `0` GPU texture uploads** at rest.
- **GPU ribbon mesh (`src/experimental/strandHair/builder.ts`):**
  - Budgets: **Ultra** `19,600` body + `340` flyaways (`12` segs), **High** `9,640` body + `340` flyaways (`10` segs), **Phone** `2,550` body + `240` flyaways (`2,790 <= 3,000`, `6` segs), **far locks** `64` (`6` segs).
  - 3-nearest-guide barycentric scalp interpolation in the vertex shader from `t = 0` (`16 × 220` `RGBA32F` DataTexture = `56.3 KB`, uploaded only while awake), 2-tap smoothstep-Hermite interpolation along the 16 simulated nodes (universal on WebGPU and WebGL 2 without requiring `float32-filterable`).
  - Camera-facing billboard ribbons with root and tip taper (`0.28 → 1.0 → 0.14`), cylindrical edge darkening (`vCross`), minimum 1 px screen-space width floor with coverage fade when subpixel, and `300–400` flyaways grouped in families of ~5.
  - Hair-fine base half-widths (`0.28–0.44 mm` on High, `0.80×` Ultra, `2.55×` Phone).
  - Smooth far handover (`setLodDistance(dist, 3.5, 5.5)`) fading back to Chestnut's sculpted `Chestnut waves` locks (verified at `4.5 m` blend and `6.0 m` full old hair).
- **Dual-melanin pigment & lighting (`src/experimental/strandHair/types.ts`, `hairLight.ts`):**
  - One Beer-Lambert formula `melaninToLinearRgb(eu, pheo, depth)` drives black, dark brown, chestnut, auburn, red, blonde, and silver, with darker roots (`1.36×`), lighter tips (`0.88×`), deeper inner layer darkening/warming (`+0.46×`), and per-hair variation.
  - `HairLightingModel extends FurLightingModel`: narrow uncolored root-shifted R lobe (`-0.11`), wide melanin-colored tip-shifted TRT lobe (`+0.18`), per-hair cuticle tilt, toned-down TT rim, and Beer-Lambert self-shadow transmission.
  - `createHairDepthShadowPass(256)` (`RGBA16F` view depth + hair mask) with a 4-tap jittered soft depth walk (~16 px) inside a TSL `Fn()` on High/Ultra (`0` extra passes/textures on Phone; cheap depth-in-hair Beer-Lambert term runs on all tiers).
- **7 numeric presets:** `loose`, `short`, `tied_high`, `tied_low`, `curly`, `coily`, `cropped`.
- **Showcase (`examples/studio-person/` & `examples/features/strand-hair/`):**
  - Restored `examples/studio-person/` from `origin/main` (keeps `tests/studioCast.test.ts` `20/20` green) and fitted strand hair onto Chestnut directly from `head.ts`'s `scalp(s, y, back)` surface (fixing the `1.75 cm` ellipsoid offset from earlier guesses) with `Brows` separating eyebrows from the painted ear-seam `Roots` patch.
  - `examples/features/strand-hair/` verified on WebGPU (`long`, `curly`) and WebGL 2 (`long`).

## Quadro P1000 Measurements (`nvidia / pascal`, `FRESNEL_GPU=1 xvfb-run -a`)

Batched 24 frames per single `queue.onSubmittedWorkDone()` fence to remove Chromium per-frame IPC latency. **Note:** A desktop Quadro P1000 is **not** an iPhone or mobile GPU.

| Config | Viewport / Dist | Hair Tris | Strands | Tex / Geo | Base GPU | Total GPU | **Hair GPU** | CPU (med) | Sleeping |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| `high_1m_rest` | `1024²` / `1 m` (85 mm) | `179,640` | `9,980` | `56 KB` / `20.5 MB` | `3.42 ms` | `7.63 ms` | **`4.21 ms`** | **`0.00 ms`** | `true` |
| `high_1m_wind` | `1024²` / `1 m` (85 mm) | `179,640` | `9,980` | `56 KB` / `20.5 MB` | `3.75 ms` | `8.23 ms` | **`4.48 ms`** | `5.9 ms` | `false` |
| `high_1m_noshadow` | `1024²` / `1 m` (85 mm) | `179,640` | `9,980` | `56 KB` / `20.5 MB` | `3.61 ms` | `8.02 ms` | **`4.41 ms`** | **`0.00 ms`** | `true` |
| `high_2m_rest` | `1024²` / `2 m` (85 mm) | `179,640` | `9,980` | `56 KB` / `20.5 MB` | `2.79 ms` | `4.87 ms` | **`2.08 ms`** | **`0.00 ms`** | `true` |
| `high_3m_rest` | `1024²` / `3 m` (85 mm) | `179,640` | `9,980` | `56 KB` / `20.5 MB` | `2.85 ms` | `3.93 ms` | **`1.07 ms`** | **`0.00 ms`** | `true` |
| `ultra_1m_rest` | `1024²` / `1 m` (85 mm) | `438,680` | `19,940` | `56 KB` / `49.3 MB` | `3.48 ms` | `9.45 ms` | **`5.97 ms`** | **`0.00 ms`** | `true` |
| `phone_1m_rest` | `800²` / `1 m` (85 mm) | `27,900` | `2,790` | `56 KB` / `3.4 MB` | `1.79 ms` | `2.91 ms` | **`1.13 ms`** | **`0.00 ms`** | `true` |
| `phone_1m_wind` | `800²` / `1 m` (85 mm) | `27,900` | `2,790` | `56 KB` / `3.4 MB` | `2.51 ms` | `3.54 ms` | **`1.03 ms`** | `5.9 ms` | `false` |
| `high_1m_rest_webgl` | `1024²` / `1 m` WebGL 2 | `179,640` | `9,980` | `56 KB` / `20.5 MB` | *(async)* | *(async)* | *(no fence)* | **`0.00 ms`** | `true` |

- **Zero console errors** across all 27 gallery shots (`WebGPU` + `WebGL 2` + `Phone` + `Ultra` + `4.5 m` / `6.0 m` handover) and both motion clips. `feature_curly_webgpu` and `feature_webgl` had `0` errors (`feature_webgpu` logged 1 benign 404 resource request).
- **Phone pipelines:** `0` extra render passes, `0` extra shadow textures; cheap depth-in-hair shading compiles inside the same material node path with zero mid-play phone pipelines.
- **CPU progression:** active wind sim dropped from `15.7 ms` → `8.58 ms` (`Math.sqrt`) → `4.95–5.9 ms` (inlined quaternion & scalar collider locals). Rest cost is **`0.00 ms`** when asleep.
- **Budget goal note (`< 1.5 ms` at 1 m High):** met on **Phone (`1.03–1.13 ms`)** and **High at 3 m (`1.07 ms`)**, **not yet met** at extreme `85 mm` telephoto `1 m` `1024²` macro portrait High (**`4.21 ms`**, where hair fills ~40% of the viewport with ~8× overlapping ribbon overdraw). A tighter macro frame requires hair depth pre-pass, half-res/deep-opacity shadows, or compute culling rather than shrinking strand counts.

## Honest Critique — What Is Still Worse Than a Photograph

1. **Hairline edge transition:** In `loose_close`, `curly_close`, and `coily_close`, the forehead root line is noticeably sharper and more uniform than real hair; photographs have tapered translucent baby hairs breaking up the skin transition.
2. **Silhouette volume & bounce on `loose` / `curly`:** Front views still read slightly flat-pressed beside the cheeks and straight near the crown compared to sculpted layered waves in a photograph. Needs real strand-clump ribbon ribbons / curl cohesion rather than uniform radial flare.
3. **Neck/throat stray wisps:** Thin vertical strands still cross in front of the throat on `loose_front`, `blonde_sun`, `phone_loose`, and `webgl_loose` where side curtains wrap toward the jaw collider; capsules need a proper mandible/clavicle collision mesh.
4. **Crown part gap & `tied_high` crown peak:** Small matte scalp patches remain visible at the top-back crest of `loose_back`/`curly_back` and at the occipital back of `coily_back`; `tied_high` spikes upward along the top crest above the forehead and lacks smooth combed-group flow lines across the temples.
5. **Coily close-up texture:** From front/side/back `coily` avoids a helmet look, but at 1600 px close-up individual curls still look slightly frizzy/wire-edged rather than springy grouped S-coil locks, and the lower occipital back shows sparse parting gaps.
6. **Macro close-up GPU & vertex memory:** `4.21 ms` at `85 mm` `1 m` High (`1024²`) exceeds the `< 1.5 ms` target, and `20.5 MB` (High) / `49.3 MB` (Ultra) vertex buffers should be packed to half-float or pulled from a storage buffer before putting many characters on screen.
7. **Stretch on `tied_low`, `coily`, and `cropped` + feature-page forehead fit:** Analytic collider clearance causes higher rest stretch on `tied_low` (`0.38`), `coily` (`0.29`), and `cropped` (`2.07` on Chestnut's tight crop collider) than on `loose` (`0.0075`), `curly` (`0.018`), and `tied_high` (`0.014`). On the older `examples/features/strand-hair/` `measured-body` character, the forehead hairline still clips slightly inside the skin mesh compared to the earlier `HEAD_PIVOT` default (`j353_feature_page.jpg`).

## Proof Artifacts (`docs/proof/j353/`)

- `j353_compare_loose_curly.jpg` — old locks beside `loose` and `curly` (front, side, back, close; 1600 px source captures).
- `j353_compare_coily_tied.jpg` — `coily` and `tied_high` (front, side, back, close; 1600 px source captures).
- `j353_more_presets.jpg` — `short`, `tied_low`, `cropped`, `phone` (`2,790`), `blonde` melanin in sun, `WebGL 2`, `4.5 m` blend, `6.0 m` handover.
- `j353_clip_wind.jpg` — 6 s wind-gust strip (9 sampled frames).
- `j353_clip_turn.jpg` — 6 s fast head-turn strip (`±52°`, 9 sampled frames, exact `HEAD_PIVOT` tracking with zero bald crown clipping).
- `j353_feature_page.jpg` — `examples/features/strand-hair/` on WebGPU (`long`, `curly`) and WebGL 2 (`long`).
- `j353_bench.json`, `j353_feature_check.json`.

*(Note: 6 s motion proofs are saved as high-clarity contact strips because `ffmpeg` / Python `cv2` / `PIL` are not installed on this host.)*

## Verification

- `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck`: PASS
- `vitest run tests/strandHair.test.ts tests/fur.test.ts tests/furFox.test.ts tests/studioCast.test.ts tests/apiSurface.test.ts`: PASS (`66/66`, `scripts/api/api.json` updated via `npm run api`).
- Real Quadro P1000 (`nvidia / pascal`): gallery, benchmarks, motion strips, and feature page checks complete.
