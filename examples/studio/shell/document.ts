import { checkOutfit, type Outfit } from '../dress/outfit';
import { checkFigure, type GuardFigure } from '../guards/figure';
import { isUniform, type Uniform } from '../guards/styles';
import { checkSpots, type Spot } from './placeSound';
import { Box3, Matrix3, Matrix4, Vector3, type Mesh, type Object3D } from 'three';
import { groundAt } from '../../../src/experimental/landscape';
import { selectionRoots, worldMatrix } from '../../../src/experimental/hierarchy';
import { box, type SceneDocument, type SceneNode, type Triple } from '../../../src/experimental/scene';
import type { WorldProjectDocument } from '../../../src/experimental/projectPack';
import { tileAt, tileKey } from '../../../src/experimental/worldTiles';
import { HANDLING_GRIP_RANGE, tuneSpec } from '../../../src/physics/handlingTuning';
import { createVehicleState, stepVehicle, type VehicleControls } from '../../../src/physics/arcadeVehicle';
import { VEHICLE_SPECS } from '../../curbside-city/vehicles';

export type Layout = (SceneDocument | WorldProjectDocument) & { showWatch?: boolean; hud?: string; marks?: import('../decals/document').Marks; sea?: boolean; storm?: boolean; evening?: boolean };
export type Drive = { preset: keyof typeof VEHICLE_SPECS; grip: number };
export type Item = SceneNode & { outfit?: Outfit; figure?: GuardFigure; prize?: 'gold' | 'apple' | 'key' | 'model'; opensAt?: number; winText?: string; soundPoint?: Spot; watchStyle?: Uniform; patrolPath?: [number, number][]; effectRule?: import('../effects/rules').EffectRule; effect?: import('../../../src/experimental/effects/format').EffectFile; guard?: import('../guards/simulation').Guard; platform?: Triple; barrier?:Triple; behavior?:import('../behavior/document').Binding; pickup?:{key:string;radius:number}; person?:import('../motion/document').MotionFile; seat?:boolean; drive?: Drive; visualOf?: string; instance?: 'linked' | 'missing' };
export const nodes = (doc: Layout): Item[] => ('tiles' in doc ? doc.tiles.flatMap((t) => t.nodes) : doc.nodes);
/** What a component scene hands to Play. A saved scene or world has none of it, whatever its file says. */
const LIVE = ['guard', 'barrier', 'behavior', 'pickup', 'person', 'seat', 'visualOf', 'instance'] as const;
export function saved<T extends Layout>(doc: T): T {
  const all = nodes(doc);
  checkSpots(all, 'tiles' in doc);
  for (const n of all) for (const key of LIVE) delete n[key];
  // A saved pickup carries a choice of object, never an executable component.
  const parents = new Set(all.map(n => n.parent));
  for (const n of all) {
    if (n.outfit !== undefined) {
      if ('tiles' in doc || !(n.figure || n.model) || n.prize) throw Error('Dress requires a person in a scene.');
      checkOutfit(n.outfit);
    }
    if (n.figure !== undefined) {
      if ('tiles' in doc || !n.patrolPath) throw Error('Choose a figure on a scene guard.');
      checkFigure(n.figure);
    }
    const roles = [n.prize, n.opensAt, n.winText].filter(v => v !== undefined).length;
    if (!roles) continue;
    if ('tiles' in doc || roles !== 1 || n.parent !== null || parents.has(n.id) || n.prop || n.falling ||
        n.group || n.light || n.collider || n.soundPoint || n.drive || n.patrolPath || n.rule || n.effect)
      throw Error('Use a separate scene object without a collider for each collectible, gate or goal.');
    if (n.prize !== undefined) {
      if (!['gold', 'apple', 'key', 'model'].includes(n.prize) || !!n.model !== (n.prize === 'model'))
        throw Error('Choose a collectible or an imported model.');
      n.pickup = { key: n.id, radius: 1.25 };
    } else if (n.model) throw Error('Use Add object to place a gate or goal.');
    else if (n.opensAt !== undefined) {
      if (!Number.isInteger(n.opensAt) || n.opensAt < 1 || n.opensAt > 999)
        throw Error('Choose a whole number from 1 to 999 for the gate.');
      if (n.scale.some(v => v <= 0 || v > 20) || Math.abs(n.rotation[0]) + Math.abs(n.rotation[2]) > 1e-5)
        throw Error('Keep the gate upright and at most 20 metres across.');
      n.barrier = [...n.scale];
    } else if (typeof n.winText !== 'string' || !n.winText.trim() || n.winText.length > 64)
      throw Error('Write a finish message of 1 to 64 characters.');
  }
  if (all.filter(n => n.winText).length > 1) throw Error('Move the existing goal instead.');
  // Plain scenes store only the relative stops and a uniform key. Never trust runtime
  // components in a file. Rebuild the watch from bounded coordinates.
  const guards = new Set<string>();
  if (!('tiles' in doc)) {
    for (const n of all) {
      if (n.patrolPath === undefined) continue;
      const patrol = n.patrolPath;
      if (!n.group || n.parent !== null || !Array.isArray(patrol) || patrol.length > 16 ||
          patrol.some(p => !Array.isArray(p) || p.length !== 2 || !p.every(v => Number.isFinite(v) && Math.abs(v) <= 40)))
        throw Error('Use up to 16 ground stops on a top-level guard.');
      if (n.watchStyle !== undefined && !isUniform(n.watchStyle)) throw Error('Choose a night uniform from the list.');
      guards.add(n.id);
      n.guard = {
        ...(n.watchStyle && !n.figure && { uniform: n.watchStyle }),
        patrol, sight: 7, hearing: 3, speed: 1.6, angle: 100, memory: 3,
        notice: 'watch', lost: 'return', catch: 'signal',
      };
    }
    for (const n of all) if (n.parent && guards.has(n.parent)) n.visualOf = n.parent;
  }
  return doc;
}
export const kitItem = (n: Item) => n.prize !== undefined || n.opensAt !== undefined || n.winText !== undefined;

