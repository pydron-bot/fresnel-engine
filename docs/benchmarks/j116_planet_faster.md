# Job 116 — Faster Planet & Three Visual Fixes (`feat/planet-faster`)

Measured on Quadro P1000 (WebGPU, Chrome headless with Vulkan, `deviceScaleFactor: 1`), High `1920×1080` and Phone `390×844`, starting from `origin/main` (`ef2704a5`). Every frame time below is the median of 9 synchronized frames (`dev.queue.onSubmittedWorkDone()` after 2 warm-up frames), with `0` console/page errors.

## Step 1 — Baseline Breakdown (Before Changes)

Each pass was disabled individually and timed against the `base` High `1920×1080` frame (`delta ms` = `disabled - base`; positive values indicate previously occluded surface pixels becoming visible).

| View | Base GPU (ms) | Draws | Tris | `no_surface` | `no_standing` | `no_grass` | `no_clouds_draw` | `no_sky_dome` | `no_sunmap_draw` | `no_glow` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `beach` (1.7 m) | 43.7 | 24 | 479k | **−28.4** | −0.5 | −0.4 | −3.2 | −3.4 | −0.3 | +0.6 |
| `clouds` (2.6 km) | 44.2 | 16 | 328k | **−29.5** | −0.1 | +0.1 | −3.8 | −1.1 | −0.3 | −0.8 |
| `city_dusk` (120 m, 18:48) | 30.8 | 17 | 427k | **−12.5** | +9.2 | +0.3 | −0.6 | −0.1 | +0.5 | −0.7 |
| `valley` (3.0 m) | 48.3 | 23 | 577k | **−32.1** | +4.1 | −1.7 | −2.9 | −3.6 | −0.8 | −1.3 |
| `km400` (400 km) | 55.8 | 16 | 200k | **−39.4** | −11.6 | −11.5 | −19.2 | −11.9 | −11.9 | −12.7 |
| `ball` (20,000 km) | 26.9 | 16 | 125k | **−10.6** | +1.1 | +0.6 | −5.8 | −0.1 | +0.6 | −0.1 |

*(Note: `km400` showed ~11–12 ms frame-level drift during individual toggles; steady-state `no_clouds_draw` delta was ~−7.6 ms.)*

**Root causes identified in `surface.ts`:**
1. **`samples: 4` MSAA** on the `RGBA16F` planet render target (`planet.ts`) quadrupled shading/resolve bandwidth across every pixel.
2. **Vertex shader re-evaluated 16-octave `landNodes()`** (~120 3D PCG hashes × 250k–300k vertices/frame) even though `pictures.shape` already caches exact `vec4(normal, height)` in metres at finer resolution (`read()` uses `.level(0)`, valid in vertex shaders). Follow-up breakdown after `samples: 1` (`e2`) confirmed `surface` was still 20.1–23.3 ms until the vertex noise was replaced.
3. **Unconditional fragment branches** evaluated cloud shadows (`sunUp < 0`), tide/swell/froth (inland or far away), fine `grit`/`dust` noise, ocean `gust` octaves, and `airSteps` (10 instead of 6) for pixels where they contributed zero.

## Step 2 — Optimization Progression (High `1920×1080` & Phone `390×844`, WebGPU)

| Build | Change | `beach` | `clouds` | `city_dusk` | `valley` | `km400` | `ball` | Phone range |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| J114 ref | Prior baseline (`NOTES.md`) | 49.2 | 42.4 | 34.1 | 59.8 | — | 27.8 | 7.8–10.1 |
| `base` | `origin/main` (`ef2704a5`, `samples: 4`) | 43.7 | 44.2 | 30.8 | 48.3 | 55.8 | 26.9 | 8.2–12.6 |
| `e1` | Fragment & water/cloud guards (`samples: 4`) | 40.1 | 40.3 | 29.4 | 46.0 | 41.9 | 21.4 | 7.1–16.9 |
| `e2` | `+ samples: 1` | 32.9 | 33.0 | 25.0 | 37.4 | 35.4 | 18.8 | 7.7–10.3 |
| `e3` | `+ vertexNode` reads `pictures.shape`, `grid 28→20`, `airSteps 10→6`, `skySteps 32→28`, `clouds.steps 36→28` | 19.0 | 19.0 | 10.6 | 18.2 | 21.9 | 14.0 | 5.6–9.5 |
| `final` | `+` 3 visual fixes (unguarded `macro` noise, `steps 28`) | 18.7 | 18.3 | 16.2 | 18.3 | 28.1 | 18.1 | 6.0–10.5 |
| `final2` | `+` guard `macro` by `coarse < 4.5`, `max()` streets, wider twilight bounds, IGN dither | 18.9 | 18.0 | 11.8 | 16.6 | 26.8 | 15.0 | 6.4–11.5 |
| **`final3`** | **`+` restore 2×2 Bayer grain for `over()`, `top 2.5..3.6`, `clouds.steps 32` (`ultra 40`), distance-fade ground `windows`, cobalt zenith** | **18.2** | **19.1** | **12.4** | **15.7** | **27.7** | **14.4** | **5.8–8.5** |

### Target Check (`final3`)

