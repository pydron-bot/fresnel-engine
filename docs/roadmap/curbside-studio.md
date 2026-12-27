# Curbside Studio

[Make a town of your own](../games/make-a-town.md) with streets, a coast, buildings, jobs and a race.

[Open Test Lake](https://deeek.org/fresnel-engine/studio/curbside.html?map=testlake) or [edit City](https://deeek.org/fresnel-engine/studio/curbside.html?map=city). The map editor is part of the showcase. Run the root Vite server with `npm run dev` and open `/studio/curbside.html` for local development.

1. Search **Assets** for streetlamp. Tap its count to locate the first one. Use the arrows in the inspector to step through all copies. Use **Model** to swap one or **Replace all** for a whole set. The paint control affects paintable model surfaces.
2. Choose an unused asset marked + and tap the map to place it. For an existing asset choose **Place another**. Tap Assets to cancel placement. Drag to pan, use + to zoom in for individual props.
3. Select a building to edit its dimensions and district or sign. City buildings snap to quarter turns. Tap a junction to cycle its control, change speeds or extend a road. Set start places the spawn. Keep it on dry pavement. Geometric overlaps and inaccessible routes need play testing.
4. Undo and redo cover 16 changes. Drafts are local to this browser, one per map plus one imported file. Two tabs on one draft follow each other. Export a backup before replacing an import or clearing browser data.
5. Test drive opens the game using a session copy and separate custom-map progress. Use **‹ Edit town** or browser Back to return to your place. Export JSON to share through My Maps. Changing a local draft never publishes it.

This page edits Curbside map format 1. It preserves story and activity data. Studio Worlds handles separate .fworld projects with imported GLB files. A model placed there will not appear in Curbside. The map editor uses the in-game prop catalog.

After `npm run build:demo`, run `npm run test:curbside:studio` to exercise phone layout, seven maps, the exported file, draft restore and a drive. The document tests compare no-edit exports to the shipped source files and validate edited maps with the game reader.

### Inspect a placement

Open the inspector, select a streetlamp and drag its model to orbit. The viewer loads the prop pack on demand, shares one canvas and redraws on input. Its neutral studio lighting makes the shape easy to inspect. Paint and daylight should be checked in the game. A procedural prop without a standalone mesh uses the test drive for preview.

The original map layouts are preserved. Test Lake has new placements in its JSON. Fresh City, Low Key and Northridge drafts include the additional vegetation from `districtPlanting.json`. Street landmarks depend on fixed road coordinates and stay off for custom layouts.

### Street plants in the exported file

The game adds 132 street plants to the City, 131 to Low Key and 96 to Northridge, after everything else, because a tree's model goes by its place in the list. Studio shows them among the props with a mark, `planted`. **Export** writes the marked ones to a list of their own, `planting`, and the rest to `props`. The game uses `planting` in place of its own list, so an unedited export gives the same town, and a plant you moved or removed stays moved or removed.

- Test drives, My Maps, Director and Import read both lists as one.
- A draft, project or campaign from before the marks is compared with the known plants. If all are where Studio put them, nothing changes for you. If only some are, Export asks first and then writes the plants as the draft shows them. One you had moved stays a plant if it stands between two known ones in the list.
- A map with none of them is exported without the list, and the game adds its own.
- **Export** in Studio's list of projects writes the same file. A file from a project's folder is a draft, with the marks still in it: open it in Studio and export it.

A start point you set is where the car starts. The City and Palmera have a start of their own in `places/<id>.ts`, which counts only until the map's start point is moved.

### Change a job and a route

1. Open City and tap **Activities**. Under **Jobs**, select **WRONG STOP**. Change Reward from 300 to 575 and edit Doreen's first closing line. Tap outside the field to save each change.
2. Choose **Races**. Select the race and checkpoint, then **Locate**. Tap **Move on map** and tap the road where the gate should go. Undo restores the previous location. A route that passes the file checks can still be impossible to drive.
3. Use the same controls for a payphone, package or frenzy. For a frenzy, enter a positive whole target and a duration between 5 and 600 seconds. Test Lake has no activities.
4. Export the map, then test the draft. Use **Add step** and tap its destination to extend a job. The map file still holds advanced logic such as actor spawns.

### Traffic and pursuit checks

After building the showcase, run `xvfb-run -a npm run test:curbside:wheels` on Linux with Vulkan support. The browser checks changing traffic and police wheel rotations on both backends and switches the 30 FPS cap on and off. Very distant vehicles use simplified models. For a manual check, choose Bus pursuit or Tow pursuit in Engine milestones. Drive to trigger the chase, release the accelerator on a straight and watch the gap behind the rear bumper. Compare the sedan on the same road. A deliberate ram can still cause an impact.

### Northpass

[Drive the park](https://deeek.org/fresnel-engine/curbside-city/index.html?play=1&view=chase&map=northpass) · [Edit the park](https://deeek.org/fresnel-engine/studio/curbside.html?map=northpass) · [After Hours](https://deeek.org/fresnel-engine/curbside-city/index.html?afterhours=1&map=northpass)

A national park in early autumn. Drive there over Northridge's gorge bridge: the road goes on through the fog and into the park by its tunnel ([how](curbside-travel.md)). It is the first Curbside map with hills: see [Hills](../curbside-places.md#hills).

| Go to | For |
|---|---|
| Mirror Lake | The lodge, its jetties and canoes |
| The gorge | The arch bridge, and the falls from the pull-in at the end of Falls Road |
| Lookout Ridge | Five legs of switchbacks, a race up them, and the whole park from the top |
| The Old Grove | Cedars and firs up to 41 m tall, and a road through one of them |
| Birch Flats, the burn, the larches | Woods of one kind each |
| Eagle Creek | A sawmill nobody runs, its trestle and the last train |
| Sulphur Flats | Hot springs. They steam most at dawn |
| Main Street | Shops, the diner, gas, the ranger station (police), the clinic (hospital) and the motel |

By day hikers walk the eight footpaths and rangers stand at the trailheads. Campfires burn from 16:00 to 01:30. Winifred, in the lookout, has three jobs. Four things happen only here ([events](../curbside-events.md)): elk crossing the road, a lost hiker, smoke below the lookout and, after 23:12, a train on the old line. To see one now, pause, open Observe and pick it under Street events.

| To change | Edit |
|---|---|
| Land, roads, lots, props, jobs | `scripts/curbside-northpass-map.mjs`, which writes `maps/northpass.json`. An export from the Studio replaces that file, and the script would overwrite it |
| Where the park's models stand | `parkLayout.ts` |
| The models | `scripts/blender/curbside_park.py`, then `blender --background --factory-startup --python scripts/blender/curbside_park.py` |
| Falls, steam, leaves, shafts of light, signs | `park.ts` |
| Woods, sky, colour, contracts | `places/northpass.ts` |
| Its events | `events/park.ts` |
| The road from Northridge | `travel/links.ts`, and `WAY_IN` in the map's script for the land under it |

After either script, run `node examples/replay/extract-regions.mjs` and `npx vitest run tests/curbsideNorthpass.test.ts`. The test checks the grades, the lake, the bridges' rails, that nothing stands in a road, and the kit's size.

`npm run test:curbside:northpass` looks at 26 views without a build, by day, night and in rain. Add `-- --webgpu` for the other renderer, `-- --budget` for the heaviest views on every road, and `ROADMAP_SHOTS=<dir>` for pictures.

### Palmera

[Drive the front](https://deeek.org/fresnel-engine/curbside-city/index.html?play=1&view=chase&map=palmera) · [Edit the town](https://deeek.org/fresnel-engine/studio/curbside.html?map=palmera) · [After Hours](https://deeek.org/fresnel-engine/curbside-city/index.html?afterhours=1&map=palmera)

A resort coast, on the Skyway between Port Sterling and Low Key. It is built around the evening: go at 19:00 and stay for the neon.

| Go to | For |
|---|---|
| Ocean Parade | A mile of deco hotels, palms down the middle, café terraces and valets |
| The beach | Six lifeguard towers, volleyball, surfers, a boardwalk, and a bandstand that plays from 19:00 |
| The pier | A big wheel, a carousel and stalls over the water. Some nights there are fireworks |
| The canals | Seven humpback bridges, villas and moored boats. Launches go round |
| The marina | Five jetties of yachts, and the Yacht Club |
| Casino Palmera | A fountain court, supercars on a good night, and searchlights |
| El Mercado | Halls, murals and food trucks |
| The gardens | A glasshouse in a jungle |
| The hill | Modern villas on a winding road, and the whole bay at sunset from the top |

Dolores, at the front desk, has three jobs. Five things happen here and nowhere else: a yacht slips its mooring, supercars gather outside the casino, a band draws a crowd, somebody robs the casino, and a valet hands over the wrong keys.

| To change | Edit |
|---|---|
| Land, roads, lots, props, jobs | `scripts/curbside-palmera-map.mjs`, which writes `maps/palmera.json`. An export from the Studio replaces that file, and the script would overwrite it |
| How a hotel, villa or hall is built | `resort/deco.ts`. A lot's size, `seed`, `roof` and `sign` pick the shape |
| Quays, bridges, the pier, the Skyway | `resort/shore.ts` |
| Where rides, boats, towers and trucks stand | `resort/layout.ts` |
| The models | `scripts/blender/curbside_palmera.py`, then `blender --background --factory-startup --python scripts/blender/curbside_palmera.py` |
| People on the sand and the boards | `resort/people.ts` |
| Fireworks, searchlights, murals, signs | `resort/show.ts`, `resort/murals.ts`, `resort/signs.ts` |
| Its events | `resort/events.ts` |
| Planting, sky, colour, sounds, contracts | `places/palmera.ts` |

After either script, run `node examples/replay/extract-regions.mjs` and `npx vitest run tests/curbsidePalmera.test.ts tests/curbsidePalmeraEvents.test.ts`. The first checks the grades, that boats float clear of each other, that nothing stands in a road, and the kit's size. The second takes part in its events; `curbsideEvents.test.ts` plays each to its end and cuts it short, as it does every place's.

`npm run test:curbside:palmera` looks at the place without a build, at noon, sunset, night and in rain. Add `-- --webgpu` for the other renderer, `-- --tier=high` for another tier, `-- --only=parade-night,pier` for some views, `-- --budget` for the heaviest views on every road, and `ROADMAP_SHOTS=<dir>` for pictures.

### Port Sterling

[Drive the port](https://deeek.org/fresnel-engine/curbside-city/index.html?play=1&view=chase&map=sterling) · [Edit the port](https://deeek.org/fresnel-engine/studio/curbside.html?map=sterling) · [After Hours](https://deeek.org/fresnel-engine/curbside-city/index.html?afterhours=1&map=sterling)

Take the first right from the union office for West Span. Turn left on the far bank to follow South Basin to the second bridge. Both crossings use the same flat driving surface as Test Lake. The towers and freighter are scenery. The moving cranes have solid feet and the container stacks block cars. The cranes do not move cargo between vehicles. Fixed scenery stays off in Studio test drives so it cannot obstruct moved roads.

The map source is `examples/public/assets/curbside/maps/sterling.json`. In Studio you can change its junctions, speeds, buildings, props and start point, and the rewards, talk and places of its activities. **Build** changes its land, its roads and their bends, and **Activities** the steps of a job. Export the map in place of that file and regenerate the replay board with `node examples/replay/extract-regions.mjs`. Update `regionalRoutes.ts` if a contract junction moves. The dock kit is generated by `scripts/blender/curbside_harbor.py`. Blender bakes ten short occlusion rays per face corner into vertex paint. At load the game batches the fixed kit and instances the moving hoists.

After a standalone build, run `node scripts/curbside-port.mjs` and repeat with `--webgpu`. Set `ROADMAP_SHOTS` to an existing directory for screenshots. The six views cover the union office, bridge, shop fronts, freight markings, a fire truck in the rain and a night shift. Add `--yard` to start at the new camera preview and check the switch back to driving. Each sample checks for the requested backend, the dock kit, nearby container details, that the car is not sinking, at most 165 draws and 310,000 triangles. The rain check also requires water on the windshield. These are scene budgets. To check sustained frame time and heat, drive the same loop for 15 minutes on a phone.

In the 0.99.19 software-rendered phone run at 852 × 393, the largest draw count was 97 at the shops. The largest triangle count was 145,327 at the quay. [WebGPU screenshot of the quay](port-sterling/quay.png) · [WebGL 2 screenshot of the fire truck](port-sterling/rain.png)

#### Waterfront finishes in 0.99.22–24

* [Freight yard](https://deeek.org/fresnel-engine/curbside-city/index.html?map=sterling&play=1&view=chase&hour=16.5&quay=1) starts with an eight-second camera move. Steer, accelerate or move the camera to return to the car. Look for the bay numbers in front of the stacks and the wear in the tire tracks.
* [Night shift](https://deeek.org/fresnel-engine/curbside-city/index.html?map=sterling&play=1&view=chase&hour=22&quay=1) shows the West Span lights beyond the freight yard. Follow the quay to the shops for warm interiors against the cool blue fill.
* To change the palette, edit `STERLING_SKY_KEYS` and `STERLING_GRADE` in `curbsideLook.ts`. The sky dome, exposure and lights share that clock. The other maps retain their own lighting.
* The cargo image is projected onto the shells, corrugations and deck stacks in model space before batching. Keep the five paint rows in the same order as the Blender kit. The two reserved lamp colours are exempt from the occlusion bake. The mooring posts and fenders are visual details, merged with the fixed geometry. `quayFinish.ts` adds a draw for the painted bays and one more after dark for the light pools and halos. No additional dynamic lights or shadow maps are needed.

The 0.99.24 browser checks at 852 × 393 with `--yard` sampled seven views. The largest draw count was 101 at the shops on both backends. The busiest geometry was the quay with 176,112 triangles on WebGPU and 176,118 on WebGL 2. The run used software rendering. These counts do not measure sustained frame rates on a phone.

Curbside uses `TrafficSystem.visualHooks.visible` on phones to filter the nearby GLB instances against the active camera frustum. A 10 m sphere keeps the longest vehicles and nearby shadow casters in the batch. The simulation, lights and wheel phase continue off screen. The City’s first-person explosion benchmark peaked at 142 draws and 287k triangles locally on WebGL 2.

[Freight yard screenshot](port-sterling/freight-yard.png) · [Rain at night screenshot](port-sterling/night-shift.png)

#### A short test drive

* [First light](https://deeek.org/fresnel-engine/curbside-city/index.html?map=sterling&play=1&view=chase&hour=6.5) starts beside the union office. Stop at the cyan ring. Take Paper Trail, collect three manifests and return to Nell. The second phone is on the south bank at (187, 106). For Bonded Cargo, look for the parked van 30 metres east. The vans unloading on the north bank are scenery.
* [Wet shift](https://deeek.org/fresnel-engine/curbside-city/index.html?map=sterling&play=1&view=chase&vehicle=firetruck&hour=20&rain=1) starts in a fire truck. Look for road repairs, wet lane markers and reflectors. Switch to the overhead view to check the hoists over the water. Wipers are exterior details. Reduced motion parks them and stops wind animation.
* In After Hours, try Change of Watch for a slow ferry stop, Last Container for timed speed gates or Glass Buoys for a run across both bridges with fragile cargo.

#### How the visuals scale

The sky and ground read a common wind displacement. `coastalSky.ts` interpolates coverage, altitude, density, type and edge lighting from Cloud Lab presets. Curbside samples a projected cloud layer on the existing dome and lit surfaces. It does not run Cloud Lab’s volumetric renderer. A 4 KiB strip supplies two distant skylines and chimney lights.

The Blender harbor kit stays under 512 KiB. Run `node scripts/blender/bake-freight.mjs` with Playwright Chromium to regenerate the five cargo finishes in the shared WebP atlas. Use `--check` on a matching browser and font installation to compare the bytes. `sterling.ts` batches the painted shells, culls corrugations and door locks in sections at 115 metres, and draws soft contact shadows as one mesh. Signs share a 512 × 512 texture. The moving hoists, parcels and sweeper brushes use instance transforms. When relocating permanent fixtures, move their collision footprints in `dockSites` and adjust shop paint in `quaySigns.ts` too.

`vehicleWeathering.ts` keeps one mesh on the active enclosed player vehicle. All 21 enclosed models use windshield geometry, damage and the paint shader. The 11 passenger and light vehicles with matching wheel profiles get arch mud, sidewall and brake details. Wheel overlays hide when steering or using independent sport suspension. The wear layer persists while driving the same vehicle, rinses in rain and resets on a model change or reload. The four open rides have no windshield layer.

#### Traffic and collisions in 0.99.20

[Drive the Sports GT at the port](https://deeek.org/fresnel-engine/curbside-city/index.html?map=sterling&play=1&view=chase&sport=1&vehicle=sports&hour=15). The port uses the same population budget as the city. Vans and pickups account for 30% of the random moving traffic mix, up from 20% downtown. Dedicated service vehicles and the reserved job van are separate from that roll.

Sport suspension and After Hours support permanent dents on the Sports GT, compact, sedan, muscle car, police cruiser, wagon, taxi, pickup and police SUV. A severe impact near the middle of a bumper can push the body behind the radiator or rear beam. Light damage and side dents leave those parts concealed. The internal assembly is allocated on the first deep buckle and uses at most one additional draw. A full repair hides the parts, and changing cars frees them.

To exercise the real collision path after building, run `node scripts/curbside-port.mjs --impact` and repeat with `--webgpu`. The fifth view starts a Sports GT at 33 m/s facing a container. The check requires the exposed assembly and applies the same draw and triangle limits after impact.
