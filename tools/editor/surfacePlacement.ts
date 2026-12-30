import { canPick, pickIndex } from './picking';
import { Box3, FrontSide, Matrix4, type Ray, Vector3, type Object3D, type Mesh } from 'three';
import type { SceneNode } from '../../src/experimental/scene';
import { snapSurface, SurfaceIndex, type SnapShape, type SnapPose, type SnapBody } from './surfaceSnap';
import type { WorldDocument } from '../../src/experimental/worldTiles';

export type SurfaceItem = { node: SceneNode; object: Object3D };
function meshShape(object: Object3D, owner?: string, terrain = false): SnapShape | undefined {
  if (!(object as Mesh).isMesh) return;
  const geometry = (object as Mesh).geometry;
  if (!geometry.boundingBox || terrain) geometry.computeBoundingBox();
  if (!geometry.boundingBox || geometry.boundingBox.isEmpty()) return;
  const double = [(object as Mesh).material].flat().some((m) => m.side !== FrontSide);
  return {
    owner, geometry, bounds: geometry.boundingBox, matrix: object.matrixWorld.clone(), terrain, double,
    planted: geometry.userData.planted === true,
    indexedPick: !terrain && canPick(object as Mesh) ? pickIndex() : undefined,
  };
}

/** Freeze the mesh transforms for the gesture. Each subtree contributes exactly once. */
export function placement(items: SurfaceItem[], terrain: Object3D[], ids: string[]) {
  const byId = new Map(items.map((i) => [i.node.id, i]));
  const byObject = new Map(items.map((i) => [i.object, i.node]));
  const roots = new Map<string, SnapBody>();
  const targets: SnapShape[] = [];
  const selected = new Set(ids);
  for (const id of ids) {
    const o = byId.get(id)?.object;
    if (!o) throw Error('Select an object in view.');
    let ancestor = o.parent;
    while (ancestor && !selected.has(byObject.get(ancestor)?.id ?? '')) ancestor = ancestor.parent;
    if (ancestor) continue;
    o.updateWorldMatrix(true, false);
    roots.set(id, { id, world: o.matrixWorld.clone(), parent: o.parent?.matrixWorld.clone(), shapes: [] });
  }
  for (const { object, node } of items) {
    object.updateWorldMatrix(true, false);
    let owner: Object3D | null = object,
      body: SnapBody | undefined;
    while (owner && !body) {
      body = roots.get(byObject.get(owner)?.id ?? '');
      owner = owner.parent;
    }
    const shapes = body?.shapes ?? targets;
    if (node.collider) {
      const { size, offset } = node.collider;
      shapes.push({
        owner: node.id,
        matrix: object.matrixWorld.clone(),
        bounds: new Box3().setFromCenterAndSize(new Vector3(...offset), new Vector3(...size)),
      });
    }
    function include(o: Object3D) {
      if (!o.visible || (o !== object && byObject.has(o))) return;
      o.updateWorldMatrix(false, false);
      const part = meshShape(o, node.id);
      if (part) shapes.push(part);
      o.children.forEach(include);
    }
    include(object);
  }
  for (const o of terrain) {
    o.updateWorldMatrix(true, false);
    const s = meshShape(o, undefined, true);
    if (s) targets.push(s);
  }
  return { index: new SurfaceIndex(targets), bodies: [...roots.values()], byId };
}

/**
 * Place a fresh, unparented item by the centre of its base, including GLBs
 * authored with their origin away from the visible mesh. No temporary scene node.
 */
export function mountNew(index: SurfaceIndex, ray: Ray, node: SceneNode, grid: number, bounds?: Box3) {
  // Planted props are authored at their foot. The post and models supply full bounds.
  const box = bounds ?? new Box3(new Vector3(-0.01,0,-0.01), new Vector3(0.01,0.02,0.01));
  const centre = box.getCenter(new Vector3());
  const body: SnapBody = {
    id: node.id,
    world: new Matrix4(),
    shapes: [{ matrix: new Matrix4().makeTranslation(-centre.x, 0, -centre.z), bounds: box }],
  };
  // New assets have no previous support. A coincidental wall at the world
  // origin must never affect their initial rotation.
  index.rest.set(body, new Vector3(0, 1, 0));
  const [pose] = snapSurface(index, { bodies: [body], ray, grid, lean: true }).poses;
  pose.position.sub(centre.setY(0).applyQuaternion(pose.rotation));
  applyPoses([node], [pose]);
}

/** Only authored local pose fields change. Leave child transforms and link metadata in place. */
export function applyPoses(nodes: SceneNode[], poses: SnapPose[]) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const p of poses) {
    const node = byId.get(p.id);
    if (!node) throw Error('The selection changed. Try again.');
    node.position = p.position.toArray();
    node.rotation = p.rotation.toArray();
  }
}

export function placeAcrossTiles(doc: WorldDocument, poses: SnapPose[]) {
  return doc.transact(() => {
    for (const pose of poses) {
      const { id, position: p } = pose;
      const node = doc.node(id);
      if (!node) throw Error('Select a root in a loaded tile.');
      doc.move(id, p.x, p.y, p.z);
      node.rotation = pose.rotation.toArray();
    }
  });
}
