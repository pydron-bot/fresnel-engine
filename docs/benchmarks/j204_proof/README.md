# Job 204 — Pattern-drafted clothes (A), pixel-coverage Marschner hair (B), side-by-side page (C)

Page: `examples/person-wardrobe/index.html` (branch `feat/person-wardrobe`, branched from `origin/feat/studio-person-2` @ `8cbe59c2` / 70 E).  
`examples/studio-person/` is untouched. All code is newly written in TypeScript from the general method described in `ndr3svt/humanLab` (`air-realism-living-body`, Apache 2.0); no Human Lab code, `anatomy.bin`, `flesh.bin`, CMU motion file, images, or character looks were used.

## Outfits & pipeline

1. **Denim jacket · striped T-shirt · trousers (`denim-jacket`)** — indigo denim jacket (yoke, trucker front/back seams, chest flap pockets, angled welt hand pockets, cuffs, waistband, shirt collar, brass shank buttons, amber contrast topstitching) over a Breton yarn-dyed striped cotton jersey tee and slate-charcoal cotton twill straight trousers (fly stitch, slant front pockets, back welt pockets with buttons, belt loops).
2. **Knit cardigan · plain top · knee-length skirt (`knit-cardigan`)** — terracotta chunky knit cardigan (ribbed front button placket, cuffs, hem band, patch pockets, 5 wood buttons & buttonholes) over an ivory plain top and charcoal-navy A-line knee-length skirt (pre-fluted cone wrap settled into vertical drapes, bare legs underneath, subtle runtime hem sway).
3. **Long wool coat · sweater · jeans (`wool-coat`)** — camel brushed-wool overcoat (notched lapels, stand collar, flap hip pockets, 3 horn buttons, center back seam + walking vent slit, gentle runtime hem sway) over a slate-pine chunky knit sweater and deep-indigo 5-pocket jeans (scoop pockets, copper rivets, J-stitch fly, yoke, pointed back patch pockets with arcuate stitching, worn thigh/knee/seam fades).

Every garment is drafted from flat 2D pattern panels matched to her bare body (`bodyModel.ts`), sewn across paired seams, and **XPBD-settled offline** (`bake.mjs`, `xpbdSettle.ts`: warp/weft/bias constraints, bending, bare-body SDF + limb side-guards, Layer 1 colliding over settled Layer 0 shell). The baker writes compact binary meshes, smooth bone weights, baked compression/AO, solid merged buttons/rivets oriented to settled normals, and `0.30 cm/texel` SDF trim atlases (`assets/*.bin` + `assets/*-detail.png`). Only coat/skirt hems receive a small cheap runtime sine sway (`0.8 cm` walk / `1.6 cm` run). No cloth or hair solver runs on the phone.

## Hair (204 B)

Starts from her exact `70 E` chestnut bob silhouette (`examples/studio-person/hair.ts`). Adds:
- `fwidth`-aware pixel-coverage edge softening using the studio feather alpha mask (no tip stipple).
- Karis (2016) approximation to Marschner `R` / `TT` / `TRT` fiber shading using per-vertex lock tangents (`TT` strictly gated to backlit directions).
- Soft alpha-blended 3D hairline wisps following her exact `scalp()` hairline edge along the center part and temples (no hair painted onto skin).

## Real Quadro P1000 measurements (`WebGPU` + `WebGL 2`)

Measured with hardware Vulkan Chromium (`xvfb-run -a`). `errors: []`, `warnings: []`, **`compiledAfterStart: 0`** on both backends.

| Outfit / Tier | Cloth tris | Hw tris | Skin+Shoes tris | Whole woman draws | Whole woman tris | WebGPU P1000 median render ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Present (`70 E`) Phone | — | — | — | 10 | 23,995 | — |
| Present (`70 E`) High | — | — | — | 10 | 130,251 | — |
| `denim-jacket` Phone | 4,800 | 288 | 1,052 | **12** (≤12) | **23,919** (≤45k) | **1.2 ms** |
| `denim-jacket` High | 15,552 | 432 | 1,776 | 12 | 114,843 | 1.5 ms |
| `knit-cardigan` Phone | 3,408 | 120 | 1,436 | **12** (≤12) | **22,743** (≤45k) | **1.0 ms** |
| `knit-cardigan` High | 11,128 | 180 | 2,896 | 12 | 111,287 | 1.4 ms |
| `wool-coat` Phone | 5,496 | 192 | 1,052 | **12** (≤12) | **24,519** (≤45k) | **1.0 ms** |
| `wool-coat` High | 17,536 | 288 | 1,776 | 12 | 116,683 | 2.0 ms |
| `15 m` LOD (all outfits) | — | — | — | **2** (≤4) | **667** (Present: 1,477) | — |
| `40 m` LOD (all outfits) | — | — | — | **2** (≤4) | **423** (Present: 1,135) | — |

