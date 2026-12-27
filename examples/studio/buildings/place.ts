import type { WorldProjectDocument } from '../../../src/experimental/projectPack';
import { groundAt } from '../../../src/experimental/landscape';
import { tileAt, tileSize } from '../../../src/experimental/worldTiles';
import type { Triple } from '../../../src/experimental/scene';
import type { Recipe } from './asset';

/** First try a street facing the spawn, then more distant rows. Only the
 * origin must be in the world, just like a model moved with the gizmo. */
export function lot(world: WorldProjectDocument, r: Recipe): Triple {
  const [cx, cz] = world.spawn;
  const w = r.width + (r.kind === 'factory' ? 38 : 3),
    d = r.depth + 5;
  const objects = world.tiles.flatMap((t) => t.nodes).filter((n) => n.model && !n.parent);
  let fallback: Triple | undefined;
  const rings = 1 + Math.ceil(Math.sqrt(objects.length + 1));
  for (let row = 0; row <= rings; row++) {
    for (const sign of [-1, 1]) {
      for (let i = 0; i <= rings * 2; i++) {
        const x = cx + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * w;
        const z = cz + sign * (d * (row + 0.5) + 6);
        const [a, b] = tileAt(x, z);
        const tile = world.tiles.find((t) => t.x === a && t.z === b);
        if (!tile) continue;
        const point: Triple = [x, groundAt(tile.terrain, x - a * tileSize, z - b * tileSize), z];
        fallback ??= point;
        if (objects.every((n) => Math.abs(n.position[0] - x) >= w - 0.1 || Math.abs(n.position[2] - z) >= d - 0.1))
          return point;
      }
    }
  }
  if (fallback) throw Error('Move a building to free a lot near the start.');
  const [a, b] = tileAt(cx, cz);
  const tile = world.tiles.find((t) => t.x === a && t.z === b)!;
  const x = a * tileSize + (cx > a * tileSize ? -1 : 1) * tileSize * 0.35;
  const z = b * tileSize + (cz > b * tileSize ? -1 : 1) * tileSize * 0.35;
  return [x, groundAt(tile.terrain, x - a * tileSize, z - b * tileSize), z];
}
