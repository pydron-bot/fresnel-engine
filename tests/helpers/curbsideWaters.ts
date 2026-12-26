/** The water of a Curbside place as the game has it: its linked map, its sea's own depths, its piers and what lies there. */
import { readFileSync } from 'node:fs';
import { type HarbourInput, piersOf } from '../../examples/curbside-city/harbour';
import { bakeMapField, islandBounds } from '../../examples/curbside-city/island/islandGround';
import { coastDistance, sandDistance } from '../../examples/curbside-city/island/islandField';
import { graphFromMap } from '../../examples/curbside-city/island/islandMap';
import { planIslandLandmarks } from '../../examples/curbside-city/island/islandModels';
import { terrainSteps } from '../../examples/curbside-city/island/terrain';
import { placeFor } from '../../examples/curbside-city/places/index';
import { coastalSea, lakeOf, lakeShore } from '../../examples/curbside-city/seaField';
import { withLinks } from '../../examples/curbside-city/travel/links';
import { allAtOnce } from '../../src/index';
import type { CityMapFile } from '../../src/world/cityMap';
import { WorldLift } from '../../src/world/worldLift';

export const loadMap = (id: string): CityMapFile => withLinks(JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8')) as CityMapFile);

function survey(id: string) {
  const map = loadMap(id), graph = graphFromMap(map), field = bakeMapField(map, graph), place = placeFor(id as 'city');
  const lake = map.terrain && !map.terrain.sea ? lakeOf(map) : null, side = place.waterside?.(map, graph), hills = map.terrain ? allAtOnce(terrainSteps(map, graph, field)) : null, lift = hills && new WorldLift(hills);
  const shore = lake ? lakeShore(lake) : (x: number, z: number) => coastDistance(field, x, z);
  return {
    map, graph, side,
    shore,
    waves: lake ? { chop: 0.02 } : { sandAt: (x: number, z: number) => sandDistance(field, x, z), quay: !!place.ground.quay || !!map.terrain?.sea, chop: place.ground.sea.chop },
    harbour: {
      map: { piers: [...piersOf(map, place.buildings.deck), ...(side?.piers ?? [])] }, ...(side?.solids && { solids: side.solids }), graph, bounds: islandBounds(map, graph),
      boats: planIslandLandmarks(map).filter((p) => p.kind.startsWith('boat_')), spawn: map.places.spawn,
      ...(lift && { raised: (x: number, z: number) => (coastDistance(field, x, z) < 0 ? lift.height(x, z) - lift.ground(x, z) : 0) }),
    },
  };
}
const known = new Map<string, ReturnType<typeof survey>>();

/** `time`: of the waves, s. A place is worked out once and shared: nobody changes it. */
export function watersOf(id: string, time: () => number = () => 0) {
  let s = known.get(id);
  if (!s) known.set(id, s = survey(id));
  const sea = coastalSea({ shoreAt: s.shore, time, ...s.waves });
  return { map: s.map, graph: s.graph, side: s.side, sea, harbour: { ...s.harbour, sea } as HarbourInput };
}
