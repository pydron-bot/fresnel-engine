# From a picture to a model

Use a reference sheet to settle shape and proportions before making geometry. For a town, room, building, tree or road, keep the rules that make different sizes and arrangements. Study the repeated pieces individually. Leave the current asset in place until the comparison justifies changing it.

1. Start with text alone. Describe an invented subject, size, materials and distinctive details. Avoid names, photographs, brands, films, games, real car models and living artists. People must be clearly adult and clothed. Ask for aligned front, side, three-quarter and back or top views with a ruler, long lens, even light and a plain background. Generate alternatives. Reject inconsistent views, stray logos, brands and lettering. Match a single sheet.
2. Save a compressed copy under 300 KB in docs. Record tool, date, exact words and rights in [the credits](../../ASSETS_CREDITS.md#studio-character-study). Keep the sheet out of the application bundle. Measure the outline from the side and the depth from the front. Establish the ground line, pivots and moving parts before tracing small details.
3. Render under the same light and lens. Compare the [character overlay](../benchmarks/studio-person/body/README.md). I fitted the neck, shoulders and sleeves around the skeleton. The first walk showed detached hands. The next comparison showed a high hem. Render again after each correction. Look from both sides and through the motion, at least twice.
4. Sample color from matte midtones without reflections. For the face I estimated the wide changes in illumination in linear light, preserving the smaller freckles. Fit normals, roughness and metalness separately. Check under sun, an overhead lamp and at dusk. Use the shelf's real-world scale for repeated fabrics, wood and brick.
5. Build the near, middle, far and phone versions from the same dimensions. Drop hidden or subpixel pieces first. Keep silhouettes and moving pivots. Measure draws and triangles in the viewer on both renderers. Record texture cost separately from the size of the design sheet.

## Tools

- `node scripts/studio-outline.mjs <sheet.jpg> <capture.png> <comparison.png> x y width height [left right]` aligns a reference rectangle in source pixels to the camera frame. The optional horizontal limits isolate the pose on the sheet. Inspect the reference, render and overlaid outlines. Shadows or pale details can confuse the color threshold.
- `node scripts/studio-skin.mjs` bakes the portrait's diffuse map. The skin mask and target luminance are specific to this [study](../benchmarks/studio-person/study.jpg). Refit them before processing another complexion.
- [Portrait capture and distance checks](../benchmarks/studio-person/body/README.md) run against the built site. See [lighting](../benchmarks/studio-person/refinement/README.md) for the limits of this approach.
