import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLACE_IDS } from '../examples/curbside-city/places/ids';
import { curbsideProjects, directorProjects, readGameMap, tetherProjects, tetherUnsaved } from '../examples/studio/projects';
import { makeMap } from '../examples/tethered/src/sim/map';
import { mapToJSON } from '../examples/tethered/src/sim/mapio';

const memory = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const testlake = readFileSync('examples/public/assets/curbside/maps/testlake.json', 'utf8');

describe('Studio home projects', () => {
  it('lists nothing on a new device', () => {
    const s = memory();
    expect([...curbsideProjects(s), ...tetherProjects(s), ...directorProjects(s)]).toEqual([]);
  });

  it('lists Curbside drafts and My Maps, and hands the exact draft to the game', () => {
    const s = memory({ 'studio:curbside:1:testlake': testlake, 'fresnel-curbside-map-slot-2': '{"name":"Mine"}' });
    const [draft, slot] = curbsideProjects(s);
    expect(draft).toMatchObject({ edit: './curbside.html?map=testlake', handoff: ['fresnel-curbside-custom-map', testlake] });
    // The game's way back leads to that draft. A Workshop slot has no page here to go back to.
    expect(new URL(draft.play!, 'https://a.test/b/').searchParams.get('studio')).toBe('testlake');
    expect(new URL(slot.play!, 'https://a.test/b/').searchParams.get('studio')).toBe('1');
    expect(slot).toMatchObject({ name: 'Mine' });
    expect(slot.edit).toBeUndefined();
  });

  it('names an exported town as the game’s folder and the map editor do', () => {
    const name = (key: string, text: string) => curbsideProjects(memory({ [key]: text }))[0].file!.name;
    for (const id of PLACE_IDS) {
      const text = readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8');
      expect(name('studio:curbside:1:' + id, text)).toBe(id + '.json');
      expect(name('studio:curbside:1:import', JSON.stringify({ ...JSON.parse(text), name: 'Another name' }))).toBe(id + '.json');
    }
    // Not a file for that folder: a slot of the game's road editor, a file with no usable id, one that can't be read.
    expect(name('fresnel-curbside-map-slot-1', testlake)).toBe('test-lake.json');
    for (const id of ['', '../city', 7]) expect(name('studio:curbside:1:import', JSON.stringify({ id, name: 'My Town' }))).toBe('my-town.json');
    expect(name('studio:curbside:1:city', '{broken')).toBe('the-city.json');
  });

  it('still offers an unreadable draft for export, without Play', () => {
    const [p] = curbsideProjects(memory({ 'studio:curbside:1:city': '{broken' }));
    expect(p.play).toBeUndefined();
    expect(p.file?.text).toBe('{broken');
  });

  it('imports a TETHER map, lists it, and says what a second import replaces', () => {
    const s = memory();
    const map = readGameMap(mapToJSON(makeMap('basin')));
    expect(map.game).toBe('tether');
    expect(map.replaces(s)).toBeNull();
    map.store(s);
    const [p] = tetherProjects(s);
    expect(p).toMatchObject({ id: 'custom:basin', play: '../tethered/index.html?map=custom%3Abasin' });
    expect(JSON.parse(p.file!.text).terrain.h.length).toBeGreaterThan(100);
    expect(map.replaces(s)).toBe('Tailings Basin');
  });

  it('never writes over stored TETHER maps it cannot read', () => {
    const s = memory({ 'tethered.maps': '{broken' });
    expect(() => readGameMap(mapToJSON(makeMap('terminal'))).store(s)).toThrow(/cannot be read/);
    expect(s.getItem('tethered.maps')).toBe('{broken');
  });

  it('imports a Curbside map and refuses anything else', () => {
    const s = memory();
    expect(readGameMap(testlake).store(s)).toBe('./curbside.html?map=import');
    expect(curbsideProjects(s)).toHaveLength(1);
    expect(() => readGameMap('nope')).toThrow(/not JSON/);
    expect(() => readGameMap('{"version":1,"nodes":[]}')).toThrow(/Curbside or TETHER/);
  });

  it('reports only a TETHER session with unsaved edits', () => {
    const at = (dirty: boolean) => memory({ 'tethered.editor.autosave': JSON.stringify({ doc: { name: 'WIP' }, dirty }) });
    expect(tetherUnsaved(at(true))).toBe('WIP');
    expect(tetherUnsaved(at(false))).toBeNull();
  });
});
