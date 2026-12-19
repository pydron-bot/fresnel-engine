import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Box3, Group } from 'three/webgpu';
import { AssetLibrary } from '../../src/assets/gltfLibrary';
import { inspectGlb } from '../../src/experimental/glb';
import type { ModelAsset } from '../../src/experimental/project';

/** Library owns shared resources. Detached instances own only cloned skeletons. */
export class ModelCatalog {
  readonly assets = new Map<string, ModelAsset>();
  private readonly library = new AssetLibrary();
  async add(id: string, asset: ModelAsset) {
    if (this.assets.has(id)) throw Error('Duplicate model ID');
    const info = inspectGlb(asset.data);
    const loader = new GLTFLoader();
    const gltf = await loader.parseAsync(asset.data, '');
    const bounds = new Box3().setFromObject(gltf.scene);
    if (bounds.isEmpty() || ![...bounds.min.toArray(), ...bounds.max.toArray()].every(Number.isFinite)) {
      const rejected = new AssetLibrary();
      rejected.register(id, gltf.scene);
      rejected.dispose();
      throw Error('Model contains no visible geometry');
    }
    this.library.register(id, gltf.scene, gltf.animations);
    this.assets.set(id, asset);
    return info;
  }
  instance(id: string) {
    const model = this.library.cloneSkinned(id);
    if (!model) throw Error('Missing model ' + id);
    // Preserve the GLB root transform beneath the authored node.
    const group = new Group();
    group.add(model);
    return group;
  }
  dispose() {
    this.library.dispose();
    this.assets.clear();
  }
}
