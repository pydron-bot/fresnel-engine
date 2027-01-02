/**
 * Automatic screen-size LOD switching for single and skinned imported GLTF models (`modelLevels()`).
 *
 * - For **single and skinned meshes**: {@link ModelLevelSwitcher} swaps each mesh's `geometry` by projected
 *   screen diameter using `cameraFocalY`, `projectedScreenDiameter`, and `selectLodIndex` with hysteresis
 *   (`src/webgpu/core/meshLod.ts`), preserving `skeleton` and `material` on skinned meshes, optionally keeping
 *   paired shadow meshes at the same or a coarser level, and allocating nothing inside `update()`.
 * - For **many static copies**: {@link modelLevelsToInstanceLod} converts a `modelLevels()` entry into
 *   `InstanceLodConfig` for the existing `InstanceCuller` (`src/webgpu/core/instanceCuller.ts`, left untouched).
 */
import * as THREE from 'three/webgpu';
import {
  cameraFocalY,
  projectedScreenDiameter,
  selectLodIndex,
  type InstanceLodConfig,
  type InstanceLodLevel,
} from '../../webgpu/core/meshLod';
import { modelLevels, type LoadedGltf } from './loadedModel';

/** One mesh and its embedded geometry levels, finest (`levels[0]`) first (matches {@link modelLevels}). */
export interface ModelLevelEntry {
  mesh: THREE.Mesh;
  levels: THREE.BufferGeometry[];
}

export interface ModelLevelSwitcherOptions {
  /**
   * Descending screen-pixel diameter thresholds separating `L0 -> L1`, `L1 -> L2`, ...
   * Length should match `maxLevel` (defaults to `[160, 75]` for 3 levels, `[120]` for 2 levels).
   */
  thresholds?: readonly number[];
  /** Hide meshes when projected screen diameter falls strictly below `cullPx` (default `0` = never cull). */
  cullPx?: number;
  /** Hysteresis multiplier `>= 1` preventing flicker across a threshold border (default `1.12`). */
  hysteresis?: number;
  /**
   * Extra level offset added to paired shadow meshes (clamped to `>= 0`, so shadows are always the same
   * level as or coarser than the visible mesh; default `0`).
   */
  shadowBias?: number;
  /** Optional paired shadow mesh per visible mesh (if omitted, `mesh` itself casts/receives shadows). */
  shadowMeshes?: ReadonlyMap<THREE.Mesh, THREE.Mesh>;
}

interface SwitcherSlot {
  readonly mesh: THREE.Mesh;
  readonly shadowMesh: THREE.Mesh | null;
  readonly levels: readonly THREE.BufferGeometry[];
  readonly maxLevel: number;
}

/** Default descending pixel-diameter thresholds for `levelCount` total levels (`L0..L_{n-1}`). */
export function defaultModelLodThresholds(levelCount: number): number[] {
  if (levelCount <= 1) return [];
  if (levelCount === 2) return [120];
  if (levelCount === 3) return [160, 75];
  const out: number[] = [];
  for (let i = 1; i < levelCount; i++) {
    out.push(Math.round(160 / Math.pow(2, i - 1)));
  }
  return out;
}

/**
 * Convert a single {@link modelLevels} entry into an {@link InstanceLodConfig} for `InstanceCuller`.
 * `InstanceCuller` places `entry.mesh.geometry` in slot 0 (`L0`), so `levels` contains only the coarser
 * levels `entry.levels.slice(1)` paired with descending `maxPxThresholds`.
 */
export function modelLevelsToInstanceLod(
  entry: ModelLevelEntry,
  maxPxThresholds?: readonly number[],
  opts: Omit<InstanceLodConfig, 'levels' | 'autoLevels'> = {},
): InstanceLodConfig {
  const coarser = entry.levels.slice(1);
  const thresholds = maxPxThresholds ?? defaultModelLodThresholds(entry.levels.length);
  const levels: InstanceLodLevel[] = coarser.map((geometry, i) => ({
    maxPx: thresholds[i] ?? Math.max(1, (thresholds[thresholds.length - 1] ?? 75) / Math.pow(2, i - thresholds.length + 1)),
    geometry,
  })).sort((a, b) => b.maxPx - a.maxPx);
  return { ...opts, levels };
}

/**
 * Screen-size LOD switcher for single and skinned GLTF models loaded with `GLTFLoader`.
 * Only swaps `mesh.geometry`, keeping `material`, `skeleton`, and bind matrices intact.
 */
export class ModelLevelSwitcher {
  private readonly slots: readonly SwitcherSlot[];
  private readonly thresholds: readonly number[];
  private readonly cullPx: number;
  private readonly hysteresis: number;
  private readonly shadowBias: number;
  private readonly maxLevels: number;
  private readonly boundsCenter = new THREE.Vector3();
  private readonly worldCenter = new THREE.Vector3();
  private readonly camPos = new THREE.Vector3();
  private readonly sphere = new THREE.Sphere();
  private readonly radius: number;
  private readonly root: THREE.Object3D | null;
  private currentLevel = 0;
  private currentShadowLevel = 0;
  private disposed = false;

