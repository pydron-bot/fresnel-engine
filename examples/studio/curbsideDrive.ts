import { centreLine, gap } from './curbsideMaker';
import type { MapFile } from '../curbside-city/workshop/mapFile';

export function densityForTown(map: MapFile) {
  let metres = 0;
  for (const edge of map.roads.edges) {
    const points = centreLine(map, edge);
    for (let i = 1; i < points.length; i++) metres += gap(points[i - 1], points[i]);
  }
  return {
    moving: Math.max(1, Math.round(metres / 65)),
    parked: Math.round(metres / 90),
    crowd: Math.max(2, Math.round(metres / 32)),
  };
}
/** Street race starts the first route. Rotate just the test copy so Next keeps the original order. */
export function testDriveFile(text: string, selected?: number) {
  if (!selected) return text;
  const map: MapFile = JSON.parse(text);
  const races = map.content?.races;
  if (!races?.[selected]) throw Error('Choose an existing race.');
  races.push(...races.splice(0, selected));
  return JSON.stringify(map);
}
