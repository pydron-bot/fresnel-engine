import {
  CARBINE,
  SCATTER,
  HYDRA,
  PISTOL,
  BLADE,
  SMG,
  RAIL,
  MORTAR,
  WEAPONS,
} from '../../tethered/src/sim/weapons.ts';

export interface ArenaLook {
  night: boolean;
  dressing: 'standard' | 'array';
  lanes: boolean;
  darkScore: boolean;
  openAir: boolean;
}
export const day: ArenaLook = {
  night: false,
  dressing: 'standard',
  lanes: false,
  darkScore: false,
  openAir: false,
};
export type Stat = 'damage' | 'refire' | 'spread' | 'reload' | 'range';
export const bounds: Record<Stat, readonly [number, number]> = {
  damage: [1, 500],
  refire: [0.04, 5],
  spread: [0, 0.6],
  reload: [0.1, 10],
  range: [0.5, 400],
};
export type Arsenal = Record<string, Partial<Record<Stat, number>>>;
export interface ArenaRules {
  look?: ArenaLook;
  arsenal?: Arsenal;
}
type Item = { id: string; name: string; block: Record<string, unknown>; keys: Partial<Record<Stat, string>> };
const gun = (index: number, block: Record<string, unknown>, keys: Item['keys']): Item => ({
  id: WEAPONS[index].id,
  name: WEAPONS[index].name,
  block,
  keys,
});
const base = { damage: 'damage', refire: 'refire' },
  ray = { ...base, range: 'range', spread: 'spread' };
export const guns = [
  gun(0, CARBINE, ray),
  gun(1, SCATTER, ray),
  gun(2, HYDRA, { ...base, spread: 'spreadWide', reload: 'loadTime' }),
  gun(3, PISTOL, { ...ray, reload: 'reload' }),
  gun(4, BLADE, { ...base, range: 'range' }),
  gun(5, SMG, ray),
  gun(6, RAIL, { ...ray, damage: 'maxDamage', spread: 'hipSpread', reload: 'chargeTime' }),
  gun(7, MORTAR, base),
];
export function defaults(item: Item) {
  return Object.fromEntries(
    Object.entries(item.keys).map(([k, path]) => [k, item.block[path] as number]),
  ) as Arsenal[string];
}
function fields(o: unknown, label: string) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw Error(label + ' must be an object.');
  return Object.entries(o);
}
/** Never apply arbitrary tuning paths from a file. These are the fields the designer can change. */
export function readRules(raw: ArenaRules): ArenaRules {
  const out: ArenaRules = {};
  if (raw.look !== undefined) {
    const data = { ...day };
    for (const [k, v] of fields(raw.look, 'look')) {
      if (
        !Object.hasOwn(day, k) ||
        (k === 'dressing' ? v !== 'standard' && v !== 'array' : typeof v !== 'boolean')
      )
        throw Error('Invalid look.' + k);
      Object.assign(data, { [k]: v });
    }
    out.look = data;
  }
  if (raw.arsenal !== undefined) {
    const arsenal: Arsenal = {};
    for (const [id, row] of fields(raw.arsenal, 'arsenal')) {
      const item = guns.find((g) => g.id === id);
      if (!item) throw Error('Unknown weapon ' + id);
      const values = (arsenal[id] = {} as Arsenal[string]);
      for (const [key, v] of fields(row, id)) {
        if (!Object.hasOwn(item.keys, key)) throw Error('Unknown field ' + id + '.' + key);
        const k = key as Stat;
        const [lo, hi] = bounds[k];
        if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi)
          throw Error(id + '.' + k + ' must be ' + lo + ' to ' + hi);
        values[k] = v;
      }
    }
    out.arsenal = arsenal;
  }
  return out;
}
/** Apply just for the synchronous simulation call. Two rooms may advance on alternating ticks. */
export function arsenalScope(rules: ArenaRules) {
  const changes: { block: Item['block']; key: string; value: number }[] = [];
  for (const item of guns) {
    const fields = rules.arsenal?.[item.id];
    if (!fields) continue;
    for (const [k, key] of Object.entries(item.keys)) {
      const value = fields[k as Stat];
      if (value !== undefined) changes.push({ block: item.block, key, value });
    }
  }
  return <T>(run: () => T): T => {
    if (!changes.length) return run();
    const before = changes.map((c) => c.block[c.key]);
    try {
      for (const c of changes) c.block[c.key] = c.value;
      return run();
    } finally {
      changes.forEach((c, i) => (c.block[c.key] = before[i]));
    }
  };
}
