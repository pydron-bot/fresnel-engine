/**
 * Compiled documentation snippets — GPU occlusion culling (`docs/GUIDE.md` §11.4).
 * Typechecked by `npm run typecheck` and `tests/docsSnippets.test.ts`.
 */
import * as THREE from 'three/webgpu';
import { GamePipeline, OcclusionCuller } from 'fresnel-engine/webgpu';

/** §11.4 — register the batches that hide each other; the setting turns it on. */
export function snippetOcclusion(pipeline: GamePipeline, renderer: THREE.WebGPURenderer, trees: THREE.InstancedMesh, block: THREE.Mesh) {
  const occlusion = new OcclusionCuller(renderer); // WebGPU only: on WebGL 2 `supported` is false and nothing changes
  occlusion.register(trees, { pad: 1.2 }); // the batch's boxes, grown by the wind sway
  occlusion.register(block); // a plain heavy mesh: a batch of one
  pipeline.setDeps({ occlusion });
  pipeline.set('occlusion', true);
  pipeline.set('view', 'occlusion culling'); // debug: the culled instances, pink, through walls
  return () => occlusion.stats; // live counters: occlusionCulled, frustumCulled, drawn, trianglesOccluded…
}
