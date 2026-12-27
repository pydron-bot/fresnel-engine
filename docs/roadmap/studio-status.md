# Studio work log

## Jobs 38 to 41 · review before release · wip/rev-towns

Escape on foot returns to Play with every button, and Ctrl+Z does nothing there. A curved bridge has a floor on the outside of its bend, also in Trail Valley. On WebGL 2 the engine gives the memory of a disposed geometry back, so redrawing a town no longer grows. A town has a budget of roads, metres, buildings and woods with a message in words, and the same one holds for a sketch file. A pinned house stands on the ground as it is now. Cars no longer turn through oncoming ones. The browser checks that start their own server load the Studio configuration, so the first run on a fresh machine finds the town player.

## Job 39 · shapes of land · feat/studio-land

Based on feat/studio-towns, including its traffic adapter and map repair. [How to use the tools, screenshots and limits](studio-land.md). Both road trials have **Land**. Each feature retains its ID and supports reshape, redraw, reverse and delete. Road grading follows the new ground. Slope rules use the final heights and explicit paint wins. Dry trials only gain a water surface while a coast or river exists.

Nine land tests passed, including four-way seams, conservation in the erosion brush, stable noise, curved ramps, paint priority and a river turning a road into a bridge and back. Browser edits by finger and mouse passed on software WebGPU and WebGL 2. The same sketch produced identical game bytes on both sides of the Studio / CLI comparison in each run. I inspected all twelve frames. No physical phone testing.

Full suite in eight shards — 5,672 passed, one skipped, one inherited Curbside failure described below. Typecheck, build, package check and Studio build passed. Site build passed with Node's heap raised to 4 GiB for that invocation after the default 2 GiB ran out. All 28 Studio scripts passed. The model test completed 63 crossings over six laps and returned to 81 geometries and 15 textures with 0.3 MiB of heap growth. I reviewed the first-hour pictures. The older road test and the full town redraw also passed on this branch via software WebGL 2.

**Suggested release text** — Sculpt hills, ridges, valleys, terraces, channels and coasts across tiles. Draw a ramp between levels, roughen a slope or move soil downhill. Paint by height and slope and keep the places you coloured by hand.

## Job 38 · final checks · feat/studio-towns

[Harbour town, 12 views and the redraw notes](studio-towns.md). All 28 local Studio scripts passed across runs. The first model walk under load counted 89 geometries against 76 initially. The same check alone passed six laps and 63 crossings at 81 geometries and 15 textures at home, with 0.4 MiB heap growth. No test or limit was changed. I reviewed the first-hour captures.

After the RoadGraph adapter change, typecheck, library and Studio builds, package check, site build and the complete WebGPU town test including the touch and mouse redraw passed again. Both redraws produced 28 houses. Studio and CLI agreed at 632,781 bytes on the original town. The only remaining unit failure is the inherited map check below.

### Regression details at bc48860d

Both control-only redraws passed on WebGL 2 (28 homes each), as did the existing Trail Valley editor and drive test after a fix for idle map presentation. The engine dependency check caught a direct reference to the urban kit. Studio now supplies RoadGraph. The API manifest, town and dependency tests passed together on rerun. Typecheck, library, package, Studio and site builds passed before that last wiring change. Studio typecheck passed again after it.

**For the Curbside owner** — The full unit run exposed four existing map-specific lines at `examples/curbside-city/game.ts` 10659–10660 and `examples/curbside-city/island/reactGroundHook.ts` 29–30. All four are in the base 43d2bef2. `tests/curbsidePlaces.test.ts` still fails on rerun. Neither the game nor that rule changed here. The remaining browser suites subsequently passed.

## Job 38 · Harbour town · feat/studio-towns

From wip/showcase 43d2bef2. [Guide, 12 pictures and redraw friction](studio-towns.md). New entry in Worlds, or open `world.html?world=town`. Roads, sidewalks, signal control, navigation tiles, frontage fill, pinned houses, woodland and spaced furniture share one undo history. Play starts automatically. The built-in town has 26 houses and 96 props. The control-only touch redraw with a different frontage pattern produced 28 houses, a bridge, two crossings and a wood.

The 33 targeted road, town and API checks passed. Software WebGPU on phone and desktop passed all six views each, same 632,781 bytes from the CLI and Studio. Peak phone counts across views were 62 draws and 155,745 triangles, with zero pipelines after lighting warm-up. The larger test results are above. Devices remain unmeasured. Traffic follows alignments and turns round at the ends. Changing light restarts it.

**Suggested release text** — Draw a street and watch traffic obey the lights. Grow a neighbourhood beside it and pin favourite buildings. Visit Harbour town at dusk, ride in a car and build the same streets for your game.

## Job 37 · music controls and startup audio · feat/studio-music-complete

