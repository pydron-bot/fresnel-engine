import { Vector3, type Box3, type PerspectiveCamera } from 'three';
import type { Item } from './document';

/** Kind aliases belong to the editor. Saved names stay exactly as typed. */
export function matches(item: Item, needle: string) {
  if (!needle) return true;
  const kinds = [
    item.light && 'light ' + item.light.kind,
    item.guard && 'guard person',
    item.person && 'person character',
    item.drive && 'vehicle car',
    item.prop,
    item.group && 'group',
    item.instance && 'prefab',
    item.model && 'model',
    item.effect && 'effect',
    'soundPoint' in item && item.soundPoint && 'sound',
    !item.light && !item.group && !item.model && !item.prop && 'box',
  ];
  return [item.name, item.id, ...kinds.filter(Boolean)].join(' ').toLowerCase().includes(needle);
}

/** Preserve the user's angle and distance when the object already fits.
 * Project all corners. A box behind the eye can project onto the middle of the canvas. */
export function inView(camera: PerspectiveCamera, box: Box3) {
  if (box.isEmpty()) return false;
  camera.updateMatrixWorld();
  const p = new Vector3();
  let left = 1,
    right = -1,
    bottom = 1,
    top = -1;
  for (const x of [box.min.x, box.max.x])
    for (const y of [box.min.y, box.max.y])
      for (const z of [box.min.z, box.max.z]) {
        p.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
        if (p.z >= -camera.near || p.z <= -camera.far) return false;
        p.applyMatrix4(camera.projectionMatrix);
        if (Math.abs(p.x) > 0.96 || Math.abs(p.y) > 0.96) return false;
        left = Math.min(left, p.x);
        right = Math.max(right, p.x);
        bottom = Math.min(bottom, p.y);
        top = Math.max(top, p.y);
      }
  return Math.max(right - left, top - bottom) >= 0.045;
}

type Change = { doc: string; from: string; to: string; before: string[]; after: string[] };

/** Selection is window-local. Project undo creates a fresh commit ID, so
 * match the document versions on both sides of the change in either direction. */
export class SelectionTrail {
  private changes: Change[] = [];
  record(change: Change) {
    if (!change.from || !change.to || change.from === change.to) return;
    this.changes.push(change);
    if (this.changes.length > 128) this.changes.shift();
  }
  recall(doc: string, from: string, to: string, redo: boolean) {
    for (let i = this.changes.length - 1; i >= 0; i--) {
      const c = this.changes[i];
      if (doc === c.doc && from === (redo ? c.from : c.to) && to === (redo ? c.to : c.from))
        return redo ? c.after : c.before;
    }
  }
}
