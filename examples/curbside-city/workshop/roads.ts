import { parseMapFile, type MapFile, type MapNode } from './mapFile';
import { readJson } from './profile';

export const CUSTOM_MAP_KEY = 'fresnel-curbside-custom-map';
export const encodeMap = (map: MapFile) =>
  JSON.stringify(map, (key, value) => (key === 'contracts' && value === null ? undefined : value));

export function readMap(text: string): MapFile {
  const raw = readJson(text);
  if (!raw || typeof raw !== 'object') throw Error('Choose a Curbside map.');
  const { map, problems } = parseMapFile(raw);
  if (!map || problems.length) throw Error(problems[0] ?? 'Invalid Curbside map.');
  if (!map.roads.edges.length || !map.surfaces.length || !map.areas.length)
    throw Error('Add a road, land and a district to play.');
  if (
    map.roads.edges.some((edge) => edge.width > 100 || (edge.via?.length ?? 0) > 128) ||
    map.lots.some((l) => Math.max(l.w, l.d, l.h) > 500)
  )
    throw Error('A road or building is too large.');
  return map;
}
export type RoadTool = 'move' | 'extend' | 'control' | 'spawn';
export function editRoad(map: MapFile, tool: RoadTool, source: MapNode, x: number, z: number, target?: MapNode) {
  const { nodes, edges } = map.roads;
  if (tool === 'control') {
    if (source.control === 'signal') delete source.control;
    else source.control = source.control === 'stop' ? 'signal' : 'stop';
  } else if (tool === 'spawn') {
    Object.assign(map.places.spawn, { x, z });
  } else if (tool === 'move') {
    if (nodes.some((n) => n !== source && Math.hypot(n.x - x, n.z - z) < 8))
      throw Error('Leave space between junctions.');
    Object.assign(source, { x, z });
  } else {
    let i = 0;
    while (nodes.some((n) => n.id === 'new' + i) || edges.some((e) => e.id === 'road' + i)) i++;
    const dest = target ?? { id: 'new' + i, x, z };
    if (Math.hypot(dest.x - source.x, dest.z - source.z) < 12) throw Error('Drag at least 12 m to extend a road.');
    if (edges.some((e) => (e.a === source.id && e.b === dest.id) || (e.b === source.id && e.a === dest.id)))
      throw Error('Already linked.');
    if (!target) nodes.push(dest);
    edges.push({ id: 'road' + i, a: source.id, b: dest.id, style: 'street', width: 16, lanes: [1, 1] });
  }
}
