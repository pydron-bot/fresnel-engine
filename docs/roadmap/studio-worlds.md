# Studio worlds · multi-tile editing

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

## Classic scenes

**Import scene** reads a classic `scene.json` into the *Imported scene* world as tile 0,0. Objects outside the 40 m patch go to new tiles with their IDs, and those tiles copy tile 0,0's borders. **Export tile 0,0** writes tile 0,0 back as a classic scene for `index.html`. Round-tripping a single-scene project is lossless.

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

## Verify

```sh
npx vitest run tests/studioWorlds.test.ts tests/studioWorldsStress.test.ts
npx tsc -p tools/editor
node tools/editor/world-smoke.mjs
```

The browser check runs headless WebGL 2. With a Vulkan display, `xvfb-run -a node tools/editor/world-smoke.mjs --webgpu` uses automatic backend selection. Set `WORLD_PROOF=/tmp/worlds` for screenshots and `metrics.json`, and `WORLD_STRESS_N=8` for a quicker stress world. `WORLD_STRESS_N` also sizes the Node benchmark.

## Limits

* World tiles hold boxes, props, lights and groups. Imported GLB models are not carried into worlds yet; importing a project with models is refused.
* Play rules, falling objects and model animation are not evaluated in world Play. Colliders are static boxes, as in classic Play.
* Props do not follow terrain sculpted beneath them, as in the classic editor.
* Brushes and moves need the touched tiles in memory. The editor keeps a 5 × 5 ring loaded around the camera, so this only shows as a brief "Loading tile" note when you work at its edge.
* There is no single-file export of a whole world yet, and no cross-tab conflict detection: two tabs editing the same world can overwrite each other's tiles.
* The world height range is the Landscape range, −12 to 12 m.
