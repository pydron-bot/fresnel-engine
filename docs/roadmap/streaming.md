# Streamed props and persistent edits

Use `PropCells` for deciding who owns a prop and `CellStream` for loading and releasing cells. Terrain, models, collider owners, subtrees and animated roots stay resident in the Studio example. The cell index includes only standalone, static pine and rock leaves. Coordinates use `Math.floor`, so X = −0.1 belongs to cell −1 for a 6 m grid.

```ts
import { box, PropCells, CellStream, type SceneNode } from 'fresnel-engine/experimental';

const tree = box('pine-7');
tree.prop = 'pine';
const cells = new PropCells({version: 1, nodes: [tree]}, 6);
const live = new Map<string, SceneNode[]>();
const stream = new CellStream<SceneNode[]>({
  has: key => cells.has(key),
  async load(key, signal) {
    signal.throwIfAborted();
    return cells.members(key);
  },
  mount(key, nodes) {
    live.set(key, nodes);
    return () => { live.delete(key); };
  },
  release() {}, // Nodes belong to the source document.
}, {size: 6, radius: 2, budget: 2, concurrency: 4, retryTicks: 60});

stream.tick(0, 0);
await Promise.resolve();
stream.tick(0, 0); // Commits any ready loads on the simulation thread.
stream.invalidate(cells.setHidden('pine-7', true));
const saved = cells.checkpoint('forest-v1');
cells.setHidden('pine-7', false);
for (const key of cells.applyCheckpoint(saved, 'forest-v1')) stream.invalidate(key);
stream.dispose();
```

Call `tick` each fixed step with the camera or player XZ position. A custom source can fetch chunks asynchronously. Pass the abort signal through to your loader. Allocate renderer objects in `mount` and return the matching unmount function. `release` also runs for a late result that was never mounted. Keep shared material ownership separate. [Studio's reference implementation](../../tools/editor/streamedProps.ts) uses one instanced mesh per material and geometry within a cell.

Use a stable revision for the exact source scene. The checkpoint contains the revision, format version and sorted hidden IDs. It carries no asset bytes or player state. A malformed or mismatched checkpoint throws before changing the hidden set. In Studio, choose **Stream props in Play**, use **Hide nearby** or H near a tree, download **Save props**, then load it in a second session. The next ticks rebuild just the changed cells. Imported IDs restore with **Restore prop** or U in reverse sorted order. Hidden edits are independent of the authored scene.

Limits are per cell. A dense cell can still take too long to prepare. Monitor `stream.stats` for failed or in-flight jobs and retained work. For large worlds, use separate sources and measure bytes and frame cost on the target device. For interest management, use [replication](networking.md).
