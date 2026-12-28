/** The street plants of a Curbside map, from the game's folder through Studio and back: each stands once, in its place. */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { plantedDistrict, plantsOf } from '../examples/curbside-city/districtPlanting';
import { PLACE_IDS, PLACES, startOf } from '../examples/curbside-city/places/index';
import { withLinks } from '../examples/curbside-city/travel/links';
import type { MapFile, MapProp } from '../examples/curbside-city/workshop/mapFile';
import { encodeMap, readMap } from '../examples/curbside-city/workshop/roads';
import { CurbsideDocument } from '../examples/studio/curbsideDocument';
import { fileForGame, withPlants, type StudioMap } from '../examples/studio/curbsidePlants';
import { publishBundle, readBundle } from '../examples/studio/director/release';
import { shippedMap } from '../examples/studio/project/editors';
import { curbsideProjects } from '../examples/studio/projects';
import type { CityMapFile } from '../src/kits/urban/index';

type Id = (typeof PLACE_IDS)[number];
const text = (id: string) => readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8');
const shipped = (id: string): MapFile => JSON.parse(text(id));
/** The same without a `planting` list, as it is until somebody puts an exported town in the game's folder. */
const bare = (id: string): MapFile => {
  const map = shipped(id);
  delete map.planting;
  return map;
};
/** As `studio/curbside.ts` opens a town of the game. */
const open = (id: Id, from = text(id)) => {
  const planted = withPlants(JSON.parse(from), id);
  return new CurbsideDocument(planted ? JSON.stringify(planted) : from);
};
/** Opened with the plants the town was given in its definition. */
const asDefined = (id: Id) => open(id, JSON.stringify(bare(id)));
const exported = (doc: CurbsideDocument): MapFile => JSON.parse(doc.exportForGame());
/** Everything the game stands about its own map, in its order (`game.ts`): the map's, its poles and clutter, the plants. */
const inGame = (map: MapFile, id: Id) => {
  const game = withLinks(map as unknown as CityMapFile);
  return [...game.props!, { kind: 'poles and clutter' }, ...plantsOf(map, id)];
};
/** A draft from before there were marks: the town's plants at the end of its props, and nothing to say so. */
const oldDraft = (id: Id, change: (plants: MapProp[]) => MapProp[] = (p) => p) => {
  const raw = bare(id);
  raw.props.push(...change(plantedDistrict(id)));
  return JSON.stringify(raw);
};
const planted = PLACE_IDS.filter((id) => plantedDistrict(id).length);
const spots = (props: readonly MapProp[]) => props.map((p) => `${p.kind} ${p.x} ${p.z}`).sort();

describe.each(PLACE_IDS)('%s through Studio', (id) => {
  it('goes back into the game as it came, in the same order', () => {
    // (The file Export writes, not a draft or a file of a project folder: those have the plants among the props.)
    expect(shipped(id).props.some((p) => p.planted)).toBe(false);
    const doc = open(id), file = exported(doc);
    // The file is the shipped one, with its plants beside its props.
    const { planting, ...rest } = file;
    expect(rest).toEqual(bare(id));
    expect(planting ?? []).toEqual(plantsOf(shipped(id), id));
    if (!planting) expect(doc.exportForGame()).toBe(text(id));
    expect(inGame(file, id)).toEqual(inGame(shipped(id), id));
    expect(doc.exportForGame()).not.toMatch(/"planted"|plantingUnsure/);
    // Once in the game's folder it opens in Studio again, and is exported again, without a change.
    expect(exported(new CurbsideDocument(JSON.stringify(withPlants(exported(doc), id) ?? file)))).toEqual(file);
    expect(new CurbsideDocument(doc.exportForGame()).export()).toBe(doc.export());
  });

  it('is test driven, bundled and road-edited with its plants among its props', () => {
    const doc = asDefined(id), all = [...bare(id).props, ...plantedDistrict(id)];
    for (const from of [doc.export(), doc.exportForGame()]) {
      const drive = readMap(from);
      expect(spots(drive.props)).toEqual(spots(all));
      expect(drive).not.toHaveProperty('planting');
      expect(drive.props.some((p) => 'planted' in p)).toBe(false);
      // A My Maps slot, saved from that drive, comes back to Studio whole.
      const slot = new CurbsideDocument(encodeMap(drive));
      expect(slot.map.plantingUnsure).toBeUndefined();
      expect(plantsOf(exported(slot), id)).toEqual(plantedDistrict(id));
    }
  });

  it('keeps its edits: a prop added goes after the map’s own, before the plants', () => {
    const doc = asDefined(id), lamp: MapProp = { kind: 'streetlamp', x: 1, z: 2, heading: 0, scale: 1 };
    doc.edit((m) => m.props.push(lamp));
    expect(exported(doc).props).toEqual([...bare(id).props, lamp]);
    expect(plantsOf(exported(doc), id)).toEqual(plantedDistrict(id));
  });
});

