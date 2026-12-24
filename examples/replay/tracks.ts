import { GhostTrack } from '../../src/experimental/ghostTrack';
import { NightCircuit, type NightRoute } from '../curbside-city/nightCircuit';
import { profileStore, showcaseSaves } from '../curbside-city/workshop/profile';
import bot from './nightfall.json';
import atlas from './regions.json';

export const mapNames = { city: 'City', lowkey: 'Low Key', northridge: 'Northridge', testlake: 'Test Lake', sterling: 'Port Sterling' };
type CityMap = keyof typeof mapNames;
type Point = [number, number];
export type Route = {
  title: string;
  source: string;
  track: GhostTrack;
} & (
  | { city: true; map: CityMap; gates: Point[]; start?: Point }
  | { city: false; map?: undefined; gates?: undefined; start?: undefined }
);

/** A regional gate pair is one authored road. Retain its intermediate bends
 * for the illustration. Local records always use their exact recorded path. */
function bends(map: CityMap, a: Point, b: Point): Point[] {
  if (map === 'city') return [];
  const near = (p: Point, x: number, z: number) => Math.hypot(p[0] - x, p[1] - z) < 1;
  for (const road of atlas[map].lines) {
    const n = road.length;
    const forward = near(a, road[1], road[2]) && near(b, road[n - 2], road[n - 1]);
    const reverse = near(b, road[1], road[2]) && near(a, road[n - 2], road[n - 1]);
    if (!forward && !reverse) continue;
    const points: Point[] = [];
    for (let i = 3; i < n - 2; i += 2) points.push([road[i], road[i + 1]]);
    return forward ? points : points.reverse();
  }
  return [];
}

/** An illustrative reference course. Keep it separate from recorded driving times. */
function course(map: CityMap, mission: NightRoute) {
  const track = new GhostTrack();
  let from: Point = mission.start ?? [0, 0],
    t = 0,
    yaw = 0;
  for (const gate of mission.gates) {
    for (const next of [...bends(map, from, gate), gate]) {
      const dx = next[0] - from[0],
        dz = next[1] - from[1];
      const frames = Math.ceil(Math.hypot(dx, dz) / 4);
      yaw = Math.atan2(dx, dz);
      for (let i = 0; i < frames; i++)
        track.record(0.2 * t++, from[0] + (dx * i) / frames, from[1] + (dz * i) / frames, yaw);
      from = next;
    }
  }
  track.record(t * 0.2, from[0], from[1], yaw);
  return track;
}

export function routes() {
  const options: Route[] = [];
  const examples: Route[] = [];
  let profile: ReturnType<typeof profileStore> | undefined;
  try {
    profile = profileStore(localStorage, showcaseSaves);
  } catch {
    /* storage unavailable */
  }
  for (const map of Object.keys(mapNames) as CityMap[]) {
    const saves = new NightCircuit(profile, map);
    const entry = (mission: NightRoute, track: GhostTrack, source: string): Route => ({
      city: true,
      map,
      title: mission.name,
      source,
      start: mission.start,
      gates: mission.gates,
      track,
    });
    for (const [i, record] of saves.records.entries()) {
      if (record.ghost.length > 1) options.push(entry(saves.routes[i], record.ghost, 'Your fastest run'));
    }
    const first = saves.routes[0];
    examples.push(entry(first, course(map, first), 'Illustrative route'));
  }
  try {
    const track = GhostTrack.read(JSON.parse(localStorage.getItem('tether.nightfall.route.1') ?? 'null'));
    if (track.length > 1)
      options.push({ city: false, title: 'Nightfall Array', source: 'Your last sortie', track });
  } catch {
    /* storage unavailable */
  }
  options.push(
    {
      city: false,
      title: 'Nightfall Array',
      source: 'Recorded bot · ' + (bot.player + 1),
      track: GhostTrack.read(bot.frames),
    },
    ...examples,
  );
  return options;
}

export function selection(list: Route[], query: URLSearchParams) {
  const id = query.get('map') ?? query.get('game');
  const map = id && Object.hasOwn(mapNames, id) ? id : query.get('game') === 'city' ? 'city' : undefined;
  return Math.max(
    0,
    list.findIndex((route) => route.map === map),
  );
}
