# Everything that was asked for

The one list of what the owner asked of the engine, and where it stands. Checked against the code on December 30, 2026, not against anybody's memory: by then twenty finished or half finished things lay on branches of their own and had been forgotten. The owner's word that day: **complete and ship everything requested, before any more work on games** (Curbside's stutter on the iPhone excepted).

**Rules.** A thing is done when it is on `main`, has a page or a place in Studio where the owner can try it, and works on a phone, in a smaller form if need be. "It isn't worth it" is an answer too, with its numbers, written here. Whoever finishes a line changes it here in the same commit. Nothing new begins while a line above "Live" is open.

[RC120 release review](nine-final.md) groups the outstanding decisions by what blocks 9.0, what can follow it and what to drop. The release column below records earlier targets as well as deliveries.

## On its way

| Asked for | Where it is | What is left | Who | Release |
| --- | --- | --- | --- | --- |
| Tapping fast doesn't zoom, everywhere | rc.111 and exported players in Studio train 4 | Owner confirmed the main fix. Review the offline player guard | – | 111 |
| Curbside closes on an iPhone on the way to the third town | rc.114, Curbside 0.119.1: one town in memory at a time, and play goes on where it was if the phone closes the page. rc.116, Curbside 0.119.2: [a quarter less memory](lean-memory.md), and the report says how the game was last cut short. The card on December 31 read `device lost (destroyed)`: in WebKit's code that is its graphics process ending, not an ordinary fault of a frame. WebKit ends it itself when a command buffer isn't done 3 s after it was sent (`Queue.mm`, 7625 branch), so a phone's graphics are now waited for (`gpuLag.ts`). rc.117, Curbside 0.119.3: the largest burst, 32 passes of the sky's light, comes in steps ([measured on a P1000](arrival-work.md)) | Done. On January 1 the owner drove from The City to Port Sterling to Palmera on 122 without a stop | – | 114, 116, 122 |
| How much memory an iPhone's browser gives a game (asked for on December 31) | rc.115: [Memory test](https://deeek.org/fresnel-engine/memory-test/index.html) | Home Screen, December 31: closed after 1.88 and 1.91 GB, half page and half graphics, and after 1.91 GB with graphics alone: one limit for both, and it closes the page. Curbside was counted at 0.66 GB at its worst, so memory alone doesn't explain its stop. Still to come: in the browser | – | 115 |
| How long graphics work may take before an iPhone's browser stops it (asked for on December 31) | rc.116: the same [test page](https://deeek.org/fresnel-engine/memory-test/index.html), one long job or many short ones in line | Run on December 31, Home Screen: one job of 3.2 s stopped the graphics, and so did a line of short jobs 3.2 s long; 2.8 s went well with both. So the limit is about 3 s and the line counts as a whole. For a while after a stop the browser offers no WebGPU at all, and a game that starts then is on WebGL 2. A restart after a stop now waits for WebGPU up to 5 s (Job 328) | – | 118 |
| Curbside's stutter on the way to the next town | rc.111 | Done for now. In the owner's report of January 1 on 122: two frames over 50 ms after the towns were warm, none over 150 ms, 56 pictures a second | – | 111, 122 |
| The last short stops in Curbside, from the reports of January 1 and 2 (iPhone and RTX 5070) | rc.131: [what ran, what changed, before and after](last-hitches.md) | New reports from both devices. Left: up to 183 ms after the first touch on a slowed computer, and single large shaders | Engine (Job 450) | 131 |
| Pictures of each quality level side by side, and easy numbers of what each costs (asked for on December 30) | rc.131: [all 69 feature pages](quality-pictures.md) | The card's times, measured again with the mended timer (Job 494) | Graphics (Job 446) | 131 |
| Curbside's long first start on a phone | rc.113: 120 kinds of drawing instead of 162, 1.8 million characters instead of 4.3. rc.121, Curbside 0.121.2: a worker makes each shader first. On the owner's iPhone the page stood still for 9 ms in place of 860 | Done. The owner's iPhone: ready in 4.1 s on 122, 8.9 s on 120 | – | 121, 122 |
| Ten features beside Unreal, Unity and Godot: logic without code, animation graphs, screens, languages, faces, smaller files, recordings, motion matching | rc.112 | Live; very dense scenery is the tenth, below | – | 112 |
| Detail that follows speed, loading ahead | rc.112 | Live; variable shading isn't offered by browsers | – | 112 |
| A road between two towns without a cut | rc.112 | Live | – | 112 |
| Rigged animals in Studio, checks before publishing | rc.112 | Live | – | 112 |
| A place that lives by ear | [Studio train 4](sound-complete.md) | Live. Weather, creatures and footsteps | – | 113 |
| A mix that listens, ears that can be hurt | [Studio train 4](sound-complete.md) | Live. Mix limits, listening and ringing | – | 113 |
| Rooms you can hear | [Studio train 4](sound-complete.md) | Live. Rooms and effects | – | 113 |
| Things that sound like what they are | [Studio train 4](sound-complete.md) | Live. Impact and scrape | – | 113 |
| Curbside on the sound desk: radio in a tunnel, streets that answer | [Studio train 4](sound-complete.md) | Live. Tunnel radio and street response | – | 113 |
| One project for a whole game | [Studio train 4](studio-project-game.md) | Live. Play and publish both games | – | 113 |
| People on the street who think for themselves (after a video on how pedestrians work in big city games) | [Studio train 4](street-minds.md) | Live. Street decisions and gestures. Owner to decide about Curbside | – | 113 |
| Buildings through the ages (after Meadow through time) | [Studio train 4](building-ages.md) | Live. Period, type, upkeep and repairs | – | 113 |
| Layered materials | [Studio train 4](layered-materials.md) | Live. Masks and painted layers in the editor | – | 113 |
| Playing together | [Studio train 4](together-phones.md) | Beacon Run on Studio home. Test two physical phones on Wi-Fi. Internet relay awaits a decision | – | 113 |

## Built, never brought in

| Asked for | Branch | What is left | Who | Release |
| --- | --- | --- | --- | --- |
| Pages for what is on `main` without one: live light, a shadow for every light, windows to elsewhere, glass, surfaces with real depth, time leaves marks, a camera with a hand behind it | All seven are in the [catalog](../../examples/features/catalog.ts) at RC120 | Check the first ten seconds at both sizes and match Live light cameras | Graphics | 116 |
| A measured body (Meta's MHR) | rc.129: [a trial page](https://deeek.org/fresnel-engine/features/measured-body/index.html) | Owner to look. Not a part of the engine yet | Graphics | 129 |
| Real hair | rc.129: [strand hair](https://deeek.org/fresnel-engine/features/strand-hair/index.html), and one haircut of the people study with `?hair=new`, which is not on the site | Nothing: the old hair stays. See the next line | Graphics | 129 |
| Real hair, second pass: springy guide hairs, ten thousand drawn, color from pigment, hair shading hair, loose single hairs (after a page the owner sent; its code is not used) | rc.129, on the same page and beside the old hair | Tried in three passes, each beside the old hair: the strands lost in every view (thin at the crown and the forehead, loose ends at the chin). No fourth pass | Graphics (Job 353) | 129 |
| Clothes that behave like clothes | rc.129: `dressPerson` puts finished clothes on a moving body | rc.130: four times as fast. rc.131: the long skirt has a smooth hem. On the people of the games, once the owner has seen it | Graphics | 129, 130 |
| Skin with more detail, close-up faces | rc.129: [skin and things of more than one material](https://deeek.org/fresnel-engine/features/skin-materials/index.html) | On the people of the games, once the owner has seen it | Graphics | 129 |
| Natural looking people | `feat/studio-person-2` (chosen by the owner) | The body, hair and clothes above on her, then three more people | Studio and Graphics | 118 |
| The next town built on another core | `feat/town-core`, measured on December 31 | It isn't worth it: longest frozen frame 367 ms against 150 ms with today's small steps, and one second slower until ready | – | not taken |

## Begun, or not begun

| Asked for | Where it is | What is left | Who | Release |
| --- | --- | --- | --- | --- |
| Three more cheap extras: shimmer on hot roads, rain and dust lit by headlights, streets that dry in patches (go-ahead given on December 30) | Patchy drying merged from `feat/road-extras`; `BeamLitRain` (200 streaks, 2–16 m) & 3× mirage proof pushed on `feat/road-extras` (`a7a287bfe`, Job 296) | Drying is on in Curbside since 118: the owner saw the pictures and said yes on December 31 (`?patchyDry=0` turns it off). Rain lit by headlights is on since 124, not on a phone: the owner said yes on January 1 (`?beamRain=0` turns it off). Hot air over roads stays off, as the owner decided (`?shimmer=1`) | – | 118, 124 |
| HDR on HDR screens | Built on `feat/hdr-screen` (r188): headroom-in-alpha output, `hdr-check.html`, Curbside & Storm Rescue `"Brighter lights (HDR)"` (`Off`/`Soft`/`Full`, default Off) | Owner judgment on a real HDR screen (`hdr-check.html` and `?hdrsplit=1`) before enabling | Graphics | 117 |
| Curbside as one world that loads around the player, without town changes (asked for on December 31, "some day") | The pieces exist: `CellStream`, `WorldLod`, `RoadLine`, `RoadPlaces`; the night drive streams its whole road this way. [Study of a road between two towns](world-roads.md) | In steps that each can ship: one set of materials and shaders for all towns; The City cut into blocks, only those near the player in memory, measured on a phone; real roads instead of fog; then people, jobs, traffic, sea and weather across the borders | – | after 119 |
| Ray tracing trial | Upgraded on `feat/rt-page`: 4-tap RT soft shadow, Schlick Fresnel, bind group cache, live split compare; verdict: not worth Curbside Ultra today | Revisit only with hardware ray queries (`ray_query`) | Graphics | 118 |
| Fire that burns things away: paper, cloth and leaves catch fire, blacken, curl, tear and leave embers (asked for on December 31, after [Burn After Viewing](https://github.com/nk412/burn), MIT) | rc.119: [Burning](https://deeek.org/fresnel-engine/features/burning/index.html), with a phone's form | Its thinner, folded flames for candles and hearths (Job 322) | Graphics | 119, 120 |
| Game feel: nine classic tricks, from late jumps to fair chances and hints only for the lost (asked for on December 31, 2026) | rc.119: [a course](https://deeek.org/fresnel-engine/features/game-feel/index.html) where each can be switched on and off; [plan](game-feel.md) | One game at a time, with a before and after to try | Lead and Graphics | 119, 120 |
| Normal maps in Curbside, a trial (asked for on December 31, 2026) | `feat/curbside-normal-maps`, `?normalMaps=1` | Tried and seen: hardly visible, 4.7 MB and half a second more on a phone. The owner said on December 31 that they stay off | – | 119 |
| Better decals: own pictures, wrapping, lit like the wall, with a tool in Studio (asked for on December 31, 2026) | rc.119: `placedDecals`, [a page](https://deeek.org/fresnel-engine/features/decals/index.html), the tool in Studio with 24 pictures, and a trial in Port Sterling (`?decals=1`, off) | Live. Port Sterling's street marks are on since 124: the owner said yes on January 1 (`?decals=0` turns them off) | – | 119, 124 |
| An early press is remembered: the door button a moment too soon, while still getting in or out or a step too far away (from a video on game development with AI, asked for on December 31, 2026) | rc.119, Curbside 0.121.0: the doors (`gameFeel.KeptPress`) | The other buttons, one by one | Lead | 119 |
| Bodies that bend well: helper joints for twisting arms and thighs, full shoulders, elbows, knees and hips (same video) | rc.120: worked out from the main joints, for the three nearest people, off by default | Tried in Curbside with `?bodies=1` (`feat/curbside-bodies`, not taken): a few pixels of difference from the play camera, and 6.6 ms more a picture on High with twelve people. They stay for close-up scenes | GPU (Job 334, train in Job 340) | 120 |
| A check that finds clothes and fingers going through something, marked in red (same video) | rc.120: 9 people with 26 motions each, 13 of 234 pairs with a hand over 15 mm inside the body. `keepHandsOut` keeps hands out while moving: 0 of 234 | The check stays in use for new motions. `keepHandsOut` in Curbside was part of the same trial, and is not taken either | GPU (Jobs 335, 339, train in Job 340) | 120 |
| Motion from video: a clip of a person becomes a motion for our people (same video) | Getting into a low car since Curbside 0.120. rc.129, Curbside 0.123.0: getting out of it, and in and out of vans and pickups. Buses, trucks, campers and the lowest sports cars keep the quick way | Picking things up and sitting down, where a game has use for it | Lead, GPU (Job 336) | 129 |
| Finer characters: no painted light in the skin, fine detail baked onto a light mesh, hair in overlapping strips (same video) | rc.120: all three new people, with the nape, the loose lock and the line on the phone's faces mended | – | Studio (Job 337) | 120 |
| Rim light in Studio's material editor (asked for on December 31, 2026) | rc.119: on or off, color, strength, width | – | – | 119 |
| Motion from a video: a clip's joints on our own character (clips made by the owner, December 31, 2026) | rc.119: into a low car, in Curbside. rc.122: Studio's Joint motion, with cutting, pins and a hand check | The owner's word on getting out of a car and into a van, both made and not in the game | – | 122 |
| A thorough review of the whole engine (asked for on January 1, 2027) | – | Starts when every feature on this list is in | After that | – |
| Smaller models and textures in the games | Taken back from 113: rounding the numbers lost dark windows and raised blank slabs in the City. [10 measured models](small-models.md) on `feat/small-models` save 348,010 gzip bytes. [Texture trials](texture-inventory.md) cover 103 files and 78 embedded pictures with the development encoder. | Review for release. Existing texture paths retained after size, loading and detail comparisons. Check a physical phone. | Studio | 116 |
| Quality levels side by side on every feature page, with what each costs | [Compare](feature-compare.md) at RC120 has 64 of 67 sets, including 15 measured sets | Integrate Burning, Game Feel and Decals pictures. Review the phone controls, then refresh old measurements on hardware | Studio, measured by Graphics | 114, 116 |
| three.js r188 (go-ahead given on December 30) | rc.118 | – | Graphics and Studio | 118 |
| Very dense scenery | Feature page on `feat/dense-r188` (r188 `MeshletDrawingPipeline`: `8.22M → 542k` tris, `-32%` frame time on P1000, zero shadow bugs) | Listed at RC120. Review the replacement cliff and refresh the measured comparison on hardware | Graphics | 119 |
| Water that keeps its height when it is thrown about | Fixed on `feat/liquids-volume` (`0.3942 → 0.3765 → 0.3959 m`, `+0.4%` vs `-30.7%`) | – | Graphics | 118 |

## Then: the engine's features in the games

Asked for on December 30, 2026. It comes after the lists above, because the owner put the engine first. For each game: a table of what it uses and what it could use, the gain and the cost, then the best few built, one release at a time, with before and after pictures, inside the phone's limits.

| Game | First candidates | Who | Release |
| --- | --- | --- | --- |
| Curbside City | Motion matching, lively faces and better people, the finished sound, people who think, detail that follows speed, layered materials on cars | Graphics and Studio | 119 |
| TETHER | The sound studio, effects, new water, worn metal and layered materials, playing together | Graphics and Studio | 120 |
| Storm Rescue | The storm with one wind, new water, cloth and ropes, better people | Graphics | 120 |
| Night drive | Live light, a shadow for every light, mirrors, lit rain, people at the stops | Graphics | 121 |
| Mơ (its own repository) | Its table exists; continues with the dreams | Studio | 121 |

## Models carved from drawings

Asked for on January 1, 2027: try Bloodlathe with three models, then, after seeing them, remake as much as we can this way. Plan and batches: [Remaking our models](remake-with-bloodlathe.md). On trial in Port Sterling since 125 (`?visit=1`), and as the player since 128 (`&me=worker`). Also asked for: several materials in one skin with fine detail, and depth on things (graphics card agent, job 399: first version read on January 1, the light and the depth need a second pass). Master pictures of the player, three rivals, sixteen animals and six pieces of Port Sterling were approved by the owner on January 1 (`docs/lathe/masters/` on `feat/lathe-drawings-4`).

Also asked for on January 1, 2027: **facial expressions** for carved people (happy, laughing, winking, sad, scared, angry, worried and surprised are in 128), and **dressing people and putting things in their hands**: [the plan](dress-and-hold.md). And **seven more for the carving tools**: self-check, views that agree, real hair, more bodies from one, thin and see-through parts, faces for animals, one command ([who does what](remake-with-bloodlathe.md#seven-more-asked-for-on-january-1-2027)).

## The finale: a demo for strong computers

Asked for on December 31, 2026: one demo at the highest quality that shows what the engine can do on the right hardware.

- **What it is:** a guided film of about three minutes, drawn live, that the visitor can stop at any moment to walk about, turn the clock and the weather, and switch each effect off and on to see what it adds. The owner chose **[one place through 600 years](six-hundred-years.md)**, photorealistic throughout.
- **What it's made of:** only features of this list, together in one scene for the first time. So it comes after r188, HDR, dense scenery, the people, the sound and the ray tracing trial. Whatever that trial says decides whether rays are in it.
- **Measure:** 60 frames a second on an RTX 5070 Laptop GPU with 8 GB, in WebGPU, at 1440p with the picture drawn smaller and scaled up if need be. Graphics memory below 6 GB. No stutter: everything is compiled and loaded behind the title.
- **Everybody else:** a phone or a weak computer isn't sent away. It gets a recording of the demo and a link to the feature pages, and may try a smaller version.
- **Limits:** the P1000 can only check that it is correct, not that it is fast. The speed is judged on the owner's laptop, with "Test on this device".
- **Release:** after 119, before or beside the work in the games. A study sheet of the five ages can be drawn before that. Then one still picture of one corner beside a photograph, for the owner to judge; then the valley.

## Live

- **Light and picture:** lens flares and bloom for any light, baked light, light under the surface, clustered lights, volumetric fire (experimental), 3D clouds, wet streets that mirror, reflections, aurora, rainbow, lamp halos.
- **Nature:** open water, liquids, trees of 30 kinds from sapling to 100 years, forests with far pictures, meadow grass, terrain, weather, storm, the planet.
- **By rules:** buildings that grow instead of stretching, rooms, towns, vehicles, animals.
- **What moves and breaks:** ropes, cloth, breaking things, collapsing buildings, tracks, flocks, fur, scans, taking hold of time, active ragdolls, character animation, lively faces.
- **Materials and effects:** 44 materials, own texture sets with every PBR setting, twelve effects.
- **Sound:** 3D sound, mixer, equalizer, dynamics, effects, music editor with 42 songs.
- **Studio:** surface snapping, quick picking, designers for trees, buildings, vehicles, effects, towns and rooms, roads, missions, guards, TypeScript behaviors, towns and arenas of one's own.
- **Copies that differ:** color, brightness and wear for each of many copies drawn together (after a video on instanced meshes in Unreal), [Vary copies](https://deeek.org/fresnel-engine/studio/world.html?world=copies) in Studio.
- **Night sky:** planets, comets, meteors, eclipses of sun and moon.
- **Paper, drawings that come alive, falling asleep without a cut.**
- **On other cores:** the sky, the echo of music, the ground of long roads, scans.
- **Documentation:** reader, guides, examples one can change, the first game.
