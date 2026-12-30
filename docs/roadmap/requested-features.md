# Everything that was asked for

The one list of what the owner asked of the engine, and where it stands. Checked against the code on December 30, 2026, not against anybody's memory: by then twenty finished or half finished things lay on branches of their own and had been forgotten. The owner's word that day: **complete and ship everything requested, before any more work on games** (Curbside's stutter on the iPhone excepted).

**Rules.** A thing is done when it is on `main`, has a page or a place in Studio where the owner can try it, and works on a phone, in a smaller form if need be. "It isn't worth it" is an answer too, with its numbers, written here. Whoever finishes a line changes it here in the same commit. Nothing new begins while a line above "Live" is open.

## On its way

| Asked for | Where it is | What is left | Who | Release |
| --- | --- | --- | --- | --- |
| Tapping fast doesn't zoom, everywhere | `main` with rc.111 | Tried on a phone by the owner | – | 111 |
| Curbside's stutter on the way to the next town | rc.111 | A report from the owner's phone | – | 111 |
| Curbside's long first start on a phone | `feat/lean-shaders` | Half the shader code, the same picture | Graphics | 113 |
| Ten features beside Unreal, Unity and Godot: logic without code, animation graphs, screens, languages, faces, smaller files, recordings, playing together, motion matching | `wip/release-112` | Review; very dense scenery is the tenth, below | Main | 112 |
| Detail that follows speed, loading ahead | `wip/release-112` | Review; variable shading isn't offered by browsers | Main | 112 |
| A road between two towns without a cut | `wip/release-112` | Review | Main | 112 |
| Rigged animals in Studio, checks before publishing | `wip/release-112` | Review | Main | 112 |
| A place that lives by ear | [`feat/sound-complete`](sound-complete.md) | Pond in the catalog. Review on hardware | Studio | 113 |
| A mix that listens, ears that can be hurt | [`feat/sound-complete`](sound-complete.md) | Street in the catalog. Check the mix on a phone | Studio | 113 |
| Rooms you can hear | [`feat/sound-complete`](sound-complete.md) | Room trial in the catalog. Check the reflections by ear | Studio | 113 |
| Things that sound like what they are | [`feat/sound-complete`](sound-complete.md) | Material trial in the catalog. Check phone speaker EQ | Studio | 113 |
| Curbside on the sound desk: radio in a tunnel, streets that answer | [`feat/sound-complete`](sound-complete.md) | Dry comparison matched. Review the transition under the hill | Studio | 113 |

## Built, never brought in

| Asked for | Branch | What is left | Who | Release |
| --- | --- | --- | --- | --- |
| One project for a whole game | `feat/studio-project-game` | Bring up to date with the towns and arenas on `main` | Studio | 114 |
| Pages for what is on `main` without one: live light, a shadow for every light, windows to elsewhere, glass, surfaces with real depth, time leaves marks, a camera with a hand behind it | `feat/live-light`, `many-shadows`, `portals`, `glass`, `deep-surfaces`, `weathering`, `film-camera` | A page each that is good within ten seconds, a phone's form | Graphics | 114 |
| A measured body (Meta's MHR) | `feat/measured-body` | Join with the four lines below | Graphics | 115 |
| Real hair | `feat/strand-hair`, `feat/face-close` | On the chosen woman; strands, ribbons, locks | Graphics | 115 |
| Clothes that behave like clothes | `feat/clothes`, `feat/person-wardrobe`, `feat/worn-cloth` | The best of the three, as one | Graphics | 115 |
| Skin with more detail, close-up faces | `feat/face-close`, `feat/people-2` | On the chosen woman | Graphics | 115 |
| Natural looking people | `feat/studio-person-2` (chosen by the owner) | The body, hair and clothes above on her, then three more people | Studio and Graphics | 115 |
| The next town built on another core | `feat/town-worker`, `feat/town-beside` | Measure against today's small steps; bring in only if better | Graphics | 116 |

## Begun, or not begun

| Asked for | Where it is | What is left | Who | Release |
| --- | --- | --- | --- | --- |
| HDR on HDR screens | A plan and a test page: `wip/hdr` | Build it; off until the owner has judged it | Graphics | 114 |
| Ray tracing trial | First step in the lab: `feat/rt-trial` | A page for WebGPU on strong computers, then a decision about Ultra | Graphics | 116 |
| three.js r188 | – | The upgrade, every picture compared | Graphics | 117 |
| Very dense scenery | Trial: `feat/dense-geometry`, `feat/dense-lab` | With r188 | Graphics | 117 |
| Water that keeps its height when it is thrown about | Known flaw of the liquids page | Mend | Graphics | 116 |
| Playing together over the internet | Works directly between two browsers | A server for those who can't connect directly: the owner's decision, it costs money | Owner | – |

## Live

- **Light and picture:** lens flares and bloom for any light, baked light, light under the surface, clustered lights, volumetric fire (experimental), 3D clouds, wet streets that mirror, reflections, aurora, rainbow, lamp halos.
- **Nature:** open water, liquids, trees of 30 kinds from sapling to 100 years, forests with far pictures, meadow grass, terrain, weather, storm, the planet.
- **By rules:** buildings that grow instead of stretching, rooms, towns, vehicles, animals.
- **What moves and breaks:** ropes, cloth, breaking things, collapsing buildings, tracks, flocks, fur, scans, taking hold of time, active ragdolls, character animation, lively faces.
- **Materials and effects:** 44 materials, own texture sets with every PBR setting, twelve effects.
- **Sound:** 3D sound, mixer, equalizer, dynamics, effects, music editor with 42 songs.
- **Studio:** surface snapping, quick picking, designers for trees, buildings, vehicles, effects, towns and rooms, roads, missions, guards, TypeScript behaviors, towns and arenas of one's own.
- **Paper, drawings that come alive, falling asleep without a cut.**
- **On other cores:** the sky, the echo of music, the ground of long roads, scans.
- **Documentation:** reader, guides, examples one can change, the first game.
