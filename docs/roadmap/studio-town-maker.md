# Town designer

Use [Room designer](studio-room-maker.md) to fit a diner or guest suite behind a street door. **File → Fit rooms across town** furnishes all suitable untouched addresses in one undo step.

Open **Studio → Curbside → Town designer** (`studio/towns.html`). On a phone the street plan sits below the 3D view. On a larger screen the views sit side by side.

## From a street to a test drive

1. Select **Small town** and **Standard**. The default town uses the frontage and junction rules from the Exit 195 study on flat land. Choose **Highway stop** for a highway and forecourt, **Port** for a quay with piers, or **Suburb** for smaller streets with detached and row houses.
2. Tap **Above** to see the layout. Drag the view to orbit. Tap a building on the plan to face its front. On a small screen use **+** to zoom around the selection, drag empty ground to pan and tap **Fit** to see the full plan again. The arrows on either side of the address list step through buildings and streets.
3. Choose the first address. Set its building type to **Shop** and change the name. Drag the building or enter X and Z in metres. **Turn** rotates by a quarter turn. **Remove** clears the lot. **Undo** reverses one operation. Studio refuses placements in a street, inside another building or beyond the town boundary.
4. Pull a cross street sideways on the plan or select it and use **Move street**. This moves its junctions together. Unedited frontages follow. A street cannot pass through a building you placed.
5. **Roll** changes the seed. It changes unedited buildings and their positions within the lots. The street network stays in place. Hand edits, shop names and removals survive. **Restore** returns the selected address or street to generation. **File → Clear hand edits** resets all of them.
6. Under **File**, name your town and choose **Save design**. The JSON file contains generation settings and the exceptions you made. **Load design** opens it again. Studio also keeps one working design in this browser. If another tab saved a different copy, save to a file before reloading.
7. Tap **Open map**. Studio creates a new local [Curbside map](curbside-maker.md) and opens it in the map editor. **Test drive** starts Curbside on Main Street. Use **Edit town** in the game to return to that map. Studio home lists the map separately. Opening another copy from the designer leaves your existing maps alone.

## What transfers

The two views use one plan. Streets, junctions, footprints, quarter turns, shop names, trees, piers and the start position are written as native Curbside map records. The game draws its own building styles. A designer diner, for example, becomes a shop lot. The preview uses the Studio building generator. Its detailed meshes and atlas are not embedded in the game map. Changes in the map editor stay in that copy.

The town uses Studio's existing phone limits of 40 buildings, 32 road segments and 2,000 m of roads. The amber message shows the fitted and requested totals. The designer keeps your hand placements first, fits generated houses in the remaining slots and omits optional return links to shorten long roads. The same fitted layout goes to the map editor. A change that cannot fit is rejected. The original generation settings stay in the design file.

## Verify locally

Run `npm test -- tests/studioTownMaker.test.ts`. The test builds 60 towns across the four kinds and three sizes and reads them with both map readers. Run `node scripts/studio-town-maker.mjs` for the touch and desktop checks. Use `--preview` after `npm run build:site` to run on the built site. Set `ROADMAP_SHOTS` to a directory to save views.
