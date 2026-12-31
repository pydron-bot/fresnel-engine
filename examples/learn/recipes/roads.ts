import { RibbonStream, RoadLine, RoadPlaces, roadSpot } from 'fresnel-engine/experimental';

/** Drive from one town to the next at 30 m/s: when is the next one begun, does it stand in time, and which pieces of road are there? */
export function fromTownToTown() {
  const line = new RoadLine([{ x: 500, z: 0 }, { x: 2000, z: 400, y: 20 }, { x: 4000, z: 0 }], { before: 300, after: 300 }), spot = roadSpot(), waiting: { id: string; at: number }[] = [], begun: Record<string, number> = {};
  let time = 0, late = 0, holes = 0;
  const places = new RoadPlaces([{ id: 'harbor', x: 0, y: 0, z: 0, reach: 480 }, { id: 'lake', x: 4500, y: 0, z: 0, reach: 330 }], { sight: 650, takes: 12 }, (place) => {
    begun[place.id] = Math.round(time * 30);
    waiting.push({ id: place.id, at: time + 12 });
  }, () => {});
  const stream = new RibbonStream({ length: line.length, piece: 100, levels: [{ to: 200 }, { to: 700 }] }, { build: (piece, level, ticket) => stream.arrived(ticket, null), commit: () => {}, hide: () => {} });
  for (let s = 0; s < line.length; s += 1) {
    time = s / 30;
    line.at(s, 3.5, spot);
    places.update(spot.x, spot.y, spot.z, 30);
    while (waiting.length && waiting[0].at <= time) places.done(waiting.shift()!.id, 12);
    stream.update(s, 1, 30);
    if (s > 60 && places.late?.id === 'lake') late++;
    if (s > 60 && stream.shown[Math.floor(s / 100)] !== 0) holes++;
  }
  return { length: Math.round(line.length), lakeBegunAt: begun.lake, late, holes, zeroMoved: places.shifts };
}
