# Compare feature quality

Open **Compare** in a feature's controls or choose **Compare pictures** in the catalog. A page without pictures offers **Test on this device** instead. The catalog shows **Compare costs** as soon as it has measurements. Tables show only measured metrics for the selected view. When all four steps look similar, as in the current Rooms, Towns and Buildings previews, the page opens with one Phone picture. Choose **Compare side by side** for all five levels. When only Ultra looks different, the first pair is Phone and Ultra. A detail view opens at 4×. Use Zoom to return to the whole picture. You can also append `?tab=compare` to a lab URL. Pick a level for each side and drag the divider, or use its arrow keys. Choose Off to compare against the opposite level with that effect disabled. The full-screen control works inside the page even without the browser Fullscreen API.

[Duck and cascade](quality-compare/phone-detail.png) · [Similar levels](quality-compare/phone-similar.png) · [Before pictures arrive](quality-compare/phone-local.png) · [Phone preview](quality-compare/phone-compare.png) · [Desktop preview](quality-compare/high-compare.png) · [Catalog](quality-compare/high-table.png)

**Test on this device** runs each tier in its own same-origin frame, sequentially, at 640 × 360 CSS pixels. It defers the parent lab's animation while testing. The actual render resolution and backend appear under the table. Each instrumented lab warms up for at least three frames and 700 ms, then samples for about five seconds per side. Closing the dialog cancels the test. Stop retains completed results. Copy result copies JSON locally. Nothing is uploaded.

## Catalog audit for release 120

The starting point was `c79c1327b` on the Studio train. There were 67 entries
including unlisted trials. Release numbers here describe the builds used
for the pictures. The rc.111 captures came from the r186 checkout. The
rc.113 picture commits already used r188, before the public rc.118 release.

**No gallery (3)** — `burning`, `decals`, `game-feel`.

**Before r188 (41)** — `active-ragdoll`, `animals`, `animation`, `baked-light`, `buildings`, `cloth`, `colour-grade`, `drawings`, `effects-system`, `evening-street`, `explosions`, `faces`, `flocks`, `foliage-wind`, `fracture`, `furnishings`, `ground-tracks`, `hyper-foliage`, `lens-light`, `materials`, `night-streets`, `paper`, `physics`, `planet`, `post-optics`, `rewind`, `roadmap`, `rooms`, `ropes`, `scans`, `shadows-gi`, `sky-day-night`, `sound-space`, `sound-studio`, `storm`, `subsurface`, `terrain`, `towns`, `tree-designer`, `vehicles`, `weather-wet-streets`.

**On r188 without counts (8)** — `dream-passage`, `listening-mix`, `living-sound`, `material-sound`, `room-sound`, `street-minds`, `water-interaction`, `world-roads`.

**On r188 with hardware measurements (15)** — `clustered-lighting`, `deep-surfaces`, `dense-scenery`, `film-camera`, `fire-volume`, `fur`, `glass`, `grass`, `liquids`, `live-light`, `many-shadows`, `open-water`, `portals`, `rt-trial`, `weathering`.

All 67 entries now have five pictures and any matching Off views.
The built gallery passed a touch check at 390 pixels wide, opening every
entry and decoding all 485 pictures. The 340 new software pictures and
reports replace the older software sets. The gallery grew from 15,225,345
to 15,587,292 bytes. The 145 hardware pictures and timings stayed together.
Two older hardware sets need a new visit on the reference machine. Dense
scenery still shows the test shapes and Live light uses different framing
on Phone. Avoid using those two sets to judge detail in the newer scenes.

[The course and its counts](../proof/j351/phone-game-feel.png) ·
[Why the diner shows one picture first](../proof/j351/phone-similar.png)

## Try the seven new comparisons

In **Compare pictures**, put High on the left and Off on the right. Move the divider over the detail you want to check. Off keeps the left side's quality level.

| Lab | What to look for |
| --- | --- |
| Everything that glows lights the world | Look for colour spilling onto the shop wall. On Phone both sides use direct light. |
| A shadow for every light | Check the pool of light around the car near the crossing. Off disables shadows from the local lights. |
| Windows to elsewhere | Look for the beach through the door in the snow. Off leaves the static panels. |
| Glass, ice and crystal | Follow the light through the bottles. Off uses plain glass. |
| Surfaces with real depth | Look along the cobbles. Phone uses shading, higher settings add relief and Off shows the flat material. |
| Time leaves marks | Compare 65 years of wear on the brickwork and car with the same view at year zero. |
| A camera with a hand behind it | Compare the opening shot with the chase view behind the car. |

The gallery pairs the seven WebGPU captures with their measured reports. Compare On and Off at the same level. The street and aged house use different framing on Phone. The linked software previews below show the earlier camera study.

Earlier phone previews of [the doorway](quality-compare/phone-r188-portals.png), [the aged house](quality-compare/phone-r188-weathering.png) and [the shop lights](quality-compare/phone-r188-live-light.png).

## Reading the results

**Software preview** shows the work in the frame you see. Draws count commands
sent to the renderer. Triangles include all reported passes, so shadows can add
to the total. Pixels give the render width and height. Canvas 2D has no triangle
count. You can switch the table between On and Off when a scene has both.
The software gallery never reports a speed. Use **Test on this device** for that.

