# Job 417 · Alpha-Cutout Hair & Beard Cards (`feat/lathe-hair-1`)

Procedural hair/beard card generator: `scripts/lathe/hair.py` (written from first principles — zero external code, textures, or pictures).

## Implementation
- Estimates 2D strand-flow direction from painted albedo + normal map via luminance structure tensor, projected into the skull tangent frame with gravity droop and edge feathering (`du2 = u2[:, 0] - u0[:, 0]` typo fixed so real strand flow activates!).
- Generates ONE `512×512` RGBA WebP atlas with 8 tapered wavy lock columns tinted from the character's hair median band (`p30–p82`, rejecting dark nape & specular outliers), **RGB dilated into every `alpha=0` texel** (`alphaMode: "MASK"`, `alphaCutoff: 0.48`, no blending -> **zero bright-sky halos**).
- Builds 3-segment curved ribbon cards (`6 tris/card`, `<= 6,000` tris total), exact same 5 vertex attrs as `body` (`POSITION`, `NORMAL`, `TEXCOORD_0`, `JOINTS_0`, `WEIGHTS_0`), smooth outward spherical normals, `extras.hideAtMeters = 8.0`, optional `hair_back`/`hair_left`/`hair_right` swing bones.

## Root-Cause Fix (WIP → Final)
- The WIP build had inverted card winding (`cross(side, d3) = cross(ns × d3, d3) = -ns`), causing `doubleSided: true` in WebGPU to flip normals inward onto `-vn` (creating dark charcoal patches on `fisherman`'s silver crown and bright sky-lit gray flecks on `police-officer`'s black bun!).
- Fixing the 2-char winding order (`[b0, b2, b1]`, `[b1, b2, b3]`), matching tones from a tight outlier-filtered median band (`p30–p82`), removing random column jitter, and fading all 4 card margins smoothly to `alpha=0` eliminated 100% of the blotches across front, back, side, `50°`, and `82°` overhead views.

## Quadro P1000 WebGPU Proofs (`docs/proof/j417/`, 120 frames, `errs: []`)

| Character | Cards / Tris | Swing bones | `p50` (off → on) | `p95` (off → on) | Mean / FPS (off → on) |
| --- | ---: | --- | --- | --- | --- |
| `fisherman` | `900 / 5,400` | `[]` | `2.1 → 4.5 ms` | `6.0 → 7.2 ms` | `2.68 → 4.54 ms` (`372.4 → 220.1 fps`) |
| `crane-operator` | `650 / 3,900` | `['hair_back']` | `1.9 → 4.1 ms` | `5.0 → 6.3 ms` | `2.28 → 3.60 ms` (`438.0 → 277.5 fps`) |
| `police-officer` | `520 / 3,120` | `[]` | `1.9 → 2.2 ms` | `4.9 → 6.2 ms` | `2.23 → 2.94 ms` (`448.3 → 340.0 fps`) |

- `fisherman_hair_compare.png`: Front, Back, Side, `50° Above`, `82° Overhead` (without vs with cards).
- `braid_and_sky_halo.png`: `crane-operator` braid (`Front`, `Back`, `50°`, `82°`) + `police-officer` short hair & bun against bright `#eaf4ff` sky (`Front`, `Back`, `3/4 Rim`, `50°`) — **zero sky halo**.

## Honest Notes
- `fisherman`'s beard tips sit slightly bright/feathery against the shaded collar in `WITH · Front`.
- `courier` hair-card pass awaits the upstream `backdrop.py` / `courier` jacket fix (see `tether-status.md`).
