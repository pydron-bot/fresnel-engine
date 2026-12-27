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

import { applyStreet, centreLine, removeStreet } from '../examples/studio/curbsideMaker';
it('splits a street at a drawn endpoint, bends it, raises a deck and undoes it atomically', () => {
  const doc = fresh(),
    before = doc.exportForGame();
  let id = '';
  doc.edit((m) => {
    id = applyStreet(
      m,
      [
        { x: 3, z: 0.1 },
        { x: 6, z: -27 },
        { x: 4, z: -81 },
      ],
      { ...m.roads.edges[0], id: '', deck: { height: 2, ramp: [14, 14] } },
      3,
    );
  });
  const map = readMap(doc.exportForGame()),
    e = map.roads.edges.find((e) => e.id === id)!;
  expect(map.roads.edges).toHaveLength(3);
  expect(centreLine(map, e)[0].z).toBe(0);
  expect(e.deck?.height).toBe(2);
  expect(e.via).toEqual([[6, -27]]);
  doc.edit((m) => removeStreet(m, id));
  expect(doc.map.roads.nodes).toHaveLength(3);
  doc.history(false);
  doc.history(false);
  expect(doc.exportForGame()).toBe(before);
  expect(() => doc.edit((m) => removeStreet(m, 'front'))).toThrow();
});

import {polygon} from '../examples/studio/curbsideMaker';
it('closes a painted boundary and rejects crossed edges',()=>{
 const p=[{x:0,z:0},{x:25,z:0},{x:25,z:25},{x:0,z:25}];
 expect(polygon([...p,p[0]])).toHaveLength(4);
 expect(()=>polygon([p[0],p[2],p[1],p[3]])).toThrow(/crosses/);
});
