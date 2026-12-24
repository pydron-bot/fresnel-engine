import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CityMapFile } from '../../src/kits/urban';
import { graphFromMap } from '../../examples/curbside-city/island/islandMap';
import { planClosedRoadBarriers, type BarrierSolid } from '../../examples/curbside-city/island/islandModels';

export const loadMap = (id: string): CityMapFile => JSON.parse(readFileSync(resolve(__dirname, `../../examples/public/assets/curbside/maps/${id}.json`), 'utf8'));

/** `map` with no road out: each linked end is a closed road's, as on a map whose neighbour this build does not have. */
export function cutOff(map: CityMapFile): CityMapFile {
  return { ...map, roads: { ...map.roads, nodes: map.roads.nodes.map((n) => ({ ...n, link: undefined })) } };
}

/** The rows of barriers across `map`'s closed roads. */
export const barriersOf = (map: CityMapFile): BarrierSolid[] => planClosedRoadBarriers(graphFromMap(map)).solids;

/** How deep the box (x, z, heading, half length, half width) is inside barrier `b`, m (0: clear of it). */
export function insideBarrier(b: BarrierSolid, x: number, z: number, heading: number, reach: number, halfWidth: number): number {
  const axes = [heading, heading + Math.PI / 2, b.heading, b.heading + Math.PI / 2];
  let depth = Infinity;
  for (const h of axes) {
    const ax = Math.sin(h), az = Math.cos(h);
    const spanA = reach * Math.abs(Math.cos(h - heading)) + halfWidth * Math.abs(Math.sin(h - heading));
    const spanB = b.halfDepth * Math.abs(Math.cos(h - b.heading)) + b.halfWidth * Math.abs(Math.sin(h - b.heading));
    depth = Math.min(depth, spanA + spanB - Math.abs((x - b.x) * ax + (z - b.z) * az));
  }
  return Math.max(0, depth);
}