  constructor(entries: readonly ModelLevelEntry[], opts: ModelLevelSwitcherOptions = {}, root: THREE.Object3D | null = null) {
    const slots: SwitcherSlot[] = [];
    let maxLevels = 0;
    const top = root ?? entries.find((e) => e.levels.length > 1)?.mesh ?? null;
    top?.updateWorldMatrix(true, true);
    const toRoot = top ? top.matrixWorld.clone().invert() : new THREE.Matrix4();
    const unionBox = new THREE.Box3(), box = new THREE.Box3(), place = new THREE.Matrix4();
    for (const entry of entries) {
      if (entry.levels.length < 2) continue;
      const shadowMesh = opts.shadowMeshes?.get(entry.mesh) ?? null;
      const maxLevel = entry.levels.length - 1;
      if (maxLevel > maxLevels) maxLevels = maxLevel;
      slots.push({ mesh: entry.mesh, shadowMesh, levels: entry.levels, maxLevel });

      const g0 = entry.levels[0];
      // As it stands in the model: a part may be moved or scaled in its file, and a skinned one is where its bones are.
      const skinned = entry.mesh as THREE.SkinnedMesh;
      if (skinned.isSkinnedMesh && g0.hasAttribute('skinIndex')) {
        const had = skinned.boundingBox;
        skinned.skeleton.update();
        skinned.computeBoundingBox();
        box.copy(skinned.boundingBox!);
        skinned.boundingBox = had;
      } else {
        if (!g0.boundingBox) g0.computeBoundingBox();
        box.copy(g0.boundingBox!);
      }
      entry.mesh.updateWorldMatrix(true, false);
      unionBox.union(box.applyMatrix4(place.multiplyMatrices(toRoot, entry.mesh.matrixWorld)));
    }
    this.slots = slots;
    this.maxLevels = maxLevels;
    this.thresholds = (opts.thresholds ?? defaultModelLodThresholds(maxLevels + 1)).slice(0, maxLevels);
    this.cullPx = Math.max(0, opts.cullPx ?? 0);
    this.hysteresis = Math.max(1, opts.hysteresis ?? 1.12);
    this.shadowBias = Math.max(0, Math.floor(opts.shadowBias ?? 0));
    this.root = top;

    if (!unionBox.isEmpty()) {
      unionBox.getBoundingSphere(this.sphere);
      this.boundsCenter.copy(this.sphere.center);
      this.radius = Math.max(0.01, this.sphere.radius);
    } else {
      this.boundsCenter.set(0, 0, 0);
      this.radius = 1;
    }
  }

  /** Load embedded `MSFT_lod` levels from a `GLTFLoader` result via {@link modelLevels}. */
  static async fromGltf(gltf: LoadedGltf, opts: ModelLevelSwitcherOptions = {}): Promise<ModelLevelSwitcher> {
    const entries = await modelLevels(gltf);
    return new ModelLevelSwitcher(entries, opts, gltf.scene);
  }

  /** Active visible LOD index (`-1` when culled, `0` for full detail, `1..maxLevel` for coarser levels). */
  get level(): number {
    return this.currentLevel;
  }

  /** Active shadow LOD index (always `>= level` when visible). */
  get shadowLevel(): number {
    return this.currentShadowLevel;
  }

  /** Coarsest level index available across managed slots (`0` if no coarser levels exist). */
  get maxLevel(): number {
    return this.maxLevels;
  }

  /** Number of meshes managed by this switcher. */
  get slotCount(): number {
    return this.slots.length;
  }

  /** Apply an explicit LOD index (`-1` hides meshes; values clamp to `[0, maxLevel]`). */
  setLevel(level: number): void {
    const clamped = level < 0 ? -1 : Math.min(this.maxLevels, level | 0);
    const shadow = clamped < 0 ? -1 : Math.min(this.maxLevels, Math.max(clamped, clamped + this.shadowBias));
    this.currentLevel = clamped;
    this.currentShadowLevel = shadow;
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (clamped < 0) {
        slot.mesh.visible = false;
        if (slot.shadowMesh) slot.shadowMesh.visible = false;
        continue;
      }
      slot.mesh.visible = true;
      slot.mesh.geometry = slot.levels[Math.min(clamped, slot.maxLevel)];
      if (slot.shadowMesh) {
        slot.shadowMesh.visible = true;
        slot.shadowMesh.geometry = slot.levels[Math.min(shadow, slot.maxLevel)];
      }
    }
  }

  /**
   * Choose and apply the level matching `camera` at `viewportHeightPx`. Zero allocations per call.
   * Returns the active level index (`-1` when culled, `0..maxLevel` otherwise).
   */
  update(camera: THREE.Camera, viewportHeightPx: number): number {
    if (this.disposed || this.slots.length === 0 || !this.root) return this.currentLevel;
    this.root.updateMatrixWorld(false);
    this.worldCenter.copy(this.boundsCenter).applyMatrix4(this.root.matrixWorld);
    camera.getWorldPosition(this.camPos);

    // Account for uniform/max axis scale on the root object.
    const e = this.root.matrixWorld.elements;
    const sx = Math.hypot(e[0], e[1], e[2]);
    const sy = Math.hypot(e[4], e[5], e[6]);
    const sz = Math.hypot(e[8], e[9], e[10]);
    const worldRadius = this.radius * Math.max(sx, sy, sz, 1e-4);

    const dist = this.camPos.distanceTo(this.worldCenter);
    const focalY = cameraFocalY(camera, viewportHeightPx);
    const px = projectedScreenDiameter(worldRadius, dist, focalY);
    const next = selectLodIndex(px, this.thresholds, this.cullPx, this.currentLevel, this.hysteresis);
    if (next !== this.currentLevel) this.setLevel(next);
    return this.currentLevel;
  }

  /** Restore every managed mesh (and paired shadow mesh) to full detail (`L0`) and visible state. */
  reset(): void {
    this.setLevel(0);
  }

  /** Restore `L0` cleanly without disposing geometries owned by the loaded GLTF. */
  dispose(): void {
    if (this.disposed) return;
    this.reset();
    this.disposed = true;
  }
}
