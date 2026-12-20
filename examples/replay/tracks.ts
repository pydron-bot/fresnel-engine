import { GhostTrack } from '../../src/experimental/ghostTrack';
import { NightCircuit, nightRoutes } from '../curbside-city/nightCircuit';
import bot from './nightfall.json';

export interface Route {
  city: boolean;
  title: string;
  source: string;
  track: GhostTrack;
  gates?: [number, number][];
}
/** An illustrative reference course. Keep it separate from recorded driving times. */
function course() {
  const track = new GhostTrack();
  const gates = nightRoutes[0].gates;
  let x = 0,
    z = 0,
    t = 0;
  for (const [gx, gz] of gates) {
    const yaw = Math.atan2(gx - x, gz - z);
    for (let i = 0; i < 32; i++) track.record(0.2 * t++, x + ((gx - x) * i) / 32, z + ((gz - z) * i) / 32, yaw);
    x = gx;
    z = gz;
  }
  track.record(t * 0.2, x, z, -Math.PI / 2);
  return track;
}
export function routes() {
  const options: Route[] = [];
  const saves = new NightCircuit();
  for (const [i, record] of saves.records.entries()) {
    if (record.ghost.length > 1)
      options.push({
        city: true,
        title: nightRoutes[i].name,
        source: 'Your fastest run',
        gates: nightRoutes[i].gates,
        track: record.ghost,
      });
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
    {
      city: true,
      title: 'Signal Run',
      source: 'Illustrative route',
      gates: nightRoutes[0].gates,
      track: course(),
    },
  );
  return options;
}
