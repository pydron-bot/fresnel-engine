# Studio worlds · multi-tile editing and portable worlds

[Open the touch sample](https://deeek.org/fresnel-engine/studio/world.html?world=sample) · [Open the windmill sample](https://deeek.org/fresnel-engine/studio/world.html?world=models) · [Open the 256-tile stress scene](https://deeek.org/fresnel-engine/studio/world.html?world=stress&n=16)

Run `npm run studio` and open `/world.html`, or choose a world in the **Worlds** header. For the separate nine-tile [road trial](studio-roads.md), choose **Trail valley · Roads**. It keeps its own browser-local sketch.

The original samples are:

| World | URL | What it is |
| --- | --- | --- |
| Trail valley 3 × 3 | `world.html?world=sample` | Nine 40 m tiles, a painted trail across every border and a marker post one meter from the east border of tile 0,0. |
| Windmill ridge 3 × 3 | `world.html?world=models` | The same valley with five windmills from one Blender GLB, stored once. One stands half a meter from the east border of tile 0,0; others are turned and scaled. They are solid and turn in Play. See [Models in worlds](#models-in-worlds). |
| Stone garden | `world.html?world=copies` | [Vary copies](studio-copies.md) on 120 rocks in one tile. |
| Stress | `world.html?world=stress&n=16` | n × n tiles (default 256) with about 40 props and a collider post per tile, for load and memory measurements. |

Each world has its own IndexedDB slot in a separate `fresnel-worlds` database. Add `&reset` to regenerate a sample, and `&webgl` to force WebGL 2. Single-scene projects, their drafts and the classic editor at `index.html` are unchanged.

## Try it on a phone

1. Open the sample. All nine tiles appear. The map in the upper right shows the 5 × 5 neighborhood: green tiles exist, amber tiles have unsaved edits, the outlined tile is under the camera, and **+** adds a tile.
2. Tap **Raise** and drag one finger across the border between two tiles. The stroke is one undo step even though it changed two or four tiles. A second finger cancels the stroke and turns the gesture into pan and zoom.
3. Tap **Move** and drag the orange post east past the border. The status line names the new tile. The object keeps its ID; its subtree moves with it.
4. Tap **Undo** and **Redo**. Both act on every tile the step touched.
5. Wait for **Saved**, or tap **Save**. The footer reports how many tiles were written. Untouched tiles are never rewritten.
6. Tap **▶ Play** and hold the arrow pad. Tiles stream in around you and leave once they are two tiles away. **■ Stop** returns to the editor.
7. Tap **World ⋯**, then **Export world**. The whole world downloads as one `.fworld` file, unsaved edits included. **Import world…** in the same menu reads such a file back as a new world.

Desktop works the same with a mouse: left drag edits, right drag pans, the wheel zooms. Ctrl or Command with Z, Shift+Z and S invoke Undo, Redo and Save. Escape cancels a stroke or drag and returns to Orbit, or stops Play.

## How tiles fit together

Tile *(x, z)* is a 40 m Landscape patch with 64 subdivisions, centered at *(40x, 40z)*. Tile 0,0 is exactly the classic Studio patch. A world position belongs to the tile `tileAt(x, z)`; a point on a border belongs to the tile on its positive side.

* **Seamless brushes.** Border vertices exist in two tiles and corner vertices in four. Raise, lower, smooth, flatten and paint read the global vertex lattice once and write every copy, so shared vertices stay identical. Smoothing reads across the border. Normals use central differences across loaded neighbors and refresh when a neighbor arrives or changes. Inside tile 0,0 a stroke produces the same heights as the classic brush.
* **Stable IDs.** Object roots are stored in world coordinates in the tile that contains them. IDs are unique across the world; loading a tile whose root ID already lives in another tile fails. Moving a root across a border transfers the root and its descendants with their IDs.
* **Undo and redo.** Each step stores the before and after text of only the tiles it changed, plus the spawn. Undo can recreate or remove a tile. The last 100 steps are kept.
* **Dirty tracking.** A tile is dirty while its text differs from what was last committed. Undoing back to the saved state makes it clean again. Dirty tiles stay in memory; clean tiles beyond three tiles from the camera are unloaded.

## Saving and recovery

`saveWorld` writes only dirty tiles, in four steps:

1. `pending`: the next manifest, as an intent record.
2. One blob per dirty tile, under a content-addressed key `tile:x,z:hash`. Live data is never overwritten.
3. `manifest`: the commit point.
4. Delete `pending` and superseded blobs.

Models are stored once per world under `asset:<id>`, beside the tiles (see [Models in worlds](#models-in-worlds)). A save writes a model in step 2, before the commit that first names it, unless storage already holds it.

`openWorld` checks for a leftover `pending`. If every blob it names exists with a matching hash, and every model it names exists with the listed size, the save is rolled forward; otherwise it is discarded and the world opens as of the last complete save. Unreferenced blobs are removed either way, and Studio tells you which happened. A tile whose hash does not match its key refuses to load rather than open corrupt. The steps need no multi-key transaction, so the same store interface fits IndexedDB, OPFS files or a server.

If a save fails while the tab is still open, your edits stay in memory and the next **Save** or autosave retries.

## Whole-world files

### Try a round trip

1. Download [Trail Gates](https://deeek.org/fresnel-engine/studio-samples/trail-gates.fworld) from [RC15 on the showcase](https://deeek.org/fresnel-engine/#milestones). On an iPhone, save the file in Files.
2. Open [Studio Worlds](https://deeek.org/fresnel-engine/studio/world.html?world=sample), tap **World ⋯** and choose **Import world…**. Select the file and open the new copy.
3. Follow the trail through seven orange gates. Raise part of the trail, then choose **World ⋯ → Export world**. Import the result on another device and look for the edited terrain.
4. To check recovery, open the same world in a second tab in the same browser profile. Make different changes in both tabs. After one saves, choose **Save a copy** in the tab showing the conflict. The picker now lists both versions.

### How it works

**World ⋯ → Export world** writes every tile of the world into one file: tiles in memory with their unsaved edits, and every other tile straight from storage, so a 256-tile world exports without loading it. The export uses the world as it was when you tapped the button. You can keep editing, and autosave keeps running, while the file is written. Those later edits are not in the file and stay unsaved in the editor until the next save. A stroke still in progress is left out.

**World ⋯ → Import world…** reads a `.fworld` file in two passes and shows progress for both. A **Cancel** button is available throughout.

1. **Check.** Nothing is written during this pass. The importer verifies the format and version, the header, the tile list and the end marker. It also checks file and tile sizes, each tile's checksum, terrain and objects, the parent links within each tile, roots inside their tile, object IDs unique across the world, seams between neighboring tiles, and that the spawn point is on a tile. A file from a newer Fresnel, a classic `scene.json`, a truncated download or a single changed byte is refused with the reason.
2. **Write.** Tiles go into a new, empty world slot under their content keys, and are checked again as they go. The manifest is written last, with a compare-and-set that requires the slot to still be empty.

An import always creates a new world; it never replaces the one you are in or any other. The new world keeps the name, spawn, tile coordinates, object IDs, hierarchy, terrain and paint exactly. Its manifest records where it came from (`origin`: source world id, name, generation, export time, engine version) and it gets a new world id. Worlds you import or copy appear under **Your worlds** in the header list, and **World ⋯ → Delete this world** removes one when no other tab has it open.

A failed or cancelled import deletes what it wrote. If the tab is closed or crashes part-way, the slot has tiles but no manifest, so it is not a world. When Web Locks are available the next Studio start removes abandoned imports after checking that the writer has released its lock. Existing worlds are never touched in either case.

### File format

`.fworld` is gzip-compressed newline-delimited JSON (plain text is accepted too):

```
{"format":"fresnel-world-archive","version":1,"engine":"9.0.0-rc.8","exported":"…","world":{"name":"…","id":"…","generation":7,"spawn":[0,6]},"tiles":[[x,z,rev,bytes,objects],…]}
{"rev":"…","tile":{"x":-1,"z":-1,"terrain":{…},"nodes":[…]}}
… one line per tile, in header order …
{"end":256,"digest":"…"}
```

Each tile line holds the tile exactly as storage keeps it, so `rev` is the same content hash that names it in a world store. The digest covers the header line and every `rev`, so a changed name or a dropped, reordered or extra tile is caught. Reading and writing are streamed one tile at a time. Limits: 16,384 tiles, 16 MiB per tile and 1 GiB uncompressed in all, also when a small compressed file expands.

**Version 2: embedded models.** A world whose objects use imported models is written as version 2. The header gains a model list, and one line per model follows it, before the tiles:

```
{"format":"fresnel-world-archive","version":2,…,"tiles":[…],"assets":[["glb-<sha256>","trail-windmill.glb",22180],…]}
{"asset":"glb-<sha256>","glb":"<base64 GLB>"}
… one line per model, in header order, then the tile lines and the end marker as above …
```

Each model is in the file once, however many objects and tiles use it. Its ID is the SHA-256 of its bytes, so the importer verifies every model line against its own name; the header line, which the digest covers, fixes which models belong. A world without models is still written as version 1, byte for byte as before, so earlier releases keep reading it, and every version 1 file still imports. Earlier releases refuse a version 2 file with *exported by a newer Fresnel* rather than open it without its models.

The check pass also refuses a model line that is damaged, truncated, out of order or not a self-contained GLB 2 (external files are not allowed), a model that no object uses, an object that names a model the file does not contain, and a version 1 header that lists models. Model limits: 512 models per world, 32 MiB per model and 256 MiB of models in all, counted toward the 1 GiB total. A model line may be at most 43 MiB of base64; longer lines are refused before they are buffered whole.

## Models in worlds

### Try it on a phone

1. Open the [windmill sample](https://deeek.org/fresnel-engine/studio/world.html?world=models). The strip in the toolbar lists the one model all five windmills share.
2. Tap **Import GLB…** and choose a self-contained `.glb`. Studio checks it with the classic editor's importer, stores it and selects it. Tap the ground to place it. With **Solid** ticked, each placed model gets a static box collider fitted to its bounds.
3. Tap **Move** and drag the windmill near the east border of tile 0,0 into tile 1,0. It keeps its ID, rotation, scale and collider. **Undo** and **Redo** move it back and forth.
4. Tap **▶ Play** and walk into a windmill: it blocks you, and its sails turn. **■ Stop** returns to the editor.
5. **World ⋯ → Export world** writes the models into the `.fworld` file once each; **Import world…** brings them back.

To rebuild the sample, run `node scripts/blender/build-studio-sample.mjs` with Blender on the path (or `BLENDER=/path/to/blender`). `-- --check` instead checks that `examples/public/studio-samples/trail-windmill.glb` matches a fresh export. Blender 5.0 exports it byte for byte, also as the `bpy` Python module (`BLENDER=/path/to/python`). The model is original: a stone base, a timber tower, a roof, a door and a four-sail rotor with one 4 s clip, **Turn**, in 22 KB without textures.

### How it works

* **Stored once.** A model's ID is `glb-` and the SHA-256 of its bytes. Importing the same file twice, using it in many tiles, or importing it in a classic scene or an archive all give one model, stored under `asset:<id>` beside the tiles. The manifest lists the models committed tiles use, with name and size, and each tile entry lists the IDs its objects use, so Studio knows which models a tile needs before it reads the tile. A world without models keeps exactly the manifest it had before.
* **The classic importer.** Import runs the same `ModelCatalog.add` as the classic editor: the GLB must be self-contained, parse, and have visible, finite bounds. Only a model it accepts is written. Objects refer to models through `model`, as in single-scene projects.
* **Streamed with tiles.** Each shown tile holds the models its objects use; the editor's strip selection and the Play view hold models too. A model is parsed and uploaded when its first holder appears, and its geometry, materials, textures and bytes are released when the last tile using it is hidden or unloaded. Release waits for the current task to end, so a model moving between tiles is never reloaded. The editor and Play share one copy.
* **Stable through moves and undo.** Moving a root across a border moves its subtree with the same IDs, transforms and model references; the tile entries' model lists follow at the next save. Undo and redo store tile text, as before. A model the last save no longer listed stays in storage while the tab is open, so undo can bring its objects back.
* **Colliders and Play.** A model's collider is an ordinary static box collider in the node's local space, so world Play adds it to the collision world with the tile and removes it when the tile leaves. Play loops each model's first clip, as classic Play does; the clocks stop and are released with the tile.
* **Saving and recovery.** A model is written as soon as it is imported, so it survives a closed tab, and is otherwise unreferenced until a save lists it. A save writes any model storage lacks before its commit. Recovery rolls a journal forward only when all its models are present. Unreferenced models are collected by a later open, like tiles, and a conflict backup protects the models its edits use, so **Save a copy** and the crash prompt still produce complete worlds.
* **Missing or damaged data.** A tile whose model is missing from storage, or whose data fails its checksum, still opens. Its objects show a magenta box, keep their reference and still move, save and undo. The message says which model, and the strip marks it ⚠. Importing the same GLB again repairs the stored copy and shows the model. A grey box means the model is still loading. Export refuses a world with a missing or damaged model and says which, rather than write a file that cannot be imported.
* **Classic scenes.** **Import scene…** now accepts projects with models; their per-import IDs become content IDs, so two imports of one file become one model. **Export tile 0,0** embeds the models that tile uses, as a classic `fresnel-project-v2` file.

### Engine example

```ts
import {
  MemoryWorldStore,
  box,
  createWorld,
  emptyTile,
  exportWorld,
  loadAsset,
  loadTile,
  openWorld,
  saveWorld,
  stageAsset,
} from 'fresnel-engine/experimental';

const store = new MemoryWorldStore();
await createWorld(store, 'Mills', [emptyTile(0, 0), emptyTile(1, 0)]);
const { doc } = (await openWorld(store))!;
for (const key of doc.keys) await loadTile(store, doc, key);
const glb = await (await fetch('/studio-samples/trail-windmill.glb')).arrayBuffer();
const { entry } = await stageAsset(store, doc, 'trail-windmill.glb', glb); // verified, stored once
doc.transact(() => {
  for (const [id, x] of [['mill-a', 5], ['mill-b', 45]] as const) {
    const n = box(id);
    n.model = entry.id;
    n.position = [x, 0, 3];
    doc.place(n);
  }
});
await saveWorld(store, doc); // manifest.assets lists it once; tiles 0,0 and 1,0 name it
const bytes = await loadAsset(store, doc, entry.id); // checks the SHA-256, throws AssetError if missing or damaged
const file = await exportWorld(store, doc.snapshot()); // version 2, one model line
```

## Two tabs on one world

Every save checks that the world is still the one the tab opened: same world id and same generation. The check runs inside the IndexedDB transaction that writes the manifest, so no other tab can commit between the check and the write. Saves also take a [Web Lock](https://developer.mozilla.org/docs/Web/API/Web_Locks_API) per world, so one tab's journal never interleaves with another's, and recovery never runs while another tab is saving. Without Web Locks, the atomic manifest check still accepts exactly one of two overlapping saves. Cleanup waits for an open with Web Locks so a busy tab keeps its data.

When another tab has saved first:

* **Nothing of yours is written over theirs**, and nothing of yours is lost. Your edits stay in the editor and are also backed up next to the world, so they survive closing or losing the tab.
* A sheet says what happened and offers **Save a copy**, which commits your version of the whole world, edits included, as a new world and opens it. It also offers **Reload**, which drops your edits and opens the saved world, and **Not now**. **Save** shows the sheet again; the button reads **Conflict…**.
* The other tab's save is announced at once, so you usually see the sheet before you even try to save.
* **Autosave** keeps the backup current instead of saving.
* **Closing the tab** with unsaved or conflicting edits asks for confirmation first.
* **After a crash or a forced close**, the next tab that opens the world finds the backup and offers **Save them as a copy** or **Discard them**.

While another tab has the world open, saves keep the tiles they replace, because the other tab may still need them for an export, a copy or a backup. A later open removes them once no tab needs them. A backup protects the tiles it refers to until it is copied or discarded.

### Reproduce

1. Open `world.html?world=sample` in two tabs of the same browser.
2. In tab A, choose **Raise** and stroke anywhere. Wait for **Saved**.
3. Tab B shows *Another tab saved this world*. Choose **Not now**, choose **Paint**, and paint somewhere. **Save** now reads **Conflict…**.
4. Choose **Save a copy** in tab B. It opens *Trail valley 3 × 3 (copy)* with B's paint and without A's raise. Tab A's world is unchanged.
5. To see recovery, repeat steps 2 and 3, then close tab B and confirm leaving. Open the sample again: *Unsaved edits from a closed tab* offers the copy.

To repeat with an export: in tab A open **World ⋯ → Export world**, then **Import world…** with the downloaded file and choose **Open it**.

## Classic scenes

**World ⋯ → Import scene…** reads a classic `scene.json` into the *Imported scene* world as tile 0,0. Objects outside the 40 m patch go to new tiles with their IDs, and those tiles copy tile 0,0's borders. **World ⋯ → Export tile 0,0** writes tile 0,0 back as a classic scene for `index.html`. Round-tripping a single-scene project is lossless.

## Engine example

```ts
import { MemoryWorldStore, WorldRuntime, createWorld, emptyTile, loadTile, openWorld, saveWorld } from 'fresnel-engine/experimental';

const store = new MemoryWorldStore();
await createWorld(store, 'Two tiles', [emptyTile(0, 0), emptyTile(1, 0)], [0, 5]);
const { doc } = (await openWorld(store))!;
for (const key of doc.keys) await loadTile(store, doc, key);

doc.apply({ kind: 'stamp', mode: 'raise', x: 20, z: 0, radius: 4, target: 0 }); // both tiles
await saveWorld(store, doc); // writes 0,0 and 1,0 only

const sim = new WorldRuntime(doc.manifest, async (key) => structuredClone(doc.loaded(key)!), {
  onMount: (tile) => console.log('show', tile.x, tile.z),
  onUnmount: (tile) => console.log('hide', tile.x, tile.z),
});
await sim.whenReady();
sim.keys.add('KeyD');
for (let i = 0; i < 600; i++) sim.step();
sim.dispose();
```

Whole-world files and two writers:

```ts
import { MemoryWorldStore, WorldConflictError, exportWorld, importWorld, openWorld, saveWorld } from 'fresnel-engine/experimental';

// doc.snapshot() is synchronous; exportWorld then reads unloaded tiles from the store.
const file = await exportWorld(store, doc.snapshot()); // { blob, fileName, tiles, bytes, ms, … }
const copy = new MemoryWorldStore();
const imported = await importWorld(file.blob, copy); // checks everything, then commits a new world

const a = (await openWorld(store))!.doc, b = (await openWorld(store))!.doc;
a.apply({ kind: 'spawn', x: 1, z: 1 });
b.apply({ kind: 'spawn', x: 2, z: 2 });
await saveWorld(store, a);
try {
  await saveWorld(store, b);
} catch (e) {
  if (!(e instanceof WorldConflictError)) throw e;
  // b keeps its edits: copyWorld(store, b.snapshot(), new MemoryWorldStore()) saves them as a new world.
}
```

`WorldRuntime` streams a 3 × 3 window (`radius: 1`) with one extra ring of hysteresis, through the existing `CellStream`. Resident tiles answer height queries and contribute colliders. Absent or still-loading tiles act as walls.

## Measurements

`tests/studioWorldsStress.test.ts` (Node, in-memory store, 16 × 16 tiles, 10,423 objects) on the development container:

| Measure | Result |
| --- | --- |
| Generate | 238 ms |
| Initial save | 396 ms, 12.5 MiB of tile text |
| Open manifest | 0.7 ms |
| First tile ready / full 3 × 3 window | 6 ms / 13 ms |
| Tile load, mean / max | 1.5 ms / 3.0 ms |
| Traverse 13 tiles at 30 m/s | 1,040 ticks, 0.05 ms per tick, 0 stall ticks |
| Resident tiles, peak | 12 (limit 25) |
| Heap growth while streaming | 13 MiB |
| Cross-border edit, then save | 2 tiles, 4 writes, 134 KiB, 4 ms |

`tools/editor/world-smoke.mjs` (headless Chromium, WebGL 2 on SwiftShader, IndexedDB, 1280 × 760):

| Measure | First open (generates) | Reopen |
| --- | --- | --- |
| Generate + initial save | 193 ms + 466 ms (12.5 MiB) | — |
| Open, including recovery check | 677 ms | 8 ms |
| 3 × 3 window loaded and built | 114 ms | 119 ms |
| First rendered frame after navigation start | 1,335 ms | 615 ms |
| Tiles held in edit mode | 25 (5 × 5 ring) | 25 |

Play across 13 tiles at 30 m/s loaded 27 tiles and unloaded 18, with at most 12 resident; the JS heap was 36.7 MiB afterwards. The editor's 3 × 3 sample sits at about 27–31 MiB.

These are measurements on one development container with software rendering, not device budgets. Software rendering also slows everything that waits on the page's event loop: a two-tile save that takes 4 ms in Node showed 2.8 s on the emulated phone, where each frame is rendered at 2× on the CPU. Emulated phones check layout and touch input, not real frame rates or save times.

### Whole-world files and two tabs

The test world contained 256 tiles, about 10,400 objects and 12.5 MiB of tile text. The Node measurements below used a four-core Intel Xeon at 2.30 GHz with 16 GiB of memory and Node 22.23.5.

`tests/studioWorldPortability.test.ts`, Node, in-memory store, median of three runs with `--expose-gc`:

| Measure | Result |
| --- | --- |
| File size | 2.67 MiB gzip (12.51 MiB uncompressed) |
| Export, 251 tiles from storage and 5 edited in memory | 880 ms gzip, 74 ms uncompressed |
| Import: check / write / total | 439 ms / 409 ms / 902 ms |
| Peak heap growth: export / import | 14.7 MiB / 25.6 MiB |
| Peak Blob and buffer memory | 38.2 MiB |

For RC15 we ran `tools/editor/world-portability-smoke.mjs` on a Core i5-8500T with an NVIDIA Quadro P1000. Chromium 153 used IndexedDB and a 1280 × 760 viewport for this part. Each column is one run during local release checks. These figures should not be used as phone performance targets.

| Measure | WebGL 2 | WebGPU |
| --- | --- | --- |
| Compressed world | 2.67 MiB | 2.67 MiB |
| Export during editing, 25 tiles from memory and 231 from storage | 853 ms | 903 ms |
| Import including validation and writing | 864 ms | 956 ms |
| Open a copy from a stale tab | 1.53 s | 2.39 s |
| Manual save, autosave and two simultaneous saves without Web Locks | One winner per race | One winner per race |
| Reopen conflicting edits after closing or crashing a tab | Recovered as a copy | Recovered as a copy |
| Imported viewport and classic Studio | Rendered | Rendered |

The exporter batches 32 tile reads per IndexedDB transaction. While a progress sheet is open, Studio draws one frame in 30 to give file handling time on the main thread.

### Models

Measured on the development container (four-core Intel Xeon at 2.30 GHz, 16 GiB, Node 22.23.5, Chromium 158 with software rendering). These numbers come from single runs, not from device budgets.

`tests/studioWorldModels.test.ts`, Node, in-memory store, a 6 × 6 world with 144 model objects and 12 distinct models (one per column, one per row), walked 20 times end to end, every fifth lap diagonally:

| Measure | Result |
| --- | --- |
| Border crossings / ticks | 163 / 12,801 |
| Tile mounts and releases | 264 / 264 |
| Model loads and releases | 81 / 81; none resident after Stop |
| Models resident, peak | 8 of 12 |
| Slowest tick | 0.94 ms |
| Heap growth while walking | 10 MiB (no forced collection) |

Large models, Node, four 8 MiB GLBs in one world: import (verify, SHA-256, base64, store) 0.43 s for all four; a save naming them 4 ms (they were already stored); loading and verifying one 83 ms; export 0.53 s (42.9 MiB uncompressed); import of the file 1.29 s (check 0.57 s, write 0.72 s).

`tools/editor/world-models-smoke.mjs`, one run per backend; the stress part is the 6 × 6 world with one model per column, six round trips in Play, 800 × 500:

| Measure | WebGL 2 (SwiftShader) | WebGPU (SwiftShader Vulkan) |
| --- | --- | --- |
| Windmill ridge: models in memory for five windmills | 1 | 1 |
| Export / import of the windmill world (89 KiB file) | 26 ms / 42 ms | 28 ms / 36 ms |
| Border crossings in Play | 63 | 63 |
| Models loaded / released during the walk | 18 / 18 | 18 / 18 |
| Models in memory at the far end / at home | 4 / 5 of 6 | 4 / 5 of 6 |
| Renderer geometries and textures at home, every lap | 89 and 14 | 89 and 14 |
| Heap at home after a full collection, lap 1 → lap 6 | 38.6 → 38.8 MiB | 40.4 → 40.7 MiB |
| Walk, six round trips | 36 s | 77 s |
| Models in memory after Stop (the editor's 3 × 3 window) | 3 | 3 |

Before this change, world Play leaked every tile it hid: three's WebGPU renderer, also behind its WebGL 2 backend, keeps a render object per mesh until the mesh or its material is disposed, and tiles share their terrain material. Hidden tiles' vertex buffers stayed reachable and the heap grew by about 1.9 MiB per round trip, also without models. Views now dispose every mesh they remove, and the same walk without models stays at 30.3–30.7 MiB.

WebGPU through Xvfb with the lavapipe driver lost its device on every page, models or not. The smoke reports that as `UNVERIFIED` (exit code 3). The WebGPU column was drawn by SwiftShader, which `--webgpu` uses unless `FRESNEL_GPU=1` is set.

## Verify

```sh
npx vitest run tests/studioWorlds.test.ts tests/studioWorldsStress.test.ts tests/studioWorldPortability.test.ts tests/studioWorldModels.test.ts
npx tsc -p tools/editor
node tools/editor/world-smoke.mjs
npm run test:studio-portability
npm run test:studio-portability -- --webgpu
node tools/editor/world-models-smoke.mjs
node tools/editor/world-models-smoke.mjs --webgpu
node scripts/blender/build-studio-sample.mjs --check
```

`tests/studioWorldModels.test.ts` covers content IDs, deduplication, moves and undo across borders, collection of unused and orphaned models, interrupted saves and imports, missing and damaged model data, conflict backups, classic scenes with models, archive round trips and refusals, a model collider in Play, the residency's reference counting, and a walk that crosses tile borders 163 times. Set `WORLD_MODELS_OUT=file.json` to keep its numbers.

`world-models-smoke.mjs` covers the following:

* **Phone, by touch:** the windmill sample, **Import GLB…** and a tap to place, a duplicate import that stores nothing, a one-finger drag across a border that keeps the ID, rotation, scale and collider, **Undo** and **Redo**, **Save**, and **Play** with the clip advancing.
* **Missing and damaged data:** a deleted model and a model with one changed character each open with stand-ins and a message, keep saving, and are repaired by importing the file again. A failed import writes nothing; an import interrupted by a renderer crash is collected by the next open.
* **Files:** an export with models imported as a new world that renders.
* **Streaming:** a 6 × 6 world with one model per column, walked end to end six times in Play. Renderer geometries and textures must return to the same counts at home every lap, models must be released and loaded again, the heap after a full collection must not grow by 4 MiB or more, and Stop must release Play's models.

A lost GPU device or context makes the run **unverified**: it stops, prints `UNVERIFIED` with the reason and exits with code 3, rather than reporting a pass or an editor failure. `MODELS_STRESS_N` and `MODELS_LAPS` size the streaming part; `WORLD_PROOF=dir` keeps screenshots and `metrics.json`.

`tests/worldLaps.test.ts` walks a world with a model per column seven times and compares geometries, materials, textures, render objects, bodies and models with the first lap's at home.

`touch-smoke.mjs` (`npm run test:studio-touch`) covers pinches and lost touches with every tool that edits, damaged models, and the tab dying during an import or a stroke, here and in classic Studio.

`world-portability-smoke.mjs` covers the following:

* **Phone, by touch:** the World menu, export, and import of the result as a new world.
* **The 256-tile world:** an export while editing and saving continue, four refused files (a flipped byte, a truncated file, a future version and a classic scene), an import interrupted by a renderer crash and then swept, a cancelled import, and a stale tab saving a 256-tile copy.
* **Two real tabs racing to save:** manual Save in both at once, then autosave in both, then overlapping saves with Web Locks disabled. Then a losing tab that is closed and a losing tab that crashes, each recovered in the next tab.

The portability test checks rendered pixels with the controls hidden in both the imported world and classic Studio. Device loss fails the run. Use `--webgpu` for WebGPU. `WORLD_PROOF=dir` keeps screenshots, the exported file and `metrics.json`. For the Node numbers, run with `NODE_OPTIONS=--expose-gc` and `WORLD_ARCHIVE_OUT=file.json`.

The browser check runs WebGL 2; `--webgpu` uses automatic backend selection. Browser checks draw in software and need no display. `FRESNEL_GPU=1` runs one in a window on the machine's own Vulkan driver instead (under `xvfb-run -a` on Linux without a desktop). CI runs all three on WebGL 2. Set `WORLD_PROOF=/tmp/worlds` for screenshots and `metrics.json`, and `WORLD_STRESS_N=8` for a quicker stress world. `WORLD_STRESS_N` also sizes the Node benchmark.

## Limits

* World tiles hold boxes, props, lights, groups and imported GLB models. A model is a self-contained GLB 2 of up to 32 MiB; a world holds up to 512 models and 256 MiB of them. Storage keeps models as base64 text, about a third larger than the file.
* Play rules and falling objects are not evaluated in world Play. Colliders are static boxes, as in classic Play; a model's collider is a fitted box, not its mesh. Play loops only the first clip of each model, and the editor shows models in their rest pose.
* A worker verifies and prepares GLBs when available. Three.js still parses the scene, creates textures and uploads geometry on the main thread. A large model can delay its first visible frame. Objects show a grey box until ready.
* An unused model stays in storage until the world is next opened with no other tab on it, like replaced tiles. The model strip lists models the world uses and the one selected; an unused import is gone after a reload.
* A world with a missing or damaged model cannot be exported until the model is imported again.
* Earlier releases do not support models. They refuse a version 2 file with a clear message; opening a world that uses models in an earlier Studio in the same browser is not supported.
* Props do not follow terrain sculpted beneath them, as in the classic editor.
* Brushes and moves need the touched tiles in memory. The editor keeps a 5 × 5 ring loaded around the camera, so this only shows as a brief "Loading tile" note when you work at its edge.
* Conflicts are detected per world, not merged per tile: after another tab saves, your tab cannot save into that world even when you edited different tiles. Save a copy or reload.
* Backups after a conflict hold the edited tiles in one IndexedDB record. A crash between autosaves (1.5 s after the last edit) without a conflict still loses those last edits, as before.
* Without Web Locks, automatic cleanup of replaced tiles and abandoned imports is deferred. Disk usage can grow. Studio cannot distinguish a live session from a closed one for backup prompts. Close other tabs before deleting a world.
* Export and copy read the world as of the moment they start. If another session replaced an unloaded tile and no tab kept it, the export stops and asks to be repeated rather than mixing versions.
* The world height range is the Landscape range, −12 to 12 m.

## Editing placements

Open Windmill ridge and choose Select / Move. Tap a model and use the inspector to rotate, scale or duplicate it. Use Multi to build a selection and stamp a copy of that group. Enable grid snapping for alignment. Grove distributes trees with a repeatable seed. Undo reverses a placement as a single edit.

On a phone, a tap acts when the finger lifts, and a second finger or an interruption cancels it. Pinching never places, erases or sculpts anything.

Run `npm run test:studio-authoring`, or add `-- --webgpu`, to exercise the touch workflow.


## Prefab library

1. Open [Windmill ridge](https://deeek.org/fresnel-engine/studio/world.html?world=models) and choose **Select / Move**. Select a windmill. Tap **Multi** to include another object, or hold Shift on desktop.
2. Tap **Save prefab**, enter a name, then tap **Save**. The browser stores a snapshot of the selected objects, their children, transforms, colliders and referenced GLBs. Saving more than one prefab with the same name creates separate entries.
3. Open another world. On the horizontal tools bar, choose **Prefabs** and tap the saved group. Tap the terrain to stamp independent copies. The first selected object is the anchor. Each root keeps its height above the new ground. The group must fit on loaded terrain. **Undo** removes the last stamp in one step.
4. **Delete** removes a library entry and any model bytes only it used. Previously stamped copies remain in their worlds. A library entry also survives deleting the source world.

The library is local to the current browser and origin. It uses a separate IndexedDB database and shares one copy per GLB across entries. Clearing site data clears the library. Exporting a world includes its placed objects and assets. To move a prefab to another device, stamp it, export the world, import it there and save that selection as a prefab again. Prefabs are independent snapshots. Changes to a source object do not update existing copies.

## Distance detail and model preparation

The Worlds editor and Play share a worker queue for streamed GLB decoding, content and format checks, metadata extraction and import encoding. Browsers that block module workers run those checks locally. Final Three.js loading and GPU work still run on the UI thread.

For eligible static meshes the worker uses the meshoptimizer simplifier bundled with Three.js. The target is one third of the original triangles, with relative error limited to 0.015. Results saving under 20% are discarded. Both levels share vertex attributes and materials. Only the index buffer changes, so this saves triangle processing and leaves texture memory and draw count unchanged. Skinned, instanced, morphed and non-indexed meshes, meshes under 128 triangles, interleaved positions and partial or grouped draws keep their original geometry. The original model is always used if simplification fails or WebAssembly is unavailable.

The switch distance is the larger of 18 metres and 14 times the mesh's world-space bounding radius. A 10% margin on each side avoids switching repeatedly at the boundary. This affects display only. Collider data, stored GLBs and exported files stay intact.

Run `npx vitest run tests/studioWorldLibrary.test.ts` for prefab validation, worker fallback, distance switching and geometry disposal. The authoring browser check above saves a group, reuses it in another world, deletes the library entry, reloads and checks that the copies still work. It also imports a dense test grid and checks the reduced triangle count.
