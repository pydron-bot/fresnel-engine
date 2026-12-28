import type { MapFile } from '../curbside-city/workshop/mapFile';

/** Street race starts the first route. Rotate just the test copy so Next keeps the original order. */
export function testDriveFile(text: string, selected?: number) {
  if (!selected) return text;
  const map: MapFile = JSON.parse(text);
  const races = map.content?.races;
  if (!races?.[selected]) throw Error('Choose an existing race.');
  races.push(...races.splice(0, selected));
  return JSON.stringify(map);
}
