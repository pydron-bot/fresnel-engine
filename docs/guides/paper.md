# Paper that folds

`fresnel-engine/experimental` exports `paper`, providing data-driven crease patterns, persistent fold creases, two distinct paper sides, wind flutter, and single-draw instanced rendering for WebGPU and WebGL 2.

## Built-in everyday shapes

- `boat`: cream notebook-lined paper outside, soft slate-blue inner side, flared hull, pointed bow/stern, and central sail peak.
- `crane`: blush outer side, warm cream underside, wide swept flapping wings, raised neck, and tail.
- `fan`: pleated accordion fan built from sequential Rodrigues hinge folds across 8 alternating mountain/valley creases.
- `popup_door`: open cream folio whose arched doorway rises perpendicular from the spine hinge and swings open two painted leaves.

## Continuous trouble-to-boat move

`evaluateTroubleToBoatMove(t)` runs from `t = 0` (crumpled floating scrap) through `t = 0.58` (folded boat) to `t = 1.0` (settled on water and drifting away) with zero jumps in root or vertex position. `creaseMemory` stays high even when unfolded so creases remain visible.

## Instanced rendering

```ts
import type { Camera, Scene, WebGPURenderer } from 'three/webgpu';
import { paper } from 'fresnel-engine/experimental';

// What your game already has:
declare const scene: Scene, camera: Camera, renderer: WebGPURenderer;
declare const dt: number;

const boats = new paper.InstancedPaperField({ pattern: 'boat', tier: 'phone' });
scene.add(boats.mesh);
await boats.warmUp(renderer, camera);

boats.setInstance(0, { x: 0, y: 0.02, z: 0, fold: 1.0, creaseMemory: 1.0 });
boats.commit(1);
// In your loop:
boats.update(dt);
```

## Budgets and limits

| Tier | Max instances per field | Draw calls per field | Material |
| --- | ---: | ---: | --- |
| `phone` | 32 | 1 | `MeshLambertNodeMaterial` |
| `low` | 48 | 1 | `MeshLambertNodeMaterial` |
| `medium` | 64 | 1 | `MeshStandardNodeMaterial` |
| `high` | 128 | 1 | `MeshStandardNodeMaterial` |
| `ultra` | 256 | 1 | `MeshStandardNodeMaterial` |

- Uses TSL `frontFacing` to shade outer and inner faces separately in one pass.
- All fold states are morphed in the vertex shader (`position` → `aMidPos` → `aFoldPos`) with zero runtime shader compiles.
- Live example: `examples/features/paper/index.html` (`?tier=phone|high&backend=webgpu|webgl&phase=0..1`).
- Unit tests: `tests/paperFold.test.ts`.
