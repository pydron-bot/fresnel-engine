import type { WorldProjectDocument } from '../../../src/experimental/projectPack';
import { groundAt, segments } from '../../../src/experimental/landscape';
import { tileAt, tileSize } from '../../../src/experimental/worldTiles';
import { box, type SceneNode, type Triple } from '../../../src/experimental/scene';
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

// A footing is an ordinary, editable child. Moving the house takes it along.
// Never level a user's terrain (or a road on the other side of a seam).
export function footing(world: WorldProjectDocument, house: SceneNode, r: Recipe, id: string) {
  const [cx, , cz] = house.position;
  const width = r.width + (r.kind === 'factory' ? 38 : 0);
  const front = r.kind === 'fuel' ? 13 : r.kind === 'keys' || r.kind === 'motel' || r.kind === 'cabin' ? r.porch : 0;
  const depth = r.depth + front + (r.kind === 'factory' ? 4 : 0);
  const step = tileSize / segments;
  let hi = house.position[1],
    lo = hi;
  for (const tile of world.tiles) {
    const x0 = tile.x * tileSize,
      z0 = tile.z * tileSize;
    const startX = Math.max(0, Math.floor((cx - width / 2 - x0 + tileSize / 2) / step));
    const endX = Math.min(segments, Math.ceil((cx + width / 2 - x0 + tileSize / 2) / step));
    const startZ = Math.max(0, Math.floor((cz + front / 2 - depth / 2 - z0 + tileSize / 2) / step));
    const endZ = Math.min(segments, Math.ceil((cz + front / 2 + depth / 2 - z0 + tileSize / 2) / step));
    for (let i = startX; i <= endX; i++)
      for (let j = startZ; j <= endZ; j++) {
        const h = groundAt(tile.terrain, i * step - tileSize / 2, j * step - tileSize / 2);
        hi = Math.max(hi, h);
        lo = Math.min(lo, h);
      }
  }
  if (hi - lo < 0.02) return [];
  const slab = box(id);
  house.position[1] = hi + 0.02;
  slab.name = 'Foundation';
  slab.parent = house.id;
  slab.surface.color = '#847666';
  slab.scale = [width, hi - lo + 0.12, depth];
  slab.position = [0, -slab.scale[1] / 2 - 0.005, front / 2];
  return [slab];
}
