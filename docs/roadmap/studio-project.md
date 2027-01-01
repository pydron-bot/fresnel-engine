# Projects

[Open Studio](https://deeek.org/fresnel-engine/studio/home.html) · [Studio home](studio.md) · [Checks](support.md#studio)

A project holds a whole game: its maps, missions, scenes, worlds, scores, prefabs, models and recordings, and which of them uses which. The six editors keep working by themselves as before. A project takes in their work and hands it back.

[Park walk](studio-motion.md) shows how a motion graph, a model setup and a character in a component scene travel together through export.

## Use it

1. On Studio home, choose **New project**. Under **Not in this project yet** is everything this browser's editors hold. **Add all** copies it in and changes nothing in the editors.
2. **Open** puts a document in its editor. Come back to the project and the new version is there.
3. **Export** saves one file, `<name>.fresnel.zip`. **Import** on Studio home opens it on another device.
4. When something a document uses is gone, the page says what and where. **Mend** brings it back, puts another in its place, takes a new file, or does without it.

**Undo** covers every change to a project, its last 50 steps, also after a reload. A deleted project can be brought back from Studio home for 30 days.

In Chrome and Edge on a computer, **More → Save to a folder** writes the project as files, for Git or another program. Saving again first takes in what changed there. Studio finds a moved file by its name, keeps files that aren't the project's, and asks for a folder of its own when the one chosen holds something else.

See [Yesterday’s project](studio-versions.md) to preview, name, export and restore local versions across sessions.

## Which side wins

The editors save to their own stores and know nothing of projects. This browser remembers what each side looked like when they last agreed, and compares when the project page opens or comes back into view.

| Changed since then | What happens |
|---|---|
| Only the editor | Its version goes into the project, as a step you can undo, and the page says so. |
| Only the project | The editor gets the project's version when you next open the document from the project. |
| Both | Nothing is written. The page asks: the editor's, the project's, or both. The editor's version goes into the history even if you keep the project's. |
| Something else was started in the editor | It is offered as new work. Opening a document over it asks first: add it, or let it go. |

Two tabs with one project work the same way. Changes to different documents are put together. When both change the same one, both versions stay, the later one named “(other version)”.

## The file

```text
Harbour Nights/
├── project.fresnel                        what is in it: IDs, names, paths, checksums
├── Assets/Models/windmill-3f2a….glb       binary files, named by their content
├── Missions/Late shift.campaign.json      one document per file
├── Music/Night Ferry.music.json
├── Scenes/Quay.scene.json
├── Worlds/Port Sterling.curbside.json
└── …                                      the other folders of the proposed layout, empty until used
```

`project.fresnel` is JSON with sorted keys, like every document, so a moved object is one changed line in Git.

```jsonc
{
  "format": "fresnel-manifest-v1",
  "id": "p-…",
  "name": "Harbour Nights",
  "engine": { "min": "9.0.0-rc.59", "saved": "9.0.0-rc.59" },
  "entry": "ref:curbside-map:d-…",            // what the game starts with
  "dependencies": { "curbside": "0.99.33" },  // games it takes things from
  "builds": { "phone": { "target": "web", "quality": "phone", "offline": true } },
  "documents": { "d-…": { "kind": "music", "name": "Night Ferry", "path": "Music/Night Ferry.music.json", "hash": "…" } },
  "assets": { "a-…": { "kind": "model", "bytes": 22180, "name": "…", "path": "…", "hash": "…" } },
  "missing": {}                               // what documents still refer to, by its last name
}
```

An ID never changes, whatever happens to the name or the path. A document refers to another with a string, `ref:<kind>:<id>`, or `ref:<kind>:<game>/<name>` for something a game brings, such as `ref:curbside-map:curbside/city`.

| State | Meaning |
|---|---|
| `ok` | It is there, and of the right kind. |
| `external` | A game the project lists supplies it. |
| `missing` | Nothing has that ID. The manifest keeps its last name. |
| `wrong-kind` | The ID belongs to something else. |
| `unavailable` | It comes from a game the project doesn't list, or that game has nothing by that name. |

Build profiles are recorded for the exporter of 10.9. Nothing reads them yet. Anything generated goes into `.fresnel/`, which is never listed. A file exported from Studio has one thing there: checksums of what each document held, was called and where it was before, and of the project's settings. They tell an older copy from a newer one when two devices' work is brought together.

A project holds at most 10,000 files, 64 MB in any one, and 1 GB in all. An archive is checked whole before anything is kept. It is refused when a path leads outside the project, two names would be one file on a Mac or on Windows, a file unpacks to more than it says, an ID is there twice, a reference leads to something the project has never heard of, a checksum of a binary file doesn't match, or it was made by a newer version. A document edited by hand is taken, with a note.

## In code

Everything is in `fresnel-engine/experimental`, and may change without notice until the Studio shell has used it.

```ts with=project
import {
  IndexedProjectBackend, ProjectStore, projectRef, writeProjectArchive,
} from 'fresnel-engine/experimental';

const store = new ProjectStore(new IndexedProjectBackend());
const project = await store.create('Harbour Nights');

// One step: saved whole or not at all, and undone whole.
await project.commit('Added the quay', async (draft) => {
  const music = await draft.add('music', 'Night Ferry', score);
  await draft.add('scene', 'Quay', {
    version: 1, nodes: [], music: projectRef('music', music),
  });
});

const broken = (await project.references()).filter((r) => r.state === 'missing');
const { blob, fileName } = await writeProjectArchive(project.contents());
await project.undo();
```

| Module | What it does |
|---|---|
| `projectManifest` | The manifest, references, paths, and merging three versions |
| `projectKinds` | What a document of each kind must look like. A game adds its own with `new ProjectKinds().with(…)`; a kind this build doesn't know is kept as it is. |
| `projectStore` | Saving, undo, recovery, two tabs. `MemoryProjectBackend` is for tests. |
| `projectBrowser` | The same in IndexedDB |
| `projectArchive`, `projectFolder` | One file, and a real folder |
| `projectPack`, `projectEmbeds` | Between an editor's file, with its models and scores inside, and documents that refer to them |

A save writes a journal with every changed document, then new binary files one by one, then replaces the project's head and clears the journal in one transaction, only if the head is still the one it started from. A page that dies before that leaves the project as it was. The next open finishes the save if all its files arrived, and drops it if not. With no room to finish, it waits for the next open. The page says which.

`examples/studio/project/` holds Studio's part: `editors.ts` reads and writes the six editors' own stores, `sync.ts` decides which side wins, `kinds.ts` adds the maps of Curbside and TETHER.

## Limits

- Projects stay in one browser on one device until exported. Storage a browser clears takes them along.
- An editor left open in another tab doesn't notice when a project hands it another document. If it saves its older copy afterwards, that counts as the editor's newest version and goes into the project. The one before is one undo away.
- Curbside, Director, Music, Scene and unsaved TETHER arenas have one place each for a document from a project. Opening another one takes its place, after the project has the last version. Worlds and saved TETHER arenas each get a place of their own.
- A Curbside map file imported over one that came from a project counts as its newer version when both have the same map ID. The one before is one undo away.
- My Maps slots of Curbside go in and are followed, but a project opens the map in Studio, not in the slot.
- Browsers without Web Locks still never overwrite another tab's save, but wait two minutes before finishing one that was cut off, and don't clear old files.
- Firefox and Safari have no folder picker. The one-file export works everywhere.
