/**
 * Reusable GLTF/GLB Asset Library (`AssetLibrary`) for Fresnel Engine:
 *  - Loads a manifest of `.glb` models once in parallel via `GLTFLoader`
 *  - Never rejects on individual missing files (supports graceful procedural fallback)
 *  - Clones models with shared geometry/textures and selective material cloning
 *  - Includes Fresnel silhouette rim patching helper for combat readability
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';

export interface CloneModelOptions {
  /** `true` clones every material; pass material names to clone only those. */
  cloneMaterials?: boolean | readonly string[];
  castShadow?: boolean;
  receiveShadow?: boolean;
}

export class AssetLibrary {
  private readonly scenes = new Map<string, THREE.Object3D>();
  private readonly animations = new Map<string, THREE.AnimationClip[]>();
  private readonly loader = new GLTFLoader();

  /** Register a pre-built or procedurally constructed Object3D (useful for tests & fallbacks). */
  register(name: string, root: THREE.Object3D, clips: THREE.AnimationClip[] = []): void {
    this.scenes.set(name, root);
    if (clips.length > 0) this.animations.set(name, clips);
  }

  has(name: string): boolean {
    return this.scenes.has(name);
  }

  get loadedCount(): number {
    return this.scenes.size;
  }

  /** Retrieve skeletal animation clips bundled inside a loaded GLB. */
  getAnimations(name: string): THREE.AnimationClip[] {
    return this.animations.get(name) ?? [];
  }

  /** Load a list of `<name>.glb` models from `baseUrl` in parallel. Returns names that succeeded. */
  async loadManifest(
    baseUrl: string,
    names: readonly string[],
    cacheBust = '',
  ): Promise<string[]> {
    const prefix = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    const suffix = cacheBust ? `.glb?v=${encodeURIComponent(cacheBust)}` : '.glb';
    const loaded: string[] = [];

    await Promise.all(
      names.map(async (name) => {
        if (this.scenes.has(name)) {
          loaded.push(name);
          return;
        }
        try {
          const gltf = await this.loader.loadAsync(`${prefix}${name}${suffix}`);
          gltf.scene.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            const mat = mesh.material as THREE.Material;
            if (mat && (mat.transparent || /^(decal|banner|sign_face)/.test(mat.name))) {
              mesh.castShadow = false;
            }
          });
          this.scenes.set(name, gltf.scene);
          if (gltf.animations && gltf.animations.length > 0) {
            this.animations.set(name, gltf.animations);
          }
          loaded.push(name);
        } catch (err) {
          console.warn(`[Fresnel AssetLibrary] failed to load ${name}.glb:`, err);
        }
      }),
    );
    return loaded;
  }

  /** Return a fresh clone of a static asset, sharing geometry/textures and selectively cloning materials. */
  clone(name: string, opts: CloneModelOptions = {}): THREE.Object3D | null {
    const src = this.scenes.get(name);
    if (!src) return null;
    return this.finalizeClone(src.clone(true), opts);
  }

  /** Return a fresh clone of a rigged/skinned character asset (safe for independent AnimationMixers). */
  cloneSkinned(name: string, opts: CloneModelOptions = {}): THREE.Object3D | null {
    const src = this.scenes.get(name);
    if (!src) return null;
    return this.finalizeClone(cloneSkeleton(src), opts);
  }

  private finalizeClone(root: THREE.Object3D, opts: CloneModelOptions): THREE.Object3D {
    const cloneMats = opts.cloneMaterials ?? false;
    const filter = Array.isArray(cloneMats) ? new Set(cloneMats) : null;
    const copies = new Map<THREE.Material, THREE.Material>();

    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (opts.castShadow !== undefined) mesh.castShadow = opts.castShadow;
      if (opts.receiveShadow !== undefined) mesh.receiveShadow = opts.receiveShadow;

      if (cloneMats) {
        const cloneOne = (mat: THREE.Material): THREE.Material => {
          if (filter && !filter.has(mat.name)) return mat;
          let c = copies.get(mat);
          if (!c) {
            c = mat.clone();
            copies.set(mat, c);
          }
          return c;
        };
        mesh.material = Array.isArray(mesh.material)
          ? mesh.material.map(cloneOne)
          : cloneOne(mesh.material);
      }
    });
    return root;
  }

  /** Find all unique MeshStandardMaterials matching `materialName` inside a cloned model. */
  static findMaterials(root: THREE.Object3D, materialName: string): THREE.MeshStandardMaterial[] {
    const out = new Set<THREE.MeshStandardMaterial>();
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of list) {
        if (mat && mat.name === materialName) {
          out.add(mat as THREE.MeshStandardMaterial);
        }
      }
    });
    return [...out];
  }

  /** Apply Fresnel Engine silhouette rim glow to a list of MeshStandardMaterials (for team readability). */
  static applySilhouetteRim(
    materials: readonly THREE.MeshStandardMaterial[],
    rimColorHex: number,
    cacheTag: string,
    strength = 0.42,
  ): void {
    const rimCol = new THREE.Color(rimColorHex);
    for (const mat of materials) {
      if (mat.userData._feRimPatched) continue;
      mat.userData._feRimPatched = true;
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uFeRimCol = { value: rimCol };
        sh.uniforms.uFeRimStr = { value: strength };
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uFeRimCol;\nuniform float uFeRimStr;')
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
float feRimNdv = clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0);
totalEmissiveRadiance += uFeRimCol * pow(1.0 - feRimNdv, 3.0) * uFeRimStr;`,
          );
      };
      mat.customProgramCacheKey = () => `fe-rim-${cacheTag}`;
      mat.needsUpdate = true;
    }
  }
}
