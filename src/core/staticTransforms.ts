/**
 * Opt-in static transform freezing helpers (`src/core/staticTransforms.ts`).
 *
 * Cuts Three.js `Object3D.updateMatrixWorld()` CPU traversal cost on scenes packed with static
 * buildings, roads, curbs, props, and scenery. Always safe and opt-in: skips `Camera`, `Light`,
 * `SkinnedMesh`, `Bone`, and any object marked `userData.dynamic === true` (or rejected by an
 * optional `shouldFreeze` predicate).
 */
import type * as THREE from 'three';

export interface FreezeStaticOptions {
  /** Skip freezing this object and its descendants when returning `false`. */
  shouldFreeze?: (obj: THREE.Object3D) => boolean;
  /** Also disable `matrixWorldAutoUpdate` (default `true` — skips per-frame hierarchy checks). */
  freezeWorldCheck?: boolean;
  /**
   * Only freeze `Mesh` / `Group` leaf nodes that are guaranteed static, leaving `InstancedMesh`
   * untouched unless explicitly enabled (default `false` so static `InstancedMesh` batches freeze too).
   */
  skipInstanced?: boolean;
}

export interface FreezeStaticStats {
  frozen: number;
  skipped: number;
}

function isAlwaysDynamic(obj: THREE.Object3D, skipInstanced: boolean): boolean {
  const anyObj = obj as THREE.Object3D & {
    isCamera?: boolean;
    isLight?: boolean;
    isSkinnedMesh?: boolean;
    isBone?: boolean;
    isInstancedMesh?: boolean;
  };
  if (anyObj.isCamera || anyObj.isLight || anyObj.isSkinnedMesh || anyObj.isBone) return true;
  if (skipInstanced && anyObj.isInstancedMesh) return true;
  if (obj.userData?.dynamic === true) return true;
  return false;
}

/**
 * Compute world matrices once for `root`'s static subtree and disable automatic per-frame
 * matrix recomputation (`matrixAutoUpdate = false`, and `matrixWorldAutoUpdate = false` when
 * `freezeWorldCheck !== false`). If any ancestor is dynamic, leaves that node unfrozen so child
 * world transforms stay exact.
 */
export function freezeStaticTransforms(
  root: THREE.Object3D,
  opts: FreezeStaticOptions = {},
): FreezeStaticStats {
  const freezeWorldCheck = opts.freezeWorldCheck ?? true;
  const skipInstanced = opts.skipInstanced ?? false;
  const shouldFreeze = opts.shouldFreeze;

  // Ensure local and world matrices are completely fresh before freezing.
  root.updateMatrixWorld(true);

  let frozen = 0;
  let skipped = 0;

  const visit = (obj: THREE.Object3D, parentDynamic: boolean): void => {
    const allowed = !shouldFreeze || shouldFreeze(obj);
    const dynamic = parentDynamic || !allowed || isAlwaysDynamic(obj, skipInstanced);

    if (dynamic) {
      skipped++;
      for (let i = 0; i < obj.children.length; i++) {
        visit(obj.children[i], true);
      }
      return;
    }

    obj.matrixAutoUpdate = false;
    if (freezeWorldCheck) obj.matrixWorldAutoUpdate = false;
    obj.matrixWorldNeedsUpdate = false;
    frozen++;

    for (let i = 0; i < obj.children.length; i++) {
      visit(obj.children[i], false);
    }
  };

  visit(root, false);
  return { frozen, skipped };
}

/** Re-enable automatic per-frame matrix updates on `root` and its descendants. */
export function thawStaticTransforms(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((obj) => {
    if (!obj.matrixAutoUpdate || !obj.matrixWorldAutoUpdate) {
      obj.matrixAutoUpdate = true;
      obj.matrixWorldAutoUpdate = true;
      obj.matrixWorldNeedsUpdate = true;
      count++;
    }
  });
  return count;
}

/** Manually push a single local transform edit through a frozen object and its static subtree. */
export function updateStaticTransform(obj: THREE.Object3D): void {
  obj.updateMatrix();
  if (obj.parent) {
    obj.matrixWorld.multiplyMatrices(obj.parent.matrixWorld, obj.matrix);
  } else {
    obj.matrixWorld.copy(obj.matrix);
  }
  obj.matrixWorldNeedsUpdate = false;
  const children = obj.children;
  for (let i = 0; i < children.length; i++) {
    updateStaticSubtree(children[i], obj.matrixWorld);
  }
}

function updateStaticSubtree(obj: THREE.Object3D, parentWorld: THREE.Matrix4): void {
  if (obj.matrixAutoUpdate) obj.updateMatrix();
  obj.matrixWorld.multiplyMatrices(parentWorld, obj.matrix);
  obj.matrixWorldNeedsUpdate = false;
  const children = obj.children;
  for (let i = 0; i < children.length; i++) {
    updateStaticSubtree(children[i], obj.matrixWorld);
  }
}

/** Count objects under `root` whose per-frame world matrix auto-update is currently frozen. */
export function countFrozenTransforms(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((obj) => {
    if (!obj.matrixAutoUpdate || !obj.matrixWorldAutoUpdate) count++;
  });
  return count;
}
