// Regenerate the compact metre-scale board data after map edits with
// node examples/replay/extract-regions.mjs. Never bundle full game maps here.
import { readFileSync, writeFileSync } from 'node:fs';
const atlas = {};
for (const id of ['lowkey', 'northridge', 'testlake', 'sterling']) {
  const file = new URL('../public/assets/curbside/maps/' + id + '.json', import.meta.url);
  const { roads, surfaces, lots } = JSON.parse(readFileSync(file, 'utf8'));
  const nodes = new Map(roads.nodes.map((n) => [n.id, [n.x, n.z]]));
  const lines = roads.edges.map((e) =>
    [e.width, ...nodes.get(e.a), ...(e.via ?? []).flat(), ...nodes.get(e.b)].map(Math.round),
  );
  const polygons = {};
  for (const { kind, poly } of surfaces) {
    if (kind === 'land' && id !== 'lowkey' && id !== 'sterling') continue;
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
