# Everything that was asked for

The one list of what the owner asked of the engine, and where it stands. Checked against the code on December 30, 2026, not against anybody's memory: by then twenty finished or half finished things lay on branches of their own and had been forgotten. The owner's word that day: **complete and ship everything requested, before any more work on games** (Curbside's stutter on the iPhone excepted).

**Rules.** A thing is done when it is on `main`, has a page or a place in Studio where the owner can try it, and works on a phone, in a smaller form if need be. "It isn't worth it" is an answer too, with its numbers, written here. Whoever finishes a line changes it here in the same commit. Nothing new begins while a line above "Live" is open.

## On its way

| Asked for | Where it is | What is left | Who | Release |
| --- | --- | --- | --- | --- |
| Tapping fast doesn't zoom, everywhere | `main` with rc.111 | Tried on a phone by the owner | – | 111 |
| Curbside's stutter on the way to the next town | rc.111 | A report from the owner's phone | – | 111 |
| Curbside's long first start on a phone | `feat/lean-shaders` | Half the shader code, the same picture | Graphics | 113 |
| Ten features beside Unreal, Unity and Godot: logic without code, animation graphs, screens, languages, faces, smaller files, recordings, motion matching | `wip/release-112` | Review; very dense scenery is the tenth, below | Main | 112 |
| Detail that follows speed, loading ahead | `wip/release-112` | Review; variable shading isn't offered by browsers | Main | 112 |
| A road between two towns without a cut | `wip/release-112` | Review | Main | 112 |
| Rigged animals in Studio, checks before publishing | `wip/release-112` | Review | Main | 112 |

## Built, never brought in

| Asked for | Branch | What is left | Who | Release |
| --- | --- | --- | --- | --- |
| A place that lives by ear | `feat/finish-living-sound` | One branch for all of sound, pages, budget | Studio | 113 |
| A mix that listens, ears that can be hurt | `feat/finish-listening-mix` | the same | Studio | 113 |
| Rooms you can hear | `feat/room-sound` | the same; with the sound studio's effects | Studio | 113 |
| Things that sound like what they are | `feat/material-sound` | the same; with the shelf's materials | Studio | 113 |
| Curbside on the sound desk: radio in a tunnel, streets that answer | `feat/sound-studio` (last 2 commits) | the same; the mix unchanged where nothing happens | Studio | 113 |
| One project for a whole game | `feat/studio-project-game` | Bring up to date with the towns and arenas on `main` | Studio | 114 |
| Pages for what is on `main` without one: live light, a shadow for every light, windows to elsewhere, glass, surfaces with real depth, time leaves marks, a camera with a hand behind it | `feat/live-light`, `many-shadows`, `portals`, `glass`, `deep-surfaces`, `weathering`, `film-camera` | A page each that is good within ten seconds, a phone's form | Graphics | 114 |
| A measured body (Meta's MHR) | `feat/measured-body` | Join with the four lines below | Graphics | 116 |
| Real hair | `feat/strand-hair`, `feat/face-close` | On the chosen woman; strands, ribbons, locks | Graphics | 116 |
| Clothes that behave like clothes | `feat/clothes`, `feat/person-wardrobe`, `feat/worn-cloth` | The best of the three, as one | Graphics | 116 |
| Skin with more detail, close-up faces | `feat/face-close`, `feat/people-2` | On the chosen woman | Graphics | 116 |
| Natural looking people | `feat/studio-person-2` (chosen by the owner) | The body, hair and clothes above on her, then three more people | Studio and Graphics | 116 |
| The next town built on another core | `feat/town-worker`, `feat/town-beside` | Measure against today's small steps; bring in only if better | Graphics | 117 |

## Begun, or not begun

| Asked for | Where it is | What is left | Who | Release |
| --- | --- | --- | --- | --- |
| Three more cheap extras: shimmer on hot roads, rain and dust lit by headlights, streets that dry in patches (go-ahead given on December 30) | – | In the engine with a page, then Curbside; Storm Rescue for the rain. Before and after pictures first, inside the phone's limits | Graphics | 115 |
| HDR on HDR screens | A plan and a test page: `wip/hdr` | Build it on r188; off until the owner has judged it | Graphics | 115 |
| Ray tracing trial | First step in the lab: `feat/rt-trial` | A page for WebGPU on strong computers, then a decision about Ultra | Graphics | 117 |
| People on the street who think for themselves (after a video on how pedestrians work in big city games) | On `main` since 7.42 in `src/ai/pedestrianAI.ts`. Curbside uses the part for shocks, courage and small street scenes | Sight, chains of decisions, arguments, what draws attention, places with opening hours and drivers' characters are tested, but nothing uses them. First a page to try them on, then the owner decides about Curbside | Studio | 115 |
| Buildings through the ages (after Meadow through time) | Many types on `main`, one time each | The year as a control: periods, ivy, repairs, later additions; wealth and upkeep; the missing types and footprints of the [plan](production-plan.md) | Studio | 116 |
| Smaller models and textures in the games | [10 measured models](small-models.md) on `feat/small-models` save 348,010 gzip bytes. [Texture trials](texture-inventory.md) cover 103 files and 78 embedded pictures with the development encoder. | Review for release. Existing texture paths retained after size, loading and detail comparisons. Check a physical phone. | Studio | 114 |
| Layered materials | One material for each part, with wear and coats, in `src/experimental/materialsShelf/` | Any materials stacked on one surface (paint over rust over steel, then dirt, then snow), each with a mask of its own; in Studio's material editor | Studio | 116 |
| Quality levels side by side on every feature page, with what each costs | The pages have buttons for the levels; the picture can't be compared and the numbers are prose | A Compare tab in the shared frame: pictures of one moment at each level under a slider, a small table of costs, and a test on the visitor's own device. First five pages, then all of them, taken again after r188 | Studio, measured by Graphics | 114, 115 |
| three.js r188 (go-ahead given on December 30) | – | The upgrade on its own, every picture compared, before HDR and dense scenery, which build on it | Graphics | 114 |
| Very dense scenery | Trial: `feat/dense-geometry`, `feat/dense-lab` | On r188 | Graphics | 117 |
| Water that keeps its height when it is thrown about | Known flaw of the liquids page | Mend | Graphics | 117 |
| Playing together | `src/experimental/net/rooms.ts`; so far it joins only two windows of one browser | Two phones in one Wi-Fi by an invitation link, then the page goes on Studio's front page. Over the internet it needs a server: the owner's decision | Studio | 114 |

## Then: the engine's features in the games

Asked for on December 30, 2026. It comes after the lists above, because the owner put the engine first. For each game: a table of what it uses and what it could use, the gain and the cost, then the best few built, one release at a time, with before and after pictures, inside the phone's limits.

| Game | First candidates | Who | Release |
| --- | --- | --- | --- |
| Curbside City | Motion matching, lively faces and better people, the finished sound, people who think, detail that follows speed, layered materials on cars | Graphics and Studio | 118 |
| TETHER | The sound studio, effects, new water, worn metal and layered materials, playing together | Graphics and Studio | 119 |
| Storm Rescue | The storm with one wind, new water, cloth and ropes, better people | Graphics | 119 |
| Night drive | Live light, a shadow for every light, mirrors, lit rain, people at the stops | Graphics | 120 |
| Mơ (its own repository) | Its table exists; continues with the dreams | Studio | 120 |

## The finale: a demo for strong computers

Asked for on December 31, 2026: one demo at the highest quality that shows what the engine can do on the right hardware.

- **What it is:** a guided film of about three minutes, drawn live, that the visitor can stop at any moment to walk about, turn the clock and the weather, and switch each effect off and on to see what it adds. The owner chose **[one place through 600 years](six-hundred-years.md)**, photorealistic throughout.
- **What it's made of:** only features of this list, together in one scene for the first time. So it comes after r188, HDR, dense scenery, the people, the sound and the ray tracing trial. Whatever that trial says decides whether rays are in it.
- **Measure:** 60 frames a second on an RTX 5070 Laptop GPU with 8 GB, in WebGPU, at 1440p with the picture drawn smaller and scaled up if need be. Graphics memory below 6 GB. No stutter: everything is compiled and loaded behind the title.
- **Everybody else:** a phone or a weak computer isn't sent away. It gets a recording of the demo and a link to the feature pages, and may try a smaller version.
- **Limits:** the P1000 can only check that it is correct, not that it is fast. The speed is judged on the owner's laptop, with "Test on this device".
- **Release:** after 117, before or beside the work in the games. A study sheet of the five ages can be drawn before that. Then one still picture of one corner beside a photograph, for the owner to judge; then the valley.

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
