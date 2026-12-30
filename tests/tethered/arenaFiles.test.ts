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

import { blankMap, docFromMap, buildMap } from '../../examples/tethered/src/editor/doc';
import { EditorState } from '../../examples/tethered/src/editor/state';
import {
  addFixture,
  fixtures,
  removeFixture,
  transform,
  writeFixture,
} from '../../examples/studio/arenas/fixtures';
it.each(['vehicle', 'relay', 'shutter', 'gate'] as const)('drags, rotates, sizes and undoes %s', (kind) => {
  const st = new EditorState(docFromMap(blankMap('custom:trial', 'Trial'), false));
  if (kind === 'gate') st.doc.mode = 'assault';
  st.change((d) => addFixture(d, kind, { x: 0, y: 0, z: 0 }));
  const original = fixtures(st.doc)[0];
  st.change((d) => writeFixture(d, original, transform(original, 'turn', { x: 0, z: -8 }, { x: 8, z: 0 })));
  const turned = fixtures(st.doc)[0];
  if (kind === 'gate' || kind === 'shutter') expect(turned.width).toBe(original.depth);
  else expect(turned.yaw).toBeCloseTo(-Math.PI / 2);
  st.change((d) => writeFixture(d, turned, transform(turned, 'size', { x: 2, z: 0 }, { x: 4, z: 2 })));
  const sized = fixtures(st.doc)[0];
  expect(sized.width).toBeGreaterThan(turned.width);
  st.change((d) => writeFixture(d, sized, transform(sized, 'move', { x: 0, z: 0 }, { x: 5, z: 4 })));
  const moved = fixtures(st.doc)[0];
  expect(moved.x).toBe(5);
  if (kind !== 'gate') {
    const map = readArena(JSON.stringify(buildMap(st.doc).map));
    expect(fixtures(docFromMap(map, false))[0].width).toBeCloseTo(moved.width);
  }
  st.change((d) => removeFixture(d, original));
  expect(fixtures(st.doc)).toHaveLength(0);
  st.undo();
  expect(fixtures(st.doc)[0]).toEqual(moved);
});

import { tryWeapon } from '../../examples/studio/arenas/range';
it('uses real simulation fire and reload timing without changing the next match', () => {
  const before = tryWeapon({}, 0, 10);
  expect(before.shots.length).toBe(40);
  expect(tryWeapon({ arsenal: { carbine: { refire: 0.2 } } }, 0, 10).shots.length).toBe(20);
  expect(tryWeapon({ arsenal: { carbine: { damage: 30 } } }, 0, 10).damage).toBeGreaterThan(before.damage);
  expect(tryWeapon({ arsenal: { carbine: { range: 3 } } }, 0, 10).damage).toBe(0);
  expect(tryWeapon({ arsenal: { pistol: { reload: 0.2 } } }, 3, 10).shots.length).toBeGreaterThan(
    tryWeapon({}, 3, 10).shots.length,
  );
  expect(tryWeapon({}, 0, 10)).toEqual(before);
});

import { arenaChecksum } from '../../examples/tethered/src/sim/arenaChecksum';
import { arenaBytes } from '../../examples/studio/arenas/file';

it('checks exact file identity independently of field order and formatting', () => {
  const a = sample();
  const b = Object.fromEntries(Object.entries(a).reverse()) as typeof a;
  expect(arenaChecksum(b)).toBe(arenaChecksum(a));
  const c = structuredClone(a);
  c.boxes[0].min.x += 1e-8;
  expect(arenaChecksum(c)).not.toBe(arenaChecksum(a));
});
it('rejects huge UTF-8, excess items and invalid nested numbers before registration', () => {
  const a = sample();
  expect(() => readArena(JSON.stringify({ ...a, notes: '☀'.repeat(arenaBytes / 2) }))).toThrow(/2 MiB/);
  expect(() => readArena({ ...a, boxes: Array(5001).fill(a.boxes[0]) })).toThrow(/boxes/);
  expect(() => readArena({ ...a, relays: [{ x: 0, y: 0, z: 0, radius: '3' }] })).toThrow(/radius/);
  expect(() => readArena({ ...a, relays: [{ x: 0, y: 0, z: 0, yaw: NaN }] })).toThrow(/yaw/);
  expect(() => readArena({ ...a, boxes: [{ ...a.boxes[0], kind: 'constructor' }] })).toThrow(/kind/);
});
it('keeps extension fields when a designer document becomes a native map file', () => {
  const a = readArena({
    ...sample(),
    relays: [{ x: 0, y: 0, z: 0, radius: 5, yaw: 1 }],
    vehicles: [{ pos: { x: 4, y: 0, z: 2 }, yaw: 1, kind: 'bike', team: -1, radius: 4 }],
  });
  const copy = readArena(mapToJSON(buildMap(docFromMap(a, false)).map));
  expect(copy.look).toEqual(a.look);
  expect(copy.arsenal).toEqual(a.arsenal);
  expect(copy.relays).toEqual(a.relays);
  expect(copy.vehicles).toEqual(a.vehicles);
});

import { ShutterField, riftLanes } from '../../examples/tethered/src/client/shutters';
import { World } from '../../examples/tethered/src/sim/world';
it('gives the shipped arenas the look they had by name', () => {
  const look = (id: string) => MAPS[id]().look;
  const having = (key: 'night' | 'lanes' | 'darkScore' | 'openAir') => Object.keys(MAPS).filter((id) => look(id)?.[key]);
  expect(having('night')).toEqual(['nightfall']);
  expect(Object.keys(MAPS).filter((id) => look(id)?.dressing === 'array')).toEqual(['nightfall']);
  expect(having('lanes')).toEqual(['rift']);
  expect(having('darkScore').sort()).toEqual(['deepcut', 'nightfall', 'smelter']);
  // The basin's ground is open air by its terrain as well.
  expect(having('openAir').sort()).toEqual(['basin', 'railhead', 'rift']);
});
it('paints lanes in an arena of any making, and none where no gate stands on the line of a relay', () => {
  const st = new EditorState(docFromMap(blankMap('custom:lanes', 'Lanes'), false));
  st.change((d) => addFixture(d, 'shutter', { x: 6, y: 0, z: 0 }));
  const lanes = () => riftLanes(new World(buildMap(st.doc).map, { seed: 1 })).count;
  expect(lanes()).toBe(0);
  st.change((d) => addFixture(d, 'relay', { x: 0, y: 0, z: 9 }));
  expect(lanes()).toBe(0);
  st.change((d) => addFixture(d, 'relay', { x: 0, y: 0, z: 0 }));
  expect(lanes()).toBeGreaterThan(0);
  expect(new ShutterField(new World(buildMap(st.doc).map, { seed: 1 })).group).toBeDefined();
});
