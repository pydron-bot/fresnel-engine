import { expect, it } from 'vitest';
import { installStock, stockArena } from '../../examples/studio/arenas/stock';
import { readArena } from '../../examples/studio/arenas/file';
import { publishedArena } from '../../examples/studio/arenas/publish';
import { arsenalScope } from '../../examples/studio/arenas/rules';
import { MAPS } from '../../examples/tethered/src/sim/map';
import { CARBINE } from '../../examples/tethered/src/sim/weapons';
import { mapToJSON } from '../../examples/tethered/src/sim/mapio';

it('reads all eight full precision layouts, independently and in game order', () => {
  const names: string[] = [];
  installStock((id, make) => {
    names.push(id);
    const a = make();
    expect(a.id).toBe(id);
    expect(mapToJSON(readArena(a))).toBe(mapToJSON(MAPS[id]()));
    a.boxes.length = 0;
    expect(make().boxes.length).toBeGreaterThan(0);
  });
  expect(names).toEqual(Object.keys(MAPS));
});
const sample = () => ({ ...stockArena('yard'), id: 'custom:launch', arsenal: { carbine: { damage: 30 } } });
it('validates room ids, spawn points and navigation before play', () => {
  const a = sample();
  expect(publishedArena(JSON.stringify(a)).id).toBe(a.id);
  expect(() => publishedArena(JSON.stringify(stockArena('yard')))).toThrow(/custom/);
  a.spawns[0][0].pos.y = -30;
  expect(() => publishedArena(JSON.stringify(a))).toThrow();
});
it('does not share arena overrides across room ticks even when a tick throws', () => {
  const n = CARBINE.damage;
  const a = arsenalScope(readArena(sample()));
  const b = arsenalScope(readArena({ ...sample(), arsenal: { carbine: { damage: 12 } } }));
  expect(() =>
    a(() => {
      expect(CARBINE.damage).toBe(30);
      expect(b(() => CARBINE.damage)).toBe(12);
      expect(CARBINE.damage).toBe(30);
      throw Error('test');
    }),
  ).toThrow('test');
  expect(CARBINE.damage).toBe(n);
});
it.each([
  { look: { night: 'true' } },
  { look: { dressing: 'typo' } },
  { arsenal: { unknown: {} } },
  { arsenal: { blade: { refire: 0 } } },
  { arsenal: { smg: { spread: NaN } } },
  { arsenal: { pistol: { reload: 20 } } },
  { arsenal: { carbine: { minDamage: 999 } } },
])('rejects invalid arena fields %o', (extension) => {
  expect(() => readArena({ ...sample(), ...extension })).toThrow();
});
