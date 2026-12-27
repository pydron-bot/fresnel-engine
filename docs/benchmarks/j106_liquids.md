# Job 106 — Liquids Round 3 (Water Only)

Branch: `feat/liquids`
GPU: Quadro P1000 (Vulkan / ANGLE), headless Chromium WebGPU
Verification: `tests/liquids.test.ts` (`4/4`), `tests/apiSurface.test.ts` (`12/12`), `pipelinesCreatedOnSwitch: 0`, `TOTAL_ERRS: 0 []`

## Step 1: Intermediate Pass Inspection (Before Any Number Changes)

Inspecting the Round 2 SSFR pipeline one pass at a time immediately exposed every root cause:

- [depth_raw](./j106_proof/j106_diag_depth_raw.webp): dam-break physics itself was healthy and energetic, but `pad` kept water back from the glass and corner-pinned particles splatted as `~9 cm` diameter spheres.
- [depth_smooth](./j106_proof/j106_diag_depth_smooth.webp): at `42%` resolution, 1 bilateral pass left large stair-step silhouettes and pinned corner orbs untouched.
- [thickness](./j106_proof/j106_diag_thickness.webp): saturated completely to pure white across the basin floor and lit pinned corner particles as bright white balls (`foam = 1`).
- [normal](./j106_proof/j106_diag_normal.webp): nearest-pixel `textureLoad` over low-res depth produced severe topographic contour steps and flat purple wall facets.

## Step 2: Hybrid MLS-MPM Height-Field Water Mesh (`src/experimental/liquids/waterMesh.ts`)

1. **Smooth sheet flush to all 4 glass panes:** Extracts a live `nx × nz` height & breaking-wave foam field straight from `gridBuf` (`extractHeight` + 2 separable 7-tap Gaussian passes, `0.04–0.05 ms`), stretched cleanly across the interior glass panes with 4 outward-wound cross-section volume skirts and a razor-thin translucent aqua meniscus rim.
2. **Volume & crystal blue-green optics:** Increased dam-break volume (`44%` wide × `0.90 m` wall + `0.24 m` base pool, `pVol = 0.0255`, `stiffness = 112`) so settled water holds ~1/3 basin height. Replaced the dark brown floor inside the tank with a pale limestone tile slab (`kind = 4`) and calibrated Beer-Lambert absorption (`[2.15, 0.36, 0.16]`) + scatter (`[0.025, 0.42, 0.58]`) so water reads clear blue-green, never olive.
3. **Zero white balls / pinpoint spray:** Foam is rendered procedurally as fine lacy dissolving flecks along wave crests and glass edges. Detached airborne particles (`y > hHere + 0.075`, excluded from corners) render as crisp `1–2.5 px` glistening spray drops (`r = 0.0020–0.0034 m`).
4. **Zero mirrored floaters:** Both `waterMeshFrag` and SSFR `compositeFrag` now gate refracted `sceneTex` reads on `bgDepth >= waterDepth - 0.015`, preventing ducks and balls above the waterline from mirroring underneath.
5. **Sunlit room backdrop & framing:** Fixed inward triangle winding on the 5 backdrop shell walls in `geometry.ts` (previously back-face culled to the flat clear colour), revealing the paned sunroom window with blurred green garden, sky, and floating oak shelf with ceramic vessels. Raised bokeh DOF threshold (`depth > 50.0`) so portrait phone distance never blurs the tank itself. Camera set to `camDist = 2.48` (aspect-scaled for portrait phones).
6. **Zero compiles on switch:** All hybrid water pipelines compile once at init; Honey, Slime, Snow, and Sand continue using the existing SSFR pipeline untouched (`pipelinesCreatedOnSwitch: 0`).

## P1000 GPU Timings (WebGPU)

| Config | Particles / Grid | Sim (ms) | Surface (ms) | Composite/Blit (ms) | Total (ms) | Errors |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| High (`1920×1080`) | `65,536` / `56×34×34` | 1.94 | **0.04** | 0.33 | **4.54** | 0 |
| Ultra (`1920×1080`) | `163,840` / `72×42×44` | 7.65 | **0.06** | 0.34 | **10.10** | 0 |
| Phone (`390×844`) | `16,384` / `40×24×25` | 0.55 | **0.03** | 0.06 | **1.85** | 0 |

*(Round 2 High `surfaceMs` was `1.94 ms`, now `0.04 ms` — ~48× faster.)*

## Opening 4 Seconds — 8 Half-Second Pictures (`1920×1080`, High, WebGPU)

The breaking wave is clearly visible in all 8 of 8 frames:

- `0.0 s`: [j106_wave_0.webp](./j106_proof/j106_wave_0.webp)
- `0.5 s`: [j106_wave_1.webp](./j106_proof/j106_wave_1.webp)
- `1.0 s`: [j106_wave_2.webp](./j106_proof/j106_wave_2.webp)
- `1.5 s`: [j106_wave_3.webp](./j106_proof/j106_wave_3.webp)
- `2.0 s`: [j106_wave_4.webp](./j106_proof/j106_wave_4.webp)
- `2.5 s`: [j106_wave_5.webp](./j106_proof/j106_wave_5.webp)
- `3.0 s`: [j106_wave_6.webp](./j106_proof/j106_wave_6.webp)
- `3.5 s`: [j106_wave_7.webp](./j106_proof/j106_wave_7.webp)

## Settled Floaters, Phone & Ultra Proof

- **Settled water (~1/3 full, duck floating, ball submerged, zero mirroring):** [j106_water_settled.webp](./j106_proof/j106_water_settled.webp)
- **Phone (`390×844`):** [j106_phone.webp](./j106_proof/j106_phone.webp)
- **Ultra (`1920×1080`):** [j106_ultra.webp](./j106_proof/j106_ultra.webp)

## Honest Assessment

Water now looks like real clear aquarium water on WebGPU — smooth to the glass, vibrant blue-green, dramatic 4-second crashing dam wave, fine 1–2 px spray, zero corner snowballs, zero mirrored ducks/balls, warm sunlit room behind it, and `4.5 ms` total at `1080p` High. Ready to open the Liquids showcase.
