# Job 273 · One person out of five branches (`feat/people-3`)

**Status:** Complete & verified on Quadro P1000 (WebGPU Vulkan, 0 console/GPU errors, `tsc` clean).
**Base branch:** `origin/feat/studio-person-2` (`d0d6c55c0`) — the chosen woman (`diffuse.jpg` default).
**Page:** `examples/studio-person/index.html` (dev server: `/studio-person/index.html`).
**Proof sheet:** [`docs/proof/j273/j273_people3_proof.jpg`](../proof/j273/j273_people3_proof.jpg).

## Synthesis of the source branches

Nothing about the chosen woman's face, atlas, proportions, or default likeness was altered. The unified study integrates:

| Source branch | Latest commit inspected | What is carried here |
| --- | --- | --- |
| `feat/studio-person-2` | `d0d6c55c0` | Base chosen woman (`diffuse.jpg`), face/lid/lip loft, iris & lashes, `skinLook.ts` (Burley SSS + pore relief), `createShelfMaterial` default cotton/denim, `createRouteLocomotion` walk/run/turn rig, and cast presets (`brick`, `sage`, `indigo`). |
| `feat/measured-body` | `c334fbed6` | Proportions match the measured humanoid rig (`humanoidDims({ height: 1.7 / 1.77, shoulders: 0.81, limbs: 0.87, hips: 1.04 })`, 1.70 m height). `src/experimental/people/measuredPerson.ts` provides the 127-joint DMS-mapped parametric `BodyBuild` for future cast variants without replacing this woman's sculpted body/garment loft. |
| `feat/strand-hair` & `feat/face-close` | `56556b46d`, `cc01b15ee` | Near lock + tapered outer flyaway bundles (`hair.ts`), feathered hairline/part roots (`roots()`), distance LODs (`lod 0/1/2/3`), and continuous root-anchored traveling gust wind (`t = 1 - smooth(ry, -0.14, 0.02)`) across both portrait (`Near`) and walking (`street.ts`) views. Wind resets cleanly to the rest buffer at `0%`. |
| `feat/people-2` | `0fa38001a` | Portrait close-up skin shader (`skinLook.ts`, already consolidated on `studio-person-2`) with subsurface scattering, grazing roughness, pore relief, and light-tracking (`setLight`). |
| `feat/clothes`, `feat/person-wardrobe`, `feat/worn-cloth` | `5ef251beb`, `f0ace9dfb`, `b7c51f06e` | Graduated reusable woven cloth PBR shader [`src/experimental/cloth/fabricMaterial.ts`](../../src/experimental/cloth/fabricMaterial.ts) (`jersey`, `denim`, `twill`, `knit`, `coating`), powering the `#outfit` selector (`Cotton + Denim`, `Wool Coat + Twill`, `Ribbed Knit + Indigo`) alongside `studio-person-2`'s default `createShelfMaterial` cotton/denim outfit. |

## Issues found & fixed during verification

