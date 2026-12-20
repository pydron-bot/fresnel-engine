import { Quaternion, Vector3 } from 'three';
import { box, type SceneNode, type Triple } from '../../src/experimental/scene';
import { worldGround, type WorldDocument } from '../../src/experimental/worldTiles';

const ground = (doc: WorldDocument, x: number, z: number) => worldGround((k) => doc.loaded(k), x, z);
function height(doc: WorldDocument, x: number, z: number) {
  const h = ground(doc, x, z);
  if (h === undefined) throw Error('Keep all objects on loaded terrain');
  return h;
}
function root(doc: WorldDocument, id: string) {
  const node = doc.node(id);
  if (!node) throw Error('Select an object in view');
  return node;
}
export const snap = (n: number, step: number) => (step > 0 ? Math.round(n / step) * step : n);

interface Change {
  turn?: number;
  factor?: number;
  dx?: number;
  dz?: number;
  lift?: number;
  collider?: SceneNode['collider'] | null;
}
/** One atomic edit. WorldDocument.move records the tile before any other root fields change.
 * Child transforms stay local. Each root preserves its clearance over the underlying terrain. */
export function transform(doc: WorldDocument, ids: string[], change: Change) {
  const { turn = 0, factor = 1, dx = 0, dz = 0, lift = 0, collider } = change;
  if (![turn, factor, dx, dz, lift].every(Number.isFinite) || factor <= 0) throw Error('Invalid transform');
  if (
    collider &&
    (!collider.size.every((n) => Number.isFinite(n) && n > 0) || !collider.offset.every(Number.isFinite))
  )
    throw Error('Enter a positive size and a finite offset for each axis');
  const roots = ids.map((id) => root(doc, id));
  const cx = roots.reduce((sum, n) => sum + n.position[0], 0) / roots.length;
  const cz = roots.reduce((sum, n) => sum + n.position[2], 0) / roots.length;
  const rotation = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn);
  return doc.transact(() => {
    for (const n of roots) {
      const [x, y, z] = n.position;
      const rel = new Vector3(x - cx, 0, z - cz).applyQuaternion(rotation).multiplyScalar(factor);
      const pivot = !!turn || factor !== 1;
      const nx = (pivot ? cx + rel.x : x) + dx,
        nz = (pivot ? cz + rel.z : z) + dz;
      const clear = y - height(doc, x, z);
      const ny = nx === x && nz === z && factor === 1 ? y + lift : height(doc, nx, nz) + clear * factor + lift;
      doc.move(n.id, nx, ny, nz);
      if (turn)
        n.rotation = rotation
          .clone()
          .multiply(new Quaternion(...n.rotation))
          .normalize()
          .toArray();
      if (factor !== 1) {
        const next = n.scale.map((s) => s * factor) as Triple;
        if (next.some((s) => s < 0.001 || s > 1000)) throw Error('Scale outside 0.001–1000');
        n.scale = next;
      }
      if (collider === null) delete n.collider;
      else if (collider) n.collider = structuredClone(collider);
    }
  });
}

/** Capture subtrees now, so repeated placement still works after the source tile unloads. */
export function captureGroup(doc: WorldDocument, ids: string[]) {
  const roots = ids.map((id) => root(doc, id));
  if (!roots.length) throw Error('Select at least one object');
  const [x, , z] = roots[0].position;
  const items = roots.map((r) => {
    const nodes = doc.loaded(doc.ownerOf(r.id)!)!.nodes;
    const children = new Map<string, SceneNode[]>();
    for (const n of nodes)
      if (n.parent !== null) {
        let list = children.get(n.parent);
        if (!list) children.set(n.parent, (list = []));
        list.push(n);
      }
    const tree = [r];
    for (const n of tree) tree.push(...(children.get(n.id) ?? []));
    const [px, py, pz] = r.position;
    return { tree: structuredClone(tree), dx: px - x, dz: pz - z, clear: py - height(doc, px, pz) };
  });
  return { x, z, items };
}
export type GroupStamp = ReturnType<typeof captureGroup>;
export function stampGroup(doc: WorldDocument, group: GroupStamp, x: number, z: number, uid: () => string) {
  const ids: string[] = [];
  const keys = doc.transact(() => {
    for (const { tree, dx, dz, clear } of group.items) {
      const names = new Map(tree.map((n) => [n.id, uid()]));
      const [r, ...children] = structuredClone(tree).map((n) => {
        n.id = names.get(n.id)!;
        if (n.parent !== null) n.parent = names.get(n.parent)!;
        return n;
      });
      r.position = [x + dx, height(doc, x + dx, z + dz) + clear, z + dz];
      doc.place(r, children);
      ids.push(r.id);
    }
  });
  return { keys, ids };
}

/** Seeded, area-uniform scatter. Never put two trunks at the same point, including
 * across seams. Identical placements use fresh IDs so stamps remain independent. */
export function grove(doc: WorldDocument, x: number, z: number, radius: number, seed: number, uid: () => string) {
  if (!Number.isFinite(radius) || radius < 0.5 || radius > 8) throw Error('Invalid brush size');
  const nearby: Triple[] = [];
  for (const t of doc.tiles.values())
    for (const n of t.nodes)
      if (!n.parent && Math.hypot(n.position[0] - x, n.position[2] - z) <= radius + 1.5) nearby.push(n.position);
  let state = seed | 0;
  const rand = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
  const target = Math.ceil(radius * radius * 0.7);
  let count = 0;
  const keys = doc.transact(() => {
    for (let i = 0; i < target * 8 && count < target; i++) {
      const a = rand() * 2 * Math.PI,
        d = radius * Math.sqrt(rand());
      const px = x + Math.cos(a) * d,
        pz = z + Math.sin(a) * d;
      const y = ground(doc, px, pz);
      if (y === undefined || nearby.some(([ox, , oz]) => Math.hypot(ox - px, oz - pz) < 1.5)) continue;
      const n = box(uid());
      n.name = 'Pine';
      n.prop = 'pine';
      n.position = [px, y, pz];
      const size = 0.65 + 0.7 * rand();
      n.scale = [size, size, size];
      const yaw = rand() * Math.PI;
      n.rotation = [0, Math.sin(yaw), 0, Math.cos(yaw)];
      n.surface.color = ['#27634b', '#245a46', '#387057'][Math.floor(rand() * 3)];
      doc.place(n);
      nearby.push(n.position);
      count++;
    }
  });
  return { keys, count };
}
