# Job 425 · Eight Port Sterling Pieces (`feat/lathe-pieces-1`)

Source drawings: `origin/feat/lathe-drawings-5` @ `ab604ffde`.
Builder: `scripts/lathe/pieces_425.py` (WebP-compressed glTF 2.0, `EXT_texture_webp`, exact dimensions aligned to `examples/curbside-city/sterling.ts`).
Never replaces models inside Curbside — proofs only, for owner review.

## Outputs (`docs/proof/j425/glb/`, total 1.54 MB / 3,296 tris)

| Piece | Size | Tris | Mats | Nodes / Pivots | Notes |
| --- | ---: | ---: | ---: | --- | --- |
| `container.glb` | 264.1 KB | 140 | 1 | `container` | 20 ft ISO `6.06 × 2.84 × 2.44 m`; corrugated steel normal maps + proud locking bars |
| `parcel.glb` | 300.2 KB | 12 | 1 | `parcel` | `0.54 × 0.37 × 0.43 m`; kraft fiber normal strength toned to `0.28`; fits cleanly inside `delivery-truck` bay |
| `barrier.glb` | 160.9 KB | 388 | 1 | `barrier` | `2.00 × 1.00 × 0.62 m`; red/white board, 4 hex bolts, chamfered bases, galvanized posts & caps |
| `bus-stop.glb` | 30.2 KB | 300 | 2 (`glass`) | `bus-stop` | `3.96 × 2.70 × 1.92 m`; tinted `alphaMode: "BLEND"` glass, steel frame, slatted wood bench |
| `doors.glb` | 159.8 KB | 144 | 1 | `door` | `0.88 × 2.12 × 0.055 m`; painted white outer, galvanized inner, hinge pivot axis `X=0` (`Y` rotation) |
| `brooms.glb` | 208.8 KB | 288 | 1 | `broom` | `0.82 × 0.50 × 0.82 m`; un-flared trapezoid bristle band (zero blue bleed), hub + spindle, spin axis `Y` |
| `delivery-truck.glb` | 185.1 KB | 948 | 2 (`glass`) | `delivery-truck`, `wheel_{fl,fr,rl,rr}`, `door_{l,r}` | `2.52 × 2.70 × 5.90 m`; hollow cargo bay (`1.98 × 1.86 × 3.86 m`), painted front grille/headlights, riveted sides, rear taillights bumper, cropped wheel rims & treaded tires |
| `sweeper.glb` | 232.5 KB | 1,032 | 2 (`glass`) | `sweeper`, `wheel_{fl,fr,rl,rr}`, `broom_{l,r}`, `mirror_{l,r}` | `2.10 × 2.40 × 3.60 m`; painted louvered rear hopper & slatted side vents, headlights/work lamps, beacon, wiper, interior seat/wheel, rotary brooms, cropped wheel rims & treads |

## Proof Sheets (`docs/proof/j425/`)

Rendered on NVIDIA Quadro P1000 (`vendor: "nvidia", arch: "pascal", fallback: false`, WebGPU, `errs: []`):
- `pieces_1_4.jpg` — `container`, `parcel`, `barrier`, `bus-stop` (4 orthographic elevations: drawing left, model right)
- `pieces_5_8.jpg` — `doors`, `brooms`, `delivery-truck`, `sweeper` (4 orthographic elevations: drawing left, model right)
- `port_sterling_group.jpg` — all 8 pieces together, with `parcel` seated cleanly inside `delivery-truck`'s hollow rear cargo bay

## Honest Notes & Minor Defects
- v1 leaked cobalt blue fringes on `barrier`, `brooms` (large wedges across bristles), and `delivery-truck` cheeks; fixed via border-connected blue keying, 2 px erosion, rim despill, and scanline trapezoid un-flaring on `brooms`.
- `delivery-truck` lower cab door initially repeated the side window; fixed by cropping `cab_side_l/r` from `v0=0.505`.
- Minor remaining nits: `barrier` side base UV stretches the front handle recess onto the top cap; `brooms` bristle lines curve slightly across the cone due to horizontal scanline un-flaring; `sweeper` front view shows flat rear cab glass corners.
