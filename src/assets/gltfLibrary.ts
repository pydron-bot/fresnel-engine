/**
 * Reusable GLTF/GLB Asset Library (`AssetLibrary`) for Fresnel Engine:
 *  - Loads a manifest of `.glb` models once in parallel via `GLTFLoader`
 *  - Never rejects on individual missing files (supports graceful procedural fallback)
 *  - Clones models with shared geometry/textures and selective material cloning
 *  - Includes Fresnel silhouette rim patching helper for combat readability: on node materials it is the
 *    `'silhouette-rim'` shaderfx feature (stackable, carried onto material clones); on classic materials (e.g. what
 *    `GLTFLoader` returns) it sets an `emissiveNode` (used when `WebGPURenderer` converts the material) and keeps a
 *    GLSL `onBeforeCompile` patch for the legacy `WebGLRenderer`.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { clamp, dot, float, materialEmissive, max, normalView, positionViewDirection, pow, uniform } from 'three/tsl';
import { cloneFeatures, fx, fxOf } from '../webgpu/core/shaderfx';
import { SILHOUETTE_RIM_ID, silhouetteRimFeature } from '../webgpu/materials/surfaceFx';

const isNodeMaterial = (m: THREE.Material): boolean => (m as THREE.Material & { isNodeMaterial?: boolean }).isNodeMaterial === true;

/** TSL rim term for classic materials converted by `WebGPURenderer` (copied over as their `emissiveNode`). */
function rimEmissiveNode(rimCol: THREE.Color, strength: number): unknown {
  const ndv = clamp(dot(normalView, positionViewDirection), 0, 1);
  return materialEmissive.add(uniform(rimCol).mul(pow(max(float(1).sub(ndv), 0.0001), 3.0)).mul(strength));
}

export interface CloneModelOptions {
  /** `true` clones every material; pass material names to clone only those. */
  cloneMaterials?: boolean | readonly string[];
  castShadow?: boolean;
  receiveShadow?: boolean;
}

type RimPatchFn = (shader: THREE.WebGLProgramParametersWithUniforms, renderer: THREE.WebGLRenderer) => void;

/**
 * Rim patches keyed on the exact `onBeforeCompile` function identity (NOT on `userData`, which
 * `Material.clone()` deep-copies while silently dropping `onBeforeCompile`).
 */
const RIM_PATCHES = new WeakMap<RimPatchFn, { cacheKey: () => string; emissiveNode: unknown }>();

/** Re-attach a Fresnel rim patch (if any) from `src` onto its fresh `clone` (which three.js leaves unpatched). */
function carryRimPatch(src: THREE.Material, clone: THREE.Material): void {
  const fn = src.onBeforeCompile as RimPatchFn;
  const patch = RIM_PATCHES.get(fn);
  if (!patch) return;
  clone.onBeforeCompile = fn;
  clone.customProgramCacheKey = patch.cacheKey;
  (clone as THREE.Material & { emissiveNode?: unknown }).emissiveNode = patch.emissiveNode;
  clone.needsUpdate = true;
}

function disposeObjectTree(root: THREE.Object3D, seen: Set<object>): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !seen.has(mesh.geometry)) {
      seen.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const mats = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
    for (const mat of mats) {
      if (!mat || seen.has(mat)) continue;
      seen.add(mat);
      for (const value of Object.values(mat)) {
        if (value && (value as THREE.Texture).isTexture && !seen.has(value)) {
          seen.add(value);
          (value as THREE.Texture).dispose();
        }
      }
      mat.dispose();
    }
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) (obj as THREE.SkinnedMesh).skeleton?.dispose();
  });
}

export class AssetLibrary {
  private readonly scenes = new Map<string, THREE.Object3D>();
  private readonly animations = new Map<string, THREE.AnimationClip[]>();
  private readonly loader = new GLTFLoader();
  private disposed = false;

  get isDisposed(): boolean {
    return this.disposed;
  }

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
          if (this.disposed) {
            // Library was torn down while this file was in flight: free it instead of caching it.
            disposeObjectTree(gltf.scene, new Set());
            return;
          }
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
            if (isNodeMaterial(mat)) cloneFeatures(mat, c);
            else carryRimPatch(mat, c);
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

  /**
   * Apply Fresnel Engine silhouette rim glow (team / night readability) to materials: node materials get the
   * `'silhouette-rim'` shaderfx feature; classic materials an `emissiveNode` (WebGPU) + GLSL patch (WebGL).
   */
  static applySilhouetteRim(
    materials: readonly THREE.Material[],
    rimColorHex: number,
    cacheTag: string,
    strength = 0.42,
  ): void {
    const rimCol = new THREE.Color(rimColorHex);
    for (const mat of materials) {
      if (isNodeMaterial(mat)) {
        if (fxOf(mat)?.has(SILHOUETTE_RIM_ID)) continue;
        mat.userData._feRimPatched = true;
        fx(mat as unknown as Parameters<typeof fx>[0]).add(silhouetteRimFeature(rimColorHex, strength).feature);
        continue;
      }
      // Key on the live onBeforeCompile identity: a cloned material keeps `userData._feRimPatched`
      // but loses the hook, so a userData-only check would wrongly skip re-patching it.
      if (RIM_PATCHES.has(mat.onBeforeCompile as RimPatchFn)) continue;
      mat.userData._feRimPatched = true;
      const patch: RimPatchFn = (sh) => {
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
      const cacheKey = () => `fe-rim-${cacheTag}`;
      const emissiveNode = rimEmissiveNode(rimCol, strength);
      RIM_PATCHES.set(patch, { cacheKey, emissiveNode });
      (mat as THREE.Material & { emissiveNode?: unknown }).emissiveNode = emissiveNode;
      mat.onBeforeCompile = patch;
      mat.customProgramCacheKey = cacheKey;
      mat.needsUpdate = true;
    }
  }

  /** True if `mat` currently carries a Fresnel silhouette rim patch (survives `AssetLibrary` clones). */
  static hasSilhouetteRim(mat: THREE.Material): boolean {
    if (isNodeMaterial(mat)) return fxOf(mat)?.has(SILHOUETTE_RIM_ID) ?? false;
    return RIM_PATCHES.has(mat.onBeforeCompile as RimPatchFn);
  }

  /**
   * Free every cached source model (geometries, materials, textures, skeletons) and forget all clips.
   * Clones made with `clone()`/`cloneSkinned()` share geometry/textures with these sources, so call this
   * only once those clones are no longer rendered. Idempotent; in-flight `loadManifest` results are discarded.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const seen = new Set<object>();
    for (const root of this.scenes.values()) disposeObjectTree(root, seen);
    this.scenes.clear();
    this.animations.clear();
  }
}
