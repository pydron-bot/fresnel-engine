import { flatPatch, groundAt, span, segments, stride } from '../../../src/experimental/landscape';
import { box, type Triple } from '../../../src/experimental/scene';
import { tileAt, type StudioTile } from '../../../src/experimental/worldTiles';
import type { WorldProjectDocument } from '../../../src/experimental/projectPack';

// Continuous field in world metres. A sheltered landing to the south and two rocky arms.
export function islandWorld(name: string): WorldProjectDocument & { sea: true } {
  const tiles: StudioTile[] = [];
  for (let tz = -1; tz <= 1; tz++)
    for (let tx = -1; tx <= 1; tx++) {
      const terrain = flatPatch();
      for (let row = 0; row <= segments; row++)
        for (let col = 0; col <= segments; col++) {
          const x = tx * span + span * (col / segments - 0.5),
            z = tz * span + span * (row / segments - 0.5),
            i = row * stride + col;
          const r = Math.hypot(x / 21, (z + 20) / 29);
          const coast =
            (1 - r) * 12 +
            Math.sin(x * 0.36) * Math.cos(z * 0.3) * Math.min(1, Math.abs(x) / 7) +
            Math.sin(0.49 * z) * 0.45;
          const ridge =
            1.6 +
            0.42 * Math.sin(0.16 * z) +
            Math.min(1, Math.abs(x) / 8) * (1.8 + Math.cos(0.44 * z) + 0.6 * Math.cos(0.55 * x));
          const y = (terrain.heights[i] = Math.round(Math.max(-4, Math.min(coast, ridge)) * 1000) / 1000);
          const grain = Math.sin(x * 2.9 + z * 1.7) * Math.sin(z * 3.3);
          terrain.paint[i] =
            y < 0
              ? 0x295161
              : y < 0.53
                ? 0xc5a578
                : Math.abs(x - 0.45 * Math.sin(z * 0.5)) < 1.2
                  ? grain > 0
                    ? 0xab8961
                    : 0xbfa074
                  : y > 2.45
                    ? grain > 0
                      ? 0x555863
                      : 0x686867
                    : grain > 0
                      ? 0x677d48
                      : 0x73874c;
        }
      tiles.push({ x: tx, z: tz, nodes: [], terrain });
    }
  function place(title: string, x: number, z: number, size: Triple, color: string, height?: number) {
    const [tx, tz] = tileAt(x, z),
      t = tiles.find((t) => t.x === tx && t.z === tz)!;
    const n = box('isle-' + (tz + 1) + '-' + (tx + 1) + '-' + t.nodes.length);
    n.name = title;
    n.position = [x, height ?? groundAt(t.terrain, x - tx * span, z - tz * span) + size[1] / 2, z];
    n.scale = size;
    n.surface.color = color;
    t.nodes.push(n);
    return n;
  }
  for (let i = 0; i < 54; i++) {
    const x = (i % 2 ? 1 : -1) * (4 + ((i * 31) % 13)),
      z = 4 - ((i * 17) % 48);
    const tree = i % 3 === 0 && Math.abs(x) < 12 && z < 0 && z > -41;
    const n = place((tree ? 'Spruce ' : 'Granite ') + (i + 1), x, z, [1, 1, 1], tree ? '#245545' : '#555564');
    n.prop = tree ? 'pine' : 'rock';
    n.position[1] -= 0.5;
    const s = (tree ? 1.2 : 1.8) + 0.8 * Math.sin(33 * i);
    n.scale = [s, s, s];
  }
  for (let i = 0; i < 13; i++)
    place('Jetty plank ' + (i + 1), 0, 7 + i * 0.58, [3, 0.2, 0.55], i % 3 ? '#825839' : '#986b4b', 0.49);
  for (const x of [-1.36, 1.36])
    for (const z of [8, 11, 14]) place('Mooring ' + x + ' / ' + z, x, z, [0.22, 2, 0.22], '#60402c', 0.18);
  for (const z of [-5, -25, -44])
    for (const x of [-1.8, 1.8]) {
      const post = place('Path light ' + x + ' / ' + z, x, z, [0.22, 1.1, 0.22], '#4c3431');
      place('Reflector ' + x + ' / ' + z, x, z, [0.27, 0.25, 0.27], '#ffb832', post.position[1] + 0.55);
    }
  const base = place('Beacon base', -4, -43, [3, 2, 3], '#c45937');
  for (let i = 0; i < 4; i++)
    place(
      'Beacon tier ' + (i + 1),
      -4,
      -43,
      [2.6 - i * 0.28, 1.8, 2.6 - i * 0.28],
      i % 2 ? '#bf4526' : '#e4e1ce',
      base.position[1] + 1.9 + i * 1.8,
    );
  place('Gallery', -4, -43, [2.6, 0.26, 2.6], '#343844', base.position[1] + 8.2);
  place('Lantern', -4, -43, [1.4, 1.34, 1.4], '#ffbf43', base.position[1] + 9);
  place('Cap', -4, -43, [2, 0.36, 2], '#343844', base.position[1] + 9.82);
  return { version: 1, name, tiles, spawn: [0, 6], sea: true };
}