[Try the changes and see nine screenshots](studio-music.md#try-the-instrument-controls). The first tap survives typing. Undo keeps the lane and loop. Small sliders audition live and releasing records one edit. Written scores resume at the current bar when rebuilding the room or sends. The key field normalizes Am and refuses bad input without stopping. Layer names, malformed notes and ranges get inline feedback. Drums and bassline show effective levels.

The shared engine sets the initial gains, filters and delay times immediately, then ramps subsequent changes. Rhythm pan follows live edits. The live silent-start test measured a zero peak. All 42 frozen six-second song openings passed with air disabled. Lowest RMS 0.014139, highest peak 0.335425. Curbside's 76 pieces and the mix checks passed without changing any trims or limits. The engine and Curbside music tests passed 30/30 and the library passed 47/47. Studio built, scene attach and playback passed, and the controls check passed on 390 × 844, 844 × 390 and 1360 × 920 Chromium. These are emulated screens and offline audio measurements. Physical playback and device performance remain unverified. Type-check, package, library, Studio and site builds passed. All 30 Studio scripts passed across runs. Shell files timed out opening a second tab, then hit a Chromium tab crash, and passed unchanged in isolation. Across 522 test files, 5,570 tests passed and one was skipped. Two harbour simulations timed out under load. The same file passed 36/36 alone under the original timeout.

Job 35 follow-up — the tree first-hour check passed on retry, completing the Studio checks for that branch. Job 36's unit run passed 5,568 with one existing skip.

**Suggested release text** — Adjust instruments while looping a section, keep your place on undo and browse songs without stopping. Silent tracks start quietly.

## Job 36 · music editor and proofs · feat/studio-music-complete

Started at origin/main 58a9f957, the latest published main when fetched. [Music guide and six pictures](studio-music.md#try-the-instrument-controls). Search five groups of Exo Genesis music. The production Studio build emits 42 separate JSON files. Loading the editor requested none of them. Selecting Bright Works requested one. Existing drafts still use the same key. Replacing an edited draft asks first and supports undo.

All 66 focused tests passed. Each song survived a round trip with every field intact. The coverage test reads the MusicDef interface. The first six seconds of each song rendered through the preview gain and compressor in Chromium at 44.1 kHz stereo. All samples were finite, the lowest RMS was 0.017514 and the highest peak was 0.399804. Free moods can vary. This measures the openings only.

The production browser check passed at 390 × 844, 844 × 390 and 1360 × 920. I inspected the frames. Five pad edits while playing, undo, cancel and accept replacement, reload, export, import, clear, and mood sections passed. The existing scene playback check also passed. These are automated touch and desktop runs without a physical phone or speaker check. Wider regression runs are in progress.

**Suggested release text** — Search 42 Exo Genesis tracks. Shape a free mood section by section and adjust each instrument, room and echo while listening. Clear a setting to return to its default.

## Job 35 · roads review fixes pushed · feat/studio-roads

Merged rc.85 at 58a9f957. All seven review points are in. 14 road tests passed, including two thresholds of ±7.5 m with Bridge / tunnel at 8 m, 49 crossings across R1, both R3 approaches, a lane on a tunnel roof and clearance under a bridge. The browser drive passed on software WebGL 2 and WebGPU with touch and mouse. I checked all 28 frames. Escape in mid-stroke, undo by gesture, a stale tab and backup of unreadable data all passed. The two-tab test uses a shared browser context. The complete rc.85 regression run is still in progress.

[How to try it and limits](studio-roads.md). Checking the stored value and listening for changes protect ordinary two-tab editing. Local storage cannot make two simultaneous writes atomic. Reloading discards any local edits since the pause.

**Suggested release text** — Drive through open tunnel mouths, join hillside roads and undo a single drawing stroke. A second tab now warns before overwriting a road sketch.

## Job 30 · feat/studio-roads · Trail Valley

[How to draw, change and drive roads](studio-roads.md). Branch starts from rc.84. Open `world.html?world=roads` or use the Worlds picker. Eight focused tests passed including exact seam copies, undo of a cross-border edit, the crossing, tunnel, grade separation, forward and reverse bridge sweeps, and continuous car height. Chromium WebGPU and WebGL 2 both passed on touch and mouse. Each ran all three routes, hit the barrier deliberately, came back to Edit and restored the sample after deleting everything. Peaks across sampled frames were 14 draws and 102,389 triangles, software only. [Bridge](studio-proof/roads-bridge.jpg) · [Tunnel](studio-proof/roads-tunnel.jpg) · [Junction](studio-proof/roads-junction.jpg). The first phone check found a status label intercepting taps, then a freehand stroke could swallow Finish. Both fixes are on this branch. Library, package, site and Studio builds passed. Shared regressions are still running.

This is a separate local sketch on the original 3 × 3 terrain. No saved format changes. Static signals and a road-following test car with swept barrier contacts. No traffic. Use open bends and two approaches per junction. Storage, handoff and custom-shape limits are in the guide.

**Suggested release text** — Draw a road through Trail Valley, move its points across tiles, and drive through the crossing, over the bridge and under the hill. Undo a whole gesture in one step.
## Job 35 · young tree review fixes pushed · feat/tree-youth

Merged rc.85 at 58a9f957. [Opening earlier designs](studio-trees.md#opening-saved-trees-on-rc85) gives the per-species cutoffs. An unchanged generation-1 grove of 200 mature oaks uses the instanced path again. Changed shapes keep the original model, including through a rename. Edit tree warns when saving a shape change will replace it. Generation-1 trellises keep their old mesh. The requested rounding changes the unreleased generation-2 fingerprint to `778ba48a5eab0829`.

39 stand and compatibility tests passed. The reference covers both tiers and three levels from rc.85, with byte digests at the boundaries. In a separate comparison, 240 trellises agreed in vertex and index counts and centimetre-rounded positions across Node 24 and Chromium. The recovery test passed, as did browser device loss in the editor and forest on software WebGL 2 and WebGPU. I checked all ten screenshots including retry after the canvas changed and warm-up failed. The full regression pass, including the rename smoke, is pending.

**Suggested release text** — Keep wind and distant views for compatible trees in existing projects. Rename older designs safely and retry graphics recovery without losing the planted age.

## Job 27 · verified · feat/tree-youth

Merged main at 60f8dd22 (rc.83) in b980fe62. The review's fitted leaves, curled cards, willow closure, transmitted light and ground shade remain. Generation 2 uses fingerprint `0a60e16e5c9c2604`. [The original generation-1 oak](../../tests/fixtures/oak-rc83.glb) was exported with the rc.83 Studio code in Chromium. The stand leaves those bytes intact and requests Grow again. Only that explicit action regenerates it with the original settings. [Age sheet with the same cameras](studio-proof/trees-afterreviewyoung.jpg) at ae3c2e23.

[Palms before and after](studio-proof/palms-middle.png) · [Method and cost](studio-trees.md#generation-2-on-rc83). Three camera elevations for palms alone. The phone coconut at 0.46 radians went from 64.6% too many pixels to 8.5%. All six mid-height tests were within 2% of the near mesh's mean brightness. I could not reproduce the reported darkening there. At eye level the coconut picture remains 11% brighter than the far mesh with smoothing off. Three narrower views fit the same space. There are 50% more views to prepare per palm and more samples per pixel on phone. Pixel steps can still show on thin tips and when turning.

Typecheck, library, package, Studio, site and test:trees passed. On both software backends the dense test reached 20 draws, 58,291 triangles and no pipeline creation in play. All 28 test:studio scripts passed. Reviewed 48 first-hour captures and both sheets. Studio and CLI agree for six trees per profile. Five storm palms play in the editor, mission preview and offline. Vitest covered all 518 files with 5,496 passes and one existing TETHER skip. Groups 1, 2, 6, 7 and 8 passed with one worker after concurrent timeouts and a fix to the rotated camera measurement. The same height limit now covers every palm and camera ring. No physical phone tested.

**Suggested release text** — Young broadleaves grow side shoots before their crowns fill out. Distant palms keep their shape better as the camera rises. Earlier trees stay as saved until Grow again.

## Job 25 · verified · feat/tree-youth

Started at c1266062. [Age sheet](studio-proof/trees-aftergenyoung.jpg) with the [previous cameras](studio-proof/trees-afteryoung.jpg) at bb54ba34. [The glade](studio-proof/trees-glade.png) and [Studio with an edited seed after losing its device](studio-proof/trees-recovered.png) at 2778e2d8. Both pages recovered after forced WebGL 2 context loss and WebGPU device destruction. Both software backends peaked at 20 draws, 58,291 triangles and no new pipelines on the 16-position dense walk with a second bake. [Guide and reproduction](studio-trees.md). The second and third years introduce new shoots while the first leaves recede. Only pines get juvenile whorls. Generation 2 includes ages 1, 2, 3, 5 and 15 in the fingerprint as well as the previous mature cases. Older trees retain their stored mesh until grown again.

Typecheck, library, package, Studio and site builds passed. Vitest covered 505 files with 5,312 passes and one existing skip. All 28 Studio scripts passed locally. After timeouts in the harbour and worker checks I reran groups 7 and 8 alone. World models first ended at 80 geometries against a baseline of 67. In isolation all six laps returned to 81 with 0.3 MiB heap growth. I resumed the interrupted browser run from Rescue. No thresholds changed. Reviewed 48 first-hour screenshots, the new ages and both pages before and after loss. Six-tree exports matched the CLI on each profile. Five storm palms worked in Play, mission preview and offline.

Limits include integer growth steps, a short straight clearing and software Chromium only. On a repeated loss the visitor can tap Try again. No real phone or driver reset measured.

**Suggested release text** — Young pines, cypresses and poplars keep their low foliage. Baobabs start slender and saplings grow their next leaves over two years. The dense forest opens on a clearing. The orchard and Studio tree preview keep the view and recover after graphics loss.

## Job 32 follow-up · feat/buildings

[Phone layout, transitions and pictures](buildings.md#distance-and-display). The road reaches a junction, Phone and High use separate pixel caps, and the arrow has a reserved slot. Dusk glass blends toward floor averages before the panes shrink to three pixels. The nearest levels share an eight-metre fade. Some stipple remains during it. Both software renderers passed the walk at eight peak draws with 60,933 triangles and zero new pipelines. The 60-tower dusk view still uses four draws. These are local checks, independent of the earlier hardware run.

## Job 33 · feat/buildings · Building designer

[Guide and pictures](buildings.md#studio-building-designer). All nine kinds, handles, locks, dice, undo, stable asset IDs, placement with a second seed. Each seed gets an independent model. The export uses static daylight GLBs. The district shader, automatic levels of detail and garage driving stay in the example. Sloping lots get a separate editable footing. Refit it by hand if the building changes shape.

12 tests passed. Both phone touch and desktop mouse passed on the bundled site in software Chromium, including undo and redo of a placement, reload, two seeds and offline playback. Each Studio export matched the CLI exactly at 3,571,714 bytes. Two development runs hit Chromium request limits before the editor opened. The development test then passed with temporary files in shared memory. Full regressions are still running. No physical phone tested here.

**Suggested release text** — Shape a cottage, shop or skyscraper in Studio. Lock its proportions, roll another variation and put both in a world you can publish offline.

## Job 32 · feat/buildings · street detail

[Views, controls and triangle counts](buildings.md#street-detail). [Climb the garage](studio-proof/revised-garage-up.jpg) · [Stone tower](studio-proof/revised-stone.jpg) · [Glass](studio-proof/revised-sidewalk.jpg). Nine street tests passed, including 15,000 height comparisons over three six-level garages. The WebGPU walk of 40 lots reached 8 draws, 56,339 triangles and no extra pipelines. Sixty towers at dusk took four draws with scenery. All rendering here uses software Chromium. The first garage drive found trees through the deck. The new WebGL 2 capture shows the cleared ramp. The glass uses a directional approximation, the rooms are visual and the garage route guides the steering.

Jobs 29 and 31 passed typecheck, library, package, site and Studio builds. 5,527 unit tests passed across runs with one existing skip. Harbour and picking timed out under load, then passed. Sound needed a separate run with subprocess access. Studio browser regressions continue, including reruns for classic startup, model counts and an interrupted stories check.

**Suggested release text** — See street-level rooms behind recessed windows, whole lit factory panes and a changing sky in the glass. Build a stepped stone tower or drive the ramps of an open garage.

## Job 31 · feat/buildings · views and costs

[First tower](studio-proof/tower-first.jpg) pushed at bf89b644 before the code. [Sidewalk](studio-proof/city-sidewalk.jpg) · [60 at dusk](studio-proof/city-skyline.jpg) · [city block](studio-proof/lot-city.jpg) · [factory](studio-proof/lot-factory.jpg). [All views, triangle counts by distance and local checks](buildings.md#city-and-industry). From the Buildings page choose Edit house → Building. The 300 m button sets the orbit radius on the block, factory and tower.

Both Chromium software backends showed 60 towers in four draws, 20,959 triangles including scenery at dusk. Forty city lots of five types used at most eight draws, 50,795 triangles and no new pipelines on the walk. All six street tests pass. A 302-triangle distant tower was brought under 300 by removing the hidden slab. The three factory buildings move on separate strips. Upper floors, escape stairs, cargo and equipment are decorative. No hardware measurements. Shared branch checks continue during the road trial.

**Suggested release text** — Visit a tower from the sidewalk, watch office lights change by hour or see sixty towers across the harbour. Build a brick walk-up, a balcony block or a factory yard with a sawtooth roof and numbered loading docks.

## Job 29 · feat/buildings · street and controls

[Key West](studio-proof/street-keys.jpg) · [corner shop](studio-proof/street-shop.jpg) · [street at dusk](studio-proof/street-mixed-dusk.jpg) · [why the old builder only fitted the cottage](buildings.md#three-kinds-of-neighbours). Use Edit house → Building. Three footprints, physical openings, floor and wall boxes, per-setting locks, shape handles and touching pairs of shop flats. All 24 size and footprint combinations tested within budget. The 40-lot walk in Chromium on WebGL 2 and WebGPU peaked at 7 draws, 46,353 triangles and zero new pipelines after loading. [The wall comparison](buildings.md#wall-colour) measures at most five codes of drift per channel with village slots. The finest frame detail still fades out. The new houses use painted panes and empty rooms. Example types passed. Full checks are running on this branch while the city work proceeds.

**Suggested release text** — Shape a Key West house or a corner shop, hold the settings you like and roll the rest. See both beside the original cottages in the mixed street.

## Job 28 · verified · feat/buildings

Merged main at 65cd9db9 (rc.84) in fc01bdb5. The cottage layout, four meshes and generation 1 fingerprint are unchanged. [Job 27 on rc.83](https://github.com/pydron-bot/fresnel-engine/blob/feat/tree-youth/docs/roadmap/studio-status.md) is ready separately at 186b27de.

Open `/features/buildings/index.html?village=40&tier=phone`. The [lane](studio-proof/cottage-lane.png) and [gardens](studio-proof/cottage-plants.png) belong to the example page. Each gate lines up with its door. [Three ages](studio-proof/cottage-weathering.png) show the straw turning grey with moss on the world north side. The seed also selects the plaster, frame and shutters. [Light inside the doorway](studio-proof/cottage-threshold.png) is a material projection across the boards with softer light on the back of the plaster. It adds no draws. No moving shadows or garden colliders.

[Phone comparison](studio-proof/cottage-unzoomed.png) at 25, 60 and 140 m without zoom, in that order. The top pair is before and the bottom pair is after, each with the large and small atlas slots. Blending over solid walls and filtering the baked images cut the village checker pattern from 35.5 to 8.7 at 60 m and 49.5 to 12.5 at 140 m. One shared draw during the elevation blend. High viewpoints still show the limits of the flat horizon pictures. [Measurements and commands](buildings.md#phone-distance-check) at 6d8d3642.

Both WebGL 2 and WebGPU peaked at **7 draws, 160,836 triangles and zero new render pipelines** on 30 camera positions, before and after forced loss. Reviewed the cottage sheets and 48 Studio first-hour captures. Software Chromium only. No physical device timings.

Typecheck, library, package, Studio, site and all 28 Studio scripts passed. Vitest covered all 522 files with 5,521 passes and one existing TETHER map skip. On the initial concurrent runs DMS took 0.678 ms against a 0.45 ms limit, harbour and worker updates timed out, world recovery reported no rollback and the teamwork preview timed out. Groups 1, 7 and 8 passed with one worker. Both browser checks passed separately. Interrupted site, rescue and screenshot checks ran again. The comparison, wear and threshold pixels repeated exactly. The lane and garden each differed by one channel level on 13 pixels. No limits or approved pictures changed.

**Suggested release text** — The timber cottages now weather differently, with moss on the north slope and daylight through the open door. Follow the curved lane to see planted gardens and compare the windows from a distance.

## Job 26 · verified · feat/buildings

Started at 13ad2cb1. [The part counts and plan](buildings.md) went up first at 9db4dde6. [Opening view and evening](studio-proof/cottage-light.jpg) · [distances](studio-proof/cottage-distances.jpg) · [touch](studio-proof/cottage-phone.jpg) · [village recovery](studio-proof/cottage-village.jpg). See [all eight sheets and commands](buildings.md#pictures-and-reproduction) at b05b7d7b. Job 25 is on [feat/tree-youth](https://github.com/pydron-bot/fresnel-engine/blob/feat/tree-youth/docs/roadmap/studio-status.md) at 15aba21d.

I tried the reference handles, years and gallery. Plain TypeScript keeps a second style independent and avoids an interpreter. All house rules and textures are original. I inspected the source outside the repository without installing or running the archive. No code or pictures from the reference are included. The window shader is the engine's unchanged interiorRoom from feat/small-lights.

Open `/features/buildings/index.html`, choose Compare or add `?village=40&tier=phone`. Generation 1 produces the same plain data synchronously and in Steps. The sweep across 360 lots checks openings, post clearance, passage, roof cut, wall and roof coverage and triangle limits. Peak meshes were 9,470 / 1,760 / 96 / 2. Bundling an unrelated experimental import leaves out the cottage. Both software backends peaked at 6 draws, 123,386 triangles and no new render pipelines on the 26-position phone sweep before and after forced loss.

Typecheck, library, package, Studio and site builds passed. The first package check flagged unlisted experimental exports. Adding the fourteen new names to the API inventory resolved it. The production site includes the generator only in the Buildings feature chunk. All 28 Studio scripts passed. I reviewed the 48 first-hour captures and all cottage sheets. The model walk crossed 63 borders and returned to 81 geometries each lap with 1.3 MiB heap growth.

Vitest covered all 514 files in eight groups with 5,441 passes and one existing TETHER map skip. I stopped a low-priority run after Northpass timed out, then ran all groups at normal priority. While the browser checks ran, the guide and picking checks timed out and DMS recorded 0.593 ms against a 0.45 ms limit. Groups 6, 8 and 1 passed alone with one worker after the browser run. No thresholds changed.

Limits include a walkable ground floor only, baked distant windows, soft horizon views from steep angles and CPU setup work before play. The sheets and counters come from Chromium on software graphics. No physical phone timings. No Studio designer, additional era or street generator in this step.

**Suggested release text** — Build a timber cottage from dimensions and a seed. Compare four distances, switch from noon to evening and visit forty houses on a hillside.

## Tree review mended · wip/studio5

Another review looked at the merged trees. These points are mended.

- **Shade in the designer.** It was a second layer just above the ground, and flickered when the view turned. It is now part of the ground's material. `test:studio-trees` turns the view of an oak of 5 years and counts the pixels of the shade.
- **Steady size.** The middle and far meshes size their leaves to cover the same area as the near mesh. Before, crowns swelled by up to a quarter as they came nearer. A test compares all three meshes and the distant picture of oak, birch, cherry, ash, pine and bush at 5, 40 and 100 years on both tiers. Each step stays within 10%. The price is more sky between the leaves of the far mesh, still under the limit of the crown test.
- **Light far away.** Distant pictures let as much light through the leaves as the meshes do. `test:trees` compares a poplar and a coconut palm in the browser.
- **Willow.** Cards and strands that hung on nothing now move to the nearest twig, and the highest boughs close the crown above the trunk. The strands end above the ground.
- **Young trees.** Leaves of an oak at 5 years no longer end in a straight cut. Willows and birches have leaves at the tip.
- **Palms.** The trunk narrows under the crown and closes there. The white slits along the ribs of date palm fronds are filled.
- **Saguaro.** The top is round in every mesh. It has no flower before it is well grown.

Growing a tree takes about twice as long as before, because the lighter meshes are fitted. Here that is 11 ms on phone and 20 ms on high on average, in steps of at most 10 ms.

Open, palms first:

- In phone pictures a leaning palm trunk steps sideways by one pixel, and the tips of fronds break into dots. Other thin trunks step too.
- A coconut palm's far mesh has fronds thinner than a pixel. Its light depends on whether the game smooths edges. The picture is 6 to 17% lighter than the mesh without smoothing, and 10 to 25% darker with it.
- From middle height palm pictures are still 11 to 16% darker than the near mesh and cover up to 19% less. Most likely that is because pictures are taken from two heights only.
- The leaves of a 1-year oak float a little apart from the stem in its distant picture, because the stem is thinner than a pixel. Some leaf cards of old willows and bushes still only just touch the next one.
- Oak, birch, willow and cherry at 5 years look like two lumps on a stick. The job for young trees should include them.
- A saguaro without arms is still a plain post. The far mesh of a prickly pear on phone has square pads, and covers a fifth less than its picture.
- The tip of a small pine stands apart in its far mesh, on a stem that is hardly visible.

## Tree polish merged · wip/studio5

Job 24 is merged with the mended tree designer. Textures are still painted in small steps, and saved trees still carry the generator's number. It stays 1, because no release has had it yet.

- **Foot.** Trunks and canes begin below the ground, in the direction they lean. A test looks at every kind except the cacti at four ages on a slope of 20 degrees. The trellis posts stand as before.
- **Young palms** are leaves only. They get no collider until the trunk is 0.4 m high, and a painted palm made young again loses its box.
- **Coconut palm.** Its picture was lighter than its mesh for two reasons. The fronds were wound against their normals, so palms seen from above were lit from below. And the picture did not turn the normals of faces seen from behind. Both are mended.
- **Willow.** Its picture was blotchy because each pixel took one point of the leaves. A pixel is now the average of four. The wood of thin trunks no longer takes two pixels.
- **Cost.** Taking the pictures of a design takes about 0.8 s on high and 0.2 s on phone here, in steps, while a game loads. On high that is about twice as long as before. The memory is the same.
- **Play** hides a notice about editing.
- **Proof pictures** of trees and guards are new. The sheets now hide what is below the ground.

Not proven: real phones. All pictures and counts are from software rendering.

## After the reviews · wip/studio5

Three reviews read the merged branches. What they found is mended. Job 24 and the section above did what was left for the trees.

- **Memory.** A grove that is stopped while it warms gives everything back once compiling ends. `test:trees` stops one 24 times on both renderers and compares the renderer's own count.
- **Many designs.** On phone, meshes may take up to 60 draws. With 20 designs mixed 5 m apart, no picture in view is taller than a quarter of the screen while triangles are left.
- **Pictures.** They keep the height of the tree from above, and turn with a 160 ms fade.
- **Work per frame.** Nothing is sorted or sent while the camera is still. Trees out of view are not drawn.
- **Saved trees** carry the number of the generator that grew them, and keep their mesh when it changes. **Whoever changes a shape raises `DesignedTree.generation`.** `tests/studioStand.test.ts` fails until that is done.
- **Designer.** Scrolling over a slider changes nothing. Closing asks when something is not saved. Taps during growth wait instead of getting lost.
- **Brush.** Two fingers move the view. From a scene without ground the brush offers a world.
- **Guards** go on when they cannot reach a stop. A tap on solid cover adds no stop.
- **Picking.** The worker ends three seconds after its last model. Boxes reach as far as the rounding of a turned and stretched model does.

## Jobs 19 to 23 together · wip/studio5

Guards, trees and quick picking are merged, in that order, on 5ecc03f2.

- The shared viewport takes both the forest and the editor's raycaster. Published games use neither the raycaster nor its library: `npm run test:studio-picking` now builds all four players with their real options and looks.
- A mission's preview used the mission player, so its trees stood still as plain models. One function now chooses the player for publishing, a trial run and the preview.
- Play waits while a forest grows. Stopping and starting again in that time left the first start to add its buttons and interface later. It now ends quietly.
- A new check, part of `npm run test:studio-trees`, paints palms on the coastal island in a storm and opens a mission there: in Play, in the preview and offline in the published game.
- The new checks run on Studio machines CI already had. The tree page is in the smoke test on both renderers.
- Curbside, TETHER and Storm Rescue come out byte for byte as on main, built with the same build number.

## Job 22 · verified · feat/studio-picking

Ready for review at 80a0fee1. [Before and after, fixtures, reproducible commands and sizes](studio-picking.md). After the first query of a detailed rigid mesh, a worker builds a shared index. Three still performs the exact triangle hits. On the 500,000-triangle relief the median repeat click dropped from 51.9 to 0.1 ms. Warm Surface placements took 1.8 ms median with zero refusals out of 60. The baseline refused all 60. The deterministic work limit is unchanged.

- Typecheck, all 493 files in eight Vitest groups (5,004 passed and one existing skip), library build, package, Studio and demo builds, Learn, and all 24 Studio scripts passed locally. The ray checks include 680 indexed and unindexed comparisons across mirrored and turned meshes, plus tests for native fallbacks, geometry invalidation and Surface limits. Snapping passed seven placements, undo, redo and cancel on both layouts in both editors. Reviewed all 48 first-hour shots. There is no visual change to illustrate.
- The exact 0.10.1 MIT dependency is for development. Confirmed no picker or dependency in the three exported players or the CLI input graphs. Only the packed CLI changed in dist (+340 bytes). The offline mission held at 1,779,402 bytes with a different hash. When integrating the tree work, keep both the raycaster and grove arguments in the shared viewport and check the additional forest player too.
- The first click remains native (59.1 ms on the largest import). A drag can still hit the cap during the 317 ms background build. Small, skinned, instanced and morphing meshes stay on the native path, as does changing ground. Brush timings did not improve. Measurements are Chromium on the test machine, with no real phone timing.

Suggested release text — Studio speeds up repeat selection and Surface placement on detailed imported meshes. A background worker prepares each eligible geometry once, without adding the indexing library to published games.

## Job 22 · implementation and measured trial · feat/studio-picking

The [second table and method](studio-picking.md) are up. Baseline ab6a8fc5 came first. The inspected 0.10.1 archive is pinned in efd29ed2. Implementation 2695a1c8 and tests a5cdab5f follow. On the 500k GLB the warm click went from 51.9 to 0.1 ms median. Lean Surface went from 60 refusals to 60 placements in 1.8 ms median. First tap is still native (59.1 ms on that asset), then 317 ms of background preparation with a maximum 6 ms gap on a 4 ms foreground timer. Brush time showed no improvement. See the table for all four scenes.

The first shared-import trial added 51 KB to an exported game, caught locally. The committed editor injects a dedicated raycaster. Production Studio booted a single same-origin worker only on the first pick of a 17,684-triangle GLB. Player and CLI input graphs exclude both editor picking and the package. Typecheck, picking and Surface unit tests, snapping browser checks and the site Vite build passed. Full verification is running.

## Job 22 · baseline before any implementation · feat/studio-picking

[Reproduce the measurements](studio-picking.md). On the starter, picking took 0.1 ms median. Adding a single 100,000-triangle relief imported from a 2.2 MB GLB changed that to 10.4 ms. A first Lean drag took 25.5 ms. At 500,000 triangles, all 60 drags reached the existing search limit. A four-dab stroke took 8.7–11.7 ms on terrain, including mesh updates. This warrants the scoped trial on detailed static geometry. The benchmark, table and build sizes are being pushed before touching the editor or installing anything.

## Job 24 · verified · feat/tree-polish

Ready for review on top of c9e9a813. Code through 3b706802. Compare the crowns [before](studio-proof/trees-before.jpg) and [after](studio-proof/trees-after.jpg) and the six ages [before](studio-proof/trees-beforeyoung.jpg) and [after](studio-proof/trees-afteryoung.jpg). Each after sheet reads the original camera frames. [How to reproduce and measure](studio-trees.md#compare-the-crowns-and-young-plants).

- Through year five palms grow as ground rosettes. The trunk reaches mature thickness by ten. The lower date fronds arch to different heights. Birch has white bark with dark marks. Poplar and cypress trunks are lighter at noon. Poplar leaf groups attach to retained wood at every level. Willows mix four different sprays. Ash, aspen, bushes and oak start with distinct first-year leaves and branching.
- The new eight-view test bounds extra holes inside the near crown at both lower levels for all 27 leafy kinds and both tiers. The three cacti have flowers and solid pads or stems. Empty area in the far phone mesh fell from 23.6% to 9.0% on large oak, 40.3% to 14.8% on small pine, 33.2% to 9.4% on cherry and 32.0% to 4.9% on poplar. Existing outline, colour and triangle limits stand.
- All 191 focused tests passed. The full local suite covered all 497 files once in eight groups, 5,192 passed and one existing skip. Reran the interrupted first group. Typecheck, library, package validation, Studio and demo builds, Learn and all 25 Studio scripts passed. Reviewed all 48 first-hour screenshots and the tree captures. With six trees, Studio and CLI exports matched within each project (3,297,166 bytes on phone and 3,297,167 on desktop).
- Controls, orchard, 200 trees and 2,000 trees passed. Forcing all 200 trees near took 8 draws and 282,003 triangles on phone. Across 16 views of 2,000 trees after a second bake, both WebGL 2 and WebGPU peaked at 20 draws and 59,999 triangles including ground and output, with 2.5 MiB of picture textures and zero new pipelines in play.
- Limits. Software Chromium only. Phone frame time, hardware memory and graphics loss remain unverified. The first-year leaf pattern changes in a step at two. Far oaks can look fuller than near ones, small pines still have some gaps and the four willow sprays can repeat. The gap check samples unlit default recipes.

**Suggested release text** — Palms start as rosettes, seedlings have distinct leaves, and birch bark shows dark markings. Willow branches and date fronds vary in length. Distant trees keep more of their crown within the existing phone budgets.

## Job 23 · verified · feat/tree-designer

Ready for review at c6999370 on top of the requested main merge. [Guide, controls, code and costs](studio-trees.md). Compare the [30 kinds and four Hyper references](studio-proof/trees-field.jpg), [five-metre views](studio-proof/trees-close.jpg), [age series](studio-proof/trees-years.jpg), [dense forest](studio-proof/trees-forest.png) and [published game](studio-proof/trees-stand-desktop-published.png). The orchard opens on cherry blossom. Choose Visit → Weeping willow and change Age. On touch the view now reframes the sapling above the drawer.

- All 496 files covered once in eight Vitest groups, 5,133 passed and one existing skip. Typecheck, library, package, standalone Studio, production demo, Learn (3,573 exports) and all 25 Studio scripts passed locally. Earlier interrupted terminals were rerun. The classic boot in portability passed on its own with the original timeout. Home and music passed on their required built sites. Reviewed all 48 first-hour shots and the tree captures.
- On the production preview and in development, painted and played six trees on 360 × 740 and 1280 × 820. The games opened offline with a live grove. Studio and CLI bytes matched within each project (3,293,958 phone and 3,293,959 desktop). Checked the five separate seeds and matching controls inside the downloaded ZIP. Walker and vehicle contacts tested in code. No changes to Curbside, with the same 45,942,544 bytes and all 112 hashes matching at a fixed source stamp.
- All 30 kinds at both tiers passed the eight-view outline and mean-colour checks. Those use CPU projections. The sheets show the lit renderer. Both software backends passed the 200-tree level test and the 2,000-tree budget run without creating pipelines during play. Measured peak 20 draws and 59,999 triangles including the base scene. Shared pictures used 2.5 MiB plus a CPU copy for five designs. The 8 MiB phone and 48 MiB high atlas caps exclude other textures and meshes. A forced rebake was tested. Actual device loss, frame times and memory headroom on hardware still need field testing.
- DesignedFoliageField extends the stock class. Both kinds share a wind field but have separate budgets. Ground cover, snow and wetness stay on stock kinds. In Studio, nested, moving and nonuniform instances stay on the GLB path. Colliders approximate the base at planting. Winter pictures can miss occluded branches, the willow repeats strips, and Hyper's lobes still hide the planes and scatter light more naturally. No changes to release numbers or approved pictures.

Suggested release text — Grow 30 kinds of tree from saplings to 100 years, set mesh budgets and plant five variations at a time. Painted forests move in the wind, change with the season and share distant views in Studio Play and exported games. Turn on solid trunks to block walkers and vehicles.

## Job 23 · orchard and runtime ready for review, regression checks running · feat/tree-designer

Step 8 implementation at 58380b78. [Five metres from the trunk](studio-proof/trees-close.jpg), [full crowns and Hyper reference](studio-proof/trees-field.jpg), [ages](studio-proof/trees-years.jpg), [phone at one year](studio-proof/trees-phone-year-1.png) and [at 100](studio-proof/trees-phone-year-100.png). Visit `features/tree-designer/index.html`, choose a kind and move Age, or try `?forest=2000&tier=phone`. In Studio use New → Three trees, edit an asset or paint with Solid trunks, then play or publish.

135 focused tests passed, including all eight views at both tiers, growth, mixed plants, walking and two lengths of car. Both software backends hit 20 draws, 59,999 triangles at peak across 16 views of 2,000 trees using five recipes, 2.5 MiB of picture textures and zero new pipelines in play. Same Curbside build, 112 matching hashes. The field API is a subclass so it can accept a tree as a plant kind without changing the shared renderer. Studio batches static, upright, uniformly scaled roots. The full regression run is still in progress after interrupted terminals and a timeout booting the classic page during portability. Job 22 follows.

## Job 21 · verified · feat/tree-designer

Ready for review at f56ad58c. [Guide, phone and desktop pictures, API example and cost table](studio-trees.md). Start in **New → Three trees**, **Assets → Summer oak → Edit tree**. The separate **Trees** page downloads a GLB. The orchard is at `features/tree-designer/index.html`.

- Typecheck, all 493 test files (5,003 passed, one existing skip), library build, package test, Learn and all 25 Studio scripts passed locally. Production Vite build and the tree smoke against preview passed. Inspected the Learn page, standalone download (141,856 bytes with its recipe), both layouts and the first-hour screenshots.
- On touch 360 × 740 and desktop 1280 × 820, edited a seed, undid and redid a height change, used the light, wind, season and detail controls, saved and reopened the recipe, added a bush, used Surface and painted a stroke, undid and restored it, reloaded six plants and walked the grove. Browser and CLI outputs matched byte for byte per project, 2,539,962 bytes on touch and 2,539,942 on desktop. Opened offline and checked the rendered foliage. The built-site pass reproduced both sizes.
- Software WebGPU and WebGL 2 agreed. On phone, 200 trees of five designs cost 8 draws at any locked level, 282,403 / 98,403 / 33,603 / 2,803 triangles. High used 8 draws and 1,185,283 / 362,323 / 102,403 / 2,803 triangles. Automatic used 17 draws with 28,381 phone or 94,701 high. Zero new render pipelines in the measured level changes on either backend. The first screenshot timed out and two runs were interrupted. A fresh headless pass completed all four cases with the placement fix and unchanged limits. Curbside sizes and file hashes matched as recorded below.
- The editable project asset is a regular GLB with a static near mesh and summer atlas. Live seasons, wind and automatic batching are in the engine grove and orchard. Individual GLBs in the world use normal model draws. Painting targets terrain in the Studio project, with 48 placements per stroke. The original four species still have better fine branch connections, leaf lighting and close silhouettes. The new cards show at grazing angles and detail switches can pop. No physical phone timing.

Suggested release text — Grow a tree from sixteen presets, change its shape and seed, and paint a grove in Studio. Try Three trees, export a GLB or walk your own world offline. The experimental grove renderer draws wind and seasons on WebGPU and WebGL 2.

## Job 21 · trees in progress · feat/tree-designer

The seeded generator and orchard are on this branch. The five tree tests pass, covering seeds, limits, all sixteen presets at both budgets, stepping, the trellis and distance batching. The renderer is available through `fresnel-engine/experimental`. With the same source stamp the standalone Curbside build matched all 112 hashes before and after adding the API (45,942,544 bytes total, including 5,060,627 bytes across eleven scripts).

New → Three trees and New → Tree designer share editable GLBs. On 360 × 740 touch and 1280 × 820 desktop I reshaped the oak, made a bush, placed and painted it, undid and restored a stroke, reopened, played and published. The first Studio and CLI outputs matched per project, 2,539,935 and 2,539,952 bytes with different dice rolls. The pictures caught two problems. The initial instancing shader lost the placement of nearby trees when applying wind, and placing a bush at spawn hid much of the camera. Both are corrected. Running fresh checks including a walk and an offline pixel check. Full suite, pictures, guide and final numbers to follow.

I am writing here on the active job branch under the branch restrictions. Job 22 is queued after this.

## Job 20 · complete on reviewed Studio · feat/studio-guards at 0c2b24e9

The reviewed rescue tip 9a850d70 is an ancestor through merge 873c438e. I kept the barrier work limit and the stricter script checks. [Night watch](studio-guards.md) now ends at the gold gate in Studio too. [Finish and replay on a phone](studio-proof/guards/phone-finish.png). A reset after a catch cannot score a crossing. The final browser and CLI files matched at 1,735,147 bytes. Both phone and desktop passed in Play, restarted and finished the export offline. The 10-guard CPU figures and release suggestion below still apply.

Typecheck, build and package passed. The full unit run had 4,849 passes, one existing skip and a shader test timeout (5.47 s). All three tests in `branchBuilds.test.ts` passed unchanged on retry. All 26 Studio scripts passed across runs, including First Hour and Last Light. I checked the phone and desktop screenshots. Some interrupted checks were restarted. The first finish assertion saw both the console and the result, so the new smoke now checks the result in the controls.

The existing Behaviors walkthrough exposed an early phone tap being lost. I held back the sample load and reproduced Inspect closing after a tap. The latest drawer choice now wins. After that fix I reran typecheck, Guards with the delayed load, Behaviors, Components, Lift and Shell. The unchanged Behaviors test passed on both screens. All browser figures are from software rendering.

## Job 20 · Night watch · feat/studio-guards · verification underway

Built on Job 19 at b63ab070. The [design and guide](studio-guards.md) began in d363bbfa before implementation. [Draw a route](studio-proof/guards/desktop-drawing.png) · [Hear footsteps](studio-proof/guards/phone-alert.png) · [Play the export](studio-proof/guards/desktop-published.png).

All eight focused tests passed. `npm run test:studio-guards` drew a patrol, undid a stop, increased hearing, inspected an investigation, chose the other guard and restored the original patrols after reload. Both 360 × 740 touch and 1280 × 820 keyboard passed the two guards in Play and finished offline. Browser and CLI exports matched byte for byte at 1,726,306 bytes. The first phone run reached Inspect while the new scene was still opening. The new smoke now waits for its first patrol field. Wider checks are running locally.

Ten guards together averaged 0.096 ms per simulated tick with a 0.149 ms 95th percentile and 117 ms synchronous setup (median results of three Node runs). Rendering and mobile hardware remain unmeasured. I chose flat walking scenes, static block cover, offsets from home and fresh AI state at the start of Play. Moving cover, tiled navigation and saved AI state remain outside this first version.

**Suggested release text.** Draw guard patrols in Studio, set their sight and hearing, then see why they chase, investigate or head home. Try Night watch, slip between two patrols and export the game for offline play. A guard’s script can read `game.seesPlayer`.

## Job 19 · reviewed Studio merge · feat/studio-rescue at 2ba7485f

Merged the fetched `origin/wip/studio4` tip 76cf158f. [Last Light](../../examples/studio/Last-Light.fresnel.zip) is byte-for-byte unchanged from b63ab070. The project uses Studio's mission tools and contains no script that needs conversion. The updated player exported a 2,584,404-byte standalone game. Both paths saved past the border (Z −23.27 to −24.53), reopened offline and finished for +250 on both screen sizes.

Typecheck, unit tests (4,842 passed and one existing skip), build, package check, Rescue, Behaviors, Snapping, Lift and First Hour all passed. I checked the 48 First Hour screenshots. Software rendering only. The guards change was already pushed when this request arrived, so the next step is a forward merge into that branch to preserve its published history.

## Job 19 · complete · feat/studio-rescue at d81f2bbd

[Last Light and the field log](studio-rescue-test.md) include an editable game and five pairs of before and after pictures on each screen. The new `npm run test:studio-rescue` exported a 2,575,634-byte standalone page from the untouched Studio ZIP. Both replies finished offline on 360 × 740 touch and 1280 × 820 keyboard. All four saves were past Z −20, between −23.46 and −24.27. I also replaced the local installable app and resumed the new wording 19 m from the keeper. Suggested release text and scope below.

Typecheck and build passed. The first unit run had 4,745 passes, one existing skip and one five-second timeout in the Sterling traffic test. Its entire file passed unchanged on retry (34 tests). Package and all 24 Studio scripts passed across runs. The first Worlds crash check saw no rollback, then passed unchanged. A temporary directory quota error interrupted packing, and Chromium reported insufficient resources in several editor checks. I reran those with a workspace temporary directory. Rescue initially timed out during an opening and later missed a brief distance reading. I made that new test wait for the objective and observe distances every frame. No timeout or existing assertion changed. Rendering was software only.

## Job 19 · Last Light · feat/studio-rescue · verification underway

[Field log and 20 pictures](studio-rescue-test.md) · [Editable download](../../examples/studio/Last-Light.fresnel.zip). Started from the release branch at 09f572e5. I used the public UI with Playwright and kept Studio’s own ZIP. The only external input was the rescue GLB from the example. Nothing changed there.

Both initial routes finished for +250, including a browser close across the seam. A single wording fix lost the checkpoint. After the five fixes I rebuilt the game from blank, saved past the seam and updated the app locally. It reopened offline with the new objective 19 m away and finished for +250. All 16 focused tests passed including the old release saves and incompatible goal changes. Full local checks and the automated replay are underway.

This is a short on-foot proof. The launch is moored and the rescue is a timed hold. The five-minute game and independent creator trial in the long-term plan remain open. I kept distribution local and pushed the editable project here as requested.

Suggested release text — Make a coastal island, bring in rain and mist, place objectives on a map and move a character’s path to the rescue point. Try both routes in Last Light. Standalone world and component missions now keep progress through objective wording changes.

## Jobs 17 and 18 · verified together · feat/studio-release

Final code at a428c5b3. Guide and work log follow it. All 479 test files passed, with 4,742 tests passing and one existing skip in tests/tethered/map.test.ts. Typecheck, build, test:package, build:site, build:studio and test:learning passed. All 23 Studio scripts passed. One first run of test:studio-project timed out waiting for Dry Dock. An isolated rerun with the same 60-second wait passed the whole workflow, including both games, interrupted saves and two tabs. The cause of that first timeout is unconfirmed. No limits, timeouts, baselines or approved pictures changed.

Also ran the built site with `node scripts/studio-lift-smoke.mjs --preview`. On both 360 × 740 touch and 1280 × 820 desktop, Studio and CLI produced identical 1,660,901-byte games. I reviewed the 12 fresh screenshots covering settings, line 4, the platform at both heights in Studio and the exported game. See the [guide and existing picture pairs](studio-behaviors.md#what-to-look-for). These are software Chromium checks. Physical phone and GPU performance remain unmeasured.

Suggested addition for the release notes — Studio checks the exact scripts before Play, tells equally named files apart, respects cleared approvals and keeps live tests separate from saved code. The [behavior guide](studio-behaviors.md#what-a-behavior-can-do) describes access, errors and execution limits.

The two merges, file decisions and compatibility results are below. No pending Studio job in the notes at 5b75a8c0.

## Job 17 · finished · feat/studio-release at abbc3b3a

All 477 test files passed, 4,706 tests passed and one existing test was skipped. All 23 test:studio scripts passed, including the phone and desktop runs. On each screen, the lift ran twice after decline, allow, an intentional error and undo. Browser and CLI output matched at 1,660,880 bytes on each profile. Checks ran locally in software Chromium. No test, baseline, limit or timeout was relaxed. Typecheck, library, package, site, Studio and learning results and the four rc.75 checks are recorded below. No version or changelog edits.

Suggested release text — Studio combines motion, stories, snapping, the first visit and editable TypeScript behaviors in one project. Try Lift ride, change its settings, test a script during Play and publish the same game in the browser or from the command line.

Job 18 verification is running separately on the combined result. Typecheck, build, package, site, Studio and learning have passed.

## Job 18 · script limits and consent · feat/studio-release

Added 36 cases on top of the reviewed interpreter checks. The 29 input and language cases pass, as do 7 consent and live-edit cases. The guide lists the allowed data, actions and limits. Unsupported expressions are tested as compiler input only. The tests use local fixtures and a simulated decision sheet.

- 8e2c7a79 counts bare CR, line separator and paragraph separator towards 500 lines, as TypeScript does. Only an instance’s own plain settings can override defaults. No inherited value or getter is read. Text length and finite numbers are checked again at binding.
- a428c5b3 distinguishes files with identical names and code in the permission question. Clearing a stored decision takes effect on the next Play. A change in files, versions or earlier approvals during the question cancels the start. A live test changes the running instance, leaving the reviewed scene intact.
- Test coverage includes loops, deep nesting, recursion, arrays, text growth, unavailable browser and object names, errors, a real source edit and a copied project. Both the editor and the exported player still run inside the page. These are language limits, with no separate process.

## Job 17 · rc.75 compatibility check · feat/studio-release

At abbc3b3a all four compatibility tests passed with fixtures written using main at 9a26bbe4. Reopened saved content, undid and redid, resumed and finished a mission, compared both world tiles, imported a shared HUD library twice and compared exported documents and binary assets including a recording. Only the new save’s engine stamp changed. Typecheck, build, package check, site build, Studio build and learning passed. The first learning process ended with signal 15 during dependency installation. The unmodified rerun passed. Full local checks are continuing on separate checkouts so changes for Job 18 do not affect the Job 17 results.

## Job 17 · Studio release integration · feat/studio-release

GitHub main was 9a26bbe4 (rc.75), so I used the requested fallback origin/wip/dense-plan at 975eec91 (rc.76). Merged origin/wip/studio3 at 2129b3d4 first in ff8a019e. The docs index keeps the motion, behavior and story links plus the base's multiplayer link. Then merged origin/feat/studio-second-hour at 03ce7d11 in ad0e6d43.

- In behavior/runtime.ts the lift’s standing value and the reviewed scene-wide instruction counter both reach tick. Each object keeps its own limit too.
- In mission/editor.ts the review's story flag determines both the preview title and the exit label. This keeps Back to story for a story and Back to mission for a mission. Ordinary scenes still pass through the review's saved-data filter.
- In shell/viewport.ts the actor controller still gets the scene collision world. Behavior failures retain the second-hour source marker so they do not stop the published game. Walking support and the delayed trail clock stay.
- The reviewed permission dialog has one way to decline, Cancel. Updated the lift check and guide to require that exact button, retaining the checks for no execution after refusal.

Local checks in progress. For compatibility I will use a separate checkout of 9a26bbe4 to create source projects. No version or release text changes.

## Job 16 · finished · feat/studio-second-hour

[Guide and example](studio-behaviors.md) · [Two settings on a phone](studio-proof/lift/phone-fields.png) · [Exported view at the top](studio-proof/lift/desktop-game-top.png). Job 15 ends at af5fa50f. The design landed separately at 6cd7dc27, then the implementation and tests through d580cac2. Both jobs are on the branch named in the 20:50 entry.

The completed branch passed 4,336 tests in 460 files with one existing skip and all 23 Studio scripts. Typecheck, build, test:package and build:site passed again after the published player fix. The Studio build and learning checks passed as well. A few local processes ended with signal 15, all rerun successfully. No baseline, timeout or limit changed for a pass. Chromium used software rendering. A phone profile does not measure performance on a real phone.

The new test:studio-lift covered approval after import in a separate browser and a deliberate error in a CLI export as well as the two complete rides on each screen. Browser and CLI HTML were identical at 1,659,215 bytes per game. The interpreter is limited to the documented subset. Lift support is vertical and for a walking player on a level top-level block. No release or changelog edits. Suggested release text and the earlier results follow below.

## Job 15 · finished · feat/studio-second-hour

[The five changes in pictures](studio-second-hour.md). At 6cd7dc27, before the script implementation, all 22 Studio checks passed, including zero reads for the unused GLB on reopen, selecting a reply by name, undo and both preview destinations. The separate full run finished with 459 test files, 4,329 passes and one existing skip. Typecheck, build, test:package, build:site, build:studio and test:learning passed. The two terminated unit runs and a terminated Worlds run passed on retry with no assertion or budget changes.

The Job 16 tree has also passed all 460 unit test files, with 4,336 passes and the same skip. Its Studio runs are still in progress.

## Job 16 · script workflow and lift pushed · feat/studio-second-hour

[Design and guide](studio-behaviors.md) · [Inspector](studio-proof/lift/phone-fields.png) · [Line 4](studio-proof/lift/phone-error.png) · [Ride](studio-proof/lift/desktop-game-top.png).

Release text — Import a TypeScript file, attach it to an object and adjust its settings without editing the source. Open Lift ride to try it. ZIPs and folders carry new scripts as editable TypeScript in Scripts/. Older behavior JSON remains readable. Published games now show a failed script’s object and line and keep the controls working.

Design 6cd7dc27 preceded implementation. The 13 focused tests include the previous gate, both guide examples, a ride with a real simulated walker, walking off and falling, folder edits, archive round trips, old saves and refused input. The new test:studio-lift run passed on desktop and a touch phone profile. It imported Shuttle.ts, selected it, edited both fields, declined consent, allowed the script, saw a deliberate line 4 error, stopped, undid and rode. Both published games matched the CLI byte for byte (1,659,215 bytes each). A separate desktop check exported the bad revision with npm run export and verified the error leaves the game running. A clean browser importing the archive required its own approval. I checked the pictures.

The export check caught an old fault. An instance error used to stop the entire published game with a graphics retry. d580cac2 corrects it. The lift supports a walking player on a level root block. The interpreter exposes its documented operations and accepts no direct imports. Physical devices are untested. Full regression runs for both jobs are still in progress. Two full unit runs were terminated by signal before completion. No limits or assertions were relaxed.

## Job 16 · design before code · feat/studio-second-hour

[Design for a script on an object](studio-behaviors.md#design-for-a-script-on-an-object). The Job 11 compiler, editor, inspector, permissions and player are in this base. I will keep those and add a raw TypeScript import and project file path, a lift that moves the player, and a command line shortcut. The first version grants no direct module imports. The status and design go to the only new branch named in the 20:50 entry. The Job 15 checks are still running on its code.

## Job 15 · five changes ready for review · feat/studio-second-hour

[Before and after on both screens](studio-second-hour.md) · [Trail gate](studio-proof/second-hour/after/phone-walk-play.png) · [Reply by name](studio-proof/second-hour/after/phone-beacon.png).

Release text — Lantern Trail explains the goal, waits for walking and opens a slatted gate. Pine Sprint shows the controls for your device. Import a model and place it straight away. Beacon Pass lets you pick replies by name and returns to the story after preview. Open ground has separate names for both posts and all eight stripes.

The built site at f5c4cb29 passed all 44 stops in the desktop and touch visits including two HTML downloads, with no sideways scrolling or uncaught errors. Chromium reported insufficient resources when loading the development module graph, so the guide uses --preview against the production build for both revisions. I saw the first phone picker clipped the reply, stacked it and checked the selected text width. The story test now requires the new exit label and changes and undoes a reply by name. The separate mission checks still require Back to mission.

All 17 export tests pass, including a simulated walk through the eleven gate parts. The type check, library, package, site, Studio and learning checks passed. Full unit and Studio runs are pending. These are software rendering results. Longer custom replies may still need the wrapping sentence below the selector. New templates preserve older projects by leaving their scene files alone.

## Job 15 · in progress · feat/studio-second-hour

Started at dd365b7f. Using the final Job 14 captures for the baseline where the screen is unchanged. I will repeat the 360 × 740 touch and 1280 × 820 desktop routes and check the five fixes.

The 20:50 entry names one new branch. I will use it for both jobs and this log unless the notes name another. Jobs 11 and 12 already brought the behavior compiler, consent, prefab fields and publishing into this base. Job 16 will extend those with the requested design first. The reviewed branches stay as they were.

## Job 14 · finished · feat/studio-first-hour

[Ten before and after comparisons](studio-first-hour.md) · [the imported model in Play](studio-proof/first-hour/after/desktop-empty-play.png) · [phone menu](studio-proof/first-hour/after/phone-new.png).

All 459 test files passed, with 4,327 passing tests and one existing skip. The first full suite under load had three timeouts, a DMS timing failure and a lap resource-count mismatch. The unchanged full suite passed on its own. All 22 Studio scripts passed. The project and UI scripts caught two wording regressions. Commit 04159b92 restores the No projects yet message and exact Test track name. The affected scripts, Studio home, typecheck and site build all passed again. The library, package, learning and Studio builds had passed before that text change.

I ran both profiles together once more on 04159b92 using scripts/studio-first-hour.mjs. Both downloaded Harbor.html. There were no uncaught page errors or horizontal scrolling at the 42 stops. The new menu fits all choices on the 360 × 740 profile. I checked the captures and updated the home, creation and New pictures to show the restored labels. The guide keeps the remaining friction. These are software-rendered checks in Chromium.

This branch includes the final Job 13 report at aec2dd48. When merging it forward, I kept both sets of status entries in chronological order, newest first. No version or changelog edits.

## Job 14 · ten fixes and the first visit audit pushed · feat/studio-first-hour

[All ten comparisons and the remaining list](studio-first-hour.md) · [phone starter](studio-proof/first-hour/after/phone-empty.png) · [imported model](studio-proof/first-hour/after/desktop-placed.png) · [Beacon Pass](studio-proof/first-hour/after/phone-beacon.png).

Before 130756e1 and after 3d5a690f, I visited Home, all three starters, an original Blender windmill through the file picker, a single-file download, Beacon Pass to the first choice and Park walk in Play. I used separate clean Chromium profiles at 360 × 740 with touch and 1280 × 820 with a mouse. Both visits passed. I checked 21 captures per device on each side. The final audit also asserts the width of every page and checks for horizontally scrolling controls at every stop. I verified all 44 picture links. The two runs of the final script used VIEW=phone and VIEW=desktop after a combined run was interrupted by the environment.

Suggested release text — Studio explains what each starter contains, keeps Files and save status visible on phones, frames small scenes, shows both story routes and distinguishes an editable ZIP from a playable download. Imported GLBs show a preview before placement and try nearby clear ground in a scene.

All 20 focused tests, typecheck, the library build and package checks passed. Full regression checks are still running. The guide lists remaining friction and limits. No real phone or physical GPU was measured.

## Job 14 · first visit audit started · feat/studio-first-hour

Base 130756e1 on the pushed snapping branch. I am tracing a fresh visit on 360 × 740 touch and 1280 × 820 desktop from Home through three templates, a file picker import of the trail windmill, a single-file game download, Beacon Pass and Park walk. The audit will keep the earlier screens and compare the same routes after the ten fixes. I am keeping the existing commands and file formats.

## Job 13 · finished · feat/studio-snapping

[Guide](studio-snapping.md) · [preview](studio-proof/snap-desktop-scene-preview.png) · [Scene](studio-proof/snap-phone-scene-placed.png) · [Worlds](studio-proof/snap-phone-world-placed.png)

Through 130756e1 all 459 test files passed, 4,326 tests passed and one existing test was skipped. Typecheck, library build, package verification, site build, learning, Studio build and all 22 test:studio scripts passed locally. The rebuilt package retained the listed API. The linked prefab browser case passed with touch and desktop. The first runs of Worlds recovery, model counts and project launching failed under concurrent load. I ran the unchanged scripts separately and all three passed, including rollback on reload and the geometry count after repeated laps.

The final seven-placement test took 9.56 s in Scene and 2.64 s in Worlds on 360 × 740, 11.95 s and 10.13 s on 1200 × 800. These are scripted times on software WebGL 2. I did not test physical hardware. The earlier entry has the release wording, search limits and choices. The guide covers the footprint approximation. Job 14 branches here at 130756e1 and will carry this final report forward.

## Job 13 · implementation pushed, regression run in progress · feat/studio-snapping

[Guide and controls](studio-snapping.md) · [preview](studio-proof/snap-desktop-scene-preview.png) · [Scene](studio-proof/snap-phone-scene-placed.png) · [Worlds](studio-proof/snap-phone-world-placed.png)

Through 49c74c0d. Suggested release text — Studio can now drop or slide selections onto terrain, models and colliders. Keep objects upright or lean them against the surface. Grid, edge and corner snapping work with touch, mouse and keyboard. Undo a whole selection in one step.

The scripted seven placements, undo, redo and cancellation passed in Scene and Worlds. At 360 × 740 they took 23.78 s and 4.06 s respectively. At 1200 × 800 they took 25.25 s and 22.84 s. I inspected the captures. These are local software WebGL 2 runs. The initial Worlds drop hit the time limit. The query now visits closer objects first and avoids testing covered terrain. The 256-tile, 10,423-object test checked one candidate, median 1.44 ms after indexing. The limit covers the query, excluding index construction and rendering.

The project workspace also uses the same tool. A linked instance dropped onto a block and restored its original document with one Undo on the touch profile. All 17 focused component and surface tests passed. Older transforms stay intact. A tilted component instance stores only the extra pitch or roll it needs in an optional tilt component. Joins use world bounding boxes and a 14 cm reach. The guide lists limits for curved objects, unloaded tiles and uneven parent scale.

The initial package check flagged unlisted exports. The function now stays internal to the engine. Full type, rebuilt package, unit and Studio results will follow. I am keeping these reports on the two authorized job branches.

## Job 13 · starting · feat/studio-snapping

Base 3a3bbad7 on wip/studio3 includes the reviewed stories tip. I read the four surface snapping goals on main. I will use an opt-in surface tool in the scene editor and Worlds with a shared engine query, a preview and one commit per selection. The existing grid and terrain placement stay available. I will exercise a sloped pier, wall and roof on desktop and a 360 px touch screen, and bound the search in a 256-tile test. The story, behavior and motion branches stay untouched.

## Job 12 · finished · feat/studio-stories

[Try Beacon Pass](studio-stories.md) · [story editor](studio-proof/story-phone-graph.png) · [choice](studio-proof/story-phone-trial.png) · [guide](studio-proof/story-phone-guide.png) · [after crossing the seam](studio-proof/story-phone-seam.png).

Through 86a10511 the final local run passed **4,307 tests in 458 files**, with one existing skip in tests/tethered/map.test.ts. All **21 Studio scripts**, type checks, library, package, site, learning and Studio checks passed. The all-document archive test now reopens the scripted prefab and Beacon Pass and confirms the starting story. The only merge after verification brings in the two Job 11 report entries.

From an empty project, select **Stories → Beacon Pass**. Repair the relay for +300 or go straight through for +150. Both paths passed with reloads on desktop and phone-sized touch Chromium from the dev and built sites. Studio and the command line produced identical standalone games of 2,163,109 bytes in the final run. I inspected the captures. The navigation test also verifies the guide goes around a wall, faces a player who falls behind and continues when the player returns.

A story links up to 64 distinct missions in one shared setting. Decisions use the last exit reply, elapsed mission time or total rewards. The guide uses a speed-driven motion graph and local navigation. The guide can fall behind a car or be blocked by an unloaded tile. Opening performers keep their shot tracks. One browser-local checkpoint holds the route, player, guide position and current mission. Outside objects and custom behavior state start fresh on reload. No physical device or hardware performance measurements.

**Suggested release text** — Build branching stories in Studio with missions in scenes, component scenes and tiled worlds. Add a guide who leads the way and waits for the player. Try both routes in Beacon Pass, resume from one save and publish a standalone game.

## Job 12 · production replay passed · feat/studio-stories

[Guide](studio-stories.md) · [desktop editor](studio-proof/story-desktop-graph.png) · [touch editor](studio-proof/story-phone-graph.png) · [first choice](studio-proof/story-phone-trial.png) · [waiting](studio-proof/story-phone-guide.png) · [across the seam](studio-proof/story-phone-seam.png) · [finish approach](studio-proof/story-desktop-seam.png).

On 7d460651 the type checks, library, package, site, learning and Studio builds and checks passed. I inspected the captures. The guide now fits the phone view and the finish stays clear. One replay missed the short walk between browser polls. The test now observes from before the choice and requires walking followed by waiting on both routes. On the built site both desktop and touch Chromium published 2,163,109 bytes matching the CLI, reloaded chapter 2 or 3 according to the reply, and completed with +300 or +150. These are software browser tests. The remaining full suites are still in progress.

## Job 12 · checking · feat/studio-stories

Project files → Stories → Beacon Pass creates an editable world, guide graph and three linked missions. The browser test published the first pass from an empty project in desktop and touch Chromium. Both played to +300 through the relay and +150 by the shortcut, with one save, a reload after the choice and identical HTML from Studio and the CLI in each case. All seven story tests passed, including navigation around a wall, a component scene with gate code and checkpoint validation.

I found the guide clipped in portrait and too close to the camera near the finish. I moved the starting point in and the route to the side of the player. Team review and publish now use the same branch checks. The branch still needs the full verification run and a fresh look at both views. Job 11's checks continue on its branch.

## Job 12 · starting · feat/studio-stories

Starting at the Job 11 push 8561f59d. I will keep one setting per story so that following a branch can keep the player, camera and actors in place. A story references editable mission documents, chooses the next by a reply, time or reward, and saves the route and active checkpoint in one slot. Scenes, component scenes and tiled worlds will be selectable from Missions. The sample will cross a tile seam and use a graph-driven guide who waits for the player and walks by navigation. I will check both paths and a reload from the published game.

## Job 11 · finished · feat/studio-behaviors

[Guide and boundaries](studio-behaviors.md) · [prefab override](studio-proof/behavior-desktop-override.png) · [phone diagnostic](studio-proof/behavior-phone-wrong.png) · [loop stopped](studio-proof/behavior-phone-loop.png) · [live edit](studio-proof/behavior-phone-code.png) · [gate after publication](studio-proof/behavior-desktop-published.png).

Through 73c398ed, all local checks passed. Final full run with one worker passed **4,300 tests in 457 files**, with one existing skip in tests/tethered/map.test.ts. All **20 Studio scripts**, type checks, engine build, package, site, learning and Studio checks passed. The two earlier unit failures are clear on a full rerun with the original limits. Desktop and phone-sized touch Chromium with software WebGPU passed both the dev and production gate workflows. The single-file game from each project matched the CLI at 1,649,751 bytes. No physical phone measurements.

Merge 2582c2c3 took teamwork at 09626f53 and motion at 4ba8fb06. I kept the shared game kind registry, prefab and catalog checks and the motion graph and model registrations. The player keeps the character path and escaped trial data. Both branches’ tests stay, including the RC69 plugin manifest and full HTML check.

The language is a restricted subset of TypeScript. A browser remembers its decision to allow a particular project, behavior and source revision. The player interprets bounded instructions with the documented game operations. This is an application restriction, with no independent security boundary. Changes to field names or types require restarting Play. Offline editing needs the page and compiler already loaded.

**Suggested release text** — Write typed behaviors in Studio, override fields on prefabs, review source changes by line and repair a running game. Studio asks before running new code. Publish the same checked game from Studio or the CLI with source omitted by default.

## Job 11 · browser checks passed · feat/studio-behaviors

Through 5b212f43. All 20 Studio browser scripts passed locally, including both games in the cross-editor test, touch, interrupted saves, teamwork and code editing. The world rollback and Dry Dock checks needed standalone retries under load. The built site also passed the gate test on desktop and touch Chromium with software WebGPU, matching the CLI byte for byte on both. I reviewed the captures. Type checks, library, package, site, learning and Studio builds and checks passed.

The initial full unit run passed 4,298 tests, skipped the existing one and reported two failures. The old all-document test built no behavior. I added a real scripted prefab and assertions on its restored source and resolved scene. The other was a five-second shader test timeout. All 12 tests in those two files then passed at the original limits. I will repeat the full suite on this tip.

## Job 11 · checking · feat/studio-behaviors

[Guide and limits](studio-behaviors.md) · [gate prefab](studio-proof/behavior-desktop-override.png) · [type error](studio-proof/behavior-phone-wrong.png) · [loop](studio-proof/behavior-phone-loop.png) · [live code](studio-proof/behavior-phone-code.png) · [published gate](studio-proof/behavior-desktop-published.png).

Code through b8135324. Desktop and phone-sized touch Chromium passed the gate workflow. Both changed the radius override from 3.5 to 3.75, caught a type error offline, declined and later allowed a revision, stopped a loop and a throw, repaired the live program offline, and opened the gate with a key. The two published 1,649,751-byte files each matched the CLI for that project. Six focused tests passed, including variant fields and line-based source merging. Full branch checks are running.

The project stores source in a behavior document. Strict TypeScript checks a restricted set of constructs against only the game declarations. The bounded interpreter runs compiled instructions. Permissions are local to this browser and keyed by project, behavior and source digest. Field names or types changing require restarting Play. The guide documents all exposed operations and the limits of this approach.

## Job 11 · starting · feat/studio-behaviors

Base 09626f53 with 4ba8fb06 merged. Kept teamwork’s game kinds, prefab conflict checks and catalog typing, both gate test sets, and the motion character player, escaped trial data, graph and model setup registrations. Kept the RC69 offline plugin example with a manifest and the full HTML argument in its regression test. The combined examples type-check.

The editor will support a deliberately small TypeScript surface compiled to data, with line numbers and instruction limits. Code stays in the project, inspector values in the regular component and prefab system. A new source version needs approval before running. The acceptance scene will be an editable gate prefab and an instance, with a key to pick up.

## Job 10 · finished · feat/studio-motion

**Ready for review on RC69.** Base 5effced2 with 4957f608 merged. Code through 42d4dc70, guide at 1c004d2c. [Walkthrough](studio-motion.md) · [graph](studio-proof/motion-desktop-graph.png) · [landscape](studio-proof/motion-phone-landscape.png) · [new model](studio-proof/motion-phone-review.png) · [published desktop](studio-proof/motion-desktop-published.png) · [published phone](studio-proof/motion-phone-published.png).

- From an empty project choose **Edit in Studio → ＋ → Park walk**. The scene, bench prefab, placed override, setup, model and motion graph are ordinary editable project items. Choose **Walk and sit** in the picker to edit the graph. Play, walk to the seat, get up, stop and drop the wider GLB on Park bench. On touch use **Assets → Park bench → Replace file**. Play again, then publish from the project page.
- Model review compares previews and local positions, separates matches, estimates and questions, and preserves settings on missing parts. The two Blender files deliberately move the seat origin by 15 cm, rename its plank and change geometry. One undo restores the GLB and setup together. Tests check conflicting slats, stale reviews, settings, prefab and override, world seat position and the baked output.
- The character uses the engine animator and a skinned humanoid. Preview can isolate a link and scrub in fixed ticks without changing game priority. Edit states, numeric blends, layers, conditions and parameters. Import named humanoid clips from GLB or BVH. Check the graph for unreachable states or missing clips. The same walker runs in Play and in the published game.
- Choices and limits. The first character takes input. Seat approach assumes clear space and uses the point named `seat`, local +Z out. The supplied body and seat timing target a fixed bench. It does not pathfind around obstacles or fit arbitrary bodies. Model settings use local numeric coordinates. Imported motions use the Studio rig. The graph viewport uses WebGL, while the tested game and workspace used software WebGPU. The browser tests emulate touch and measure no device budget. No physical phone or discrete GPU was used.

**Local results.** Typecheck, library build, package, site, Studio build, Learn and all 19 `test:studio*` scripts passed. The full suite passed 4,275 tests in 454 files with one existing skip in `tests/tethered/map.test.ts`. Learn checked 2,716 supported entries, executed 1,553 typed examples and indexed 3,525 exports. Both the development and production-preview motion checks passed, including the phone playback interrupted in the earlier run. Desktop 1220 × 790 and touch 390 × 750 each published a 1,994,131-byte single-file game identical to the CLI output for that same project. The landscape layout was checked at 750 × 390. All proof images reviewed locally.

**Suggested release text** — Studio now edits character motion graphs, previews transitions and fits imported clips. Replace a model with a side-by-side review and keep its points, materials and prefab placements. Try Park walk, change the bench and publish a playable scene.

## Job 10 · verifying · feat/studio-motion

[Walkthrough](studio-motion.md) · [graph](studio-proof/motion-desktop-graph.png) · [landscape](studio-proof/motion-phone-landscape.png) · [reimport](studio-proof/motion-phone-review.png) · [new seat in Play](studio-proof/motion-phone-wide.png).

Through 1c004d2c. Studio edits points and parts, reviews a GLB replacement in one undo step, edits and previews graphs and retargets clips. Park walk builds a scene with a separate prefab and an override. The same animation runs in Play and the single-file game. Local typecheck, build, package, site and eight motion tests passed. Desktop and touch Play both sat on the wider bench. For each project the browser and CLI produced matching 1,994,131-byte files. The browser process stopped with signal 15 during the final phone run. I am repeating the standalone check and running all the Studio scripts and the full suite. No device performance claim.

## Job 10 · starting · feat/studio-motion

Base 5effced2 with 4957f608 merged. RC69 has its own finish crossing fix that also handles rotation. Kept that implementation and both regression sets. The earlier branches stay unchanged.

I will use model setups keyed by source asset, with a dry run for each replacement and one checked commit after review. Old models get a setup at that point. A motion document will drive the preview, a component scene in Play and the published game through the same animation code. Start with a small editable walking scene and a seat point on a replaceable bench, plus tools to build another graph, set conditions, preview a transition and bring in clips. The report here will include local checks, limits and phone and desktop views.

## Job 9 · finished · feat/learning

**Land after 5e8ed6d5.** [Reference guide](learning.md) · [tutorial](first-release.md) · [desktop](studio-proof/learn-desktop.png) · [phone search](studio-proof/learn-results.png) · [entry](studio-proof/learn-detail.png) · [game](studio-proof/learn-trail.png).

**Suggested release note** — Open API reference in the showcase. Search by name, subject or import path, filter supported and experimental APIs, read member comments and limits, and run an example. Take the reference offline. Follow Gold Rush from an empty folder to a playable, installable game.

**Coverage** — 3,360 exports on ten import paths, counting re-exports on each path. 720 are experimental. Of 2,640 supported entries, 1,520 have compiled and executed TypeScript snippets, 435 use browser examples and 685 point to test cases in 165 files. The catalog resolves direct calls, constructors and factories with the TypeScript checker. The reference and test read the same tutorial. The learning check joins the existing Studio matrix. No workflow was dispatched.

**Local checks** — Typecheck, package checks, library, site and Studio builds passed. All 18 Studio scripts passed. The full suite passed across 436 files with 3,993 tests passed and one existing skip in 856 s. The final `npm run test:learning` passed with 94 standalone browser examples and the typed examples above. It packed the library, installed it with Three.js in an empty folder, built a 1,564,091-byte PWA, served it under `/trail/` and played through the finish offline by touch. Search showed results in 203 ms on localhost with a 113,244-byte gzipped index. Phone touch, landscape, desktop keyboard search, filters, deep links and fresh entry loads after disconnect passed. I checked the screenshots. Software Chromium only. Times describe this host.

**Limits** — Search uses names, paths, kind, status and the start of the description. Detailed pages load by entry point. The reader caches text, including examples, on HTTPS or localhost. To execute code, install the dependencies and use the displayed command. Examples drawn from tests need the whole fixture. Some type demos select valid keys for an inspector. Limits include shared module constraints. Constructing a shader graph cannot establish rendering quality or timing on a phone. Project authoring in the tutorial is experimental. Publication writes local files and leaves hosting to the author.

## Job 8 · finished · feat/studio-teamwork

**Land after 7dc80e98.** The branch includes origin/main at 77c93d57. [Review guide and Git driver](studio-teamwork.md) · [phone question](studio-proof/team-phone-question.png) · [desktop changes](studio-proof/team-desktop-review.png) · [library update](studio-proof/team-phone-update.png).

**Suggested release note** — Compare archives, project folders and restore points. See movement, swatches, changed dialogue and model previews. Merge against a shared starting point, try each answer, apply the result and undo it together. Share and roll back versioned collections of prefabs, component scenes, HUDs and music. Includes local CLI diff, JSON review and an archive merge driver.

**Acceptance** — The same project forked twice. Police paint and light bar were edited separately. One side changed the first objective, the other a spoken line. Both changed the reward, the only question. Desktop mouse and phone-sized touch runs tried the incoming value in Play, chose 550, applied it, compared a restore point and undid it. Against CLI results both comparisons were empty. The Git driver left a conflicted archive byte-identical and reproduced the folder merge after resolution. A shared police variant pulled in its parent, updated to 2.0.0 and rolled back to 1.0.0. Both GLB thumbnails loaded. A production preview compared 5,000 moved objects in 143 ms in a worker and counted 31 frames during the merge review. This excludes archive selection and loading. Software Chromium, not physical hardware.

**Checks** — Library, package, site, Studio builds and typecheck passed. All 18 local Studio checks passed across runs. One export run timed out waiting for a fast drive to finish. I found a crossing between rendered frames could be missed. The fix is on this branch (2f7dac5a), leaving the export branch unchanged. The original export check, mission check and teamwork check passed on rerun. A regression covers missed gates and a valid crossing. Final typecheck, teamwork test and full suite passed (435 files, 3,991 passed, one existing skip, 843 s).

**Limits** — Files and folders only. Pick the actual common base. Numbered route edits that could disconnect a reply ask about the graph together. Ordinary lists without IDs match by index. Unresolved references block application, including pre-existing ones. Extensions remain separate installs. Assets belong to one library, and two edits of a library file get a file choice. Keep releases to reinstall beyond local undo history.

## Job 8 · starting · 270de88c

Use this branch for review, CLI and libraries. It starts at 7dc80e98 with origin/main at 77c93d57 merged. No changes to the export branch. The review will compare local archives, folders and project history. An explicit common base and stable project IDs let us merge independent fields. Keep the existing two-tab safety path and the original formats. A review only writes after validation and confirmation, as one undo step. For the CLI, use an explicit output path or a Git driver switch, with an unresolved review leaving the input files alone. Keep library versions in an optional document, so referenced data travels with the project and can be used offline.

## Job 7 · finished · 885bf002

**Release note** — Add a mission to a Studio scene. Stage a conversation and a cutscene, choose the actor that emits sound, and set objectives for a walk or drive. Continue with the same cast, then resume from a checkpoint with your route, player motion, mixer and musical bar. Includes Signal Ridge and a phone walkthrough.

**Local verification** — Typecheck, library, site and Studio builds, package check and all 17 Studio browser scripts passed. The first full suite found that the all-document archive test lacked the new mission type. Added a real mission and verified its restored contents too, retaining the old archive and every comparison. All 15 focused tests passed, then typecheck and the full suite passed again (409 files, 3,539 passed, one existing skip, 753 s). The production preview also passed the mission walkthrough and byte comparison below. Software Chromium only. No physical phone, sound quality or frame rate claim.

**Try it** — Start in Project files with **Missions → Signal Ridge**. The [mission guide](studio-missions.md) covers both routes, opening shots, mixing, preview and checkpoint restore. See the [route editor](studio-proof/mission-route.png), [dialogue](studio-proof/mission-dialogue.png), [next objective](studio-proof/mission-handoff.png) and [driving preview](studio-proof/mission-drive.png).

**Browser evidence** — 23 focused tests passed. The latest local Chromium walkthrough saved edits to all four panels, skipped to the last goal in preview and played the complete opening from the offline HTML. The CLI and Studio gave identical 1,650,332-byte files. The player restored the guide, car, walker, reply, goal, pressure music at bar 1 and a changed mixer level after page reload. Touch finished the mission for 325 points. A separate driving preview reached the relay after opening and closing Settings. That check caught the HUD taking focus away from driving. The fix and the focus assertion are in the branch.

**Scope** — One optional mission linked to a classic scene. Cast members stay visible at their last shot poses. They do not take on collision or AI. Checkpoint storage is local to this browser, with a separate preview slot. Changing the mission or its dependencies starts fresh. Unrelated scene rules and dynamic props restart. The current campaign editor and game releases stay unchanged.

## Job 7 · plan before implementation · row 10.8

**What is already there.** Mission Studio has a Curbside map, its own project checkout, branching dialogue, an editable camera and cast timeline, recorded cues and three adaptive score slots. DirectorRun already checks objective geometry, action, hold, failure and time. The sequence samplers support cuts, easing and deterministic poses. DirectorAudio plays effects and voice clips. The game adapter reads a Curbside session and tears down its staged actors at handoff. DirectorProgress saves the mission, goal and elapsed time. Neither restores a Studio scene’s performers, player pose or music position.

**One project page.** Add a Missions action to project files on this branch. Choose an existing classic scene or create a short playable example. An optional mission document points to that scene and holds a validated Director script. Keep existing campaign documents and Curbside’s editor unchanged. Four views share one title bar, save, undo, redo and Play. Objectives lists ordered destinations, radius, hold, timer and reward. Story uses the existing conversation editor. Shots uses its actor and camera tracks, seeking and a preview from the chosen time. Sound uses its cue and recording tools, score choices, mixer and a spatial source. Use a single column on phones. Store changes through project transactions and surface stale saves. The player uses the same document in preview and in exported files.

**Play.** Reuse the scene simulator, driving controls, cast, camera interpolation and score engine. Run the opening against the actual scene. Continue with the same actors at their last pose through the chosen reply into free movement. Restore the gameplay camera before taking input. Show the next objective, distance, time and reward. Allow a pause and a skip. Switch score when pressure rises and pan and attenuate cues from the selected actor. Unlock audio only from a gesture. Support on-foot or driving scenes, with a check against incompatible actions. Police escape and vehicle wrecks stay in their specialist game.

**Restore.** Store a separate versioned checkpoint for this mission and source revision. Include the actor poses and animation time, player transform and movement, reply path, current objective, elapsed and hold clocks, adaptive phase, musical bar and mixer. Rebuild the cast before resuming control. Restore at a bar boundary. Keep checkpoints separate from project edits, reject invalid saves and never replay a reward. Stop, retry and dispose must release input, cast, audio and render resources.

**Acceptance.** Exercise both story routes, pause, skip, camera handoff, objective hold and timeout, restore and completion. Compare state before and after a fresh load. Prove the edited mission reaches the standalone export and that Studio and CLI give identical bytes. Check a missing dependency, the older Director workflow, and ordinary games with no mission. Re-run the local gates and record the evidence here. This is one mission per start document. Multi-mission Curbside campaigns keep their existing format and path.

## Job 6 · finished · 0c23dfaa

Verified locally. The full suite passed in 844 s across 408 files (3,533 passed, one existing skip). All 16 Studio browser scripts passed including the project check, export, components and HUD. Typecheck, library, site and Studio builds and the package check passed. The longer run started while the keyboard and repair work was in progress. I repeated typecheck and the affected builds, package and browser publishing checks, including production preview, with the fixes. See the guide results below. No hardware or home screen installation claim.

Suggested release note — Build a game from three editable starters. Publish a web page, an installable web app or one offline HTML file from Studio or the packaged command line. Install typed settings, component fields, commands and presets from extension packages. Includes Pit Kit, three guides and direct repair for missing files.

## Job 6 · actual release build · 0c23dfaa

Followed the three guides against a production Vite preview. The first run found a touch launch leaving keyboard focus on Stop. Fixed in 49463f6d and verified movement with W and D after a tap. Changed grip to 1.15, played, stopped, returned to files and checked the value inside the game. Removed Dashboard, tried to publish and used **Repair link → Bring it back**. Publishing worked again.

I installed the current npm tarball outside the repository with Three.js 0.186.1, built Pit Kit there from its two author files and compared its descriptor to the example. Both that comparison and the CLI binary comparison passed. The browser downloaded identical bytes to that installed CLI with the edited driving game (1,578,608 bytes), PWA (1,580,116), offline standalone HTML (1,560,026) and the extension preset (1,578,635). Same project and preset required. Run `FRESNEL_CLI=/path/to/node_modules/.bin/fresnel node scripts/studio-export-smoke.mjs --preview` after building the site.

Typecheck, library and site builds, package check and ten focused export/extension tests passed. Studio build, project, recovery and portability passed in the broader run, which continues. No workflows started here.

## Job 6 · playable exports and Pit Kit · verification in progress

The project page and the installed `fresnel export` command share the player and site writer. The [first game](studio-first-game.md), [publishing](studio-publishing.md) and [extension](studio-extensions.md) guides accompany the work. The extension API is declarative and versioned. A package supplies its own fields, one component and settings kind, a command and a preset. The editor never imports package code.

At edb52c85, typecheck passed. Nine focused export and extension tests passed during development, along with 28 archive tests. I installed a locally packed engine with Three.js in a separate folder and built Pit Kit from its public imports. The browser check finished all three games by touch in software Chromium. Studio bytes matched both archive and folder CLI input for web (1,578,605 bytes), installed PWA (1,580,116) and single HTML (1,560,026). Offline PWA reload and offline local HTML both worked. Pit Kit’s timed download matched the CLI (1,578,632 bytes). Removing it left the editable ZIP identical. A first full verification process stopped with 143 after typecheck. I restarted from build.

[Sizes](studio-proof/publish-review.png) · [Driving](studio-proof/publish-drive.png) · [Offline trail](studio-proof/publish-walk.png) · [Pit Kit](studio-proof/publish-extension.png)

Limitations so far include software rendering, no real phone timing and no tests of actual home screen installation. Game-specific Curbside and TETHER documents still need their games. I kept the blank project for compatibility in addition to the three playable templates. A top-level object named Finish defines the end gate in the exported player.

## Job 6 · publishing · started

Based on the delivered components branch and RC64 (merge 93cd7dfc). I kept RC64’s complete API list. I’m using the same player and file writer for the browser and CLI, with local downloads and a separate installable preset. Extension packages will supply versioned data to Studio without running code in the editor. No game changes. Verification pending.

## Job 5 · Verified locally at `0f396782`

The shell's **Fleet workshop** and **Component scene** now edit typed fields, nested entities, prefab sources, variants and individual overrides. Change the shared grip and rear wing, then drive the police car in Play. The paint and equipment stay on the variant. The guide at `docs/roadmap/components.md` has the exact steps. Start with `docs/roadmap/studio-proof/comp-play.png` and `comp-phone.png` in the component tree.

- TypeScript passed. Full Vitest passed in 383 files, 3,152 tests with one existing skip. The first run caught an incomplete archive exercise. It now adds a real fleet alongside the HUD, checks every registered kind and verifies the police equipment and references after import. The original fixture and all existing assertions remain intact.
- The library build, package check, site, standalone Studio and all 15 Studio browser scripts passed, including project recovery, shell, UI and components. The only subsequent changes were the guide, proof images and additional archive test coverage. The browser used software WebGPU and WebGL 2. Real device performance remains unmeasured.
- Based on RC61, with a clean Git merge check against `origin/main` at `0b4c7acd` (RC62). No changes to `src` after merging the core. No release edits or remote checks started.
- **Landing order** · Project `ef9f40f1`, shell including its status log, designer `f95ed3fa`, then components `0f396782`. The component tip already contains the core at `3715f719`. Only the two operator-approved branches were pushed. The project tip is in both histories. The component branch is local and also available in the verified `studio-components.bundle` in the shared workspace. In a checkout containing `f95ed3fa`, use `git fetch /path/to/studio-components.bundle feat/studio-components` and review `FETCH_HEAD`.
- Studio exposes five registered component types. Unknown data stays in the file. Local names belong to placements. The core handles per-field and component changes, while nested additions are edited where they were created. Play drives root vehicles and uses preview geometry. A component scene is a separate document type from a classic scene or tiled world.

**Suggested changelog** · Create a prefab from a selection in Studio. Place it, edit its source and compare a variant's changes. Revert a field or apply it to the shared prefab, with undo across files. Try Fleet workshop to drive a police variant that keeps its own paint and equipment.

## Job 5 · Browser exercise passed, full checks running

At local `4eaf0a1d`, choose **＋ → Fleet workshop**. Edit the grip, paint and rear wing on **Shared vehicle**, open **Fleet workshop**, select **Patrol car** and press **Play**. Both cars now have the wing. The police variant keeps its own blue body, stripe, light bar and guard. The inspector supports limits, defaults, component additions and removals, per-field revert or apply, nested parts, extraction, variants, unpack and project undo. The component definitions are opt-in in the Studio store. No changes to the component core.

`npm run test:studio-components` passed with desktop WebGPU and touch WebGL 2 in portrait and landscape, both in software. It creates another prefab by hand, changes its base and checks a nested block in a variant, including removal, restore and keyboard movement. An earlier run exposed a drawer closing after extraction and another read the previous save before a dialog closed. Both fixed. See `docs/roadmap/studio-proof/comp-play.png` and `comp-phone.png` in the local bundle. `git bundle verify` passed. The remaining local suites are running.

## Job 5 · Fleet project in progress

The component page is on local `feat/studio-components`, starting at `f95ed3fa` with `origin/feat/components` at `3715f719` merged. The operator limited remote pushes to the shell and designer branches. I will keep the page separate and prepare a Git bundle for handoff.

At `f05aa2e5` the fleet sample shares handling and bodywork between a civilian car and a police variant. Only the street owns the parking positions. The paint and equipment live on the variant. The examples TypeScript check and all three tests in `tests/studioComponents.test.ts` passed. They exercise Play scene construction, a two-document undo and redo, and an invalid grip edit. Page and browser checks are still in progress.

## Job 4 · Verified and ready to land

All thirteen findings reproduced, covered and fixed. The three tips below contain `origin/main` at `1ef212a8`. Land in this order, preserving ancestry.

| Order | Commit | Full Vitest run | Studio browser scripts |
| --- | --- | --- | --- |
| 1 · Project baseline and repairs | `ef9f40f1` | 379 files, 3,110 passed | 11 passed |
| 2 · Studio shell | `877b5360` | 380 files, 3,115 passed | 13 passed |
| 3 · HUD and menu designer | `cef10924` | 381 files, 3,124 passed | 14 passed |

Each suite has one existing skip. Each version passed local type-check, library build and package, site and standalone Studio builds. The earlier failures cleared when repeated in sequence with the original assertions, timeouts and budgets. Package verification used a disk-backed temporary directory. Both graphics paths used software rendering. The project repair tip is an ancestor of both published branches. Fetch the shell and use `git branch feat/project ef9f40f1` in a checkout that needs a local ref. The operator explicitly limited remote pushes to `feat/studio-shell` and `feat/ui-designer`. Job 5 will be a separate local branch and bundle under the same restriction.

**Suggested changelog** · Studio can recover unaffected projects when a save is unreadable. Long sessions release obsolete versions, uncertain replacements ask first, and undo respects deleted projects. Edits made in another tab appear after Play. Drag nested objects in world space, copy model and sound files, and load shelf files as needed. Worlds keeps the assigned Play interface and touch menus always have a way back.

## Job 4 · Integrated at `cef10924`

The project commits through `ef9f40f1` are reachable from both branches. Shell code at `f949aa51`, then UI designer merge `cef10924`. All include main at `1ef212a8`. Both combined Studio builds passed type-check, package, library, demo site and standalone Studio. The integrated designer passed project, shell, shell files and UI browser tests. In particular the campaign title and Start click, both games, returning to Home after folder undo, changes from a second tab, shelf reads and the touch fallback for an empty menu passed.

Final verification still running. In overlapping runs the project branch hit a DMS supervisor budget of 0.573 vs 0.49 ms, the Curbside editor open timed out and one crash test reported no rollback. The designer saw a storm test timeout and a model count mismatch. Repeating checks in sequence, unchanged. A temporary write failure during the package check cleared when repeated with a disk-backed temporary directory.

## Job 4 · All 13 reproduced and fixed, full checks in progress

- Local `feat/project` through `ef9f40f1`, pushed through shell merge `432c5dc5`. #1/#12 `716694d7`, #3/#7/#8 `4991e1fd`, #4 `666e3148`, #9 `ef9f40f1`. Journals recover independently, paths retain their stems, shared-lock storage is collected every eight saves past the undo window, and a damaged undo record no longer blocks the project. The bin survives a stale Undo. Unsure scene or campaign replacements require a choice. Asset copies share bytes until replaced. The cache is bounded even without Web Locks. For safety, cross-tab blob deletion still needs a shared lock.
- Shell #6 `175bb493` makes dragging and preview agree under transformed parents, with a test for selecting parent and child at once. #5/#10/#13 `f949aa51` refreshes on Stop, explains the first Undo on a stale tab and loads models for the active document plus the file being inspected. The shelf checks unused files when selected. A real second tab reproduced all three in one run (position 0, no notice, one unwanted read). The same test passed with position 2, an Undo notice and zero unwanted reads. Current world models can still be large.
- Designer #2/#11 `ad41de06` keeps a linked world's HUD on editor sync. Menus with no return action get an authoring warning and a runtime Back button. Existing documents still open. All nine HUD tests passed, including the two new ones after they failed before the fixes.
- Every report has a regression case. Focused runs passed 71 store tests, 17 sync tests, 28 archive tests, five shell tests and the extended shell file browser test. Full checks on the combined versions are still pending. On this busy host there were timeouts, model geometry mismatches and a temporary-directory write error. I am repeating the checks with unchanged budgets and checking each log directly.

## Job 4 · Project repairs underway

`feat/project` starts at `566d68c2`, with rc.61 merged. I keep this branch local under the two-branch push restriction. Its commits are available on GitHub through the shell branch, starting with merge `7ab80d57`. Land the project commits before the shell, then the designer.

Reproduced #1 and #12 with three failing tests. All 67 project tests passed after `716694d7`. Newer journals wait and unreadable ones are dropped independently. The Director browser check now verifies the correct mission and clicks Start (`763e0bb9`). The separate diagnostic run got past both games, interruption, two tabs and folder undo, then timed out finding the desktop Home link. Checking that next.

Reproduced #3, #7 and #8. All 113 project, archive and sync checks passed with the history fixes. I then bounded the per-tab cache and protected newer history during cleanup. More checks to follow.

## Baseline acceptance issue · Director waits at Start

`566d68c2` newly checks the campaign in `scripts/studio-project-smoke.mjs:244`. It waits for `.directorHud` without pressing Start. `examples/studio/director/game.ts:142–154,198` first shows `.directorSheet` and only attaches the HUD on entry to the mission. The original command timed out at this point after all six editors reopened successfully. Please add `await p.locator('.directorSheet').getByRole('button', { name: 'Start', exact: true }).click();` immediately before the campaign's existing HUD wait. Testing that action in a disposable script while leaving the baseline files to their owner.

The shell models test also reported 80 geometries vs 67 at the end of the walk. Repeating unchanged. The other 11 shell browser scripts passed. The batch summary lost error codes while collecting timestamps, so I checked the individual logs.

## Review posted · Shell verification on rc.61

[Read the 14 findings, compatibility question and reproduction steps](https://github.com/pydron-bot/fresnel-engine/blob/4904a6f0/docs/roadmap/studio-status.md#job-3--read-only-physics-and-navigation-review). Highest impact includes rollback binding the wrong body, an unbounded hearing queue and agents arriving through walls. All 128 physics and 35 navigation tests passed separately. I reviewed 14 software-rendered playground screenshots on desktop and on a phone in both orientations. The two engine branches are untouched.

After merging the updated project baseline and rc.61, shell type-check, library, package, site and standalone Studio builds passed. Vitest passed all 380 files, 3,105 tests with one existing skip. The Studio browser scripts are running before the corresponding designer checks.
## Job 3 · Read-only physics and navigation review

Compared `origin/feat/physics-world` at `dd3dbb18` and `origin/feat/navigation` at `ba3c6e78` against `origin/main` at `1ef212a8`. All probes ran against unmodified branch snapshots. Coordinates in the navigation examples below are X and Z, with Y zero.

### High · Restoring a character can take over a different body

Both solvers. `src/physics/world/base.ts:985–990` matches the old character by person number alone. `character.ts:restore` copies motion while retaining the old body ID, capsule and collision filters.

1. In A add a static 20 × 1 × 20 box at (0, −0.5, 0), then a character at (1, 0, 0). In B add only a character at (2, 0, 3). Use identical world options.
2. Run `B.restore(A.snapshot())`. The incoming character body is 1048577. B's character still has 1048576, now the static floor.
3. `B.advance()` throws “Only a kinematic body can be moved to a place”. Rebind the complete character definition on restore or recreate incompatible handles. Test restoration into an occupied world, including equal IDs with different builds.

### High · Rollback lets a stale character remove a new object

Both solvers. Take an empty snapshot, add character C, restore the empty snapshot and add a sphere. Call `C.remove()`. The sphere is gone. Both bodies got ID 1048576. Restoring generations and the free list in `base.ts:961–966` can reuse IDs despite the lifetime guarantee in `types.ts`. The guard in `character.ts:145` only checks that the body ID exists. Invalidate displaced character handles, and settle the contract for external IDs when replay branches.

### High · A continuous ball passes through a post

Built-in solver, default step and substeps, zero gravity. Put a static sphere of radius 0.10 at (0, 0.27, 0). Fire a sphere of radius 0.25 from (−2.5, 0, 0) with velocity (300, 0, 0), zero linear damping and `continuous: true`. A 5 m +X shape cast excluding the ball hits at 2.2773 m. After `advance()` the ball is at X = +2.5 with unchanged velocity. Centering the post stops it at −0.355. Rapier deflects the offset shot. `builtin.ts:654–666` discards the hit unless the 40% core also hits. Sweep the whole shape for continuous bodies or narrow the API guarantee. For spin alone, both solvers also miss a 10 × 0.1 × 0.1 bar rotating at 30 rad/s on Y with zero angular damping through a static sphere of radius 0.25 at (4, 0, −1) in one tick.

### High · More listeners than rays disables hearing and grows the queue

`src/ai/navigation/senses.ts:listen` requires enough rays for every watcher before taking even one noise. With `new Senses(() => true, { rays: 3 })`, add four watchers at the origin. For 500 frames queue a noise named horn there with radius 5, then update by 1/60. Nobody recalls it and `save().noises.length` is 500. It grows by one per frame. This also happens at 61 watchers on the default budget. Resume partway through the watchers, bound stale noise storage and reserve sight work. With one watcher, three rays and a radius-5 noise 4 m away every frame, a target first seen at Z = 1 stays “seen” at Z = 1 ten seconds after moving to Z = 10.

### High · Saving immediately after an obstacle changes the route

In `src/ai/navigation/agents.ts:471–510` the saved tile coordinates lose their invalidation stamps. Restore assigns the current stamps to a stale path. This changes the next steps on exactly the same mesh.

1. Mount default tiles (0,0) and (1,0) on a flat 120 × 120 height field. Add one agent at (1,3), speed 4. Call `go` to (27,3) and update 0.25 s.
2. Block a box spanning X 9–10, Z 0–6, base 0, height 3. Call `mesh.refresh()`. Before the next update, restore a JSON round-trip of the agent save into a second `NavAgents` on this mesh.
3. Update both 15 times by 1/60. The original heads round the gate at (2.1391,3.2608). The restored agent is at (2.2333,3) going straight at it. Preserve the need to replan in the snapshot.

### High · An agent reports arrival inside a blocked building

Use the flat tiles above and block X 9–11, Z 2–4, base 0, height 3. Refresh. From (1,3), request (10,3) at speed 4 with the default 0.1 m tolerance. `findNavPath` returns `complete: true` with an endpoint at (11.2002,2.9998). After 500 updates of 1/60, the agent says “arrived” at (11.2894,3.0231), 1.29 m away through the wall. A mission can award success on the wrong side. `path.ts` projects the goal onto the mesh and `agents.ts:379–390` compares only against that projection. Distinguish reaching a substitute point from reaching the requested goal.

### Medium · A search in progress misses a newly loaded destination

On the flat tiles (0,0) and (1,0), start a `NavSearch` from (1,3) towards (36,3), then call `run(1)`. It returns false with one door spent. Mount (2,0), then finish the search with `run()`. Its last point is exactly (36,3), yet `complete` is false. A fresh search on those three tiles says true. In `path.ts:64–78` a restart only refreshes an existing target when it has gone away. Recompute the target when the destination tile appears too.

### Medium · “Who is in a sensor now” can be a tick out of date

Both solvers. Create a static sensor sphere of radius 1 and a normal sphere of radius 0.25 at the origin. `inside(sensor)` is empty while `overlap` reports the body. Advance once and teleport the body to X = 20. Now `inside` still returns it while `overlap` is empty. The cached membership in `base.ts:677` is useful for events. Document that this method returns the last completed tick's occupants still alive or supply an immediate query.

### Medium · Saving between fixed ticks rolls a moving obstacle back

Register an obstacle with `avoid` at (7,3), radius 1. Move X to 7.1, update 1/120 s, then restore a JSON save into another crowd with the same obstacle registered. Its X is reset to 7. After another 1/120 s each, the original's X speed is 6 m/s and the restored copy's is zero. `agents.ts:475,512` uses the previous tick for X and Z and the live values for height and size. Store both the sampled and live positions.

### Medium · A rejected nested physics step consumes time

Both solvers. In a fresh world register a `before` listener that calls `world.step(0)` and catches the expected reentrancy error. The outer `world.step(2/60)` now advances one tick instead of two. A nested half-step in `advance()` also silently adds 1/120 s to the next frame. In `base.ts:725–744` check reentrancy before changing the accumulator.

### Medium · Reordering the same watchers changes who can see

Use three rays, two watchers A then B with `notice: 0`, one target at the origin and clear sight. Update 0.1 s once. Create the same setup in B then A order, restore the first save and update both 0.1 s. Only the original B remembers the target. `senses.ts:279` restores memory by ID and the next turn by array index. Save the next pair by ID or require and verify identical order for watchers and targets.

### Medium · Pinch zoom throws a ball

In the 393 × 700 playground on both WebGL 2 and WebGPU, start two fingers at (136,262) and (235,273). Keep the first still, move the second to (300,273) and lift both. Body count goes from 161 to 162. `examples/features/physics/main.ts:194–215` tracks distance per finger so the stationary finger still qualifies as a throw. Suppress both taps once a gesture has involved two pointers.

### Low · Behavior tree inspector loses its explanation

Use `behaviors().sequence` with a check called “door open” returning true and a four-second wait. Tick 0.1 s, then restore a JSON save into an identical tree. `inspect().why` changes from “door open: yes” to “door open: undefined”. `tree.ts:347–360` restores decisions but clears the details the inspector displays. Preserve those details or omit the suffix when unavailable.

### Low · Rewind leaves the gate counter ahead

Start the phone playground at the sensor. Press K (Save this moment) before throwing. With the pinch above send a ball through the gate and wait for the first pass. Press L (Go back to it). WebGL 2 returned to tick 16 with the original 161 bodies. The gate still showed one pass for a ball that no longer existed. `examples/features/physics/main.ts:145–154` saves the world, appearance and thrown IDs but omits the tally. Restore it and recompute the gate display on rewind.

### Interface decision · What identifies compatible physics saves?

`types.ts:397` requires matching options. The guide describes solver/version checks and `restore` accepts different options silently. Save a falling sphere after 60 ticks at the default step. Restore into the same solver with `step: 1/30`. On both solvers, elapsed time jumps from 1 s to 2 s and the next positions diverge. Before committing to a long-lived file format, specify which options the caller must retain and consider checking their compatibility before mutating the world. This example violates the current caller precondition.

### How I checked

- From separate snapshots, `npm test -- tests/physicsWorld.test.ts` passed 128 tests and `npm test -- tests/navigation.test.ts` passed 35. The extra cases above used small standalone TypeScript probes and a browser driver outside the repository.
- In 120 cycles of adding 64 separated spheres, stepping, removing all and stepping again, both solvers returned to zero bodies. At cycles 30, 60, 90 and 120 the built-in state stayed at 29,296 bytes and Rapier's at 24,680. No growing post-GC JS heap trend here. This does not measure native WASM allocations.
- Inspected 14 playground screenshots from software Chromium using WebGL 2 and WebGPU. Desktop 1320 × 810 showed the yard, debug lines and the Rapier water area. Touch 393 × 700 and rotated 700 × 393 showed the yard, movement pad, buttons and scrollable controls sheet. The pinch issue reproduced on both. The only failed resource observed was the development server favicon. No device performance claims. Navigation's chase is a test on this revision, with no separate playground.
- No commits to either engine branch. The proposed fixes are for the owners to evaluate.

## Studio refresh and engine review underway

Merged `origin/wip/project` at `566d68c2` then `origin/main` at `1ef212a8` into the shell (`6024b22d`), then the shell into the designer (`3dbbe3c3`). Both pushed. Local checks are repeating in sequence. The read-only review uses disposable copies at `dd3dbb18` (physics) and `ba3c6e78` (navigation). The [full findings and reproduction steps](https://github.com/pydron-bot/fresnel-engine/blob/feat/ui-designer/docs/roadmap/studio-status.md) go on the designer branch.

## 10.7 · Ready for review at `2dd532b4`

The clean one-worker run passed all 380 files, 3,101 tests passed and one existing skip. The DMS rise probe passed in 2.68 s with the default five-second timeout. All builds, package checks and 14 Studio scripts passed locally. Review `feat/studio-shell` first, then `feat/ui-designer` which starts from `cecc9524`. The later shell commits just update this report. The project baseline has not landed on main as of this check.

The template covers text, meters, buttons, two screens and per-device placement. Games supply the state, action handling and persistence for settings. The shell can preview vehicle telemetry, pause and an assigned score. It logs custom actions. Diagnostics cover the selected screen and device. Text clipping still needs visual review. Browser evidence comes from Chromium with software rendering, touch emulation and a simulated gamepad. Physical devices, controller hardware, screen readers and real GPU performance are unverified.

**Suggested changelog** · Build game HUDs and settings in Studio. Preview safe areas and long translations, flag overlapping or undersized buttons and try the result on live scenes and worlds. Use the same runtime in a game with touch, keyboard and gamepad input.

## 10.7 · Compatibility check and final browser run

`2dd532b4` uses `new ProjectKinds().with(hudKind)` through the workspace store. Adding HUDs to the base registry conflicted with the test that the original archive contains every built-in kind. The original registry, test and archive are unchanged. The new test compares both writers on this release, checks the old documents against their original text, then reopens an archive containing every kind including the HUD and checks all references. All 70 HUD, saved format and API tests passed.

All local Studio checks passed, including fresh runs of Home, project, shell, shell files and UI after this correction. Type-check, package, library, demo and standalone Studio builds passed. The full two-worker run passed 3,100 tests with one existing skip and one DMS rise probe timeout at 5.16 s. Repeating with one worker, without changing timeouts or DMS. The [guide](https://github.com/pydron-bot/fresnel-engine/blob/2dd532b4/docs/roadmap/studio-ui.md) includes the runtime example and project extension hook.

## 10.7 · Browser acceptance passed at `d9bfe2ca`

`npm run test:studio-ui` passed. The browser created a meter, readout and settings buttons from the rally template, added a bound timer and switch, tested translations, safe insets, portrait, landscape and tablet overrides, and checked both small and overlapping buttons. It saved, reopened, drove the car with live speed and pace, and used real Chromium touch events, keys and an injected controller. The inspector now clears stale fields before showing a new widget. I checked the screenshots including the [designer](https://github.com/pydron-bot/fresnel-engine/blob/d9bfe2ca/docs/roadmap/studio-proof/ui-layout.png), [phone menu](https://github.com/pydron-bot/fresnel-engine/blob/d9bfe2ca/docs/roadmap/studio-proof/ui-menu.png) and [test track](https://github.com/pydron-bot/fresnel-engine/blob/d9bfe2ca/docs/roadmap/studio-proof/ui-drive.png).

Type-check, library build, package and world-model checks passed. Remaining regressions, builds and full Vitest are running or queued locally. Project 10.0 is still absent from main.

## 10.7 · Interface editing and Play

`feat/ui-designer` at `2d6b628e` includes a template, a blank interface, editing on both screens, device previews and a Play interface picker on scenes and worlds. The test car sends speed and pace to the overlay. The six HUD and twelve API tests passed. The browser has verified dragging, device overrides, warnings, gamepad simulation and keyboard navigation. The touch check revealed a race where the old inspector was still editable as a new widget was being saved. Fixing it and checking the live driving overlay next. Local classic, recovery and worlds checks passed. Full verification remains open.

## 10.7 · Layout and runtime in progress

`feat/ui-designer` starts at `cecc9524`. The runtime uses CSS pixels, anchors, device-specific overrides and browser safe insets. HUD and settings occupy separate screens of one document in the project’s UI folder. It uses the existing tap and spatial navigation code. The six layout and project tests passed, including saved undo after reopening. The shell UI, end-to-end input checks and full verification are still in progress. The 10.0 baseline is still pending on main.

## 10.1 · Ready for review at `e61ae4ae`

The repeated `npm test -- --maxWorkers=2 --minWorkers=1` passed with normal timeouts, 379 files, 3,094 tests passed and one existing skip. Type-check, library, package, site and standalone editor builds passed. Every local `test:studio*` script passed, including projects, Home, recovery, worlds, portability, signals, models, authoring, touch, music and both new shell checks. The portability check initially timed out opening classic Studio under concurrent browser load. The model stress check initially reported a different geometry count. Both passed unchanged in sequence, with 81 geometries and 14 textures on the return legs of the model run. The first discrepancy remains unexplained.

The [guide](studio-shell.md) covers use and limits. Play tests handling on an open course and streams worlds. Full game rules and the specialist tools remain in their editors. The Music round trip was tested directly from the shell. All six editors were also exercised by the project check. These results use software graphics. Physical phones, GPUs and screen readers remain unverified. Project 10.0 has not landed on main yet. Beginning 10.7 from this branch.

**Suggested changelog** · Open a game from Studio Home to edit scenes and tiled worlds together. Follow asset references, tune and test vehicles, return from specialist editors and undo changes across documents after reloading.

## 10.1 · Acceptance passed on both backends

`npm run test:studio-shell` passed on software WebGPU and WebGL 2 by mouse and by touch at 393 × 700 and 700 × 393. Each backend reproduced the same coordinates. With the shared touch handler, listeners held at 301, geometries at 43 and textures at 3 between cycles 3 and 10 on both backends. `npm run test:studio-shell-files` passed too, including the Music return, world movement, streamed walking and driving over terrain. The standalone 256-tile smoke passed at 12 resident tiles peak.

See [desktop](studio-proof/webgl-desktop-track.png), [phone](studio-proof/webgl-phone-track.png), [handling](studio-proof/webgl-phone-handling.png) and [landscape](studio-proof/webgl-phone-wide.png). The first full local run passed 3,094 tests with one existing skip. Repeating the suite on the latest code. Project, portability and model checks are still running.

## 10.1 · Editing in the browser

**Home → Edit**, or **Edit in Studio** in project files, opens the [workspace](studio-shell.md). The Blender body is saved in the track project. Software WebGL 2 on a 393 × 700 touch profile passed drag, grip, landscape Play, Stop, double undo, another run, reload and redo. Grip 1.22 moved the finish 0.488 m sideways beyond the starting offset. A missed tap immediately after dragging was reproduced and fixed with the engine tap handler. Replacing per-row console handlers with one listener held the desktop counts at 43 geometries, 3 textures and 294 listeners between cycles 3 and 10.

Type-check, library build, package check, site build, standalone editor build, classic editor smoke and recovery passed. More tests running. The existing model stress test reported 80 geometries against 67 on the first run. Investigating before sign-off. Main is still at `9f7e122c`, without the project baseline.

## 10.1 · Viewport and handling

Four tests in `tests/studioShell.test.ts` passed, including the actual cornering simulation, cross-tile moves, hierarchy duplication and history after reopening. The examples type-check passed. The standalone Studio build initially lacked the Vite declarations for GLB URLs and the environment. With those included, `npm run build:studio` passed. Browser checks are running. The new page is still being connected.

## 10.1 · Started

Working from `7ca33f8`. The project store already records reversible changes across documents. The shell will use that history, keep the project manager for file operations and open specialist editors through StudioSync. Vehicle presets will come from Curbside’s read-only table. A preset changes the driving model, leaving the artist’s mesh intact.

The locked offline install passed on Node 24. Tests and screenshots are still to come. No release changes.
