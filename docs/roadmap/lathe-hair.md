# Job 417 · Alpha-Cutout Hair & Beard Cards (`feat/lathe-hair-1`)

Procedural hair/beard card generator: `scripts/lathe/hair.py` (written from first principles — zero external code, textures, or pictures).

## Implementation
- Estimates 2D strand-flow direction from painted albedo + normal map via luminance structure tensor, projected into the skull tangent frame with gravity droop and edge feathering (`du2 = u2[:, 0] - u0[:, 0]` typo fixed so real strand flow activates!).
- Generates ONE `512×512` RGBA WebP atlas with 8 tapered wavy lock columns tinted from the character's hair median band (`p30–p82`, rejecting dark nape & specular outliers), **RGB dilated into every `alpha=0` texel** (`alphaMode: "MASK"`, `alphaCutoff: 0.48`, no blending -> **zero bright-sky halos**).
- Builds 3-segment curved ribbon cards (`6 tris/card`, `<= 6,000` tris total), exact same 5 vertex attrs as `body` (`POSITION`, `NORMAL`, `TEXCOORD_0`, `JOINTS_0`, `WEIGHTS_0`), smooth outward spherical normals, `extras.hideAtMeters = 8.0`, optional `hair_back`/`hair_left`/`hair_right` swing bones.

## Root-Cause Fix (WIP → Final)
- The WIP build had inverted card winding (`cross(side, d3) = cross(ns × d3, d3) = -ns`), causing `doubleSided: true` in WebGPU to flip normals inward onto `-vn` (creating dark charcoal patches on `fisherman`'s silver crown and bright sky-lit gray flecks on `police-officer`'s black bun!).
- Fixing the 2-char winding order (`[b0, b2, b1]`, `[b1, b2, b3]`), matching tones from a tight outlier-filtered median band (`p30–p82`), removing random column jitter, and fading all 4 card margins smoothly to `alpha=0` eliminated 100% of the blotches across front, back, side, `50°`, and `82°` overhead views.

## Second Pass Refinements (per `8960266d3`)
- **`police-officer`:** kept completely untouched (clean soft outline, zero halo against `#eaf4ff`).
- **`crane-operator` (`mode=braid`, `650` cards / `3,900t`, `hair_back` swing bone):** temple and overhead (`|x - head.x| > 52 mm` or `y > top - 82 mm`) cards halved in length (`0.50×`) and tightened flush (`loft = 0.4–1.2 mm`). All spikes at temples and `82° Overhead` are gone.
- **`fisherman` (`--outline-only`, NO beard cards, `380` cards / `2,280t`):** removed all beard cards and sampled only hair-outline roots (`< 22 mm` from hairline) using silver/white crown quantiles (`p40–p92`). **Honest recommendation: leave `fisherman` plain** — the outline cards are far cleaner than v1, but faint pale/dark speckles remain at the nape (`WITH · Back`) and part line (`WITH · 50° Above`), so the plain carved head still reads cleaner overall.

## Quadro P1000 WebGPU Proofs (`docs/proof/j417/`, 120 frames, `errs: []`)

| Character | Cards / Tris | Swing bones | `p50` (off → on) | `p95` (off → on) | Mean / FPS (off → on) |
| --- | ---: | --- | --- | --- | --- |
| `fisherman` *(recommend plain)* | `380 / 2,280` | `[]` | `2.5 → 2.4 ms` | `4.9 → 6.0 ms` | `2.77 → 2.92 ms` (`360.7 → 342.6 fps`) |
| `crane-operator` | `650 / 3,900` | `['hair_back']` | `2.0 → 2.2 ms` | `5.1 → 5.7 ms` | `2.37 → 2.91 ms` (`422.5 → 344.1 fps`) |
| `police-officer` | `520 / 3,120` | `[]` | `2.0 → 2.2 ms` | `4.8 → 5.1 ms` | `2.31 → 2.55 ms` (`432.4 → 391.5 fps`) |

- `fisherman_hair_compare.png`: Front, Back, Side, `50° Above`, `82° Overhead` (without vs outline-only).
- `braid_and_sky_halo.png`: `crane-operator` braid (`Front`, `Back`, `50°`, `82°`) + `police-officer` short hair & bun against bright `#eaf4ff` sky (`Front`, `Back`, `3/4 Rim`, `50°`) — **zero sky halo**.

## Honest Notes
- Recommend leaving **`fisherman` plain** (without cards), keeping **`police-officer`** and **`crane-operator`**.
- `courier` rebuild on `#0000e6` is running now; hair-card pass follows once packed.
