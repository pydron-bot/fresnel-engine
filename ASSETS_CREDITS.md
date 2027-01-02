# Asset credits

Every file shipped under `examples/public/assets/` is listed here (by path or glob, in backticks) with where it came
from: a third-party pack and its licence, or the script that generates it. `tests/assetCredits.test.ts` fails when a
file there has no entry.

## Studio character study

[Study sheet](docs/benchmarks/studio-person/study.jpg). OpenAI ImageGen, 2026-12-29 UTC. The [Terms of Use, Content](https://openai.com/policies/terms-of-use/) and [Services Agreement §4](https://openai.com/policies/services-agreement/) assign OpenAI's rights in the output to the user or customer to the extent the law permits. On that basis the project can distribute its original results under MIT to the extent it owns those rights. This does not guarantee copyright, exclusivity or clearance of third-party rights. The sheet is AI-generated, from the text below alone. No real person's likeness was requested.

> Create an original digital character artist's reference sheet for modeling a 3D video game character, entirely imaginary adult woman aged 31, no resemblance to any real person. Landscape 3:2 image. Precisely TWO side-by-side aligned closeup portraits showing exactly the same person, LEFT an EXACTLY FRONTAL view looking straight at the camera with a level head, RIGHT an EXACTLY SIDE PROFILE view looking LEFT. Zero tilt, no perspective distortion, orthographic lens, same scale with eye heights matching. Portraits tightly cropped to the tops of the heads, neck and the top edge of a plain dark pine green high crewneck T-shirt. Plain warm pale grey studio background. Natural, realistic and very appealing. Woman with peach olive skin, small irregular freckles on her cheeks and across her nose, soft round cheekbones, a beautiful softly tapered oval heart-shaped face with a neat rounded chin, kind expressive olive hazel eyes, shaped medium-thick dark brown brows, fine dark eyelashes and a lightly upturned nose. Well-proportioned subtle muted rose lips CLOSED gently touching, relaxed neutral face. A hint of cheek blush, matte, natural subtle pores, no noticeable makeup. Rich chestnut brown hair swept away from the face, pulled back behind the crown, tucked behind both ears so you see both ears, full forehead jaw and hairline with scattered baby hairs exposed, NO loose strands in front of any skin. Flat bright even diffuse front studio light like a diffuse albedo reference, no harsh shadows, no dramatic highlights, pin-sharp details. No jewelry, no text, no labels, no dividing line. This is a fictional synthetic character.

Only the diffuse texture baked with `scripts/studio-skin.mjs` ships to the portrait viewer.

### Bare scalp and face

[Second study pair](docs/benchmarks/studio-person/roots/study.jpg), OpenAI ImageGen, 2026-12-29 UTC. The input was the original generated study above, with the same terms. Only the baked skin map goes to the game. The generator received this edit prompt.

> Edit this synthetic character study in place. Preserve the exact two views of the same fully clothed adult woman in her thirties in a dark green crewneck against light gray. Same long lens, composition, 1536 by 1024 aspect, level gaze, straight on front left and exact left-facing profile right; keep eye, nose, mouth, chin and ear positions at the exact same pixel coordinates as the input. For a 3D skin texture study, remove every trace of scalp hair and bun, baby hairs at temples, sideburns, eyebrow hairs and eyelash hairs from both views. Show completely bare, smooth skin, naturally bald from brow ridge all the way to crown and nape, no stubble, no hairline, no cap edge or hint of a hair shadow or makeup. Keep the entire natural shape of her skull, ears and neck visible in both views. Keep the freckles, pores, expression, identity, skin tone and anatomy. Soft flat shadowless diffuse light without shine. No text.

### Full-body study

[Four neutral views](docs/benchmarks/studio-person/body/study.jpg). OpenAI ImageGen, 2026-12-29 UTC, text alone, same output rights as above. I chose the second returned sheet for the agreement of the cuff, hip and shoe positions. The image stays in docs. The garment uses the existing material shelf's cotton and denim in metres.

> Create a clean 3D modeler's whole-body reference sheet for a fictional 31 year old adult woman 1.70 m tall. A precise lineup of FOUR full-length views aligned head to shoe soles: front view, exact left-facing side view, three-quarter front view and back view of the same person, same flat-footed neutral standing A pose with hands a little away from her hips, fingers relaxed. Same scale, long lens, plain cream backdrop, flat soft bright shadowless illumination. Tall scale ruler with simple ticks at far left. Natural realistic build, slim shoulders, soft oval face with freckles, hazel eyes, loose chestnut wavy bob, slightly off-center part. Wearing a fitted long-sleeve dark pine green crewneck jersey to the upper hip with plain ribbed cuffs, deep indigo straight-leg twill trousers with two back patch pockets, off-white leather lace-up low sneakers with gum soles. No accessories. Bare hands. Adult, fully clothed, imaginary. No logos, words, brand marks, watermarks or labels. Landscape 3:2.

### Teal sedan

[Selected study](docs/benchmarks/from-pictures/sedan/study.jpg). OpenAI ImageGen, 2026-12-29 UTC, text only. The Studio character study section above records the output terms. No logos or readable brands were visible in the chosen views. This sheet stays in the docs.

> Industrial design turnaround sheet of ONE invented unbranded midsize four-door sedan 4.86 metres long with a long shallow hood, metallic petrol teal paint, very restrained shoulder lines, rounded sculpted wheel arches perfectly tangent to the front fender, short deck lid, slim horizontal white headlamp clusters above a broad low dark mesh grille, two narrow red tail lamps, clear untinted side glass, warm caramel leather seats and dark dashboard visible through it, silver eight spoke alloy wheels, flush body-colour handles. No emblems or ornament, plain blank license plate areas. Exactly the SAME model in four distinct panels, all wheels straight. Upper left perfectly orthographic LEFT SIDE view facing LEFT. Upper right exact FRONT VIEW, lower left FRONT THREE QUARTER looking towards left, lower right exact REAR VIEW. Long lens, plain pale gray seamless background, broad even shadowless soft white light, minimal reflections. A small black 1 m ruler with ticks below the side view. No people, no letters, no graphics, no labels or readable text anywhere, NO badges or logos. Clear spacing, landscape 3:2.

### Walking shepherd

[Selected study](docs/benchmarks/from-pictures/dog/study.jpg). OpenAI ImageGen, 2026-12-29 UTC, text only. The Studio character study section above records the output terms. No logos or readable brands were visible in the chosen views. This sheet stays in the docs.

> Create an animal sculptor's orthographic turnaround study of a single adult sable shepherd dog, standing on all fours in a natural balanced square stance, relaxed attentive look, mouth closed. Four precisely matched views of the SAME dog on a warm off-white backdrop with even flat soft light, no dramatic shadows, long lens. Upper left is an exact full left-facing side view showing the complete dog from nose to tail tip, with a ticked scale bar showing shoulder height 62 cm just beside it. Upper right straight on front. Lower left front three-quarter with head facing left, lower right rear view. Deep black and brown saddle, cinnamon tan legs, warm eyebrows, erect triangular ears, glossy amber brown eyes, black nose and mask, strong ruff, feathery black-tipped tail relaxed down to hock. Realistic adult dog anatomy and short dense coat. No collar or harness, no humans or other animals. No words, no brands, no watermark, no logos or labels. Landscape 3:2. Leave clean negative space between views.

### Diner pieces

[Selected study](docs/benchmarks/from-pictures/diner/study.jpg). OpenAI ImageGen, 2026-12-29 UTC, text only. The Studio character study section above records the output terms. No logos or readable brands were visible in the chosen views. This sheet stays in the docs.

> An original retro roadside diner furniture design study sheet. Landscape format, warm light gray background, perfectly flat even studio light, clean detailed product design visualization, long-lens orthographic views. Four orderly horizontal rows, three equally spaced columns. In EACH row show EXACTLY THE SAME SINGLE OBJECT three times in this order: direct front elevation from the customer side, pure right side elevation, three-quarter front product view. Rows can be at different scales to show details. A small plain line of tick marks to left for scale, no numbers. Keep all objects aligned upright, entire object visible in each cell, generous gaps. Row one: a single freestanding two-seat diner booth bench 1.32 m wide on a recessed black plinth, deep cherry red glossy vinyl upholstery, contrasting ivory piping, fluted backrest, rounded padded corners. No table. Row two: a single diner stool, 75 cm tall, one round cherry red padded disc seat with an ivory welt and chrome skirt, on one chrome pedestal with circular chrome footrest and flared round chrome base. No backrest. Row three: freestanding 1.55 m wide waist high payment counter with rounded ivory laminate slab and ribbed stainless trim, sea glass turquoise fluted front, dark wood toe kick, one small mint vintage mechanical cash register with cream buttons on the countertop, no other objects. Row four: one freestanding wall sign shown without wall, an oval midnight blue enamel backplate 90 cm wide with glowing neon line illustration of a warm ivory coffee cup with steam, turquoise oval and coral accent saucer. Give the sign a little thickness. No letters, words, digits, branding, logos, symbols besides the drawn cup, or people anywhere on the sheet. No scenery, no cast shadows. For the bench use three cream scalloped panels above the vertical ruby fluting. Keep the chrome trim horizontally aligned along the base.

## Curbside street detail

Original meshes generated in Blender 5.2.3. The source scripts in `scripts/blender/` require no external art.

- `curbside/materials/shops-*.webp` from `curbside_shops.py`. Antigravity generated the original interiors. See [shop sources and rebuild instructions](scripts/blender/shops/README.md).
- `curbside/materials/freight.webp` from `node scripts/blender/bake-freight.mjs`. Original freight markings generated by `freightPaint.ts` with Antigravity.
- Other `curbside/materials/*.webp` and `curbside/materials/manifest.json` from `curbside_materials.py`. Antigravity generated the six original source tiles. See [source notes and rebuild instructions](scripts/blender/source/README.md).
- `curbside/normals/*.webp` (Job 324 optional `?normalMaps=1` calm OpenGL `+Y` normal maps: `brick-normal-512.webp`, `plaster-normal-512.webp`, `stone-normal-512.webp`, `oak-normal-512.webp`, `car-coat-normal-256.webp`). Own work derived/renormalized from the repository's procedural height/material sources (`docs/roadmap/curbside-normal-maps.md`).
- `curbside/shaders/*.json` from `node scripts/curbside-shader-book.mjs`: the game's own shaders, written down as it compiles them
- `curbside/coachwork.glb` from `curbside_vehicles.py`
- `curbside/canopy.glb` from `curbside_foliage.py`
- `curbside/facades.glb` from `curbside_facades.py`
- `curbside/fracture.glb` from `curbside_fracture.py`
- `curbside/landmarks.glb` from `curbside_landmarks.py`
- `curbside/harbor.glb` from `curbside_harbor.py`
- `curbside/park.glb` from `curbside_park.py`
- `curbside/resort.glb` from `curbside_palmera.py`
- `curbside/rescue_seven.glb` from `external/storm-rescue/blender/build.py`: a copy of that game's `boat.glb`

- `visitors/*.glb`: a dock worker, his dog and a harbor cannon, made with Bloodlathe from our own drawings and measurements (its terms are under Code attributions)

## Third-party packs

### Render Lab

- `render-lab/CREDITS.md` and everything it covers: `render-lab/models/*`, `render-lab/textures/*`,
  `render-lab/textures-ktx2/*`, `render-lab/basis/*` (the Lee Perry-Smith head scan, CC BY 3.0, Infinite-Realities;
  Render Lab's own procedural textures; three.js's Basis Universal transcoder, Apache 2.0). See that file.

### Meta — Momentum Human Rig (MHR)

- Author: Meta Platforms, Inc. and affiliates (<https://github.com/facebookresearch/MHR>), release v1.2.2,
  `mhr-assets-v1-common.zip` and `mhr-assets-v1-lod4.zip`
- Licence: Apache 2.0, shipped verbatim as `examples/public/licenses/mhr.txt`; the pages that use the body link to it
- `examples/features/measured-body/human.body`: **changed** by `scripts/mhr/convert.py`. Numbers rounded, the shapes of
  the face left out, and 32 corrections made from its 3,000. Used by the trial pages `examples/features/measured-body/` and `examples/features/strand-hair/`
### Poly Haven — Rock & Cliff Scans for Dense Scenery (CC0 1.0)

- Source: <https://polyhaven.com/models/nature/rocks> (all CC0 1.0 Universal Public Domain Dedication; loaded **only** by `examples/features/dense-scenery/`, total `10.71 MB` across all three 1k glTF scans + albedo, OpenGL `+Y` normal, and ARM roughness/AO maps):
  - `namaqualand_cliff_01` ("Namaqualand Cliff 01", `176,938` tris, by Jenelle van Heerden & Rico Cilliers) — <https://polyhaven.com/a/namaqualand_cliff_01>
  - `namaqualand_boulders_01` ("Namaqualand Boulders 01", `76,590` tris, by Greg Zaal & Jenelle van Heerden) — <https://polyhaven.com/a/namaqualand_boulders_01>
  - `rock_face_01` ("Rock Face 01", `20,174` tris, by Dario Barresi) — <https://polyhaven.com/a/rock_face_01>
- Files:
  - `dense-scenery/namaqualand_cliff_01/*`
  - `dense-scenery/namaqualand_cliff_01/textures/*`
  - `dense-scenery/namaqualand_boulders_01/*`
  - `dense-scenery/namaqualand_boulders_01/textures/*`
  - `dense-scenery/rock_face_01/*`
  - `dense-scenery/rock_face_01/textures/*`

### Horrd — Street Furniture (CC0 1.0)

- Source: <https://horrd.com/assets> (`catalog.json`, all CC0 1.0 Universal; credited voluntarily)
- Models adapted (hardware stripped, decimated to 238–1,080 triangles, aligned to `props.glb` bounds, baked into a single shared PBR atlas with 1024 px phone / 2048 px desktop maps; vending machine bottle display repainted with neutral unbranded shapes, zero logos or text):
  - `horrd-atlas-c0001-twin-head-curbside-parking-meter-cc0` → `parking_meter`
  - `universal-city-h205-commercial-dumpster-cc0` → `dumpster` (clean exact-bounds shell using Horrd's weathered green enamel tone)
  - `universal-city-h415-beverage-vending-machine-cc0` → `vending_machine` (clean warm-ivory shell with unbranded backlit display)
  - `universal-city-h432-cantilever-promenade-bench-cc0` → `bench`
  - `universal-city-h456-concourse-litter-bin-cc0` → `trash_bin`
  - `universal-city-h206-wheelie-bin-cc0` → `recycling_bin` (lid tinted recycling blue)
- Files:
  - `curbside/street_furniture.glb`
  - `curbside/street_furniture_albedo_1024.jpg`
  - `curbside/street_furniture_albedo_2048.jpg`
  - `curbside/street_furniture_orm_1024.jpg`
  - `curbside/street_furniture_orm_2048.jpg`
  - `curbside/street_furniture_emissive_1024.jpg`
  - `curbside/street_furniture_emissive_2048.jpg`
  - `curbside/street_furniture_normal_1024.webp`
  - `curbside/street_furniture_normal_2048.webp`

### octopus7 — SFX Lab (`rustlab/sfxlab`)

- Author: octopus7 (<https://github.com/octopus7/rustlab>)
- Licence: MIT (`Copyright (c) 2026 octopus7`, shipped verbatim in `vfx/sfxlab/LICENSE`)
- Source: <https://github.com/octopus7/rustlab/tree/main/sfxlab>
- Used by: Curbside's explosions, fires, sparks, shockwaves and muzzle flashes (6.9.0, `src/vfx/sfxFlipbook.ts`,
  `examples/curbside-city/curbsideFx.ts`) and the SFX Lab comparison page (`examples/vfx-sfxlab/`), baked reproducibly
  via `scripts/bake-sfx-flipbooks.mjs` from procedural WGSL shaders (`flashover`, `inferno`, `wildfire-wall`,
  `spiral-flare`, `airburst`, `catalyst-flare`); the KTX2 / Basis ETC1S copies (GPU-compressed) are encoded from the
  WebP atlases by `scripts/encode-sfx-ktx2.mjs`.
- Files:
  - `vfx/sfxlab/LICENSE`
  - `vfx/sfxlab/manifest.json`
  - `vfx/sfxlab/*.webp`
  - `vfx/sfxlab/*.ktx2`

## Fonts

- `examples/curbside-city/ui/fonts/barlow-*.woff2`, `barlow-condensed-*.woff2`: Barlow and Barlow Condensed, © 2017 The Barlow Project Authors
  (https://github.com/jpt/barlow), SIL Open Font License 1.1. The Latin subsets of the Fontsource packages 5.3.1, unchanged. Licence:
  `examples/curbside-city/ui/fonts/OFL.txt`.

## Generated

### Baked light

- `baked/garage-room.fblt` from `node scripts/bake-light.mjs examples/features/baked-light/scene.json examples/public/assets/baked/garage-room.fblt`

### Curbside (the original game's generators)

- `curbside/*.glb`, `curbside/vehicle_decals.png`: except for the five street detail files above, generated by Original Curbside's Blender scripts
  (`blender/build_assets.py` and its `blender/generators/`: characters, vehicles, props, pickups, debris, heli,
  pigeon, island, forest, crow), copied unchanged from its `public/assets/` (byte-identical, checked in 6.6.2).
  Exception since 6.7.0: the 9 people (`curbside/{player,player_f,ped_slim,ped_stocky,ped_coat,cop,vex,tuna,pike}.glb`)
  are generated by this repository's `npm run build:people` (`scripts/build-people.ts`, specs in
  `examples/curbside-city/peopleSpec.ts`) on the engine's humanoid rig.
- `curbside/maps/*.json`: Port Sterling, Northpass and Palmera are original to Fresnel. The four other maps were exported from Original Curbside's map generators (`src/world/`,
  `tools/maps/`).

### Fresnel Engine demos (made for this repository, MIT with it)

- `exogenesis/*.glb`: Exo Genesis's procedural Blender models (added in v2.4.0, commit 0670cfd).
- `tethered/screenshots/*`: pictures of TETHER for the browsers' install dialogs, taken from the game by
  `scripts/install-screenshots.mjs`.
- `tethered/*.glb`, `tethered/kit.json`, `tethered/tex/*`, `tethered/tex/half/*`, `tethered/icons/*`: Tethered's
  procedural Blender models, dressing kit metadata, surface PBR textures (full and half resolution) and app icons
  (models added in v2.0.0, commit 187f5f2; full game kit, textures and icons added in v7.43.0, commit ae29e27).
- `signoff/*.glb`, `signoff/*.png`: Sign Off's procedural Blender rooms, characters and baked light maps (added in
  v2.5.0, commit f3e3905).

## Curbside's recorded sounds

- `curbside/sfx.pack`, `curbside/ambient.pack`, `curbside/voices.pack`: made for this project with ElevenLabs (sound effects, and speech in
  ElevenLabs' stock voices) from the prompts and lines in `scripts/audio/curbside-sound-list.mjs`, then trimmed,
  levelled, looped and packed by `scripts/audio/curbside-sounds.mjs`. The electronic sirens are synthesised by that
  script. Use is subject to ElevenLabs' terms for the account that made them.
- `curbside/resort.pack` (Palmera's organ waltz and beach band): composed and synthesised for this project by
  `scripts/audio/curbside-tunes.mjs`; no samples or generated takes.

## Code attributions (non-asset MIT references)

- **webgpu-water** (Copyright (c) 2026 Su, MIT Licence, <https://github.com/jeantimex/webgpu-water>):
  volume-conserving sphere-to-water column displacement (`volumeInSphere` / `moveSphere` formulation) adapted in
  `src/webgpu/water/disturbers.ts`.

- **three-pinata** (Copyright (c) 2023 Daniel Greenheck, MIT License, <https://github.com/dgreenheck/three-pinata>):
  breaking a closed mesh into Voronoi pieces and slicing it, written anew after it in `src/experimental/fracture/`. Its
  notice in full:

  > MIT License
  >
  > Copyright (c) 2023 Daniel Greenheck
  >
  > Permission is hereby granted, free of charge, to any person obtaining a copy
  > of this software and associated documentation files (the "Software"), to deal
  > in the Software without restriction, including without limitation the rights
  > to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
  > copies of the Software, and to permit persons to whom the Software is
  > furnished to do so, subject to the following conditions:
  >
  > The above copyright notice and this permission notice shall be included in all
  > copies or substantial portions of the Software.
  >
  > THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
  > IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
  > FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
  > AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
  > LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
  > OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
  > SOFTWARE.

- **threejs-fire-pro** (Copyright (c) 2026 Daniel Greenheck, MIT License, <https://github.com/dgreenheck/threejs-fire-pro>,
  commit `c284f0b`): sparse-voxel WebGPU fluid solver, multigrid pressure solver, volume lighting, half-resolution
  slice marcher, and volumetric flame/smoke shaders adapted as pure TypeScript modules under
  `src/experimental/fireVolume/` (code only; no textures, models, fonts, or images copied; `GpuProfiler` omitted;
  `SceneLights` replaced by `FxLightSink`; `f32` fallback added for GPUs without `shader-f16`; screen-rect culling and
  fog blending added). Full license text:

  ```text
  MIT License

  Copyright (c) 2026 Daniel Greenheck

  Permission is hereby granted, free of charge, to any person obtaining a copy
  of this software and associated documentation files (the "Software"), to deal
  in the Software without restriction, including without limitation the rights
  to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
  copies of the Software, and to permit persons to whom the Software is
  furnished to do so, subject to the following conditions:

  The above copyright notice and this permission notice shall be included in all
  copies or substantial portions of the Software.

  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
  IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
  FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
  AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
  LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
  OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
  SOFTWARE.
  ```

- **Rapier** (Dimforge and contributors, Apache License 2.0, <https://rapier.rs>): optional, never part of the package. The
  physics playground downloads it when its solver is picked, and links to its licence
  (`examples/public/licenses/rapier.txt`).

### EZ-Tree 1.1.0

The [generator and preset data](https://github.com/dgreenheck/ez-tree/tree/dcf309bd86bd521083d9c70f01f2de45fdc7c457/src/lib) inform the TypeScript port in `src/experimental/trees/`. The art is generated by Fresnel.

```text
MIT License

Copyright (c) 2024 Daniel Greenheck

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### three-mesh-bvh 0.10.1

[Upstream](https://github.com/gkjohnson/three-mesh-bvh) · Studio detailed model picking.

```text
MIT License

Copyright (c) 2018 Garrett Johnson

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Data built into the engine

### Yale Bright Star Catalogue (6.16 night sky)

- The star field's catalogue: *The Bright Star Catalogue*, 5th revised ed., D. Hoffleit & W. H. Warren Jr. (1991),
  distributed freely by the Harvard–Smithsonian Center for Astrophysics, via Bretton Wade's JSON conversion
  (<https://github.com/brettonw/YaleBrightStarCatalog>, MIT, © 2016 Bretton Wade). It is packed into the engine
  source by scripts/build-stars.mjs; no file under examples/public/assets.

### The road of the night drive (`examples/night-drive/route/data`)

- The course, lanes, exits, signs and towns of I-44 are made from [Overture Maps](https://overturemaps.org) 2026-12-16.0:
  **© OpenStreetMap contributors, Overture Maps Foundation**. These files are under the
  [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/), not under this repository's MIT license: who changes
  and passes on the data does so under the same license, with this credit. The credit stands on the page as well.
- The heights are lidar elevations of the U.S. Geological Survey, in the public domain.
- Seven fonts of the billboards are under the SIL Open Font License, Yellowtail under Apache 2.0; each has its license beside it in
  `examples/night-drive/ads/fonts/`. The businesses on the billboards are made up.

## Fresnel Bay 8.1

The granite, cedar and asphalt base colors in `examples/bay/` were generated with Antigravity Helium for this project and encoded as WebP. Normal and roughness channels are procedural.

## TETHER deployment

`examples/tethered/src/orbit.webp` is original generated key art for this release, created with OpenAI image generation. The in-game ringed planet, atmosphere and orbit effects use the real-time renderer.

## Procedural animals, effects & Exit 195 town (`feat/night-2`)

- **Animals from rules** (`src/experimental/animals/`, `examples/features/animals/`, `examples/night-drive/world/deerHost.ts`): original procedural SDF meshes, fur profiles and gait solvers written for this repository; no external models or textures.
- **Effects system v1** (`src/experimental/effects/`, `examples/features/effects-system/`): original `EffectFile` schema, WebGPU compute / CPU runners and twelve procedural presets written for this repository; no external flipbooks or textures. Format commit `1a8c063a` matches Studio's `feat/together-3`.
- **Exit 195 town (`St. James, MO`)** (`examples/town-study/`, `examples/night-drive/world/exitTownHost.ts`, `src/experimental/town{Plan,Blocks}.ts`): road alignment and elevation derived from the existing Overture Maps / OpenStreetMap (`ODbL 1.0`) and USGS lidar route data credited above; building layouts, shop names and signs are procedurally generated and fictional.

### Studio cast · brick

[Study sheet](docs/benchmarks/studio-person/cast/brick.jpg). OpenAI ImageGen, 2026-12-29 UTC. Original words only. The Studio character study above records the terms and limitations. The registered diffuse map is the runtime asset. The sheet stays in the guide.

> Technical face texture reference diptych, two aligned clinical studio renderings of exactly the same invented fully clothed adult, on a flat cool light grey background. A horizontal 3:2 image, 1536 by 1024. A solidly built man aged 46 with deep warm brown skin, a wide square jaw, full lips, broad short nose with rounded tip, deep-set dark brown eyes, prominent brow ridges, strong neck and a slight chin cleft. Mild crows feet and a couple of fine forehead creases. Absolutely no hair anywhere for a 3D skin atlas. Completely bald natural skull with no hairline, NO EYEBROW HAIRS, no eyelashes or stubble, no beard, no accessories. Unretouched realistic skin texture, individual pores and pigment variation. Matte, flat neutral diffuse illumination from every direction, no dramatic shading or highlights. Left half a perfectly straight front view. Right half a strict 90 degree profile facing LEFT with the nose pointing into the center. Aligned at eye height, long lens orthographic, entire crown visible with a very thin margin above. Each head fills its half almost edge to edge, eyes at 42 percent of image height, chin at 78 percent. Straight neck, dark pine crewneck sweater covers shoulders up to neck and is visible at bottom edge. Both ears unobstructed in front view. No smile, eyes open, looking straight ahead, mouth closed. No makeup, no readable marks or lettering anywhere, no resemblance to a real person.

### Studio cast · sage

[Study sheet](docs/benchmarks/studio-person/cast/sage.jpg). OpenAI ImageGen, 2026-12-29 UTC. Original words only. The Studio character study above records the terms and limitations. The registered diffuse map is the runtime asset. The sheet stays in the guide.

> Technical face texture reference diptych, two aligned clinical studio renderings of exactly the same invented fully clothed adult, on a flat cool light grey background. A horizontal 3:2 image, 1536 by 1024. An older woman aged 71 with light warm olive skin, a narrow elongated face, hooded eyes with grey-blue irises, gently prominent aquiline nose, small mouth with slender muted lips, hollow cheeks below high cheekbones, rounded tip of the chin. Fine wrinkles around eyes and forehead and weathered skin with a few natural age spots. Quiet open expression, slender neck and build. Absolutely no hair anywhere for a 3D skin atlas. Completely bald natural skull with no hairline, NO EYEBROW HAIRS, no eyelashes or stubble, no beard, no accessories. Unretouched realistic skin texture, individual pores and pigment variation. Matte, flat neutral diffuse illumination from every direction, no dramatic shading or highlights. Left half a perfectly straight front view. Right half a strict 90 degree profile facing LEFT with the nose pointing into the center. Aligned at eye height, long lens orthographic, entire crown visible with a very thin margin above. Each head fills its half almost edge to edge, eyes at 42 percent of image height, chin at 78 percent. Straight neck, dark pine crewneck sweater covers shoulders up to neck and is visible at bottom edge. Both ears unobstructed in front view. No smile, eyes open, looking straight ahead, mouth closed. No makeup, no readable marks or lettering anywhere, no resemblance to a real person.

### Studio cast · indigo

[Study sheet](docs/benchmarks/studio-person/cast/indigo.jpg). OpenAI ImageGen, 2026-12-29 UTC. Original words only. The Studio character study above records the terms and limitations. The registered diffuse map is the runtime asset. The sheet stays in the guide.

> Technical face texture reference diptych, two aligned clinical studio renderings of exactly the same invented fully clothed adult, on a flat cool light grey background. A horizontal 3:2 image, 1536 by 1024. An athletic tall young adult woman aged 26, medium golden tan skin, East Asian features, dark brown eyes with a subtle single fold and level lids, broad high cheekbones, short straight nose with gentle bridge, compact rounded face with a small pointed chin, a few well-spaced moles, soft pink-brown full lower lip. Calm, confident expression, strong shoulders. Absolutely no hair anywhere for a 3D skin atlas. Completely bald natural skull with no hairline, NO EYEBROW HAIRS, no eyelashes or stubble, no beard, no accessories. Unretouched realistic skin texture, individual pores and pigment variation. Matte, flat neutral diffuse illumination from every direction, no dramatic shading or highlights. Left half a perfectly straight front view. Right half a strict 90 degree profile facing LEFT with the nose pointing into the center. Aligned at eye height, long lens orthographic, entire crown visible with a very thin margin above. Each head fills its half almost edge to edge, eyes at 42 percent of image height, chin at 78 percent. Straight neck, dark pine crewneck sweater covers shoulders up to neck and is visible at bottom edge. Both ears unobstructed in front view. No smile, eyes open, looking straight ahead, mouth closed. No makeup, no readable marks or lettering anywhere, no resemblance to a real person.

## Showcase pages (`feat/wow-2`)

- **Take hold of time (`rewind`)** (`src/experimental/rewind/`, `examples/features/rewind/`): original physics delta-tape rewind system and procedural two-car crash demo; no external models or textures.
- **Supercell storm (`storm`)** (`src/experimental/storm/`, `examples/features/storm/`): original seeded wind field, volumetric Rankine tornado funnel, prairie farmstead, and red gambrel barn using Fresnel's procedural `buildings`, `collapse`, and `hyperTrees` modules; no external models or textures.
- **Evening street (`evening-street`)** (`src/experimental/{weathering,deepSurfaces,portals,glass,filmCamera}/`, `examples/features/evening-street/`): original procedural brick/granite-sett parallax relief, weathering, mirror/doorway portals, refracting bar glass, and subtle 35 mm film grade using Fresnel's procedural `buildings`, `vehicles`, and `hyperTrees` modules; no external models or textures.

## Studio starter texture sets

The two sources below are [Poly Haven CC0 assets](https://polyhaven.com/license), checked 2026-12-29.
Only the texture maps are included. The editor loads a set on request and saves the chosen pictures with the material.

- `examples/studio/shell/sets/brick_*` comes from [Brick Wall 001](https://polyhaven.com/a/brick_wall_001). Use the original [1K JPEG files](https://api.polyhaven.com/files/brick_wall_001) named `brick_wall_001_{diffuse,nor_gl,arm,displacement}_1k.jpg`.
- `examples/studio/shell/sets/deck_*` comes from [Wood Floor Deck](https://polyhaven.com/a/wood_floor_deck). Use the original [1K JPEG files](https://api.polyhaven.com/files/wood_floor_deck) named `wood_floor_deck_{diff,nor_gl,arm,disp}_1k.jpg`.

Run `node scripts/pack-studio-textures.mjs <folder-of-originals>` to pack both sets for phones.
Each repeat is 384 × 384 pixels. Color uses WebP. NormalGL, ORM (occlusion, roughness, metalness)
and height use PNG to avoid adding compression artifacts between data channels.

## Studio animal studies

`docs/benchmarks/studio-animals/turns.png` is an original reference plate generated with OpenAI image generation from a written description of a ginger cat, white-tailed deer, bay horse and Holstein cow. The shepherd uses the existing walking shepherd study. No part of this plate is applied to a mesh as a texture.

### World editor decals

The 24 original [source marks and prompts](docs/proof/j326/prompts.md)
were made with built-in ImageGen from text only. Four replacements come from [the softer stains and asphalt sheet](docs/proof/j326/weathering.webp). [Moss and fine sidewalk specks](docs/proof/j326/fine.webp) replace two more. The original sheets are
[wall deposits](docs/proof/j326/walls.webp), [pavement](docs/proof/j326/pavement.webp),
[paint](docs/proof/j326/markings.webp) and [paper and chalk](docs/proof/j326/paper.webp).
Run `node scripts/studio-decal-atlas.mjs` to pack the color, roughness and
OpenGL normal textures in `examples/studio/decals/`. Use `--check` to compare
all three outputs against the committed files.

### Studio walking study

[Hair and shoulders](docs/proof/j303/study.jpg) · OpenAI ImageGen, 2026-12-31 UTC. Words only. Modeling reference, no texture samples.

> Original character modeling reference painting, landscape professional animation turnaround sheet on warm ivory paper. Four clean equal chest-up studies of the SAME fictional woman in her early thirties, clear three-quarter face, exact side profile, rear, and a three-quarter view walking in a side wind. Chestnut brown irregular wavy short bob, side part, swept up gently from forehead, jaw to nape length, about 32 soft groups of naturally overlapping locks with irregular tapered wisps. Wind lifts some ends to one side but the roots stay still. Show full silhouette with generous air at all sides. Small freckles, warm light skin, hazel eyes, neutral expression. Anatomically realistic adult proportions. Study the smooth slope of trapezius and shoulders as neck widens to meet the collar, subtle rotated neck muscles and clavicle, in a dark forest green long sleeve cotton crewneck. Realistic understated gouache, precise anatomy and warm reflected light, restrained studio shadows. No text, logos, frames, arrows or accessories.

### Studio cast · full-body targets

[Man, 40](docs/proof/j304/man-40.png) · [Woman, 60](docs/proof/j304/woman-60.png) · [Man, 23](docs/proof/j304/man-23.png). Original OpenAI ImageGen drawings, 2026-12-31 UTC. [Full text prompts](docs/proof/j304/prompts.md). No input images. The drawings serve as modeling references.

### Cast skin studies

Original frontal and profile texture references made with OpenAI ImageGen, 2026-12-31 UTC, using text only. Run `node scripts/studio-skin.mjs` with each material name below to register its projections and bake the albedo.

[sienna](docs/benchmarks/studio-person/cast/sienna.jpg)

> Technical face atlas reference for a fictional adult game character. A professional, flat-lit, realistic two-panel study in landscape 3:2, exactly 1536 x 1024. A sturdy forty-year-old man of Ghanaian descent, deep brown skin with warm undertone, broad rounded cheeks and gently hooded dark brown eyes, broad nose bridge with full alae, quiet warm expression, faint expression creases. Neat short salt and pepper beard with a few silvery strands following his rounded jaw, connecting to the moustache. Very short facial hair close to the skin, lips fully visible. The same invented fully clothed person twice, no scalp hair at all so the 3D hair can be added separately. No eyebrow hairs, eyelashes, hats or accessories. Neutral closed lips, eyes open relaxed looking straight ahead. On the LEFT half show a straight symmetrical FRONT view, both ears showing, on the RIGHT half a TRUE 90 degree SIDE PROFILE facing LEFT toward center. Orthographic close-up framed from full crown to just below the neck, heads fill both halves edge to edge and are exactly the same size. Top of head at 2% of image height, pupils at 40%, closed mouth at 63%, bottom of chin at 79%. High dark teal crewneck shirt visible at the bottom. Very even soft light from all directions, neutral skin color, no dramatic shading or shine. Plain cool gray backdrop, no lettering, no logos, no borders, no names. Original character with no real-world likeness.

[petrol](docs/benchmarks/studio-person/cast/petrol.jpg)

> Technical face atlas reference for a fictional adult game character. A professional, flat-lit, realistic two-panel study in landscape 3:2, exactly 1536 x 1024. A sixty-year-old Japanese woman, full soft face with kindly dark brown eyes set deep, round chin, ivory tan skin with warm undertone. Natural fine wrinkles around eyes, lips and cheeks and a scattering of varied age spots and freckles. A gentle closed mouth, faintly amused expression. Sincere, without retouching or exaggerated signs of age. The same invented fully clothed person twice, no scalp hair at all so the 3D hair can be added separately. No eyebrow hairs, eyelashes, hats or accessories. Neutral closed lips, eyes open relaxed looking straight ahead. On the LEFT half show a straight symmetrical FRONT view, both ears showing, on the RIGHT half a TRUE 90 degree SIDE PROFILE facing LEFT toward center. Orthographic close-up framed from full crown to just below the neck, heads fill both halves edge to edge and are exactly the same size. Top of head at 2% of image height, pupils at 40%, closed mouth at 63%, bottom of chin at 79%. High dark teal crewneck shirt visible at the bottom. Very even soft light from all directions, neutral skin color, no dramatic shading or shine. Plain cool gray backdrop, no lettering, no logos, no borders, no names. Original character with no real-world likeness.

[cornflower](docs/benchmarks/studio-person/cast/cornflower.jpg)

> Technical face atlas reference for a fictional adult game character. A professional, flat-lit, realistic two-panel study in landscape 3:2, exactly 1536 x 1024. A lean twenty-three-year-old man of Peruvian Andean descent with sculpted angular cheekbones, a gently convex long nose with high bridge, deep brown eyes, a narrow jaw and a fine dark narrow moustache closely trimmed just above his lips. Smooth medium copper brown complexion with light freckles. Friendly, composed, youthful adult expression. The same invented fully clothed person twice, no scalp hair at all so the 3D hair can be added separately. No eyebrow hairs, eyelashes, hats or accessories. Neutral closed lips, eyes open relaxed looking straight ahead. On the LEFT half show a straight symmetrical FRONT view, both ears showing, on the RIGHT half a TRUE 90 degree SIDE PROFILE facing LEFT toward center. Orthographic close-up framed from full crown to just below the neck, heads fill both halves edge to edge and are exactly the same size. Top of head at 2% of image height, pupils at 40%, closed mouth at 63%, bottom of chin at 79%. High dark teal crewneck shirt visible at the bottom. Very even soft light from all directions, neutral skin color, no dramatic shading or shine. Plain cool gray backdrop, no lettering, no logos, no borders, no names. Original character with no real-world likeness.

### Studio Person · hands

[Four studies of adult hands](docs/proof/j344/study.jpg) were drawn with OpenAI ImageGen from text for the modelling study. No portrait or scan was supplied. Reference only. The mesh uses its own proportions, left and right wrists and finger bends. The drawings vary in handedness across views.

Prompt

> An original production design anatomical model sheet for the hands of four fully clothed fictional adult pedestrians in a naturalistic stylized 3D game. Wide horizontal canvas. Warm off-white page, subtle fine graphite and restrained colored gouache rendering from observation, neutral even daylight, precise restrained bone landmarks, no outlines around shadows. A rigorous four by four grid of sixteen separate drawings with even space, no text or labels. Crop each hand just above the wrist with a little sleeve cuff. Each row shows the same person's left hand four ways. Column one dorsal view back of open hand with fingers pointing down, first knuckles, tendons and trimmed nails. Column two palm facing us fingers down loosely apart showing the thenar pad, palm creases and the thumb standing out and across. Column three strict edge-on side view of relaxed hand hanging fingers curled slightly forward. Column four full convincing grasp of a short visible arc of a vertical dark steering wheel rim, fingertips wrapping around and opposing thumb. Render all four views in every row. First row a 31-year-old woman's fine hand warm light tan, short natural nails, olive cuff. Second row a broad 40-year-old man's hand with ruddy medium skin, pronounced knuckles, rust work jacket cuff. Third row a slender 60-year-old woman's hand light skin with age spots and delicate veins, dark teal cardigan cuff. Fourth row a 23-year-old man's long slim fingers with deep brown skin and a lighter palm, blue sweatshirt cuff. Human anatomy is the point: each hand has four distinct long tapering fingers with three segments, oval tips and a single natural opposable thumb, arch of knuckles, short little finger, longest middle finger approximately as long as palm. No jewelry, tools, logos, borders or lettering.

### Studio Person · two garments

[Coat and skirt study](docs/proof/j342/study.jpg) generated with OpenAI ImageGen using the [original portrait study](docs/proof/j303/study.jpg) as the reference. Design reference only.

> Draw a landscape costume design turnaround study sheet on warm pale ivory paper, original naturalistic gouache and fine colored-pencil drawing, high detail tailored construction for a game. The attached painted study is the face reference. Show the same adult woman with the same short wavy chestnut bob, same build, full length head to toe, in SIX separate non-overlapping views side by side in a single row. Use the width of the canvas. Equal height, fronts face the viewer, profiles face right. Relaxed neutral standing posture arms held a little out to the sides to show seams. First 3 are the front, exact side and back of outfit ONE: dark rich petroleum teal open wool overcoat to the knee with folded notched lapels, stand collar, long tailored sleeves, two inset slant welt pockets, two small aged brass buttons, cinnamon rust silk lining visible along the open edges, a moss green crewneck pullover, slim dark denim jeans and chestnut flat walking shoes. Last 3 are the front, side and back of outfit TWO: no coat or jacket, same moss crewneck pullover tucked into a warm auburn brown pleated knee length A-line wool skirt with narrow plain waistband and crisp vertical pressed pleats, graphite tights and same shoes. Include a narrow unpainted gap between figures 3 and 4. Exactly six full figures including feet. No other objects, no lettering or numbering, no logos, no extra views or closeups.

## Code attributions

### nk412/burn (algorithmic inspiration — `src/experimental/burning/`)

The combustion field (`T`/`F`/`C`/`S`/`Y`/`D` + coarse upward plume), PBD curl/buckle/tear sheet deformation, and thin folded glowing flame skin model are re-implemented in TypeScript and TSL (with original procedural canvas artwork; zero `three.js` vendor files, fonts, images, or page design copied) after studying <https://github.com/nk412/burn> at commit `402c3caf`:

```text
MIT License

Copyright (c) 2026 Nagarjuna Kumarappan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Bloodlathe (models in `examples/public/assets/visitors/`)

The dock worker, the harbor dog and the harbor cannon were carved and turned with [Bloodlathe](https://github.com/Sstobo/bloodlathe) from our own drawings and measurements. MIT License, Copyright (c) 2026 the Bloodlathe authors, with the same terms as above. Their moves come with it and are by Quaternius (CC0).

### Feature quality comparison renders (`examples/public/quality/`)

All `.webp` screenshots and `report.json` timing records under `examples/public/quality/` (covering the 69 catalog feature pages, including `measured-body` and `strand-hair`) are original renders generated directly by this repository's feature pages on an NVIDIA Quadro P1000 via `scripts/features-compare.mjs`. No third-party photography or external imagery is included in this folder.
