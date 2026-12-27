import { expect, it } from 'vitest';
import { newCurbsideTown } from '../examples/studio/curbsideMaker';
import { CurbsideDocument } from '../examples/studio/curbsideDocument';
import { readMap, encodeMap } from '../examples/curbside-city/workshop/roads';
const fresh = () => new CurbsideDocument(encodeMap(newCurbsideTown('Quiet Bay', () => false)));
it('creates a playable coastal street without writing over a named town', () => {
  const d = fresh(),
    m = readMap(d.exportForGame());
  expect(m.name).toBe('Quiet Bay');
  expect(m.roads.edges).toHaveLength(1);
  expect(m.surfaces[0].kind).toBe('land');
  expect(newCurbsideTown(m.name, (id) => id === m.id).id).toBe('town-quiet-bay-2');
  expect(() => newCurbsideTown(' ', () => false)).toThrow();
});