/** The explicit goal takes priority over the older course marker. The highest threshold
 * also applies when somebody walks around a gate instead of through it. */
export function goalOf(all: Item[]) {
  const end = all.find(n => n.winText) ?? all.find(n => n.parent === null && n.name === 'Finish' && !kitItem(n));
  if (!end) return;
  const required = all.reduce((max, n) => Math.max(max, n.opensAt ?? 0), 0);
  return { ...end, required: Math.min(required, all.filter(n => n.prize).length) };
}
export const uid = () => crypto.randomUUID();
export const label = (n: SceneNode) => n.name ?? n.id;
export function spec(drive: Drive) {
  const [min, max] = HANDLING_GRIP_RANGE;
  if (
    !Object.hasOwn(VEHICLE_SPECS, drive.preset) ||
    !Number.isFinite(drive.grip) ||
    drive.grip < min ||
    drive.grip > max
  )
    throw Error('Choose a vehicle and a valid grip.');
  return tuneSpec(VEHICLE_SPECS[drive.preset], drive);
}

/** Both manual and repeatable cornering runs advance the same fixed-step simulation. */
export class DriveTest {
  readonly state;
  readonly tuning;
  ticks = 0;
  constructor(car: Item, heading: number) {
    this.state = createVehicleState(car.position[0], car.position[2], heading);
    this.tuning = spec(car.drive!);
  }
  step(controls?: VehicleControls) {
    stepVehicle(
      this.state,
      controls ?? { throttle: 1, steer: this.ticks >= 42 ? 0.95 : 0, handbrake: false },
      this.tuning,
      1 / 60,
    );
    this.ticks++;
  }
}

