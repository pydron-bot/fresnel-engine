import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { readMap, encodeMap, editRoad } from '../examples/curbside-city/workshop/roads';
import {
  exportProfile,
  importProfile,
  profileStore,
  parseProfile,
} from '../examples/curbside-city/workshop/profile';
import { defaultSave, storeCurbsideSave, loadCurbsideSave } from '../examples/curbside-city/story/curbsideSave';
const file = (map: string) => readFileSync('examples/public/assets/curbside/maps/' + map + '.json', 'utf8');

describe('Curbside road editor', () => {
  it.each(['city', 'lowkey', 'northridge', 'testlake'])('round trips %s as a playable custom map', (id) => {
    const map = readMap(file(id));
    const original = JSON.parse(file(id));
    expect(map.id).toBe(id);
    expect(map.roads.nodes.length).toBe(original.roads.nodes.length);
    expect(map.roads.edges.length).toBe(original.roads.edges.length);
    expect(map.content.jobs.length).toBe(original.content?.jobs?.length ?? 0);
    expect(readMap(encodeMap(map))).toEqual(map);
  });
  it('edits the road graph and rejects degenerate links and moves', () => {
    const map = readMap(file('testlake'));
    const first = map.roads.nodes[0];
    const count = map.roads.edges.length;
    editRoad(map, 'extend', first, first.x - 40, first.z);
    const next = map.roads.nodes.at(-1)!;
    expect(map.roads.edges.at(-1)?.b).toBe(next.id);
    expect(() => editRoad(map, 'extend', first, next.x, next.z, next)).toThrow();
    expect(() => editRoad(map, 'move', first, next.x, next.z)).toThrow();
    editRoad(map, 'move', next, next.x, next.z + 8);
    editRoad(map, 'control', next, 0, 0);
    editRoad(map, 'spawn', next, next.x, next.z);
    const saved = readMap(encodeMap(map));
    expect(saved.roads.edges).toHaveLength(count + 1);
    expect(saved.roads.nodes.at(-1)?.control).toBe('stop');
    expect(saved.places.spawn.x).toBe(next.x);
  });
  it('rejects wrong formats, markup and bad references', () => {
    expect(() => readMap('{}')).toThrow();
    const data = JSON.parse(file('testlake'));
    data.name = '<img>';
    expect(() => readMap(JSON.stringify(data))).toThrow();
    data.name = 'Test';
    data.roads.edges[0].a = 'missing';
    expect(() => readMap(JSON.stringify(data))).toThrow();
  });
});

describe('Curbside campaign backup', () => {
  function setup() {
    const data = new Map<string, string>();
    const raw = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        data.set(k, v);
      },
      removeItem: (k: string) => {
        data.delete(k);
      },
    };
    const profile = profileStore(raw, 'local:');
    const map = defaultSave();
    map.cash = 127;
    map.missions = ['first'];
    storeCurbsideSave(map, profile, 'lowkey');
    profile.setItem('fresnel-curbside-v5', JSON.stringify({ v: 5, data: { cash: 127, stamps: [] } }));
    return { raw, profile };
  }
  it('restores across maps while leaving custom, showcase and unrelated keys alone', () => {
    const { raw, profile } = setup();
    raw.setItem('curbside.player', 'external');
    const custom = profileStore(raw, 'local:workshop:');
    custom.setItem('curbside.player', 'custom');
    profile.setItem(
      'curbside.night.v1',
      JSON.stringify([{ time: 44, stars: 2, ghost: [20, 5, 5, 1, 220, 100, 40, 1] }]),
    );
    const old = JSON.parse(exportProfile(profile));
    for (const region of ['lowkey', 'northridge', 'testlake']) delete old.saves['curbside.night.v1.' + region];
    const regional = 'curbside.night.v1.northridge';
    profile.setItem(regional, JSON.stringify([{ time: 82, stars: 1, ghost: [] }]));
    importProfile(profile, JSON.stringify(old));
    expect(JSON.parse(profile.getItem(regional)!)[0].time).toBe(82);
    const backup = exportProfile(profile);
    profile.removeItem(regional);
    profile.removeItem('curbside.night.v1');
    storeCurbsideSave(defaultSave(), profile, 'city');
    importProfile(profile, backup);
    expect(JSON.parse(profile.getItem(regional)!)[0].time).toBe(82);
    expect(JSON.parse(profile.getItem('curbside.night.v1')!)[0].ghost).toHaveLength(8);
    expect(loadCurbsideSave(profile, 'city').cash).toBe(127);
    expect(loadCurbsideSave(profile, 'lowkey').missions).toEqual(['first']);
    expect(custom.getItem('curbside.player')).toBe('custom');
    expect(raw.getItem('curbside.player')).toBe('external');
  });
  it('rejects other games and restores old values if storage fills up', () => {
    const { profile } = setup();
    const backup = exportProfile(profile);
    expect(() => parseProfile('{}')).toThrow();
    const other = JSON.parse(backup);
    other.saves['curbside.player'].v = 2;
    expect(() => importProfile(profile, JSON.stringify(other))).toThrow();
    profile.setItem('fresnel-curbside-v5', 'old');
    const limited = {
      ...profile,
      setItem(k: string, v: string) {
        if (k === 'curbside.player') throw Error('full');
        profile.setItem(k, v);
      },
    };
    expect(() => importProfile(limited, backup)).toThrow('full');
    expect(profile.getItem('fresnel-curbside-v5')).toBe('old');
  });
});