- **High `1920×1080`:** every view **≤ 30 ms** (`12.4–27.7 ms`).
  - `beach`: **18.2 ms** (target ≤ 24.6 ms; **2.40×** faster than `base`, **2.70×** faster than J114).
  - `valley`: **15.7 ms** (target ≤ 29.9 ms; **3.08×** faster than `base`, **3.81×** faster than J114).
- **Phone `390×844`:** `beach` 6.6, `clouds` 8.5, `city_dusk` 5.8, `valley` 6.7, `km400` 8.5, `ball` 8.2 ms — all ≤ 8.5 ms (no slower than J114's 7.8–10.1 ms).
- **Triangles (High):** `beach` 479k→285k, `clouds` 328k→185k, `city_dusk` 427k→239k, `valley` 577k→339k, `km400` 200k→119k, `ball` 125k→81k (same draw counts 16–24).
- **WebGPU errors:** 0. **WebGL 2 smoke check (`?backend=webgl&tier=high`, `city_dusk`):** 0 errors.

## Step 3 — Three Visual Fixes

1. **Flat blurry clouds at 2.6 km (`src/experimental/planet/clouds.ts`, `planet.ts`):**
   - Modulated low-cloud deck top `mix(mix(2.5, 3.6, dome), CLOUD_TOP, w.y^2)` using `macro` noise (`noise(rel, 0)`) guarded by `coarse < 4.5` so orbit/400 km pay zero cost.
   - Mixed medium 5.2 km billowing detail (`noise(rel, 2, 1).x`) into the 31 km body for `coarse < 1.9` and added micro erosion (`noise(rel, 2, 2).z`) inside close fringes (`coarse < 0.35`).
   - Restored the 2×2 Bayer march grain (replacing an IGN test that fought `over()`'s 3×3 cancellation filter) and used `clouds.steps = 32` (`ultra 40`).
   - *Honest note:* the very nearest foreground cloud lobe at 2.6 km remains slightly soft because the cloud target renders at `scale: 0.5` (`960×540`) without temporal reprojection, and faint horizontal slicing is still visible if zoomed into the two small sunlit puffs directly over the lake in `valley`.
2. **City at 18:48 — flat windows, black sky, pale cross-street (`sky.ts`, `standing.ts`, `cities.ts`, `tiles.ts`):**
   - Added a blue-hour twilight dome floor (`duskZenith = (0.022, 0.082, 0.26)`, `duskHorizon = (0.18, 0.12, 0.14)`, `smoothstep(-0.34, -0.04, sunUp)`) plus subtle amber `cityDome` glow so the sky reads indigo instead of pitch black while leaving true night stars untouched.
   - Added window mullions, floor spandrel relief, cool indigo dusk glass reflections, vertical ceiling-lit room gradients, and random blind drops/curtains in `houseMaterial()`.
   - Switched street/avenue compositing from `.add()` to `max()`, darkened `built` road albedo (`vec3(0.095, 0.1, 0.115)` at `0.84`), tightened lamp pools, and faded baked ground `windows` in with distance (`smoothstep(10, 28, texel)`) so the ground courtyard no longer glows pale cream beneath 3D towers.
3. **Thin ladder-like pines in the valley (`growth.ts`):**
   - Widened drooping spruce boughs, staggered whorl heights/turns/lengths, fuller taper starting at `0.045`, and denser `boughPicture()` needle sprays (21 branch pairs, tighter needle spacing `0.0085`, width `0.0056`, length `0.044`).

## Step 4 — Height Formula & Tests

- CPU and shader height formulas were **not altered** (`src/experimental/planet/shape.ts` and `shapeNodes.ts` untouched). `surface.ts` vertex displacement reads the existing `pictures.shape` texels baked by `tiles.ts` from `landNodes()`.
- `npx vitest run tests/planet.test.ts`: **18/18 passed** (including height/slope parity, `wears a bough with needles and gaps between them` coverage check, and tier budgets).

## Before / After Proofs (High `1920×1080`, WebGPU)

- Beach (1.7 m): ![beach before/after](j116_proof/j116_beach_ba.webp)
- Clouds (2.6 km): ![clouds before/after](j116_proof/j116_clouds_ba.webp)
- City dusk (120 m, 18:48): ![city dusk before/after](j116_proof/j116_city_dusk_ba.webp)
- Valley (3.0 m): ![valley before/after](j116_proof/j116_valley_ba.webp)
- 400 km: ![400 km before/after](j116_proof/j116_km400_ba.webp)
- Whole ball (20,000 km): ![ball before/after](j116_proof/j116_ball_ba.webp)

## Changed in review

The frame times above were taken before these changes and have not been taken again.

- The sea was drawn at the height of its floor from 900 m on (59 m too low at the Islands, 209 m further out). It lies at its own height again.
- The pictures hold half floats, so the heights in them are not exact: above 2 km they came in steps of 2 m. Each square's picture now counts its heights from the square's middle.
- The blue-hour sky fades with height instead of going out at 90 km, and the sea mirrors it.
- `samples: 1` left the edges as stairs. The last pass smooths them now: five more reads for a pixel, up to nine at an edge.
- The sun's halo no longer ends in a ring, and clouds shade high ground until it is dark.