/** Repartition by the root after a move. A child never moves into another tile by itself. */
export function setNodes(doc: Layout, list: Item[]) {
  if (!('tiles' in doc)) {
    doc.nodes = list;
    return;
  }
  const tiles = new Map(doc.tiles.map((t) => [tileKey(t.x, t.z), t]));
  const byId = new Map(list.map((n) => [n.id, n]));
  const groups = new Map(doc.tiles.map((t) => [t, [] as Item[]]));
  for (const n of list) {
    let root = n;
    while (root.parent !== null) root = byId.get(root.parent)!;
    const tile = tiles.get(tileKey(...tileAt(root.position[0], root.position[2])));
    if (!tile) throw Error('Move inside the world. That tile does not exist.');
    groups.get(tile)!.push(n);
  }
  for (const [t, items] of groups) t.nodes = items;
}
export function roots(doc: Layout, ids: Set<string>): Item[] {
  return selectionRoots({ version: 1, nodes: nodes(doc) }, ids);
}
export function movedPositions(doc: Layout, ids: Set<string>, x: number, z: number) {
  const scene = { version: 1 as const, nodes: nodes(doc) };
  const transforms = new Map<string, Matrix3>();
  return selectionRoots(scene, ids).map((n) => {
    const delta = new Vector3(x, 0, z);
    if (n.parent !== null) {
      let inverse = transforms.get(n.parent);
      if (!inverse) {
        // Translate a direction, not a point. A scaled ancestor changes the length too.
        inverse = new Matrix3().setFromMatrix4(worldMatrix(scene, n.parent)).invert();
        transforms.set(n.parent, inverse);
      }
      delta.applyMatrix3(inverse);
    }
    const position = delta.add(new Vector3(...n.position)).toArray().map((v) => +v.toFixed(4)) as Triple;
    return { n, position };
  });
}

/** The old origin can sit inside another object, including the starter finish gate.
 * Keep the origin when free. Check nearby ground before falling back to manual adjustment. */
export function initialModelPosition(
  doc: SceneDocument, bounds: Box3, occupied: Box3[], near?: [number, number],
): Triple {
  const size = bounds.getSize(new Vector3());
  const center = bounds.getCenter(new Vector3());
  const delta = new Vector3();
  const test = new Box3();
  const stride = (width: number) => Math.max(1, width + .5);
  const offset = (i: number) => (i % 2 ? 1 : -1) * Math.ceil(i / 2);
  const [sx, sz] = doc.spawn ?? [0, 5];
  // Keep the familiar row when adding library models at the origin. For a
  // requested spot try the closest free footprint in any direction.
  const [cx, cz] = near ?? [0, 0];
  const candidates: [number, number][] = [];
  for (let row = 0; row <= 80; row++) {
    const z = cz + offset(row) * stride(size.z);
    if (Math.abs(z) + size.z / 2 > 20 && size.z <= 40) continue;
    for (let col = 0; col <= 80; col++) {
      const x = cx + offset(col) * stride(size.x);
      if (Math.abs(x) + size.x / 2 > 20 && size.x <= 40) continue;
      candidates.push([x, z]);
    }
  }
  const distance = ([x, z]: [number, number]) => (x - cx) ** 2 + (z - cz) ** 2;
  if (near) candidates.sort((a, b) => distance(a) - distance(b));
  for (const [x, z] of candidates) {
    delta.set(x - center.x, groundAt(doc.terrain, x, z) - bounds.min.y, z - center.z);
    test.copy(bounds).translate(delta).expandByScalar(.1);
    if (test.min.x <= sx + .5 && test.max.x >= sx - .5 && test.min.z <= sz + .5 && test.max.z >= sz - .5) continue;
    if (!occupied.some(b => b.max.y > test.min.y + .2 && b.min.x <= test.max.x && b.max.x >= test.min.x &&
        b.min.z <= test.max.z && b.max.z >= test.min.z)) return delta.toArray();
  }
  return [-center.x, groundAt(doc.terrain, 0, 0) - bounds.min.y, -center.z];
}

