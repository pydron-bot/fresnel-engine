// Three ships the MIT-licensed meshoptimizer WASM implementation without declarations.
// @ts-expect-error Missing declarations in @types/three
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { prepare, type Prepare, type Simplify } from './worldPrepareAsset';

async function reduce({ positions, indices }: Simplify): Promise<Uint32Array> {
  await MeshoptSimplifier.ready;
  const [out] = MeshoptSimplifier.simplify(indices, positions, 3, Math.floor(indices.length / 9) * 3, 0.015);
  return out.length && out.length <= indices.length * 0.8 ? out : new Uint32Array();
}

self.onmessage = async ({ data }: MessageEvent<{ job: number; input: Prepare | Simplify }>) => {
  const { job, input } = data;
  try {
    const result = 'indices' in input ? await reduce(input) : await prepare(input);
    self.postMessage({ job, result }, { transfer: [result instanceof Uint32Array ? result.buffer : result.data] });
  } catch (e) {
    self.postMessage({ job, error: (e as Error).message });
  }
};
