import { flatPatch, stride } from '../../../src/experimental/landscape';
import { box, type SceneDocument, type Triple } from '../../../src/experimental/scene';
import type { ResolvedEntities } from 'fresnel-engine/experimental';
import { block, carAt, type Drive, type Item } from './document';

/** A transient scene for both the viewport and Play. Only the component data goes into the project. */
export function entityLayout(resolved: ResolvedEntities, graphs?: ReadonlyMap<string, unknown>): SceneDocument {
  const nodes: Item[] = [];
  for (const { path, parent, name, components: c } of resolved.entities) {
    const position = (c.transform?.position as Triple | undefined) ?? [0, 0, 0];
    const angle = (Number(c.transform?.yaw ?? 0) * Math.PI) / 360;
    const root: Item = {
      ...box(path),
      parent,
      name,
      position: [...position],
      group: true,
      rotation: [0, Math.sin(angle), 0, Math.cos(angle)],
    };
    // A zero-height root rests on the work surface. Children stay in parent space.
    if (parent === null) root.position[1] -= 0.5;
    nodes.push(root);
    const paint = String(c.paint?.color ?? '#a4b5c6');
    const parts: Item[] = [];
    if (c.behavior?.barrier && c.block)root.barrier=c.block.size as Triple;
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
      parts.push(block('Block', [0, size[1] / 2, 0], [...size], paint));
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
