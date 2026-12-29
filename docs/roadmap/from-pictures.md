# From a picture to a model

Use a reference sheet to settle shape and proportions before making geometry. For a town, room, building, tree or road, keep the rules that make different sizes and arrangements. Study the repeated pieces individually. Leave the current asset in place until the comparison justifies changing it.

1. Start with text alone. Describe an invented subject, size, materials and distinctive details. Avoid names, photographs, brands, films, games, real car models and living artists. People must be clearly adult and clothed. Ask for aligned front, side, three-quarter and back or top views with a ruler, long lens, even light and a plain background. Generate alternatives. Reject inconsistent views, stray logos, brands and lettering. Match a single sheet.
2. Save a compressed copy under 300 KB in docs. Record tool, date, exact words and rights in [the credits](../../ASSETS_CREDITS.md#studio-character-study). Keep the sheet out of the application bundle. Measure the outline from the side and the depth from the front. Establish the ground line, pivots and moving parts before tracing small details.
3. Render under the same light and lens. Compare the [character overlay](../benchmarks/studio-person/body/README.md). I fitted the neck, shoulders and sleeves around the skeleton. The first walk showed detached hands. The next comparison showed a high hem. Render again after each correction. Look from both sides and through the motion, at least twice.
4. Sample color from matte midtones without reflections. For the face I estimated the wide changes in illumination in linear light, preserving the smaller freckles. Fit normals, roughness and metalness separately. Check under sun, an overhead lamp and at dusk. Use the shelf's real-world scale for repeated fabrics, wood and brick.
5. Build the near, middle, far and phone versions from the same dimensions. Drop hidden or subpixel pieces first. Keep silhouettes and moving pivots. Measure draws and triangles in the viewer on both renderers. Record texture cost separately from the size of the design sheet.

## Faces

Keep individual hairs out of the face texture. A soft, blurred shadow under the brow is fine. Apply tapered strands separately, with short upright hairs at the inner end, a denser middle and a fine tail. Check the brows under side light and evening light. Job 70 C starts from a clean head. Make a second pair of front and profile views of the same adult with the hair removed. Match the eyes, nose and chin to the first sheet. Fill the texture borders with skin. Check behind the ears, under the jaw and around the neck for stray background and clothing. Keep roots and their shadows on the hairstyle, with skin visible through the part. Keep brows and lashes separate too. Hide all hair and inspect the head from four directions at 50 cm and 1.3 m before fitting a new cut. See the [paired captures](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-person-2/docs/benchmarks/studio-person/roots/README.md).

## Tools

- `node scripts/studio-outline.mjs <sheet.jpg> <capture.png> <comparison.png> x y width height [left right top bottom referenceRed]` aligns a reference rectangle in source pixels to the camera frame. The optional horizontal limits isolate the pose on the sheet. Inspect the reference, render and overlaid outlines. Shadows or pale details can confuse the color threshold.
- In [70 D](https://github.com/pydron-bot/fresnel-engine/tree/feat/studio-person-2), `node scripts/studio-skin.mjs` bakes the portrait's diffuse map. The skin mask and target luminance are specific to this [bare study](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-person-2/docs/benchmarks/studio-person/roots/study.jpg). Refit them before processing another complexion.
- [Portrait capture and distance checks](../benchmarks/studio-person/body/README.md) run against the built site. See [lighting](../benchmarks/studio-person/refinement/README.md) for the limits of this approach.

## Try the three comparisons

Run `npm run dev` and open `from-pictures/index.html` under the Vite base. Add `?webgl` to force WebGL 2. Choose **Current · Study** for the old asset on the left and the new one on the right. Drag to orbit. Switch back to **Study** for its own counters. Set **Near**, **Phone**, **Middle** or **Far** manually. These are gallery choices. The cost includes the output pass. The comparison view draws two models and is unsuitable for timing either one.

- [Sedan](../benchmarks/from-pictures/sedan/README.md) uses transverse profiles and a circular fender cutout. Try **Doors** and **Play**. The four tests check moving pivots and [vehicle limits](night-drive.md).
- [Shepherd](../benchmarks/from-pictures/dog/README.md) uses the animal builder, a fitted groom and a real walk cycle. Inspect the legs and belly in the side view. The denser current coat costs much more up close.
- [Diner](../benchmarks/from-pictures/diner/README.md) shows all four pieces in one view. Select **Booth**, **Stool**, **Counter** or **Cup sign** to inspect one. **Play** turns the display slowly.

### Repeat the captures

From the repository root, run the block below on a machine with the project's Playwright browser. It starts local preview servers. No deployment is needed.

```sh
npm run build:site
npm test -- tests/studioFromPictures.test.ts
export ROADMAP_SHOTS=/tmp/picture-comparisons
ROADMAP_SHOTS="$ROADMAP_SHOTS/sedan" node scripts/from-pictures.mjs --item=0 --preview
ROADMAP_SHOTS="$ROADMAP_SHOTS/dog" node scripts/from-pictures.mjs --item=1 --preview
ROADMAP_SHOTS="$ROADMAP_SHOTS/diner" node scripts/from-pictures.mjs --item=2 --preview
node scripts/from-pictures-overlays.mjs
```

For a new subject duplicate one crop in the overlay script. The last five optional numbers bound the reference column and row and set its background threshold. Orange traces the study and teal the generated mesh. Compare landmarks such as the ground, axles or seat top. Correct the broad outline first and render again. On the next pass look at holes, moving parts, highlights and readability in the phone view. The profiles and pivot positions are shared across tiers in `examples/from-pictures/`. Each builder chooses what to simplify. The scripts cannot infer working joints, material response or hidden construction from a drawing.
