import { copyVariation } from '../../src/experimental/copyVariation';
import { flatPatch, segments, span, stride } from '../../src/experimental/landscape';
import { box, type SceneNode, type Triple } from '../../src/experimental/scene';
import { extractGlbMetadata } from '../../src/experimental/assetMetadata';
import { encodeAsset, verifyAsset } from '../../src/experimental/worldAssets';
import { tileSize, type StudioTile } from '../../src/experimental/worldTiles';

/** Heights come from world coordinates, so neighboring tiles agree on every shared vertex. */
function hills(x: number, z: number) {
  return Math.round((1.4 * Math.sin(x / 9) * Math.cos(z / 11) + 0.8 * Math.sin((x + z) / 23) - 0.2) * 1000) / 1000;
}
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function terrainTile(tx: number, tz: number, trail: boolean): StudioTile {
  const terrain = flatPatch();
  const step = span / segments;
  for (let row = 0; row <= segments; row++)
    for (let col = 0; col <= segments; col++) {
      const x = tx * tileSize + col * step - span / 2,
        z = tz * tileSize + row * step - span / 2;
      const i = row * stride + col;
      terrain.heights[i] = hills(x, z);
      if (trail && Math.abs(z - 6 * Math.sin(x / 15)) < 1.6) terrain.paint[i] = 0xc8b48a;
    }
  return { x: tx, z: tz, terrain, nodes: [] };
}
function prop(id: string, kind: 'pine' | 'rock', x: number, z: number, scale = 1): SceneNode {
  const n = box(id);
  n.name = kind === 'pine' ? 'Pine' : 'Rock';
  n.prop = kind;
  n.position = [x, hills(x, z), z];
  n.scale = [scale, scale, scale];
  n.surface.color = kind === 'pine' ? '#27634b' : '#878881';
  return n;
}
function scatter(tile: StudioTile, count: number, seed: number) {
  const r = rng(seed);
  for (let i = 0; i < count; i++) {
    // Keep 0.5 m inside the tile so ownership never depends on rounding at a border.
    const x = tile.x * tileSize + (r() - 0.5) * (tileSize - 1),
      z = tile.z * tileSize + (r() - 0.5) * (tileSize - 1);
    if (Math.abs(z - 6 * Math.sin(x / 15)) < 2.2) continue;
    const kind = r() < 0.7 ? 'pine' : 'rock';
    tile.nodes.push(prop(`${kind}-${tile.x}_${tile.z}-${i}`, kind, x, z, 0.8 + r() * 0.6));
  }
}

/** Three rings around a gravel path. One cell and one stone geometry. */
export function stoneGarden() {
  const tile: StudioTile = { x: 0, z: 0, terrain: flatPatch(), nodes: [] };
  const r = rng(173);
  for (let row = 0; row <= segments; row++) {
    for (let col = 0; col <= segments; col++) {
      const x = (col / segments - .5) * span, z = (row / segments - .5) * span;
      const radius = Math.hypot(x, z);
      const gravel = Math.abs(x + Math.sin(z * .5)) < 1 || Math.abs(radius - 9) < 1;
      tile.terrain.paint[row * stride + col] = gravel ? 0xd6ba8c : radius < 3 ? 0x5d8073 : 0x758d58;
    }
  }
  for (const [radius, count] of [[4.4, 24], [6.6, 40], [11, 56]]) {
    for (let i = 0; i < count; i++) {
      const a = ((i + .5) / count) * Math.PI * 2;
      const d = radius + r() * .4;
      const n = prop('stone-' + tile.nodes.length, 'rock', d * Math.cos(a), d * Math.sin(a));
      n.position[1] = 0;
      n.surface.color = '#e5ddcb';
      n.rotation = [0, Math.sin(a/2), 0, Math.cos(a/2)];
      n.scale = [.6 + r() * .5, .8 + r() * 1.8, .62 + r() * .4];
      n.variation = copyVariation(n.id, { palette: ['#ffcf97', '#c4c4e4', '#93cacb', '#f3977b'], seed: 17, wear: .3, amount: .8 });
      tile.nodes.push(n);
    }
  }
  return { name: 'Stone garden', tiles: [tile], spawn: [0, 0] as [number, number] };
}

/** Nine tiles around the origin: rolling hills, a painted trail across every border and a
 * marker post one meter from the east border, ready to drag across it. */