The picture tool uses the same camera, seed and frame number at every level.
The snow drive also starts from the same length of track. The burning sheet
advances in fixed steps on the main thread so the worker cannot race the camera.
Off keeps the paper unlit. The normal interactive labs keep their animation loops.


* **Feature share** subtracts the baseline at the same tier, resolution and backend. **Whole page** and **Off baseline** show the raw observations. Blank cells mean no comparable measurement. Negative deltas can occur with noise and overlapping work.
* Light is below 1 ms, Medium below 4 ms, Heavy at or above 4 ms, using the larger available CPU or GPU delta. CPU measures drawing and simulation submission, GPU needs timer support. Neither means elapsed frame interval.
* Graphics memory is the renderer's tracked resources in MiB. The shader count uses its program count. Compile time covers observed WebGPU pipeline creation calls and their pending promises, counting overlapping time once. It excludes earlier setup and isn't an isolated driver benchmark.
* A 35% rise in median frame interval from the first third to the last warns of possible throttling. Backgrounding is reported separately. Repeat in a visible tab before drawing conclusions.
* Similarity compares mean absolute RGB differences on a 96 × 54 grid, with a threshold of 1.4 out of 255. Check fine details with Zoom. In particular, Phone and High fire both use particles. Only WebGPU Ultra shows the volume. The software previews cannot establish whether that cost pays off.

## Reproduce

```sh
npm run features:compare -- --page=fur
npm run features:compare -- --page=first --levels=phone,high --width=480
npm run features:compare -- --page=fur --levels=phone,high --width=480 --time
QUALITY_PREVIEW=node_modules/.quality node scripts/features-compare-smoke.mjs --sample
```

The default output is under `node_modules/.quality`. Add `--time` for local timing. The smoke uses that directory as a private reference after a timed run and exercises touch, keyboard, sorting, a local reading and cancellation. Pictures load on demand. The catalog lists a software preview next to every feature that still needs hardware measurements. Open a picture to see the work in that frame. Only timed runs enter the cost rankings.

### Inspect software previews

Build first for faster local loads. Use the same viewport for every level. Review each picture before staging. The `software` selection leaves hardware sets alone. To capture a smaller batch replace `--page=software` with `--page=towns,roadmap` and choose an empty output directory.

```sh
node_modules/.bin/vite build
npm run features:compare -- --page=software --built --resume --width=480 --timeout=600000 --out=node_modules/.preview
node_modules/.bin/vite-node scripts/features-previews.ts node_modules/.preview
node_modules/.bin/vite build
node scripts/features-gallery-smoke.mjs --all
```

If interrupted, run the capture command again. The optional `--resume` flag reuses samples from the same built page and size in a sibling `.progress` folder. Use a fresh directory when changing external assets or capture logic.

The staging command accepts several directories. The last report for each page wins. All five levels must be present, with matching Off pictures where supported. It requires untimed frame counts, labels them as software and refuses to replace a hardware report. The last command checks a complete built catalog at phone size. It opens every comparison by touch, decodes both sides and checks the software counts and keeps them separate from the device timing table.

### Measure on the reference machine

After upgrading to three.js r188 run **one** of these commands at the repository root. Each captures WebP pictures, runs the timing passes, and writes the per-page reports and `examples/public/quality/index.json`. The first command measures just the five initial pages. The second measures one named page. The last covers the whole catalog. Use the real device label in place of P1000 if it differs. Review the output and size before committing.

```sh
FRESNEL_GPU=1 npm run features:compare -- --page=first --publish --machine=P1000
FRESNEL_GPU=1 npm run features:compare -- --page=fur --publish --machine=P1000
FRESNEL_GPU=1 npm run features:compare -- --publish --machine=P1000
```

The site pass checks hardware WebGPU, uses a 960 × 540 viewport and five tiers and preserves a feature's old references if a pass fails. WebP encoding targets 150 kB per picture. The command exits with an error for incomplete runs or a collection over 25 MiB. A Phone preset on a workstation is still a workstation measurement.

## Adding a lab

1. Register it in `examples/features/catalog.ts` and the site build. Use the shared lab frame or add the slug to the custom controls in `examples/features/compare/bootstrap.ts`.
2. Connect its render function to `meter` in `compare/measure.ts`. It owns the animation clock only in a measurement or capture. Pass the renderer or game pipeline, and use the supplied timestamp for simulation. Start any demonstration action before the first measured frame.
3. Choose the camera, query, frame number and a short viewing tip in `compare/data.ts`. If the effect has a real baseline add its query to `offSwitch`. The same camera, seed and preset apply on both sides. Labs with a single fixed rendering path can show five matching pictures.
4. For a fine detail add a center point to `details` on the 480 × 270 grid, then capture with `--width=960`. Both the comparison and its similarity check start on that quarter-width crop. Keep the full image for zooming out. Test the view on a small screen.
5. Check the five pictures and all applicable baselines. A quiet image can hide a meaningful change in motion or sound. The fracture comparison starts after the objects have been cut and measures the falling pieces. The mixer measures its display alone. For audio tests listen in the live lab.

Run `npx vitest run tests/featureCompare.test.ts` to check the catalog and query pairs.
