import { emptyContent } from '../curbside-city/workshop/mapContent';
import { MAP_FORMAT, MAP_VERSION, type MapFile, type Pt } from '../curbside-city/workshop/mapFile';

export function newCurbsideTown(label: string, taken: (id: string) => boolean): MapFile {
  const name = label.trim().slice(0, 30);
  if (!name) throw Error('Give the town a name.');
  const base =
    'town-' +
    (name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'coast');
  let id = base;
  for (let i = 2; taken(id); i++) id = base + '-' + i;
  const coast: Pt[] = [
    [-135, -95],
    [135, -95],
    [135, 64],
    [40, 76],
    [-48, 57],
    [-135, 69],
  ];
  return {
    id,
    name,
    format: MAP_FORMAT,
    version: MAP_VERSION,
    author: '',
    seed: 42,
    surfaces: [{ id: 'shore', kind: 'land', poly: coast }],
    areas: [{ id: 'centre', name, style: 'residential', poly: structuredClone(coast) }],
    roads: {
      nodes: [
        { id: 'west', x: -95, z: 0 },
        { id: 'east', x: 95, z: 0 },
      ],
      edges: [{ id: 'front', style: 'street', width: 16, lanes: [1, 1], a: 'west', b: 'east' }],
    },
    places: { spawn: { x: -75, z: 3.5, heading: Math.PI / 2 } },
    lots: [],
    props: [],
    parking: [],
    pads: [],
    piers: [],
    boats: [],
    slips: [],
    fountains: [],
    sprinklers: [],
    content: emptyContent(),
  };
}
