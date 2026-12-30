import {
  WebGLRenderer,
  Scene,
  PerspectiveCamera,
  HemisphereLight,
  LOD,
  Mesh,
  MeshStandardMaterial,
  DirectionalLight,
  Vector3,
  Sphere,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Box3, Group } from 'three/webgpu';
import { AssetLibrary } from '../../src/assets/gltfLibrary';
import { extractGlbMetadata, type GlbAssetMetadata } from '../../src/experimental/assetMetadata';
import type { ModelAsset } from '../../src/experimental/project';

/** Each model's library owns its shared resources. Detached instances own only cloned skeletons.
 * One library per model lets a world release a model when the last tile using it unloads. */
export class ModelCatalog {
  constructor(private prepared?: WeakMap<ArrayBuffer, GlbAssetMetadata>) {}
  private windows = new Map<string, MeshStandardMaterial>();
  private evening = false;
  setEvening(on: boolean) {
    this.evening = on;
    for (const material of this.windows.values()) this.lightRooms(material);
  }
  private lightRooms(material: MeshStandardMaterial) {
    material.emissive.setScalar(this.evening ? 1.7 : 0);
    material.color.setScalar(this.evening ? 0.34 : 1);
  }
  readonly assets = new Map<string, ModelAsset>();
  private readonly meta = new Map<string, GlbAssetMetadata>();
  private readonly libraries = new Map<string, AssetLibrary>();
  has(id: string) {
    return this.libraries.has(id);
  }
  get size() {
    return this.libraries.size;
  }
  async add(id: string, asset: ModelAsset) {
    if (typeof id !== 'string' || !id.trim()) throw Error('Invalid model ID');
    if (this.assets.has(id)) throw Error('Duplicate model ID');
    if (typeof asset?.name !== 'string' || !asset.name.trim()) throw Error('Invalid model name');
    if (!(asset.data instanceof ArrayBuffer)) throw Error('Invalid model bytes');
    const metadata = this.prepared?.get(asset.data) ?? extractGlbMetadata(asset.data);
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
    // Only a building exported with an alternate mesh opts in. Other GLBs keep
    // their original hierarchy. The two levels share texture and material ownership.
    const near = gltf.scene.children[0];
    let windows: MeshStandardMaterial | undefined;
    if (
      gltf.asset.generator === 'Fresnel Buildings' &&
      gltf.asset.extras?.fresnelBuildingLod === 1 &&
      near instanceof Mesh &&
      near.material instanceof MeshStandardMaterial &&
      near.material.emissiveMap &&
      gltf.parser.json.meshes?.length === 2
    ) {
      const far = await gltf.parser.getDependency('mesh', 1);
      if (far instanceof Mesh && far.material === near.material) {
        const lod = new LOD();
        lod.addLevel(near, 0);
        lod.addLevel(far, Math.max(42, bounds.getSize(new Vector3()).length() * 3.5), 0.12);
        far.visible = false;
        gltf.scene.add(lod);
        windows = near.material;
      }
    }
    if (this.assets.has(id)) {
      // Added twice concurrently: keep the first copy and free this one.
      const extra = new AssetLibrary();
      extra.register(id, gltf.scene);
      extra.dispose();
      throw Error('Duplicate model ID');
    }
    const library = new AssetLibrary();
    library.register(id, gltf.scene, gltf.animations);
    if (windows) {
      this.lightRooms(windows);
      this.windows.set(id, windows);
    }
    this.libraries.set(id, library);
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
    return this.libraries.get(id)?.getAnimations(id) ?? [];
  }
  instance(id: string) {
    const model = this.libraries.get(id)?.cloneSkinned(id);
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
  /** Free one model's geometry, materials, textures and bytes. Remove its instances first. */
  remove(id: string) {
    this.libraries.get(id)?.dispose();
    this.libraries.delete(id);
    this.windows.delete(id);
    this.assets.delete(id);
    this.meta.delete(id);
    this.thumbs.delete(id);
  }
  dispose() {
    this.thumbs.clear();
    this.meta.clear();
    for (const library of this.libraries.values()) library.dispose();
    this.libraries.clear();
    this.windows.clear();
    this.assets.clear();
  }
}

let thumbnailRenderer: WebGLRenderer | undefined;