/** Update parent transforms before measuring objects in a newly mounted view. */
export function boundsOf(root: Object3D, objects: Object3D[]) {
  root.updateMatrixWorld();
  const box = new Box3();
  for (const o of objects) box.expandByObject(o);
  return box;
}
// Box3.expandByObject makes a world-aligned box around every child, including
// hidden LODs. Keep a single selection in its own axes until the helper is drawn.
// Several unrelated selections share world axes. Preserve nested non-uniform scale.
export function selectionBounds(root: Object3D, objects: Object3D[]) {
  root.updateMatrixWorld();
  const frame = objects.length === 1 ? objects[0].matrixWorld.clone() : new Matrix4();
  const box = new Box3(), scratch = new Box3();
  function include(node: Object3D, transform: Matrix4) {
    if (!node.visible) return;
    const mesh = node as Mesh & { boundingBox?: Box3 | null; computeBoundingBox?(): void };
    if (mesh.geometry) {
      // Instanced and skinned meshes have per-object bounds.
      const source = mesh.boundingBox !== undefined ? mesh : mesh.geometry;
      if (!source.boundingBox) source.computeBoundingBox?.();
      if (source.boundingBox) box.union(scratch.copy(source.boundingBox).applyMatrix4(transform));
    }
    for (const child of node.children) include(child, new Matrix4().multiplyMatrices(transform, child.matrix));
  }
  for (const object of objects) include(object, objects.length === 1 ? new Matrix4() : object.matrixWorld);
  if (!box.isEmpty()) {
    const scale = new Vector3().setFromMatrixScale(frame);
    box.expandByVector(new Vector3().setScalar(0.06).divide(scale.max(new Vector3().setScalar(1e-6))));
  }
  return { frame, box };
}
export function subtree(doc: Layout, ids: Set<string>) {
  const all = nodes(doc);
  const children = new Map<string, string[]>();
  for (const n of all)
    if (n.parent !== null) {
      if (!children.has(n.parent)) children.set(n.parent, []);
      children.get(n.parent)!.push(n.id);
    }
  const found = new Set(ids);
  for (const id of found) for (const child of children.get(id) ?? []) found.add(child);
  return all.filter((n) => found.has(n.id));
}
export function duplicate(doc: Layout, ids: Set<string>, offset = 0.6) {
  return paste(doc, subtree(doc, ids), offset);
}
export function paste(doc: Layout, group: Item[], offset = 0.6) {
  group = group.filter(n => !n.winText);
  if (!group.length) return [];
  const existing = new Set(nodes(doc).map(n => n.id));
  const chosen: string[] = [];
  const keys = new Map(group.map((n) => [n.id, uid()]));
  const copies = structuredClone(group);
  for (const n of copies) {
    n.id = keys.get(n.id)!;
    if (n.parent !== null && keys.has(n.parent)) n.parent = keys.get(n.parent)!;
    else {
      if (n.parent !== null && !existing.has(n.parent)) throw Error('The original parent was removed. Copy the group again.');
      chosen.push(n.id);
      n.position[0] += offset;
      n.name = label(n).slice(0, 58) + ' copy';
    }
  }
  setNodes(doc, [...nodes(doc), ...copies]);
  return chosen;
}
export function reorder(doc: Layout, ids: Set<string>, direction: number) {
  for (const part of 'tiles' in doc ? doc.tiles : [doc]) {
    const list = part.nodes;
    const siblings = new Map<string | null, number[]>();
    list.forEach((n, i) => {
      if (!siblings.has(n.parent)) siblings.set(n.parent, []);
      siblings.get(n.parent)!.push(i);
    });
    for (const indexes of siblings.values()) {
      if (direction > 0) indexes.reverse();
      for (let i = 1; i < indexes.length; i++) {
        const a = indexes[i],
          b = indexes[i - 1];
        if (ids.has(list[a].id) && !ids.has(list[b].id)) [list[a], list[b]] = [list[b], list[a]];
      }
    }
  }
}

