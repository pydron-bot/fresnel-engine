# Salt garden

[Orbit the island](https://deeek.org/fresnel-engine/bay/index.html?stop=cove) and drag down to inspect the shore. In Options, raise Rain to increase leaf sway and lower the sand roughness. Choose Fly to leave the orbit.

The [generator](../../examples/bay/cove.ts) evaluates a height function in metres and uses the same samples to place palm trunks, rocks and succulent roots. Vertex colours darken the intertidal strip, and a mipmapped sand texture wraps over the surface. A vertex shader moves the fronds. The island is decorative and sits outside the walking and driving boundaries. Studio projects retain their authored shoreline.

```ts
import { Scene } from 'three/webgpu';
import { cove } from '../../examples/bay/cove';
const scene = new Scene();
const island = cove(scene, true); // phone tier
island.update(1.5, 0.3); // seconds, rain fraction
island.dispose(); // on unload
```

The [budget test](../../tests/bayCove.test.ts) checks three meshes, fewer than 16,000 triangles on Phone and Low and fewer than 31,000 on higher tiers. Render passes such as shadows can draw those meshes again. No downloaded textures are required by the island.
