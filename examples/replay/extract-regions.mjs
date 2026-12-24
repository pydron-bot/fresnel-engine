// Regenerate the compact metre-scale board data after map edits with
// node examples/replay/extract-regions.mjs. Never bundle full game maps here.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const atlas = {};
const maps = new URL('../public/assets/curbside/maps/', import.meta.url);
// (The City's board is a plain grid.)
for (const name of readdirSync(maps).filter((f) => f.endsWith('.json') && f !== 'city.json')) {
  const id = name.slice(0, -5);
  const file = new URL(name, maps);
  const { roads, surfaces, lots } = JSON.parse(readFileSync(file, 'utf8'));
  const nodes = new Map(roads.nodes.map((n) => [n.id, [n.x, n.z]]));
  const lines = roads.edges.map((e) =>
    [e.width, ...nodes.get(e.a), ...(e.via ?? []).flat(), ...nodes.get(e.b)].map(Math.round),
  );
  const polygons = {};
  for (const { kind, poly } of surfaces) {
    // Inland, the land is the whole rectangle: the board's own ground.
    if (kind === 'land' && poly.length <= 4) continue;
    const skip = Math.ceil(poly.length / (kind === 'land' ? 90 : 28));
    (polygons[kind] ??= []).push(
      poly
        .filter((_, i) => i % skip === 0)
        .flat()
        .map(Math.round),
    );
  }
  // Representative roofs. Coordinates snap to whole metres, rotations to degrees.
  const roofs = lots
    .filter((_, i) => i % 3 === 0)
    .map((l) => [l.x, l.z, l.w, l.d, l.h, (l.rot * 180) / Math.PI].map(Math.round));
  atlas[id] = { lines, polygons, roofs };
}
writeFileSync(new URL('./regions.json', import.meta.url), JSON.stringify(atlas) + '\n');
