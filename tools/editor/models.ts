import {
  WebGLRenderer,
  Scene,
  PerspectiveCamera,
  HemisphereLight,
  DirectionalLight,
  Vector3,
  Sphere,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Box3, Group } from 'three/webgpu';
import { AssetLibrary } from '../../src/assets/gltfLibrary';
import { extractGlbMetadata, type GlbAssetMetadata } from '../../src/experimental/assetMetadata';
import type { ModelAsset } from '../../src/experimental/project';

/** Library owns shared resources. Detached instances own only cloned skeletons. */
export class ModelCatalog {
  readonly assets = new Map<string, ModelAsset>();
  private readonly meta = new Map<string, GlbAssetMetadata>();
  private readonly library = new AssetLibrary();
  async add(id: string, asset: ModelAsset) {
    if (typeof id !== 'string' || !id.trim()) throw Error('Invalid model ID');
    if (this.assets.has(id)) throw Error('Duplicate model ID');
    if (typeof asset?.name !== 'string' || !asset.name.trim()) throw Error('Invalid model name');
    if (!(asset.data instanceof ArrayBuffer)) throw Error('Invalid model bytes');
    const metadata = extractGlbMetadata(asset.data);
    const loader = new GLTFLoader();
    const gltf = await loader.parseAsync(asset.data, '');
    if (!gltf.scene) throw Error('Model contains no visible geometry');
    const bounds = new Box3().setFromObject(gltf.scene);
    if (bounds.isEmpty() || ![...bounds.min.toArray(), ...bounds.max.toArray()].every(Number.isFinite)) {
      const rejected = new AssetLibrary();
      rejected.register(id, gltf.scene);
      rejected.dispose();
      throw Error('Model contains no visible geometry');
    }
    this.library.register(id, gltf.scene, gltf.animations);
    this.assets.set(id, asset);
    this.meta.set(id, metadata);
    return metadata.source;
  }
  metadata(id: string): GlbAssetMetadata | undefined {
    const entry = this.meta.get(id);
    return entry ? structuredClone(entry) : undefined;
  }
  allMetadata(): Map<string, GlbAssetMetadata> {
    const sorted = new Map<string, GlbAssetMetadata>();
    for (const id of Array.from(this.meta.keys()).sort()) {
      sorted.set(id, structuredClone(this.meta.get(id)!));
    }
    return sorted;
  }
  warnings(id?: string): string[] {
    if (id !== undefined) return [...(this.meta.get(id)?.warnings ?? [])];
    const out: string[] = [];
    for (const key of Array.from(this.meta.keys()).sort()) {
      for (const warning of this.meta.get(key)!.warnings) out.push(`${key}: ${warning}`);
    }
    return out;
  }
  clips(id: string) {
    return this.library.getAnimations(id);
  }
  instance(id: string) {
    const model = this.library.cloneSkinned(id);
    if (!model) throw Error('Missing model ' + id);
    // Preserve the GLB root transform beneath the authored node.
    const group = new Group();
    group.add(model);
    return group;
  }
  private thumbs = new Map<string, string>();
  thumbnail(id: string) {
    const existing = this.thumbs.get(id);
    if (existing) return existing;
    const model = this.instance(id);
    const scene = new Scene();
    const l = new DirectionalLight(0xffffff, 3);
    l.position.set(3, 5, 4);
    scene.add(model, l, new HemisphereLight(0xffffff, 0xaaaaaa, 2));
    const bounds = new Box3().setFromObject(model).getBoundingSphere(new Sphere());
    const radius = Math.max(0.001, bounds.radius);
    const camera = new PerspectiveCamera(40, 1, radius / 100, radius * 20);
    camera.position.copy(bounds.center).addScaledVector(new Vector3(1, 0.7, 1).normalize(), 3.4 * radius);
    camera.lookAt(bounds.center);
    try {
      thumbnailRenderer ??= new WebGLRenderer({ alpha: true, antialias: true });
      thumbnailRenderer.setSize(96, 96);
      thumbnailRenderer.render(scene, camera);
      const url = thumbnailRenderer.domElement.toDataURL();
      this.thumbs.set(id, url);
      return url;
    } catch {
      return 'data:,';
    } finally {
      model.traverse((child) => {
        if ((child as import('three').SkinnedMesh).isSkinnedMesh)
          (child as import('three').SkinnedMesh).skeleton.dispose();
      });
    }
  }
  dispose() {
    this.thumbs.clear();
    this.meta.clear();
    this.library.dispose();
    this.assets.clear();
  }
}

let thumbnailRenderer: WebGLRenderer | undefined;