1. **Tiled UV seam blow-up (`fabricMaterial.ts`):** `minEdge(coord)` turned negative when UVs exceeded `[0, 1]` (e.g., sleeves `[u * 4, 1 - v * 5]`), causing `exp(-28 * edgeD)` to overflow and clamp sleeves pure black. Fixed by clamping `edgeD >= 0` and adding `seams?: boolean` (`seams: false` for continuous tiled garments).
2. **Trousers missing UVs & wrong `outfit` scope (`street.ts`):** `trousers()` pushed vertices without `uv`, leaving `flatMap` off-stride and turning one leg black under `createFabricMaterial`. Added explicit `[u, v]` generation for legs and pockets, defaulted `Surface.build()` `v.uv ?? [0, 0]`, and wired `outfit: OutfitPreset` into `clothing()` (previously shadowing the browser's global `<select id="outfit">` element).
3. **Hair wind reset & pose time retention (`main.ts`, `street.ts`):** Returning portrait wind to `0` restored `hairRests` via `hairDirty`; switching `#outfit` or `#wind` now retains `lastTime`/`lastAngle` and calls `group.updateMatrixWorld(true)` right after `mixer.setTime(seconds)` so head/neck placement stays aligned.
4. **Phone triangle budget (`head.ts`, `hair.ts`, `body.ts`, `street.ts`):** Unmodified Phone builds measured `24,085` tris walking and `24,945` tris portrait. Phone-only LOD reductions (leaving High untouched and keeping exact eye/lip aperture vertices via shared `phoneXlines` / `phoneRows`) brought every Phone configuration comfortably under `12,000` triangles. Pocket indices on `street.ts` were clamped to `cols` so Phone (`cols = 6`) builds cleanly.

## Triangle & draw call table (Quadro P1000, WebGPU Vulkan, `720×720`)

| Configuration | Outfit | Wind | Triangles | Draws | Errors | Notes |
| --- | --- | --- | ---: | ---: | ---: | --- |
| Portrait `50 cm` High (Studio) | Default | 0% | 105,173 | 7 | 0 | Baseline likeness untouched |
| Portrait `50 cm` High (Sun) | Default | 45% | 105,173 | 7 | 0 | SSS + pore relief + root-anchored breeze |
| Portrait `Front` High | Default | 0% | 111,477 | 8 | 0 | Restores cleanly after wind=0 |
| **Portrait `Front` Phone** | Default | 0% | **8,167** | 8 | 0 | **≤ 12,000 budget** (down from 24,945) |
| **Portrait `50 cm` Phone** | Default | 0% | **6,207** | 7 | 0 | **≤ 12,000 budget** (down from 21,537) |
| Full body `Walk` High | Wool + Twill | 35% | 130,789 | 10 | 0 | `coating` top + `twill` trousers |
| Full body `Walk` High | Knit + Indigo | 90% | 130,789 | 10 | 0 | `knit` top + `denim` trousers + gust |
| **Full body `Walk` Phone** | Default / Wool / Knit | 25% | **9,113** | 10 | 0 | **≤ 12,000 budget** (down from 24,085) |
| Full body `Idle` Phone | Default | 0% | **9,113** | 10 | 0 | **≤ 12,000 budget** |
| Mid-distance `5 m` (`lod=1`) | Default | 20% | 9,113 | 10 | 0 | Full rig & clothes |
| Street `15 m` (`lod=2`) | Default | 0% | 1,447 | 2 | 0 | Simplified body |
| Street `40 m` (`lod=3`) | Default | 0% | 1,105 | 2 | 0 | Far silhouette |

## Note for the Studio agent (next three people)

- Reuse `createFabricMaterial(..., { weave, seams: false })` from `src/experimental/cloth/fabricMaterial.ts` for additional outfits (`jersey`, `denim`, `twill`, `knit`, `coating`); always supply explicit `[u, v]` on custom `Surface` vertices.
- Keep `phoneXlines` / `phoneRows` shared across `face()`, `eyes()`, and `smile()` (or equivalent aperture indices) so Phone builds stay below `12,000` triangles with sealed lids and lips.
- Reuse `humanoidDims({ height: 1.7 / 1.77, shoulders: 0.81, limbs: 0.87, hips: 1.04 })` (or `MeasuredPerson` from `src/experimental/people/measuredPerson.ts` on `feat/measured-body` if switching to the 127-joint rig) and the `hairRests` + root-anchored `wind` displacement pattern so scalp attachment holds at any gust strength.
- Note: `src/experimental/cloth/fabricMaterial.ts` uses `.dFdx()` / `.dFdy()` in TSL and passes `tsc --strict` cleanly on `three@0.186.1`.

## Verification commands

- `FRESNEL_GPU=1 xvfb-run -a node /tmp/j273_verify.mjs` → `ERRORS_COUNT 0` (Quadro P1000 Vulkan, WebGPU).
- `npx tsc --noEmit --target ES2022 --module ESNext --moduleResolution bundler --strict --skipLibCheck --types vite/client --lib ES2022,DOM src/experimental/cloth/fabricMaterial.ts examples/studio-person/main.ts` → `TSC_EXIT=0`.

## Walking study, release 118 · Job 303

[Shape study](../proof/j303/study.jpg) · [Before and after](../proof/j303/walk.jpg)

Open `/studio-person/index.html` and use the first person in the picker. Select **Full body · 2 m**, **Walk** and move **Wind** to 90%. Compare **High** and **Phone**. Then select **5 m**. Both tiers deliberately share the lighter mesh there.

Forty waves overlap above a short layer covering the nape. The ends turn at different heights. On Phone, the larger curves get extra samples near the crown, and the two edges of each UV seam share a normal. In the shadows under the jaw the neck widens toward the back of the collar first, with two shallow ridges running down toward the clavicles. The shoulder seam still meets the moving sleeve. The face sculpt and color atlas are unchanged.

| Rendered triangles | Before High | After High | Before Phone | After Phone |
| --- | ---: | ---: | ---: | ---: |
| Portrait | 111,477 | 126,069 | 8,167 | 11,891 |
| 2 m, standing or walking | 130,789 | 144,093 | 9,113 | 11,937 |
| 5 m | 9,113 | 11,937 | 9,113 | 11,937 |

Run `node scripts/studio-walk.mjs` and repeat with `--webgl`. Set `ROADMAP_SHOTS` to a separate output folder for each pass to save the frames. The browser checks the selected backend, visible pixels, draw and triangle budgets, wind response and an exact return to the resting portrait. The comparison uses the same 24 mm lens at 2 m on both sides, including the earlier geometry from b61b05707. Previously the full-body camera stood at 2.56 m with a 31 mm lens. The final two rows crop the walking frames to show the movement. At portrait distance the Phone outline still shows straighter segments than High. Software rendering verifies the images and counts, not device frame times.
