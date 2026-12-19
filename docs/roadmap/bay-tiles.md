# Bay tiles: generic tile streaming (7.55)

`TileStream<T>` in `src/experimental/tileStream.ts` is an asset-agnostic async tile streamer. It knows nothing about Bay files or Three; the integration supplies `load`, `mount` and `unmount`.

## Usage

```ts
import { TileStream } from 'fresnel-engine/experimental';

const tileObjects = new Map<string, THREE.Object3D>();
const tiles = new TileStream<THREE.Object3D>({
  load: (id, signal) => loadBayTile(id, signal), // honour `signal` if you can
  mount(id, data) {
    tileObjects.set(id, data);
    scene.add(data);
  },
  unmount(id) {
    scene.remove(tileObjects.get(id)!);
    tileObjects.delete(id);
  },
  concurrency: 4, // in-flight loads (default 4)
  capacity: 128, // mounted tiles (default 256)
});

// every frame: nearest tile first
tiles.update(sortedByDistance.map((t) => ({ id: t.id, lod: t.lod })), 2); // at most 2 mounts this frame
tiles.count; // mounted tiles
tiles.dispose(); // abort loads, unmount all
```

## Behaviour

- `wanted` is priority-ordered; the first duplicate id wins and entries with a non-finite `lod` are ignored.
- `mount`/`unmount` run only inside `update()`/`dispose()`, never from a promise callback. A finished load waits for the next `update()` and is mounted only if the tile is still wanted. `budget` caps mounts (including LOD re-mounts) per call; `NaN` or negative means 0.
- Tiles that leave `wanted` are unmounted immediately and their loads aborted; late results from aborted loads are discarded.
- Only the first `capacity` wanted entries are loaded. When the mount cap is reached, a higher-priority ready tile evicts the lowest-priority (most distant) mounted tile; it never evicts a higher-priority one.
- A LOD change re-mounts the cached data (`unmount` then `mount` at the new LOD, no reload). Tiles still loading mount at the latest requested LOD.
- Failed loads (including a sync throw or a throwing `mount`) retry with exponential backoff measured in `update()` calls (2, 4, ... up to 64) while the tile stays wanted. Leaving `wanted` resets the backoff.

## Limitations

- Priority is list order only; the stream has no notion of distance or frustum. Sort before calling.
- A tile that leaves `wanted` is unmounted at once even if its replacement is not ready, so fast travel can show holes. Hysteresis or coarse parent tiles are the caller's job.
- Loaded data is held only until mount; there is no cache of unmounted tiles, so returning to a tile reloads it.
- `load` must be idempotent per id. If it ignores `signal`, the work still runs but its result is dropped.
- Errors from `load`/`mount` are not reported (no callback yet). `unmount` errors are rethrown after the update finishes.
- Single-threaded, no decode workers, no byte-based memory budget.
