import { it, expect } from 'vitest';
import {
  originalCampfire,
  starters,
  campfire,
  ceiling,
  move,
  readFire,
  roll,
  History,
  update,
} from '../examples/studio/effects/model';
import { box, encodeScene, decodeScene } from '../src/experimental/scene';
import { serializeEffectFile, parseEffectFile } from '../src/experimental/effects/format';
import { CAMPFIRE_EFFECT } from '../src/experimental/effects/presets';

it('pins endpoints, keeps stops ordered and undoes a whole finger stroke', () => {
  const history = new History(campfire());
  for (let i = 0; i < 30; i++) history.change(move(history.file, 0, 'size', 1, i / 10, i));
  history.commit();
  expect(history.file.emitters[0].size.keys[1]).toEqual({ t: 0.98, v: ceiling(0) });
  history.change(move(history.file, 0, 'color', 1, 1, 0));
  // The revised flame's next stop is 0.72. Old files keep their original 0.68 stop.
  expect(history.file.emitters[0].color.stops[1].t).toBeCloseTo(0.7);
  const legacy = readFire(parseEffectFile(serializeEffectFile(originalCampfire)));
  expect(move(legacy, 0, 'color', 1, 1, 0).emitters[0].color.stops[1].t).toBeCloseTo(0.66);
  history.cancel();
  history.undo();
  expect(history.canUndo).toBe(false);
  expect(history.file).toEqual(CAMPFIRE_EFFECT);
  expect(move(history.file, 0, 'color', 0, 0.8, 0)).toEqual(history.file);
});
it('keeps all rolls readable and deterministic without changing other emitters', () => {
  for (let seed = 0; seed < 50; seed++) {
    const f = campfire(),
      n = seed % 4,
      d = roll(f, n, seed);
    expect(readFire(d)).toEqual(roll(f, n, seed));
    expect(d.emitters[(n + 1) % 4]).toBe(f.emitters[(n + 1) % 4]);
  }
});
it('round trips an edited v1 file with the behavior off on a scene object', () => {
  const d = update(campfire(), 0, (e) => ({
    ...e,
    behaviors: e.behaviors.map((b) => (b.kind === 'wind' ? { ...b, enabled: false } : b)),
  }));
  const effect = readFire(parseEffectFile(serializeEffectFile(d)));
  const obj = { ...box('pit'), effect };
  const node = decodeScene(encodeScene({ version: 1, nodes: [obj] })).nodes[0] as typeof obj;
  expect(readFire(node.effect)).toEqual(d);
  expect(node.effect.emitters[0].behaviors[2].enabled).toBe(false);
});
it('refuses changed capacity, corrupt keys and unsupported effects before allocating particles', () => {
  for (const patch of [
    { maxParticles: 1e9 },
    { size: { keys: [] } },
    { behaviors: [] },
    { color: { stops: [{ t: 0, rgb: [1, 2, 3] }] } },
    { rate: -1 },
  ]) {
    expect(() => readFire(update(campfire(), 0, (e) => ({ ...e, ...patch }) as typeof e))).toThrow();
  }
  expect(() => readFire({ ...campfire(), id: 'other' })).toThrow();
});

it('round trips all twelve starters, each rolled emitter and original Campfire edits', () => {
  expect(starters.length).toBe(12);
  for (const file of [...starters, originalCampfire]) {
    expect(readFire(file)).toEqual(file);
    for (let i = 0; i < file.emitters.length; i++) {
      const edited = roll(file, i, i + 1);
      expect(readFire(parseEffectFile(serializeEffectFile(edited)))).toEqual(edited);
      expect(() => readFire(update(file, i, (e) => ({ ...e, maxParticles: 1e9 })))).toThrow();
    }
  }
});
