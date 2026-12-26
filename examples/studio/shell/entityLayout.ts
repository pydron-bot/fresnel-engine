import { Euler, Quaternion } from 'three';
import type { SnapPose } from '../../../tools/editor/surfaceSnap';
import type { EntitiesEdit } from 'fresnel-engine/experimental';
import { flatPatch, stride } from '../../../src/experimental/landscape';
import { box, type SceneDocument, type Triple } from '../../../src/experimental/scene';
import type { ResolvedEntities } from 'fresnel-engine/experimental';
import { block, carAt, type Drive, type Item } from './document';

/** Leave inherited fields inherited, including headings expressed as equivalent whole turns. */
export function setSurfacePose(doc: EntitiesEdit, pose: SnapPose, parent: string | null) {
  const { id, rotation, position } = pose;
  if (!doc.has(id, 'transform')) doc.addComponent(id, 'transform');
  const xyz = position.toArray();
  if (parent === null) xyz[1] += 0.5;
  const before = doc.field(id, 'transform.position').value as number[];
  if (xyz.some((v, i) => Math.abs(v - before[i]) > 1e-8)) doc.set(id, 'transform.position', xyz);
  const euler = new Euler().setFromQuaternion(rotation, 'YXZ');
  for (const [field, radians] of [['yaw', euler.y], ['pitch', euler.x], ['roll', euler.z]] as const) {
    const key = field === 'yaw' ? 'transform.yaw' : 'tilt.' + field;
    const value = radians * 180 / Math.PI;
    if (field !== 'yaw' && !doc.has(id, 'tilt')) {
      if (Math.abs(value) < 1e-8) continue;
      doc.addComponent(id, 'tilt');
    }
    const old = Number(doc.field(id, key).value);
    if (Math.abs(Math.sin((old - value) * Math.PI / 360)) > 1e-8) doc.set(id, key, value);
  }
}