export function sampleWorld() {
  const tiles: StudioTile[] = [];
  for (let tz = -1; tz <= 1; tz++)
    for (let tx = -1; tx <= 1; tx++) {
      const t = terrainTile(tx, tz, true);
      scatter(t, 12, 17 + tx * 31 + tz * 7);
      tiles.push(t);
    }
  const marker = box('marker-post');
  marker.name = 'Marker post';
  marker.position = [19, hills(19, 2) + 0.75, 2];
  marker.scale = [0.4, 1.5, 0.4];
  marker.surface.color = '#f2a541';
  marker.collider = { size: [1, 1, 1], offset: [0, 0, 0] };
  tiles.find((t) => t.x === 0 && t.z === 0)!.nodes.push(marker);
  return {
    name: 'Trail valley 3 × 3',
    tiles,
    spawn: [0, 6] as [number, number],
  };
}

/** An n × n world for load, save and streaming measurements. */
export function stressWorld(n = 16, propsPerTile = 40) {
  const tiles: StudioTile[] = [];
  const lo = -Math.floor(n / 2);
  for (let tz = lo; tz < lo + n; tz++)
    for (let tx = lo; tx < lo + n; tx++) {
      const t = terrainTile(tx, tz, true);
      scatter(t, propsPerTile, tx * 977 + tz * 131 + 5);
      const post = box(`post-${tx}_${tz}`);
      post.name = 'Post';
      post.position = [tx * tileSize + 3, hills(tx * tileSize + 3, tz * tileSize + 3) + 0.5, tz * tileSize + 3];
      post.collider = { size: [1, 1, 1], offset: [0, 0, 0] };
      t.nodes.push(post);
      tiles.push(t);
    }
  return {
    name: `Stress ${n} × ${n}`,
    tiles,
    spawn: [0, 6] as [number, number],
  };
}

/** A static box collider fitted to a model's bounds, in the node's local space. */
export function colliderFor(b: { empty: boolean; size: number[]; center: number[] } | undefined) {
  if (!b || b.empty) return undefined;
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { size: b.size.map((v) => r(Math.max(v, 0.05))) as Triple, offset: b.center.map(r) as Triple };
}
export const fittedCollider = (glb: ArrayBuffer) => colliderFor(extractGlbMetadata(glb).bounds);

/** The 3 × 3 trail valley with the Blender windmill sample: one model stored once and used by
 * objects in several tiles, one of them half a meter from a border, turned and scaled ones,
 * solid colliders and a looping clip for Play. */
export async function modelWorld(glb: ArrayBuffer, name = 'trail-windmill.glb') {
  const id = await verifyAsset(glb);
  const collider = fittedCollider(glb);
  const tiles: StudioTile[] = [];
  for (let tz = -1; tz <= 1; tz++)
    for (let tx = -1; tx <= 1; tx++) {
      const t = terrainTile(tx, tz, true);
      scatter(t, 6, 23 + tx * 31 + tz * 7);
      tiles.push(t);
    }
  const place = (key: string, x: number, z: number, turn: number, scale: number) => {
    const n = box('windmill-' + key);
    n.name = 'Windmill ' + key;
    n.model = id;
    n.position = [x, hills(x, z), z];
    n.rotation = [0, Math.sin(turn / 2), 0, Math.cos(turn / 2)];
    n.scale = [scale, scale, scale];
    if (collider) n.collider = structuredClone(collider);
    const [tx, tz] = [Math.floor(x / tileSize + 0.5), Math.floor(z / tileSize + 0.5)];
    // Keep sample objects clear of the trail and of nearby props.
    const t = tiles.find((t) => t.x === tx && t.z === tz)!;
    t.nodes = t.nodes.filter((p) => Math.hypot(p.position[0] - x, p.position[2] - z) > 3);
    t.nodes.push(n);
  };
  place('east', 19.5, -6, 0, 1); // half a meter from the 0,0 | 1,0 border: drag it across
  place('north', -8, -14, 0.9, 1.25);
  place('ridge', 34, 12, -0.6, 0.9);
  place('west', -30, -8, 2.2, 1.1);
  place('south', 6, 30, 3.6, 1);
  return {
    name: 'Windmill ridge 3 × 3',
    tiles,
    spawn: [4, 6] as [number, number],
    assets: [{ entry: { id, name, bytes: glb.byteLength }, data: encodeAsset(glb) }],
  };
}
