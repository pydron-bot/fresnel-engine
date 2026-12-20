# Studio worlds · multi-tile editing and portable worlds

[Open the touch sample](https://deeek.org/fresnel-engine/studio/world.html?world=sample) · [Open the 256-tile stress scene](https://deeek.org/fresnel-engine/studio/world.html?world=stress&n=16)

Run `npm run studio` and open `/world.html`, or choose a world in the **Worlds** header. Two worlds are built in:

| World | URL | What it is |
| --- | --- | --- |
| Trail valley 3 × 3 | `world.html?world=sample` | Nine 40 m tiles, a painted trail across every border and a marker post one meter from the east border of tile 0,0. |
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

`openWorld` checks for a leftover `pending`. If every blob it names exists with a matching hash, the save is rolled forward; otherwise it is discarded and the world opens as of the last complete save. Unreferenced blobs are removed either way, and Studio tells you which happened. A tile whose hash does not match its key refuses to load rather than open corrupt. The steps need no multi-key transaction, so the same store interface fits IndexedDB, OPFS files or a server.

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

## Verify

```sh
npx vitest run tests/studioWorlds.test.ts tests/studioWorldsStress.test.ts tests/studioWorldPortability.test.ts
npx tsc -p tools/editor
node tools/editor/world-smoke.mjs
npm run test:studio-portability
xvfb-run -a npm run test:studio-portability -- --webgpu
```

`world-portability-smoke.mjs` covers the following:

* **Phone, by touch:** the World menu, export, and import of the result as a new world.
* **The 256-tile world:** an export while editing and saving continue, four refused files (a flipped byte, a truncated file, a future version and a classic scene), an import interrupted by a renderer crash and then swept, a cancelled import, and a stale tab saving a 256-tile copy.
* **Two real tabs racing to save:** manual Save in both at once, then autosave in both, then overlapping saves with Web Locks disabled. Then a losing tab that is closed and a losing tab that crashes, each recovered in the next tab.

The portability test checks rendered pixels with the controls hidden in both the imported world and classic Studio. Device loss fails the run. Use `--webgpu` for WebGPU or `--headed` for WebGL 2 on a Vulkan display. `WORLD_PROOF=dir` keeps screenshots, the exported file and `metrics.json`. For the Node numbers, run with `NODE_OPTIONS=--expose-gc` and `WORLD_ARCHIVE_OUT=file.json`.

The browser check runs headless WebGL 2. With a Vulkan display, `xvfb-run -a node tools/editor/world-smoke.mjs --webgpu` uses automatic backend selection. Set `WORLD_PROOF=/tmp/worlds` for screenshots and `metrics.json`, and `WORLD_STRESS_N=8` for a quicker stress world. `WORLD_STRESS_N` also sizes the Node benchmark.

## Limits

* World tiles hold boxes, props, lights and groups. Imported GLB models are not carried into worlds yet; importing a project with models is refused.
* Play rules, falling objects and model animation are not evaluated in world Play. Colliders are static boxes, as in classic Play.
* Props do not follow terrain sculpted beneath them, as in the classic editor.
* Brushes and moves need the touched tiles in memory. The editor keeps a 5 × 5 ring loaded around the camera, so this only shows as a brief "Loading tile" note when you work at its edge.
* Conflicts are detected per world, not merged per tile: after another tab saves, your tab cannot save into that world even when you edited different tiles. Save a copy or reload.
* Backups after a conflict hold the edited tiles in one IndexedDB record. A crash between autosaves (1.5 s after the last edit) without a conflict still loses those last edits, as before.
* Without Web Locks, automatic cleanup of replaced tiles and abandoned imports is deferred. Disk usage can grow. Studio cannot distinguish a live session from a closed one for backup prompts. Close other tabs before deleting a world.
* Export and copy read the world as of the moment they start. If another session replaced an unloaded tile and no tab kept it, the export stops and asks to be repeated rather than mixing versions.
* The world height range is the Landscape range, −12 to 12 m.