/** A transient scene for both the viewport and Play. Only the component data goes into the project. */
export function entityLayout(resolved: ResolvedEntities, graphs?: ReadonlyMap<string, unknown>): SceneDocument {
  const nodes: Item[] = [];
  // Everything that walks with a guard. Solid cover there would leave a wall where the guard first stood.
  const carried = new Set<string | null>();
  for (const { path, parent, name, components: c } of resolved.entities) {
    const position = (c.transform?.position as Triple | undefined) ?? [0, 0, 0];
    const angle = (key: string) => (Number((key === 'yaw' ? c.transform : c.tilt)?.[key] ?? 0) * Math.PI) / 180;
    const root: Item = {
      ...box(path),
      parent,
      name,
      position: [...position],
      group: true,
      rotation: new Quaternion().setFromEuler(new Euler(angle('pitch'), angle('yaw'), angle('roll'), 'YXZ')).toArray(),
    };
    // A zero-height root rests on the work surface. Children stay in parent space.
    if (parent === null) root.position[1] -= 0.5;
    nodes.push(root);
    if (c.guard || carried.has(parent)) carried.add(path);
    const paint = String(c.paint?.color ?? '#a4b5c6');
    const parts: Item[] = [];
    if (c.guard) {
      root.guard = c.guard as unknown as Item['guard'];
      if (!c.prop?.model) {
        const navy = '#203752';
        parts.push(
          block('Jacket', [0, 1.03, 0], [.53, .65, .36], c.paint ? paint : '#207388'),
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
      }
    }
    if (c.behavior?.barrier && c.block) root.barrier = c.block.size as Triple;
    else if (c.behavior && c.block && parent === null && !angle('pitch') && !angle('roll'))
      root.platform = c.block.size as Triple;
    if (c.pickup) root.pickup={key:String(c.pickup.key),radius:Number(c.pickup.radius)};
    if (c.walker?.graph) root.person = graphs?.get(String(c.walker.graph)) as Item['person'];
    if (c.prop?.model) {
      const prop = block('Model', [0, 0, 0], [1, 1, 1], paint);
      prop.model = String(c.prop.model);
      prop.seat = !!c.prop.seat;
      parts.push(prop);
    }
    if (c.vehicle) {
      root.drive = { preset: c.vehicle.preset as Drive['preset'], grip: Number(c.vehicle.grip) };
      parts.push(...carAt([0, 0, 0]).slice(1));
      parts.push(
        block('Rear trim', [0, 0.48, 2.065], [1.7, 0.13, 0.06], '#182438'),
        block('Plate', [0, 0.55, 2.11], [0.45, 0.15, 0.025], '#eef4e4'),
        block('Rear bumper', [0, 0.31, 2.06], [1.82, 0.1, 0.09], '#182438'),
      );
      for (const side of [-1, 1]) {
        parts.push(block('Mirror', [side * 0.96, 0.91, -0.86], [0.23, 0.13, 0.21], '#19283b'));
        if (c.equipment?.bar === 'patrol')
          parts.push(block('Patrol stripe', [side * 0.934, 0.66, 0.04], [0.02, 0.19, 1.8], '#edf6ff'));
      }
      if (c.vehicle.wing) {
        for (const side of [-1, 1])
          parts.push(block('Stay', [side * 0.56, 0.99, 1.8], [0.08, 0.32, 0.1], '#17233a'));
        parts.push(block('Wing', [0, 1.17, 1.8], [2.02, 0.1, 0.34], paint));
      }
    }
    if (c.block) {
      const size = c.block.size as Triple;
      const part = block('Block', [0, size[1] / 2, 0], [...size], paint);
      if (c.block.solid && !c.behavior && !carried.has(path) && !c.vehicle)
        part.collider = { size: [1, 1, 1], offset: [0, 0, 0] };
      parts.push(part);
    }
    if (c.equipment) {
      const y = c.vehicle ? 1.36 : 0.08;
      if (c.equipment.bar !== 'off') {
        parts.push(block('Bar mount', [0, y, 0], [1.48, 0.12, 0.36], '#182438'));
        for (const side of [-1, 1])
          parts.push(
            block(
              'Beacon',
              [side * 0.41, y + 0.15, 0],
              [0.62, 0.19, 0.32],
              c.equipment.bar === 'amber' ? '#ffad10' : side > 0 ? '#138aff' : '#ff2030',
            ),
          );
      }
      if (c.equipment.guard)
        parts.push(block('Guard', [0, 0.52, c.vehicle ? -2.17 : -0.4], [0.95, 0.38, 0.16], '#263141'));
    }
    for (const [index, part] of parts.entries()) {
      part.id = path + '#' + index;
      part.parent = path;
      part.visualOf = path;
      if (['Body', 'Roof', 'Wing', 'Block'].includes(part.name ?? '')) {
        part.surface.color = paint;
        part.surface.roughness = c.paint?.finish === 'gloss' ? 0.12 : c.paint?.finish === 'matt' ? 0.94 : 0.48;
      }
      nodes.push(part);
    }
  }
  // The neutral apron and its edge bands use the existing terrain mesh.
  const terrain = flatPatch();
  const park = resolved.entities.some((e) => e.components.walker?.path);
  for (let i = 0; i < terrain.paint.length; i++) {
    const x = Math.abs((i % stride) - Math.floor(stride / 2));
    if (park) {
      const z = Math.floor(i / stride) - Math.floor(stride / 2);
      const grass = Math.sin(i * 13.1) + Math.cos(x * 0.72 + z * 0.5) > 0;
      terrain.paint[i] =
        x <= 2 || (Math.abs(z + 1) <= 1 && x < 15) ? 0xb69c7b : x === 3 ? 0x967e5e : grass ? 0x608448 : 0x557943;
      continue;
    }
    terrain.paint[i] = x === 10 ? 0x7c5e25 : x < 10 ? 0x151c26 : 0x283640;
  }
  return { version: 1, nodes, terrain };
}