it('has plants to add in three towns, none of them in the map file too', () => {
  expect(planted.map((id) => [id, plantedDistrict(id).length])).toEqual([['city', 132], ['lowkey', 131], ['northridge', 96]]);
  for (const id of planted) expect(plantsOf(bare(id), id)).toHaveLength(plantedDistrict(id).length);
});

describe.each(planted)('%s, its plants', (id) => {
  const known = plantedDistrict(id), last = bare(id).props.length;

  it('stands a moved one in its new place and leaves a removed one out', () => {
    const doc = asDefined(id);
    doc.edit((m) => Object.assign(m.props[last + 4], { x: 1.5, z: 2.5 }));
    doc.edit((m) => m.props.splice(last + 7, 1));
    const want = known.map((p, i) => (i === 4 ? { ...p, x: 1.5, z: 2.5 } : p)).filter((_, i) => i !== 7);
    const file = exported(new CurbsideDocument(doc.export()));
    expect(plantsOf(file, id)).toEqual(want);
    expect(file.props).toEqual(bare(id).props);
    doc.history(false);
    doc.history(false);
    expect(plantsOf(exported(doc), id)).toEqual(known);
  });

  it('adds none to a town whose plants were all removed', () => {
    const doc = asDefined(id);
    doc.edit((m) => (m.props = m.props.filter((p) => !p.planted)));
    const again = new CurbsideDocument(doc.export());
    expect(plantsOf(exported(again), id)).toEqual([]);
    expect(new CurbsideDocument(again.exportForGame()).exportForGame()).toBe(again.exportForGame());
  });

  it('knows them in a draft, project file or campaign from before the marks', () => {
    const project = { version: 1, title: 'Old', missions: [{ id: 'one', title: 'One', reward: 1, seconds: 0, failOnWreck: false, goals: [{ label: 'There', kind: 'reach', x: 0, z: 0, radius: 10, hold: 0 }] }] };
    const bundle = readBundle(publishBundle(project as Parameters<typeof publishBundle>[0], oldDraft(id))).streets;
    for (const old of [oldDraft(id), bundle]) {
      const doc = new CurbsideDocument(old);
      expect(doc.map.plantingUnsure).toBeUndefined();
      expect(exported(doc)).toEqual({ ...bare(id), planting: known });
    }
  });

  it('counts what an old draft had changed, so the page can ask, and exports it as drawn', () => {
    const moved = { ...known[2], x: 5, z: 6 };
    const old = oldDraft(id, (p) => [...p.slice(0, 2), moved, ...p.slice(3, 9), ...p.slice(10)]);
    let doc = new CurbsideDocument(old);
    expect(doc.map.plantingUnsure).toBe(2);
    // Still so after the next edit and visit.
    doc.edit((m) => (m.name = 'Mine'));
    doc = new CurbsideDocument(doc.export());
    expect(doc.map.plantingUnsure).toBe(2);
    const file = exported(doc);
    expect(file).not.toHaveProperty('plantingUnsure');
    // The moved one is still a plant, by its place in the list: nothing before the plants shifts.
    expect(plantsOf(file, id)).toEqual(known.map((p, i) => (i === 2 ? moved : p)).filter((_, i) => i !== 9));
    expect(file.props).toEqual(bare(id).props);
  });

  it('takes nothing else for a plant in an old draft', () => {
    const lamp: MapProp = { kind: 'streetlamp', x: 1, z: 2, heading: 0, scale: 1 };
    const moved = { ...known[0], x: 5, z: 6 };
    for (const [change, props, plants] of [
      // Added after them, or the first one moved: nobody can tell that from something added.
      [(p) => [moved, ...p.slice(1), lamp], [moved, lamp], known.slice(1)],
      // A plant far from the others in the list, as no Studio left it.
      [(p) => [p[0], ...Array(known.length).fill(lamp), ...p.slice(1)], Array(known.length).fill(lamp), known],
    ] as [(p: MapProp[]) => MapProp[], MapProp[], MapProp[]][]) {
      const file = exported(new CurbsideDocument(oldDraft(id, change)));
      expect(file.props).toEqual([...bare(id).props, ...props]);
      expect(plantsOf(file, id)).toEqual(plants);
    }
  });

  it('gives the same file from Studio’s list of projects', () => {
    const file = (text: string, key = 'studio:curbside:1:' + id) => curbsideProjects({ getItem: (k) => (k === key ? text : null) })[0].file!.forGame!();
    const doc = asDefined(id);
    doc.edit((m) => Object.assign(m.props[last + 4], { x: 1.5 }));
    expect(file(doc.export())).toEqual({ text: doc.exportForGame() });
    expect(file(encodeMap(readMap(asDefined(id).export())), 'fresnel-curbside-map-slot-1').ask).toBeUndefined();
    const old = file(oldDraft(id, (p) => p.slice(1)));
    expect(old.ask).toMatch(new RegExp(`adds ${known.length} street plants.* 1 of them is not`));
    expect(plantsOf(JSON.parse(old.text), id)).toEqual(known.slice(1));
    for (const text of ['{broken', 'null', '{"name":"Mine"}', JSON.stringify(bare(id))]) expect(fileForGame(text)).toEqual({ text });
  });

  it('leaves a map without any of them to the game', () => {
    const file = JSON.stringify(bare(id)), doc = new CurbsideDocument(file);
    expect(doc.export()).toBe(file);
    expect(doc.exportForGame()).toBe(file);
  });

  it('are not planted twice by a file an older Studio exported', () => {
    for (const file of [oldDraft(id), oldDraft(id, (p) => p.slice(1))]) expect(plantsOf(JSON.parse(file), id)).toEqual([]);
  });
});

