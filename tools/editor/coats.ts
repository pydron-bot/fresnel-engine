import { chartMeters, useMaps, phonePictures } from './finishMaps';
import * as T from 'three/webgpu';
import { createShelfMaterial } from '../../src/experimental/materialsShelf/shelfMaterial';
import { attachSubsurface } from '../../src/experimental/subsurface/sss';
import type { Coat } from '../../src/experimental/materialsShelf/coats';

const directions = ['Right', 'Left', 'Top', 'Bottom', 'Front', 'Back'];
type Slot = { part: string; label: string; mesh: T.Mesh; index: number };
/** Paths stop at child scene nodes. GLB instances can share materials, never the assignment. */
export function materialSlots(root: T.Object3D) {
  const slots: Slot[] = [];
  function visit(o: T.Object3D, path: string) {
    if (o !== root && o.userData.node) return;
    if (o instanceof T.Mesh) {
      const box = o === root && o.geometry instanceof T.BoxGeometry;
      const count = box ? 6 : Array.isArray(o.material) ? o.material.length : 1;
      for (let index = 0; index < count; index++) {
        const label = box
          ? directions[index]
          : root.userData.prop
            ? root.children.length === 1
              ? 'Stone'
              : o === root.children[0]
                ? 'Trunk'
                : 'Crown'
            : (o.name || 'Mesh ' + path) + (count > 1 ? ' · ' + (index + 1) : '');
        slots.push({ part: path + ':' + index, label, mesh: o, index });
      }
    }
    o.children.forEach((child, i) => visit(child, path + '.' + i));
  }
  visit(root, '0');
  return slots;
}
export function finishMaterial(c: Coat, uvMeters = 0, phone = phonePictures()) {
  const maps = c.finish && useMaps(c.finish, phone);
  const handle = createShelfMaterial(c.recipe, {
    layers: c.layers,
    picture: c.finish && maps ? { finish: c.finish, textures: maps.textures, uvMeters } : undefined,
  });
  if (handle.recipe.sssMm.some((v) => v > 0))
    attachSubsurface(handle.material, { mode: 'lut', mfpMm: handle.recipe.sssMm });
  handle.material.name = handle.recipe.name;
  return {
    ...handle,
    dispose() {
      handle.dispose();
      maps?.dispose();
    },
  };
}
const releases = new WeakMap<T.Object3D, () => void>();
export function releaseCoats(root: T.Object3D) {
  releases.get(root)?.();
  releases.delete(root);
}
export function applyCoats(root: T.Object3D, coats?: Coat[]) {
  releaseCoats(root);
  if (!coats?.length || root.userData.standIn) return;
  const assignments = new Map(coats.map((c) => [c.part, c]));
  const originalParts = new Set(assignments.get('')?.original);
  const handles = new Map<Coat, Map<number, ReturnType<typeof finishMaterial>>>();
  const originals = new Map<T.Mesh, T.Material | T.Material[]>();
  for (const { mesh, index, part } of materialSlots(root)) {
    const c = assignments.get(part) ?? (originalParts.has(part) ? undefined : assignments.get(''));
    if (!c) continue;
    const meters = c.finish?.images && !root.userData.prop ? chartMeters(mesh.geometry) : 0;
    let byScale = handles.get(c);
    if (!byScale) handles.set(c, (byScale = new Map()));
    let handle = byScale.get(meters);
    if (!handle) {
      handle = finishMaterial(c, meters);
      byScale.set(meters, handle);
    }
    if (!originals.has(mesh)) {
      originals.set(mesh, mesh.material);
      if (Array.isArray(mesh.material)) mesh.material = mesh.material.slice();
      else if (
        mesh === root &&
        mesh.geometry instanceof T.BoxGeometry &&
        assignments.size > Number(assignments.has(''))
      )
        mesh.material = Array(6).fill(mesh.material);
    }
    if (Array.isArray(mesh.material)) mesh.material[index] = handle.material;
    else mesh.material = handle.material;
  }
  releases.set(root, () => {
    for (const [mesh, old] of originals) mesh.material = old;
    for (const group of handles.values()) for (const handle of group.values()) handle.dispose();
  });
  return (part: string, layers: Coat['layers']) => {
    const assignment = assignments.get(part);
    if (assignment) handles.get(assignment)?.forEach((h) => h.setLayers(layers));
  };
}