export function block(name: string, position: Triple, scale: Triple, color: string): Item {
  const n = box(uid());
  n.name = name;
  n.position = position;
  n.scale = scale;
  n.surface.color = color;
  return n;
}
export function uniform(paint = '#207388') {
  const parts: Item[] = [];
  const navy = '#203752';
  parts.push(
    block('Jacket', [0, 1.03, 0], [.53, .65, .36], paint),
    block('Belt', [0, .8, 0], [.56, .12, .39], navy),
    block('Head', [0, 1.55, 0], [.39, .4, .37], '#c28560'),
    block('Visor', [0, 1.59, .18], [.42, .13, .08], navy),
    block('Cap', [0, 1.78, .04], [.45, .13, .52], navy),
    block('Badge', [0, 1.22, .19], [.43, .075, .025], '#ffd058'),
  );
  for (const side of [-1, 1]) {
    parts.push(block('Boot', [side * .145, .36, 0], [.23, .72, .28], navy));
    parts.push(block('Sleeve', [side * .34, 1.01, .05], [.14, .56, .24], '#2e5263'));
  }
  return parts;
}
export function guardAt(position: Triple): Item[] {
  const guard: Item = { ...box(uid()), name: 'Guard', position, group: true, patrolPath: [] };
  return [guard, ...uniform().map(part => ({ ...part, parent: guard.id }))];
}

export function carAt(position: Triple) {
  const car: Item = { ...box(uid()), name: 'Rally car', position, group: true, drive: { preset: 'sedan', grip: 1 } };
  const parts = [
    block('Body', [0, 0.55, 0], [1.86, 0.56, 4.1], '#fe643a'),
    block('Glazing', [0, 0.99, 0.08], [1.64, 0.48, 2.22], '#233851'),
    block('Roof', [0, 1.25, 0.12], [1.66, 0.1, 2.14], '#ffc157'),
    block('Splitter', [0, 0.3, -2.05], [1.84, 0.12, 0.14], '#182438'),
  ];
  for (const side of [-1, 1]) {
    parts.push(
      block('Headlamp', [side * 0.61, 0.64, -2.06], [0.46, 0.16, 0.04], '#fff2ca'),
      block('Tail lamp', [side * 0.6, 0.67, 2.06], [0.52, 0.13, 0.05], '#a61230'),
    );
    for (const z of [-1.31, 1.27]) {
      parts.push(
        block('Tire', [side * 0.91, 0.34, z], [0.25, 0.68, 0.7], '#1c2535'),
        block('Hub', [side * 1.04, 0.34, z], [0.03, 0.34, 0.34], '#afc6cc'),
      );
    }
  }
  return [car, ...parts.map((n) => ({ ...n, parent: car.id }))];
}
export function provingGround(): SceneDocument {
  const list = carAt([0, -0.44, 4]);
  list.push(block('Test track', [0, -0.5, 0], [29, 0.09, 39], '#414f63'));
  for (const side of [-1, 1]) {
    list.push(block('Edge line', [side * 4, -0.44, 0], [0.12, 0.012, 39], '#ffc763'));
    for (let i = 0; i < 10; i++) {
      const z = i * 4 - 18;
      list.push(block('Kerb', [side * 4.28, -0.39, z], [0.38, 0.16, 4], i % 2 ? '#f05f48' : '#fff7db'));
      if (side === 1) list.push(block('Lane dash', [-1.85, -0.44, z], [0.12, 0.01, 2], '#ecf5fc'));
      const tree = block('Pine', [side * (15 + (i % 3)), -0.5, z], [2, 2 + (i % 3), 2], '#337870');
      tree.prop = 'pine';
      list.push(tree);
    }
  }
  return { version: 1, nodes: list };
}
