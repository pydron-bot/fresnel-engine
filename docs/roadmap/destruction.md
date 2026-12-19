# Destruction, Debris Pool & Clearance-Checked Waypoints

Tracks **05** (ray/collider inspection), **07** (breakable panel & pooled visual debris), and **10** (bounded routing & clearance-checked world waypoints).

Modules:
- `src/experimental/debris.ts` — headless fixed-capacity ring-buffer `DebrisPool`
- `src/experimental/spatial.ts` — `routeBounded` (preserves `route`, `outline`, `planCells`, `detached`)
- `src/experimental/panel.ts` — optional `BreakablePanel` debris integration and `tileWaypoints` (preserves `traceRay`, `BreakablePanel`, `tileRoute`)

## Usage

### 1. Breakable panel with pooled capped visual debris

```ts
import { CollisionWorld } from '../src/physics/collision';
import { DebrisPool } from '../src/experimental/debris';
import { BreakablePanel, traceRay, type PanelPiece } from '../src/experimental/panel';

const world = new CollisionWorld();
const debris = new DebrisPool({ capacity: 64, floorY: 0 });
const pieces: PanelPiece[] = [
  { id: 'door', center: [0, 0.5, 0], size: [1, 1, 0.2], anchored: true, neighbors: ['lintel'], threshold: 5 },
  { id: 'lintel', center: [0, 1.5, 0], size: [1, 1, 0.2], anchored: false, neighbors: [], threshold: 5 },
  { id: 'side', center: [1, 0.5, 0], size: [1, 1, 0.2], anchored: true, neighbors: [], threshold: 5 },
];

const panel = new BreakablePanel(world, pieces, undefined, {
  debris,
  shardsPerPiece: 4,
  debrisLifetime: 2.0,
  debrisSeed: 7,
});

const broken = panel.commit(1, [{ id: 'door', force: 5 }]); // ['door', 'lintel']
const hitThroughOpening = traceRay(world, [0, 0.5, -2], [0, 0, 1], 4).hit; // null
const hitSide = traceRay(world, [1, 0.5, -2], [0, 0, 1], 4).hit; // id: 'side'

// Advance visual shards; memory stays bounded by capacity.
debris.step(1 / 60);
const renderShards = debris.active();
const stats = panel.debrisStats(); // { capacity, active, emitted, evicted, expired }

// Save/restore keeps structural opening intact without re-emitting debris.
const saved = panel.snapshot();
panel.dispose();
const restored = new BreakablePanel(world, pieces, saved, { debris });
restored.dispose();
```

### 2. Bounded graph search and clearance-checked world waypoints

```ts
import { tileWaypoints, type Gate, type NavTile } from '../src/experimental/panel';

const tiles: NavTile[] = [
  { id: 'a', minX: -0.5, maxX: 0.5, minZ: -2, maxZ: 0 },
  { id: 'b', minX: -0.5, maxX: 0.5, minZ: 0, maxZ: 2 },
];
const gates: Gate[] = [{ a: 'a', b: 'b', blockers: ['door', 'lintel'] }];

const result = tileWaypoints(tiles, gates, world, 'a', 'b', 1.0, {
  startPos: [0, -1],
  endPos: [0, 1],
  maxExpansions: 128,
  clearanceSamples: 16,
});

if (result.blockedReason === 'none') {
  // result.tiles -> ['a', 'b']
  // result.waypoints -> [[0, -1], [0, 0], [0, 1]]
}
```

## Guarantees & Limitations

- **Visual-only debris**: `DebrisPool` never registers colliders or mutates `CollisionWorld`. It is a headless data pool intended to feed an instanced renderer or test harness.
- **Hard memory cap**: When `DebrisPool` is full, the oldest ring slot is overwritten and `evicted` increments.
- **Deterministic replay**: Debris emission uses FNV-1a + mulberry32 seeded from `(debrisSeed, tick, sourceId)`. `routeBounded` breaks tentative distance ties lexicographically by node ID and sorts outgoing edges deterministically.
- **Bounded work**: `tileWaypoints` caps graph node expansions via `maxExpansions` (default `1024`) and broad-phase queries per segment via `clearanceSamples` (default `16`, max `256`; `checkedSamples` counts these queries). Extreme inputs (a chunk query radius above 256 units, i.e. very long segments relative to `clearanceSamples` or very large diameters) fail closed as `blocked-segment` instead of issuing huge queries.
- **Exact swept clearance, midpoint routing**: `tileWaypoints` routes through each gate's shared-edge midpoint rather than optimizing a continuous funnel/corridor offset. Each waypoint segment is checked as an exact continuous swept disc (radius `diameter / 2`) against box, obb, circle and zero-length/point paths using XZ footprints, so thin obstacles between sample positions are no longer missed. A conservative chunked broad phase selects candidates; vertical `baseY`/`height` separation is still ignored. `clearanceSamples` only bounds broad-phase work, not accuracy.
- **No steering**: Waypoints are geometric positions only; local avoidance and path following belong in the steering layer.
- **Static axis-aligned panels**: `BreakablePanel` still assumes axis-aligned box pieces and requires collider IDs to remain reserved for the panel lifetime.
