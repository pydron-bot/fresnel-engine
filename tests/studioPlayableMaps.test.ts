import { expect, it } from 'vitest';
import { newCurbsideTown } from '../examples/studio/curbsideMaker';
import { encodeMap } from '../examples/curbside-city/workshop/roads';
import { addActivity } from '../examples/studio/curbsideTasks';
import { blankMap } from '../examples/tethered/src/editor/doc';
import { playableMap } from '../examples/studio/publish/map';

it('builds a new Curbside job or race and rejects an empty map', () => {
  const town = newCurbsideTown('New Harbor', () => false);
  expect(() => playableMap('curbside', encodeMap(town))).toThrow(/job or race/);
  for (const group of ['jobs', 'races'] as const) {
    const m = structuredClone(town);
    addActivity(m, group, [60, 5]);
    const result = playableMap('curbside', encodeMap(m));
    expect(JSON.parse(result.text).content[group]).toHaveLength(1);
    expect(result.id).toBe(town.id);
  }
});
it('keeps the authored match target and rejects an unplayable arena', () => {
  const arena = blankMap('custom:beacon', 'Beacon');
  arena.scoreLimit = 7;
  arena.teamSize = 1;
  const result = playableMap('tether', JSON.stringify(arena));
  expect(JSON.parse(result.text).scoreLimit).toBe(7);
  expect(result.id).toBe('custom:beacon');
  arena.spawns[0] = [];
  expect(() => playableMap('tether', JSON.stringify(arena))).toThrow();
  expect(() => playableMap('other', '')).toThrow();
});
