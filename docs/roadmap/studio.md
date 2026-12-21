# Studio home

[Open Studio](https://deeek.org/fresnel-engine/studio/home.html)

One page for every editor, with the projects stored in this browser. Curbside and TETHER come first.

| | Start | Projects listed | Import and export |
|---|---|---|---|
| Curbside | One of the four worlds | Studio drafts, the imported map, My Maps slots | Map JSON |
| TETHER | New arena, or a copy of Terminal | Stored maps, the unsaved session | Map JSON |
| Director | Director | Campaign drafts | In Director |
| Scene, Worlds, Music | Each editor | Autosaved scene, your worlds, score draft | In each editor |

`examples/studio/projects.ts` reads the stores the editors already use and does not change their format, so opening an editor directly still works. Projects stay on one device and in one browser. The standalone Curbside and TETHER builds do not include Studio home, and on another address they have separate storage.

## Not there yet

- A Curbside map starts from one of the four worlds, not from an empty one.
- My Maps slots can be played and exported here, but are edited in the game's Workshop.
- Files for Director, Scene, Worlds and Music import from their own editors.
