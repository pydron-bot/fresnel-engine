# Curbside Studio

[Open Test Lake](https://deeek.org/fresnel-engine/studio/curbside.html?map=testlake) or [edit City](https://deeek.org/fresnel-engine/studio/curbside.html?map=city). The map editor is part of the showcase. Run the root Vite server with `npm run dev` and open `/studio/curbside.html` for local development.

1. Search **Assets** for streetlamp. Tap its count to locate the first one. Use the arrows in the inspector to step through all copies. Use **Model** to swap one or **Replace all** for a whole set. The paint control affects paintable model surfaces.
2. Choose an unused asset marked + and tap the map to place it. For an existing asset choose **Place another**. Tap Assets to cancel placement. Drag to pan, use + to zoom in for individual props.
3. Select a building to edit its dimensions and district or sign. City buildings snap to quarter turns. Tap a junction to cycle its control, change speeds or extend a road. Set start places the spawn. Keep it on dry pavement. Geometric overlaps and inaccessible routes need play testing.
4. Undo and redo cover 16 changes. Drafts are local to this browser, one per map plus one imported file. Use one editing tab per draft. Export a backup before replacing an import or clearing browser data.
5. Test drive opens the game using a session copy and separate custom-map progress. Use browser Back to return. Export JSON to share through My Maps. Changing a local draft never publishes it.

This page edits Curbside map format 1. It preserves story and activity data. Studio Worlds handles separate .fworld projects with imported GLB files. A model placed there will not appear in Curbside. The map editor uses the in-game prop catalog.

After `npm run build:demo`, run `npm run test:curbside:studio` to exercise phone layout, four maps, draft restore and a drive. The document tests compare no-edit exports to the shipped source files and validate edited maps with the game reader.

### Inspect a placement

Open the inspector, select a streetlamp and drag its model to orbit. The viewer loads the prop pack on demand, shares one canvas and redraws on input. Its neutral studio lighting makes the shape easy to inspect. Paint and daylight should be checked in the game. A procedural prop without a standalone mesh uses the test drive for preview.

The original map layouts are preserved. Test Lake has new placements in its JSON. Fresh City, Low Key and Northridge drafts include the additional vegetation from `districtPlanting.json`. An older local draft keeps its existing plants until you choose Original. Export the old draft first to keep a copy. Street landmarks depend on fixed road coordinates and stay off for custom layouts.

### Change a job and a route

1. Open City and tap **Activities**. Under **Jobs**, select **WRONG STOP**. Change Reward from 300 to 575 and edit Doreen's first closing line. Tap outside the field to save each change.
2. Choose **Races**. Select the race and checkpoint, then **Locate**. Tap **Move on map** and tap the road where the gate should go. Undo restores the previous location. A route that passes the file checks can still be impossible to drive.
3. Use the same controls for a payphone, package or frenzy. For a frenzy, enter a positive whole target and a duration between 5 and 600 seconds. Test Lake has no activities.
4. Export the map, then test the draft. The editor changes existing activities. Adding mission steps or changing the story logic still requires editing the map file.

### Traffic and pursuit checks

After building the showcase, run `xvfb-run -a npm run test:curbside:wheels` on Linux with Vulkan support. The browser checks changing traffic and police wheel rotations on both backends and switches the 30 FPS cap on and off. Very distant vehicles use simplified models. For a manual check, choose Bus pursuit or Tow pursuit in Engine milestones. Drive to trigger the chase, release the accelerator on a straight and watch the gap behind the rear bumper. Compare the sedan on the same road. A deliberate ram can still cause an impact.

### Port Sterling

[Drive the port](https://deeek.org/fresnel-engine/curbside-city/index.html?play=1&view=chase&map=sterling) · [Edit the port](https://deeek.org/fresnel-engine/studio/curbside.html?map=sterling) · [After Hours](https://deeek.org/fresnel-engine/curbside-city/index.html?afterhours=1&map=sterling)

Take the first right from the union office for West Span. Turn left on the far bank to follow South Basin to the second bridge. Both crossings use the same flat driving surface as Test Lake. The towers and freighter are scenery. The moving cranes have solid feet and the container stacks block cars. The cranes do not move cargo between vehicles. Fixed scenery stays off in Studio test drives so it cannot obstruct moved roads.

The map source is `examples/public/assets/curbside/maps/sterling.json`. Edit the road and mission data in Studio, export the JSON and regenerate the replay board with `node examples/replay/extract-regions.mjs`. Update `regionalRoutes.ts` if a contract junction moves. The dock kit is generated by `scripts/blender/curbside_harbor.py`. Blender bakes ten short occlusion rays per face corner into vertex paint. At load the game batches the fixed kit and instances the moving hoists.

After a standalone build, run `node scripts/curbside-port.mjs` and repeat with `--webgpu`. Set `ROADMAP_SHOTS` to an existing directory for screenshots. The three sampled views check the phone draw and triangle limits. They do not measure sustained device performance.
