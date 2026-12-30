# Living drawings

`fresnel-engine/experimental` exports `drawings`, which turns raw hand-drawn strokes from a mouse or finger into soft, inflated 3D crayon bodies with a welded ink outline while keeping the crooked character of the original hand.

## What it does

1. **Cleans strokes without flattening personality** (`recognizeDrawing`): strips NaNs and tiny duplicates, lightly smooths straight stretches while protecting sharp corners (cat ears, zigzag peaks), checks open vs closed, fixes CCW winding, and preserves extra inner strokes (eyes, whiskers, nose, smile, stripes).
2. **Spots four shapes**: `line`, `circle`, `zigzag`, and `closed_free`.
3. **Inflates into fixed buffers** (`buildInflatedGeometry`):
   - Closed shapes use concave-safe ear-clipping, shared-edge midpoint subdivision, and distance-to-contour pillow inflation (front, back, and rounded rim skirt).
   - Open strokes (`line`, `zigzag`) become chunky capped crayon tubes.
4. **Brings them to life with zero runtime compiles** (`LivingDrawingPool`): pre-allocates one shared atlas `CanvasTexture`, fixed dynamic `ArrayBuffer` slices per slot, and exactly **two** compiled TSL node materials (`fillMaterial` + `inkMaterial`). Works on WebGPU and WebGL 2.

## Quick start

```ts
import type { Camera, Scene, WebGPURenderer } from 'three/webgpu';
import { drawings } from 'fresnel-engine/experimental';

// What your game already has:
declare const scene: Scene, camera: Camera, renderer: WebGPURenderer;
declare const dt: number;

const pool = new drawings.LivingDrawingPool({ tier: 'phone' });
scene.add(pool.group);
await pool.warmUp(renderer, camera);

const { drawing } = pool.spawnPreset(drawings.CROOKED_CAT_DRAWING, {
  position: [0, 0, 0],
  scale: 1.1,
});
// In your frame loop:
pool.update(dt);
```

## Budgets and limits

| Tier | Max bodies | Max total tris (fill + ink) | Subdiv passes | Atlas tile |
| --- | ---: | ---: | ---: | ---: |
| `phone` | 4 | 6,000 | 1 | 128 px (`2×2`) |
| `low` | 6 | 12,000 | 1 | 192 px (`3×3`) |
| `medium` | 8 | 24,000 | 1 | 256 px (`3×3`) |
| `high` | 12 | 48,000 | 2 | 256 px (`4×4`) |
| `ultra` | 16 | 64,000 | 2 | 512 px (`4×4`) |

- `phone` uses `MeshLambertNodeMaterial` (no rim math, shadows off by default); `medium`+ uses `MeshStandardNodeMaterial` with soft matte paper roughness (`0.88`).
- When all slots are full, `spawnFromStroke` reuses the oldest slot so memory and triangle counts stay strictly bounded.
- Heavily self-intersecting loops fall back to a CCW convex hull so triangulation stays valid without NaNs.
- Live example: `examples/features/drawings/index.html` (`?tier=phone|high&backend=webgpu|webgl&preset=cat|all`).
- Unit tests: `tests/livingDrawings.test.ts`.
