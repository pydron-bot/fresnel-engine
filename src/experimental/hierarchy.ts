import { Matrix4, Vector3, Quaternion, Box3 } from 'three';
import type { SceneDocument, SceneNode } from './scene';
import { CollisionWorld } from '../physics/collision';

/** One operation owns the index and transform cache. Never reuse them after an edit. */
function hierarchy(scene: SceneDocument) {
  const nodes = new Map<string, SceneNode>();
  for (const n of scene.nodes) {
    if (nodes.has(n.id)) throw Error('Duplicate node ID');
    nodes.set(n.id, n);
  }
  const matrices = new Map<string | null, Matrix4>([[null, new Matrix4()]]);
  const path: SceneNode[] = [];
  const position = new Vector3(),
    rotation = new Quaternion(),
    scale = new Vector3();
  function matrix(id: string | null): Matrix4 {
    // Follow parent references iteratively, including when a file lists children first.
    while (id !== null && !matrices.has(id)) {
      const n = nodes.get(id);
      if (!n || path.length >= nodes.size) throw Error('Invalid hierarchy');
      path.push(n);
      id = n.parent;
    }
    let result = matrices.get(id)!;
    while (path.length) {
      const n = path.pop()!;
      result = new Matrix4()
        .compose(position.fromArray(n.position), rotation.fromArray(n.rotation), scale.fromArray(n.scale))
        .premultiply(result);
      matrices.set(n.id, result);
    }
    return result;
  }
  function hasSelectedAncestor(parent: string | null, ids: ReadonlySet<string>) {
    let depth = 0;
    while (parent !== null) {
      const n = nodes.get(parent);
      if (!n || ++depth > nodes.size) throw Error('Invalid hierarchy');
      if (ids.has(parent)) return true;
      parent = n.parent;
    }
    return false;
  }
  function roots(ids: ReadonlySet<string>) {
    return scene.nodes.filter((n) => ids.has(n.id) && !hasSelectedAncestor(n.parent, ids));
  }
  return { matrix, roots, hasSelectedAncestor };
}

export function worldMatrix(scene: SceneDocument, id: string | null) {
  return hierarchy(scene).matrix(id);
}

/** If an ancestor is selected, its descendants already move with it. */
export function selectionRoots(doc: SceneDocument, ids: ReadonlySet<string>) {
  return hierarchy(doc).roots(ids);
}
export function reparent(doc: SceneDocument, ids: ReadonlySet<string>, parent: string | null) {
  const tree = hierarchy(doc);
  const roots = tree.roots(ids);
  if (tree.hasSelectedAncestor(parent, ids)) throw Error('Cannot parent a node to its own subtree');
  const target = tree.matrix(parent).clone();
  if (Math.abs(target.determinant()) < 1e-12) throw Error('Parent scale too small');
  target.invert();
  const changes = roots.map((n) => {
    const local = target.clone().multiply(tree.matrix(n.id));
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
  let tree: ReturnType<typeof hierarchy> | undefined;
  for (const n of doc.nodes) {
    if (!n.collider) continue;
    tree ??= hierarchy(doc);
    const box = new Box3()
      .setFromCenterAndSize(new Vector3(...n.collider.offset), new Vector3(...n.collider.size))
      .applyMatrix4(tree.matrix(n.id));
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

/** A detached world transform per node, built in a single pass for batch renderers. */
export function worldMatrices(doc: SceneDocument) {
  const tree = hierarchy(doc);
  return new Map(doc.nodes.map((n) => [n.id, tree.matrix(n.id)]));
}