Post-settle max seam separation across all panels: `denim-jacket 7.37 mm`, `knit-cardigan 7.25 mm`, `wool-coat 7.62 mm`.  
Asset sizes: `denim-jacket.bin 1.9 MB` + `35 KB` PNG, `knit-cardigan.bin 1.5 MB` + `9 KB` PNG, `wool-coat.bin 2.1 MB` + `26 KB` PNG (contains both High & Phone + 15 m & 40 m LODs).

## Proof captures (left = Present `70 E`, right = New)

| View | Capture |
| --- | --- |
| Outfit 1 · Front / Three-quarter / Side / Back (High, Day, WebGPU) | ![](webgpu-o1-high-front-day.png) ![](webgpu-o1-high-three-day.png) ![](webgpu-o1-high-side-day.png) ![](webgpu-o1-high-back-day.png) |
| Outfit 1 · Walk (Phone, Evening, WebGPU) | ![](webgpu-o1-phone-walk-evening.png) |
| Outfit 2 · Front / Back (High, Day, WebGPU) | ![](webgpu-o2-high-front-day.png) ![](webgpu-o2-high-back-day.png) |
| Outfit 2 · Walk (Phone, Night, WebGPU) & Evening (Phone, WebGL 2) | ![](webgpu-o2-phone-walk-night.png) ![](webgl-o2-phone-front-evening.png) |
| Outfit 3 · Front / Back (High, Day, WebGPU) | ![](webgpu-o3-high-front-day.png) ![](webgpu-o3-high-back-day.png) |
| Outfit 3 · Walk (Phone, Evening, WebGPU) & Night (Phone, WebGL 2) | ![](webgpu-o3-phone-walk-evening.png) ![](webgl-o3-phone-front-night.png) |
| Distant LODs (`15 m` & `40 m`, WebGPU) | ![](webgpu-o3-high-lod15.png) ![](webgpu-o1-phone-lod40.png) |
| Hairline & Marschner sheen `0.5 m` (Day & Evening, WebGPU) | ![](webgpu-hair-head-day.png) ![](webgpu-hair-head-evening.png) |

## What is better vs what is not

- **Better:** real multi-layer garments with distinct collars/lapels/plackets/yokes/pockets/vents/topstitching/buttons/rivets instead of tight painted tubes; crisp pattern-space weaves & Breton stripes bending cleanly across seams; Phone meets ≤ 12 draws and ≤ 45k tris (~23–24.5k) at 1.0–1.2 ms on P1000 with 0 pipelines compiled after start; Marschner `R/TT/TRT` hair lighting & soft alpha-blended hairline wisps look noticeably more natural in `0.5 m` daylight and evening close-ups than flat `70 E` locks; 15 m / 40 m LODs cut triangles in half while keeping outfit silhouettes readable.
- **Not yet perfected:**
  - Walking in Outfit 3 (`wool-coat`) still lets the right jeans thigh briefly poke through `coat_frontR` mid-stride (needs either a runtime thigh pushout or split lower-front coat flap flare).
  - Outfit 2 (`knit-cardigan`) shows mild chunky-rib stepping/moiré on upper sleeves at Phone resolution, and the knee-length skirt billows outward on the rear-left side during the stride from hip/thigh cross-weights.
  - Outfit 1 (`denim-jacket`) shows a sliver of the striped tee near the left shoulder armhole seam in profile view and retains slight upper-arm fullness at rest.
  - Marschner hair viewed directly from behind in daylight reads slightly lighter brown than `70 E` due to diffuse wrap lighting.

## On Human Lab's walking solver

Human Lab's fixed-step motion solver (`motion.js`, reducing foot slide from 21–45 cm to ~2.4–2.6 cm on starts, stops, and slow walks, though running still uses 6.2% unphysical floor forces and is untimed on a GPU) would help hero/cutscene walkers and start/stop transitions where our stock looping clips can slide during turns and speed changes. For street crowds on phones, however, it fits better as an offline tool to bake cleaner transition clips or paired with a cheap 2–3 bone foot-planting IK check rather than running a dynamics solver per NPC.