describe('the map Studio starts a project or a campaign from', () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each(PLACE_IDS)('%s is the one the map editor opens', async (id) => {
    vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync('examples/public/' + url.replace(/^\.\.\//, ''))));
    const map = (await shippedMap(id)) as StudioMap;
    expect(exported(new CurbsideDocument(JSON.stringify(map)))).toEqual(exported(open(id)));
  });
});

describe('where a new game’s car starts', () => {
  it('is where it was in every town, to the centimetre', () => {
    const own: Partial<Record<Id, object>> = { city: { x: -4, z: -14, heading: Math.PI }, palmera: { x: -174, z: -30, heading: Math.PI } };
    const spawn: Partial<Record<Id, MapFile['places']['spawn']>> = { city: { x: 9.5, z: 9.5, heading: 0 }, palmera: { x: -165.6, z: -30, heading: -1.5708 } };
    for (const id of PLACE_IDS) {
      const file = spawn[id] ?? shipped(id).places.spawn;
      expect(startOf(PLACES[id], file), id).toMatchObject(own[id] ?? file);
      expect(!!PLACES[id].start, id).toBe(id in own);
    }
  });
  it('is the start a creator sets', () => {
    for (const id of PLACE_IDS) {
      const doc = open(id);
      doc.edit((m) => Object.assign(m.places.spawn, { x: 9.51, z: 20 }));
      const { spawn } = exported(doc).places;
      expect(startOf(PLACES[id], spawn)).toBe(spawn);
    }
  });
});
