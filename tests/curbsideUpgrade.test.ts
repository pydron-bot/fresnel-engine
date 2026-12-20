import { expect, it } from 'vitest';
import { carryClassicProgress } from '../examples/curbside-city/workshop/upgrade';
import { profileStore } from '../examples/curbside-city/workshop/profile';
import { loadCurbsideSave, storeCurbsideSave, defaultSave } from '../examples/curbside-city/story/curbsideSave';
const prefix = 'curbside:/curbside/:';
function setup() {
  const data = new Map<string, string>();
  const store = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
  };
  for (const id of ['city', 'lowkey', 'northridge', 'testlake']) {
    const map = defaultSave();
    map.cash = 4703;
    map.missions = [id];
    map.packages = [1, 3];
    map.unlocks = ['scanner'];
    storeCurbsideSave(map, store, id);
  }
  return { data, store, dest: profileStore(store, prefix) };
}
it('copies the shared wallet and all four campaigns once, preserving rollback saves', () => {
  const { data, store, dest } = setup();
  const old = new Map(data);
  expect(carryClassicProgress(store, prefix)).toBe('copied');
  for (const id of ['city', 'lowkey', 'northridge', 'testlake']) {
    const save = loadCurbsideSave(dest, id);
    expect(save.cash).toBe(4703);
    expect(save.missions).toEqual([id]);
    expect(save.unlocks).toContain('scanner');
  }
  storeCurbsideSave(defaultSave(), dest, 'city');
  expect(carryClassicProgress(store, prefix)).toBe('complete');
  expect(loadCurbsideSave(dest, 'city').cash).toBe(0);
  for (const [key, value] of old) expect(data.get(key)).toBe(value);
});
it('keeps separate installs and existing campaigns independent', () => {
  const { store, dest } = setup();
  for (const path of ['curbside:/fresnel-engine/curbside/:', '', prefix + 'workshop:city:'])
    expect(carryClassicProgress(store, path)).toBe('separate');
  storeCurbsideSave(defaultSave(), dest, 'city');
  expect(carryClassicProgress(store, prefix)).toBe('existing');
  expect(loadCurbsideSave(dest, 'city').cash).toBe(0);
});
it('recovers from interruption, refuses future saves and never changes the source', () => {
  const { store, dest } = setup();
  const key = 'curbside.save.lowkey',
    text = store.getItem(key)!;
  store.setItem(key, '{"v":2,"cash":42}');
  expect(() => carryClassicProgress(store, prefix)).toThrow();
  expect(dest.getItem('curbside.player')).toBeNull();
  store.setItem(key, text);
  expect(() =>
    carryClassicProgress(
      {
        ...store,
        setItem(k, v) {
          if (k.endsWith(key)) throw Error('quota');
          store.setItem(k, v);
        },
      },
      prefix,
    ),
  ).toThrow('quota');
  expect(carryClassicProgress(store, prefix)).toBe('copied');
  expect(dest.getItem(key)).toBe(text);
  expect(store.getItem(key)).toBe(text);
});
it('moves showcase records into an independent copy without carrying them into the classic installation', () => {
  const { store } = setup();
  const demo = 'fresnel:curbside-city:';
  store.setItem('curbside.night.v1', '[{"time":42}]');
  expect(carryClassicProgress(store, demo)).toBe('copied');
  const separate = profileStore(store, demo);
  expect(separate.getItem('curbside.night.v1')).toBe('[{"time":42}]');
  storeCurbsideSave(defaultSave(), separate, 'lowkey');
  expect(loadCurbsideSave(store, 'lowkey').cash).toBe(4703);
  expect(carryClassicProgress(store, prefix)).toBe('copied');
  expect(profileStore(store, prefix).getItem('curbside.night.v1')).toBeNull();
});
