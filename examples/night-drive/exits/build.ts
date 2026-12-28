import { arrival } from './arrival';
import { Site, type Plan } from './site';
import { pavement, house, motel, pole, pumps, shop, sleeper } from './services';

export function buildSite(plan: Plan) {
  const { kit, exitId } = plan;
  if (kit === 'arrival') return arrival(plan);
  const empty = kit === 'country';
  const s = new Site(plan, empty ? [-30, -7, 45, 15] : [-22, -48, 89, 56]);
  pavement(s, s.phone ? 2 : 1.25);
  if (empty) return s.finish();
  const east = exitId.startsWith('242-');
  const forecourt = east ? 15 : -31;
  pumps(s, forecourt, -21, kit === 'truck' ? 7 : 5);
  pole(s, forecourt - 14, 3, 'fuel');
  shop(s, forecourt, -37, 'fuel');
  const diner = east ? -36 : 17;
  shop(s, diner, -28, east ? 'dot' : 'steak');
  pole(s, diner + 12, 3, east ? 'dot' : 'steak');
  shop(s, 44, -52, 'biscuits', 16);
  if (kit !== 'town' || !east) {
    motel(s, -78, -51);
    pole(s, -84, 3, 'inn');
  }
  for (let i = 0; i < (kit === 'truck' ? 8 : 4); i++) sleeper(s, -99 + i * 5, -16, i);
  for (const x of [-98, -59, -8, 38, 57]) pole(s, x, -39);
  pole(s, -103, -10);
  pole(s, -69, -10);
  for (const x of [-94, -61, -12, 42]) pole(s, x, -77);
  if (kit !== 'truck') {
    house(s, -28, -83, 2, true);
    const count = kit === 'suburb' ? 7 : kit === 'city' ? 4 : 5;
    for (let i = 0; i < count; i++) house(s, i < 3 ? -98 + i * 18 : -7 + (i - 3) * 18, -85 - (i % 3) * 2, i);
  }
  if (kit === 'city') motel(s, 32, -81);
  return s.finish();
}
