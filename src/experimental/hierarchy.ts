import { Matrix4, Vector3, Quaternion, Box3 } from 'three';
import type { SceneDocument, SceneNode } from './scene';
import { CollisionWorld } from '../physics/collision';

export function worldMatrix(scene: SceneDocument, id: string | null) {
  const nodes = new Map(scene.nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const result = new Matrix4();
  while (id !== null) {
    const n: SceneNode | undefined = nodes.get(id);
    if (!n || seen.has(id)) throw Error('Invalid hierarchy');
    seen.add(id);
    result.premultiply(
      new Matrix4().compose(new Vector3(...n.position), new Quaternion(...n.rotation), new Vector3(...n.scale)),
    );
    id = n.parent;
  }
  return result;
}

/** If an ancestor is selected, its descendants already move with it. */
export function selectionRoots(doc: SceneDocument, ids: ReadonlySet<string>) {
  const parents = new Map(doc.nodes.map((n) => [n.id, n.parent]));
  return doc.nodes.filter((n) => {
    if (!ids.has(n.id)) return false;
    for (let p = n.parent; p !== null; p = parents.get(p) ?? null) if (ids.has(p)) return false;
    return true;
  });
}
export function reparent(doc: SceneDocument, ids: ReadonlySet<string>, parent: string | null) {
  const roots = selectionRoots(doc, ids);
  const parents = new Map(doc.nodes.map((n) => [n.id, n.parent]));
  for (let p = parent; p !== null; p = parents.get(p) ?? null)
    if (ids.has(p)) throw Error('Cannot parent a node to its own subtree');
  const target = worldMatrix(doc, parent);
  if (Math.abs(target.determinant()) < 1e-12) throw Error('Parent scale too small');
  target.invert();
  const changes = roots.map((n) => {
    const local = target.clone().multiply(worldMatrix(doc, n.id));
    const position = new Vector3(),
      rotation = new Quaternion(),
      scale = new Vector3();
    local.decompose(position, rotation, scale);
    const check = new Matrix4().compose(position, rotation, scale);
    if (
      check.elements.some(
        (x, i) => !Number.isFinite(x) || Math.abs(local.elements[i] - x) > 1e-6 * Math.max(1, Math.abs(x)),
      )
    )
      throw Error('Reparenting would shear the object. Use uniform parent scale.');
    return { n, position, rotation, scale };
  });
  for (const { n, position, rotation, scale } of changes) {
    n.parent = parent;
    position.toArray(n.position);
    rotation.toArray(n.rotation);
    scale.toArray(n.scale);
  }
}
export function deleteSelection(doc: SceneDocument, ids: ReadonlySet<string>) {
  const children = new Map<string, string[]>();
  for (const n of doc.nodes)
    if (n.parent !== null) {
      if (!children.has(n.parent)) children.set(n.parent, []);
      children.get(n.parent)!.push(n.id);
    }
  const removed = new Set(ids);
  for (const id of removed) for (const child of children.get(id) ?? []) removed.add(child);
  doc.nodes = doc.nodes.filter((n) => !removed.has(n.id));
}
export function collisionScene(doc: SceneDocument) {
  const world = new CollisionWorld();
  const bounds = new Map<string, Box3>();
  for (const n of doc.nodes) {
    if (!n.collider) continue;
    const box = new Box3()
      .setFromCenterAndSize(new Vector3(...n.collider.offset), new Vector3(...n.collider.size))
      .applyMatrix4(worldMatrix(doc, n.id));
    const { min, max } = box;
    // Limit spatial hash work for accidentally huge authored boxes.
    if (
      [...min.toArray(), ...max.toArray()].some((v) => !Number.isFinite(v) || Math.abs(v) > 1e7) ||
      max.x - min.x > 1024 ||
      max.z - min.z > 1024
    )
      throw Error('Collider exceeds editor bounds');
    world.addBox(n.id, min.x, min.z, max.x, max.z, 'solid', max.y - min.y, min.y);
    bounds.set(n.id, box);
  }
  return { world, bounds };
}
