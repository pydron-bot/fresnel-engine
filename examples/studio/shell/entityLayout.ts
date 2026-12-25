import { box, type SceneDocument, type Triple } from '../../../src/experimental/scene';
import type { ResolvedEntities } from 'fresnel-engine/experimental';
import { block, carAt, type Drive, type Item } from './document';

/** A transient scene for both the viewport and Play. Only the component data goes into the project. */
export function entityLayout(resolved: ResolvedEntities): SceneDocument {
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
    nodes.push(root);
    const paint = String(c.paint?.color ?? '#a4b5c6');
    const parts: Item[] = [];
    if (c.vehicle) {
      root.drive = { preset: c.vehicle.preset as Drive['preset'], grip: Number(c.vehicle.grip) };
      parts.push(...carAt([0, 0, 0]).slice(1));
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
  return { version: 1, nodes };
}
