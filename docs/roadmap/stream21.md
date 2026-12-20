# Amber Reach · world streaming in 8.21

[Start the flyover](https://deeek.org/fresnel-engine/stream-lab/index.html) or open the [paused phone profile with budgets visible](https://deeek.org/fresnel-engine/stream-lab/index.html?tier=phone&paused&details).

1. Tap the meter in the upper right. The dot on the map marks the camera within its tile. Amber, mint and blue identify near, middle and far levels. **Color terrain by LOD** displays those levels in the world.
2. Drag to look around. **Pause** freezes flight while streaming continues. Cycle the speed through 16, 64 and 192 m/s. Watch the origin and tile counts change as the flight crosses 160 m boundaries.
3. Choose **Jump 4096 km**. The world origin moves with the camera. Old tiles disappear immediately while the streamer releases their resources over several frames. The terrain rebuilds nearest first. Short gaps during this refill are expected.
4. Change quality and compare geometry, triangle and per-frame work limits. A tier switch disposes the previous stream before building the next. A new session resets the peak counts.

## What the numbers cover

Each tile uses one indexed mesh for both terrain and trees. Position, normalized color and indices use aligned float32 XYZ, uint8 RGBA and uint32 layouts. This avoids the implicit padding and index widening of compact inputs on WebGPU. Three levels use 48, 24 and 12 subdivisions. All levels interpolate their boundaries along the same 12 segments to avoid cracks.

| Tier | Tiles | Geometry KiB | Triangles | Builds/frame | Releases/frame |
| --- | ---: | ---: | ---: | ---: | ---: |
| Phone | 45 | 1,450 | 68,000 | 2 | 4 |
| Low | 69 | 1,980 | 89,000 | 3 | 6 |
| Medium | 97 | 2,860 | 134,000 | 4 | 8 |
| High | 137 | 5,200 | 252,000 | 6 | 12 |
| Ultra | 185 | 6,950 | 332,000 | 8 | 16 |

Geometry measures one copy of resident attribute and index bytes, including hidden tiles pending release. These ceilings exclude shared assets, object overhead, render targets, separate GPU copies, uploads and driver caches. Triangle totals cover resident meshes before frustum culling. Peak counts apply to streaming ticks. Explicit disposal releases everything synchronously. FPS measures browser frames.

## Integrate the planner

`WorldLod` handles synchronous procedural generation. Supply conservative per-level costs in fine-to-coarse order. The planner reserves coarse coverage first, then upgrades nearby tiles within both limits. Replacement releases the prior level before building another. On movement only a grid crossing recomputes the plan. IDs stay in absolute grid coordinates as the rendering origin moves.

```ts
import { WorldLod } from 'fresnel-engine/experimental';
import { Mesh, MeshBasicMaterial, Scene } from 'three/webgpu';
import { costs, limits, terrain } from '../../examples/stream-lab/terrain';

const scene = new Scene();
const material = new MeshBasicMaterial({ vertexColors: true });
const world = new WorldLod({
  costs,
  build(tile) {
    const mesh = new Mesh(terrain(tile), material);
    scene.add(mesh);
    return mesh;
  },
  release(mesh) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
  },
}, limits('phone'));

function frame(x: number, z: number) {
  const { originX, originZ } = world.tick(x, z);
  world.visit((mesh, tile, localX, localZ, visible) => {
    mesh.position.set(localX, 0, localZ);
    mesh.visible = visible;
  });
  return { cameraX: x - originX, cameraZ: z - originZ };
}

frame(0, -4096000);
world.dispose();
material.dispose();
```

Call `tick` before each render, even while stationary. Keep the authoritative position in JavaScript numbers and subtract the origin before sending coordinates to float32 buffers. At 4,096,000 m a float32 value advances by 0.25 m per representable step. Rebasing keeps the camera within one tile of zero. Apply the same transform to other objects. This example handles rendering only.

A build callback that throws must clean up partial allocations. Supply `onError(error, tile)` to continue and retry after 30 ticks. Without a handler the exception propagates. Use the existing `CellStream` or `TileStream` for asynchronous asset requests.

## Verify

```sh
npm test -- tests/worldLod.test.ts tests/streaming.test.ts
node examples/stream-lab/smoke.mjs
```

The browser test uses Chromium with Vulkan. Run under `xvfb-run -a` when needed. Set `STREAM_PROOF=/tmp/reach` to save desktop WebGPU and phone-sized WebGL 2 screenshots with and without the level overlay. Device emulation checks layout and rendering paths. It cannot establish physical phone frame rates.
