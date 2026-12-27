# Studio home

[Open Studio](https://deeek.org/fresnel-engine/studio/home.html)

One page for every editor, with the work stored in this browser. [Projects](studio-project.md) come first: a whole game with everything it uses, in one file you can take to another device. Below them is what each editor holds by itself.

| | Start | Listed | Import and export |
|---|---|---|---|
| Curbside | One of the seven maps, then **New town** in the editor for [one of your own](../games/make-a-town.md) | Studio drafts, the imported map, My Maps slots | Map JSON |
| TETHER | New arena, or a copy of Terminal | Stored maps, the unsaved session | Map JSON |
| Director | Director | Campaign drafts | In Director |
| Scene, Worlds, Music | Each editor | Autosaved scene, your worlds, score draft | In each editor |

`examples/studio/projects.ts` reads the stores the editors already use and does not change their format, so opening an editor directly still works. All of it stays on one device and in one browser. The standalone Curbside and TETHER builds do not include Studio home, and on another address they have separate storage.

## Not there yet

- **New town** for Curbside is in the map editor, not on this page.
- My Maps slots can be played and exported here, but are edited in the game's Workshop.
- **Import a map** takes Curbside and TETHER maps. Files for Director, Scene, Worlds and Music import from their own editors, or into a project with **Add a file**.
