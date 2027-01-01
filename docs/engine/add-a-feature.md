# Add a feature page

[Open the cloth example](../../examples/features/cloth/index.html)

Start in a [repository checkout](../start/get-the-engine.md#work-in-the-repository), in the folder with `vite.config.ts`. This exercise makes a temporary page called **Wind test**. Move the wind slider to see what changes. When making your own page, choose a new slug and replace the scene and description.

## Make a second page

1. Copy the **whole** `examples/features/cloth` folder to `examples/features/wind-test`. The entry needs `scene.ts` and `look.ts` as well as the HTML and module. Keep it alongside the other features so the imports still work.
2. In the new [HTML](../../examples/features/cloth/index.html), change the title and the loading card to **Wind test**. In the new [main.ts](../../examples/features/cloth/main.ts), change the first argument of **both** `startLoading` and `createLab` to `'wind-test'`. Keep the simulation names as they are.
3. In the [catalogue](../../examples/features/catalog.ts), duplicate the entire object containing `slug: 'cloth'` inside `FEATURES`. In the copy set `slug` to `'wind-test'` and `title` to `'Wind test'`. The folder and slug must match. For your own feature, include the area, layer, summary, keywords, limits, cost rows and a short example using the public imports.
4. Beside `featCloth` in the [site build](../../vite.config.ts) add `featWindTest: resolve(__dirname, 'examples/features/wind-test/index.html'),`. Without this, development can work while the published site has no page.
5. In [Compare data](../../examples/features/compare/data.ts), inside `shots`, add `'wind-test': ['wind=12', 14, 'Compare the flags above the washing.'],`. The three parts are the starting controls without a question mark, the frame to capture and a cue for the reader. Every feature needs a row, even when you have no measurements.

Run the following from the repository root. The first check catches a missing shot. The build includes the type check.

```sh
npm test -- tests/featureCompare.test.ts
npm run build:demo
```

## Check the picture and the controls

Run `npx vite preview` and open `/features/index.html` at the printed address. Find **Wind test** and open it. Open **☰ Panel** if the controls are hidden. Move Wind from zero to 12 m/s. Try the page again with `?backend=webgl` and `?backend=webgpu` on a device that supports both. Check the backend shown. Resize while it is running, including a narrow upright view. Stop preview with Ctrl+C.

For a different scene keep the shared [loading stages](../../examples/features/loading.ts) and [feature controls](../../examples/features/shell.ts). Draw a frame before calling `load.done()`. Send renderer failures to `load.fail`. Keep scene construction separate from the controls so a comparison can replay the same state.

In the [cloth loop](../../examples/features/cloth/main.ts) look for `measuring` and `meter`. In a capture let the meter drive the frames instead of scheduling a second loop. Hold the camera, seed and time fixed. If you have a real off state, give its query string in `offSwitch` alongside `shots`. Zero wind still simulates the cloth, so this example has no off state. Count draws and triangles on each tier and say whether the effect adds geometry, work per pixel or a separate pass.

## Include the five previews

If Playwright has no Chromium yet, run `npx playwright install chromium`. Capture only your page from the build. Use a fresh output folder for each new design.

```sh
node scripts/features-compare.mjs --built --resume --page=wind-test --width=480 --timeout=600000 --out=node_modules/.wind-preview
```

Inspect the five WebP pictures in `node_modules/.wind-preview/wind-test` at their original size. Check that the subject is visible and the controls are out of the way. If you change the page, rebuild and capture again. Then stage the inspected pictures, rebuild the site so it sees the new files, and test the gallery.

```sh
npx vite-node scripts/features-previews.ts node_modules/.wind-preview
npx vite build
node scripts/features-gallery-smoke.mjs
```

The gallery check opens **Compare** on a phone-sized page. It does not run the scene. For a real feature include the new folder under `examples/public/quality` and the updated `index.json` beside it. Software pictures provide no hardware timings. Leave unmeasured values out. When you [add a guide](write-a-guide.md), its example can use the same slug.

If you only tried the exercise, discard the Wind test edits, including the generated quality files, before starting your own feature.
