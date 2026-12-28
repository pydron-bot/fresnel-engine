# Night Drive — Job 128b Sedan Rebuild (`feat/night-drive`)

Rebuilt `examples/night-drive/vehicles/heroSedan.ts` from a faithful pure-TypeScript port of the headstart's bicubic B-spline trimmed-surface generator (`headstart/vehicles/{geo,body,details}.py` -> `vehicles/headstart/{cdt2d,geo,sedanBody,sedanDetails,envAndTex}.ts`), with zero Blender/numpy build dependency.

## What Changed

- **Exterior body:** exact `lower_net` + `sculpt` + `green_net` bicubic B-spline patches, curve-trimmed sheet-metal panels with rolled bevelled shut lines & dark gap floors, recessed headlamps (clear lens, dark bucket, LED DRL guide, chrome brow, amber marker, 3 projector optics), recessed taillamps (red lens, dual light-guide bars, reflectors), grille & intake blades with satin surround, brake vents, license plates, rear diffuser, dual oval chrome exhausts, treaded tires (`44×2` shoulder blocks), split 5-spoke alloys, lug nuts, valve stem, vented discs, calipers, wing mirrors with amber strips, pulled handles, fuel door, satin DLO moldings, wipers, flat undertray & arched wheel-well liners. Fixed missing `wheel_R`/`brake_R` mirror copy.
- **Glass & clearcoat paint:** tinted reflective windshield/backlite/side glass with black frit borders and divider bars; `MeshPhysicalNodeMaterial` clearcoat `1.0` over procedural micro-flake normal map reflecting a `PMREMGenerator` environment (soft neutral gray studio or night highway). Added `?paint=midnight|silver|pearl` (Midnight Blue, Metallic Silver, Pearl White).
- **Interior:** rounded dash pad, cluster hood, brushed aluminum inlay, **hairline `2.5 mm` dim ambient strip** (replaced thick neon cyan tube), **removed red 12-o'clock wheel mark**, rounded steering hub with seam ring, thumb button pods, scroll wheels, paddle shifters, turn/wiper stalks, stitched leather shift boot & rounded shifter, rounded frameless center mirror, and sculpted **5-finger hands + thumbs + wrists + shirt cuffs + sleeves** joined cleanly on a single forearm axis.
- **Live mirrors:** rear-facing `PerspectiveCamera` `RenderTarget`s (`256×128` center, `192×128` left/right, `~5 Hz`) on High (pre-warmed during load); metallic sky-tint stand-in on Phone.
- **Road eye, chase, signs & wedge fix:** lowered wheel & raised eye point so `70 mph` and `RPM` gauges clear the rim; added soft cool cluster point light so hands read on I-44; replaced hard-edged pale left wedge in rain chase by gating wet-asphalt specular streaks to lamps ahead (`aheadFade`, `nDotL` fade, cap `0.45`); toned rear tail-lamp wash (`tlx = 3.2`, smooth `exp(-0.32 * dist)`) + gentle hero moonlight/bounce lights so chase view shows sculpted fenders instead of a black cut-out; boosted saturated Type XI diamond-grade retroreflective sheeting so Exit `242` renders crisp bright MUTCD green & white in high beam.

## Quadro P1000 Verification (`0` console errors across all 14 shots)

| View | Resolution / Backend | Hero Tris | Total Tris | Draws | `pipeD` | `maxCommitMs` |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Studio (`midnight`/`silver`/`pearl`, `rear34`, `side`, `headlamp`, `hands`, `interior_*`) | `1280×720` WebGPU | 193,227 | — | — | — | — |
| I-44 W High Beam Eye + Live Mirrors (`road_eye_traffic`) | `1280×720` WebGPU | 193,227 | 263,922 | 194 | 5 | 1.40 |
| High Beam Exit 242 `1/2 MILE` Sign (`road_sign_highbeam`) | `1280×720` WebGPU | 193,227 | 264,330 | 190 | 5 | 1.40 |
| Rain Chase (`road_chase_rain`) | `1280×720` WebGPU | 193,227 | 283,976 | 195 | 7 | 2.70 |
| Phone Eye (`phone_eye`) | `390×844` WebGPU | 113,030 | 143,663 | **155** (≤ 165) | 7 | **0.80** |
| WebGL 2 Rain Chase (`webgl2_chase`) | `1280×720` WebGL 2 | 193,227 | 283,976 | 195 | **0** | 1.60 |

## Honest Self-Assessment (What Still Falls Short)

1. **Desktop hero triangle count (`193k` vs `60–120k` nominal budget):** extra bevel/shoulder-block/seat `RoundedBox` tessellation lifts High above `120k`. Will dial tessellation down to `~115k` during Milestone 2 / after pickup+semi+motorcycle. Phone (`113k` hero, `143.7k` total, `155` draws) stays inside both limits (`≤ 165` draws, `≤ 310k` tris).
2. **Hands:** 5 articulated fingers/thumbs/knuckles/cuffs/sleeves read clearly and are no longer mittens, though they are still smooth stylized capsules rather than scanned photogrammetry hands.
3. **In-drive pipeline delta on WebGPU (`pipeD = 5–7`):** reduced from `44` to `5–7` after pre-warming the mirror pass; a few lazy stream/mirror format variants still compile on the first moving frames (WebGL 2 is `0`).
4. **Rain chase `maxCommitMs` (`2.70 ms`):** slightly over the `2.0 ms` target on initial burst commit while loading; steady-state frames are `0.00–1.40 ms`.
5. **Phone gauge column shroud:** on narrow `390×844`, the top edge of the steering column shroud covers the bottom half of the center `I-44 W` info gap between the dials (both `70 mph` and `2.7 kRPM` remain fully readable).
6. **Live mirror reflection brightness:** reflections of approaching lamps and lane markings read cleanly in the wing and center mirrors, though distant dark unlit trees blend dark at night.

## Proof Images (`docs/benchmarks/j128b_proof/`)

- Side-by-side vs headstart: `sedan_compare_headstart.webp`
- Studio paints & angles: `sedan_midnight_front34.webp`, `sedan_silver_front34.webp`, `sedan_pearl_front34.webp`, `sedan_silver_rear34.webp`, `sedan_silver_side.webp`, `sedan_headlamp_close.webp`
- Interior: `sedan_hands_close.webp`, `sedan_interior_driver.webp`, `sedan_interior_dash.webp`
- Highway: `sedan_road_eye_traffic.webp`, `sedan_road_sign_highbeam.webp`, `sedan_road_chase_rain.webp`, `sedan_phone_eye.webp`, `sedan_webgl2_chase.webp`
