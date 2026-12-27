import { readFileSync, writeFileSync } from 'node:fs';
import { CurbsideDocument } from '/home/runner/work/fresnel-engine/fresnel-engine/examples/studio/curbsideDocument';
import { withPlants } from '/home/runner/work/fresnel-engine/fresnel-engine/examples/studio/curbsidePlants';
import { PLACE_IDS } from '/home/runner/work/fresnel-engine/fresnel-engine/examples/curbside-city/places/ids';
const how = process.env.HOW!;
for (const id of PLACE_IDS) {
  const file = '/home/runner/work/fresnel-engine/fresnel-engine/examples/public/assets/curbside/maps/' + id + '.json', text = readFileSync(file, 'utf8');
  const p = withPlants(JSON.parse(text), id), doc = new CurbsideDocument(p ? JSON.stringify(p) : text), n = JSON.parse(text).props.length;
  if (how === 'spawn') doc.edit((m) => void (m.places.spawn.x += 2));
  if (how === 'props') doc.edit((m) => { const q = m.props[n >> 1]; if (m.props[n + 5]) m.props[n + 5].x += 0.5; m.props.push({ ...q, x: q.x + 3 }); m.props.splice(10, 1); });
  if (how === 'lots') doc.edit((m) => { const l = m.lots[m.lots.length >> 1]; l.h += 3; l.x += 0.5; });
  if (how === 'roads') for (let k = 0, i = m0(doc); k < 40; k++) { try { doc.edit((m) => { const q = m.roads.nodes[(i + k) % m.roads.nodes.length]; q.x += 3; }); break; } catch (e) { console.log(id, String(e)); } }
  writeFileSync(file, doc.exportForGame()); console.log(id, how, 'changed', doc.canUndo, doc.exportForGame().length);
}
function m0(d: CurbsideDocument) { return d.map.roads.nodes.length >> 1; }
