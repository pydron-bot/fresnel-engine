/**
 * The six editors as a project sees them. Each keeps its work in this browser its own way, and nothing here changes
 * that: listing and packing only read, and `place` writes a document exactly as the editor would have saved it.
 */
import {
  contentHash,
  createWorld,
  newWorldId,
  packCampaign,
  packPrefab,
  packScene,
  packWorld,
  parseProjectRef,
  projectRef,
  readDirector,
  unpackCampaign,
  unpackPrefab,
  unpackScene,
  unpackWorld,
  type CampaignProjectDocument,
  type PrefabProjectDocument,
  type ProjectPacker,
  type ProjectRef,
  type ProjectUnpacker,
  type SceneDocument,
  type WorldProjectDocument,
} from 'fresnel-engine/experimental';
import type { MusicDef } from '../../../src/audio/musicTypes';
import { keepOriginal } from '../../../src/core/storage';
import { DraftWriter, listDrafts, readDraft } from '../../../tools/editor/autosave';
import { draftKey as MUSIC } from '../../../tools/editor/music/files';
import { listPrefabs, prefabModels, savePrefab } from '../../../tools/editor/worldPrefabs';
import { IndexedWorldStore, listWorlds } from '../../../tools/editor/worldStore';
import { plantedDistrict } from '../../curbside-city/districtPlanting';
import { isPlaceId, type CurbsideMapId } from '../../curbside-city/places/ids';
import { placeFor } from '../../curbside-city/places/index';
import type { EditorDoc } from '../../tethered/src/editor/doc.ts';
import { publishBundle, readBundle } from '../director/release';

/** One piece of work an editor holds. */
export interface EditorWork {
  /** Names the place it is kept in, and stays the same while that is written over. */
  slot: string;
  kind: string;
  name: string;
  detail: string;
  /** Changes whenever the editor saves it. */
  stamp: string;
  /** Other work this one needs beside it: a campaign's edited map. */
  needs?: string;
  /** Why it can't be read. It stays where it is. */
  problem?: string;
}
export interface PackContext {
  to: ProjectPacker;
  /** The project's own document for work in another slot, if it has one. */
  linked(slot: string): ProjectRef | undefined;
}
/** Two versions are the same work when their keys match, or when they have at least half of their parts in common. */
export interface WorkIdentity {
  key?: string;
  parts?: string[];
}
export interface StudioEditor {
  label: string;
  /** The kinds of document it opens. */
  kinds: readonly string[];
  owns(slot: string): boolean;
  list(): Promise<EditorWork[]>;
  /** The work as a project document, with what is inside it filed separately. */
  pack(slot: string, context: PackContext): Promise<unknown>;
  /** Tells a later version of the same work from something else started in the same place. */
  identity(data: unknown): WorkIdentity;
  /** Where a document with no place of its own goes. Undefined: a new place each time. */
  shared?(data: unknown): string;
  /** Write a document into a slot, or a new one. Returns the slot. */
  place(slot: string | undefined, doc: { id: string; name: string; data: unknown }, from: ProjectUnpacker): Promise<string>;
  /** The page that opens a slot. */
  page(slot: string): string | undefined;
}

const read = (key: string) => localStorage.getItem(key);
const stampOf = (text: string) => `${text.length}:${contentHash(text)}`;
const record = (text: string | null): Record<string, any> | null => {
  try {
    const v: unknown = JSON.parse(text ?? 'null');
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
};
const named = (v: unknown, fallback: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : fallback);
/** Store text under a key. Something there that can't be read is kept under a name of its own, as the editors do. */
function write(key: string, text: string, readable: (old: string) => unknown) {
  const old = read(key);
  if (old !== null)
    try {
      readable(old);
    } catch {
      keepOriginal(localStorage, key, old);
    }
  try {
    localStorage.setItem(key, text);
  } catch {
    throw Error('This browser has no room to open it. Free some space and try again.');
  }
}

// ---- Curbside --------------------------------------------------------------------------------
const CURBSIDE = 'studio:curbside:1:';
const MY_MAPS = 'fresnel-curbside-map-slot-';
const curbsideSlots = () => [...Object.keys(localStorage).filter((k) => k.startsWith(CURBSIDE) && !k.includes('.unreadable')), ...[1, 2, 3].map((n) => MY_MAPS + n)];
/** A world of the game as it ships, with the planting Studio adds. The same text the editors start from. */
export async function shippedMap(world: CurbsideMapId): Promise<Record<string, any>> {
  const response = await fetch(`../assets/curbside/maps/${world}.json`);
  if (!response.ok) throw Error(`${placeFor(world).names.full} could not be loaded.`);
  const raw = (await response.json()) as Record<string, any>;
  raw.props.push(...plantedDistrict(world));
  return raw;
}
const curbsideEditor: StudioEditor = {
  label: 'Curbside',
  kinds: ['curbside-map'],
  owns: (slot) => slot.startsWith(CURBSIDE) || slot.startsWith(MY_MAPS),
  async list() {
    return curbsideSlots().flatMap((slot) => {
      const text = read(slot);
      if (!text) return [];
      const map = record(text);
      const world = slot.slice(CURBSIDE.length);
      const where = slot.startsWith(MY_MAPS) ? `My Maps, slot ${slot.slice(MY_MAPS.length)}` : isPlaceId(world) ? `Edited ${placeFor(world).names.full}` : 'Imported map';
      return [{ slot, kind: 'curbside-map', name: named(map?.name, where), detail: where, stamp: stampOf(text), ...(!map && { problem: 'Its draft can’t be read.' }) }];
    });
  },
  pack: async (slot) => JSON.parse(read(slot)!) as unknown,
  identity: (data) => ({ key: String((data as { id?: string }).id) }),
  shared: () => CURBSIDE + 'import',
  async place(slot = CURBSIDE + 'import', { data }) {
    write(slot, JSON.stringify(data), JSON.parse);
    return slot;
  },
  page: (slot) => (slot.startsWith(CURBSIDE) ? `./curbside.html?map=${encodeURIComponent(slot.slice(CURBSIDE.length))}` : undefined),
};

// ---- Director --------------------------------------------------------------------------------
const DIRECTOR = 'studio:director:1:';
const isBundle = (slot: string) => slot === DIRECTOR + 'import';
const directorEditor: StudioEditor = {
  label: 'Director',
  kinds: ['campaign'],
  owns: (slot) => slot.startsWith(DIRECTOR),
  async list() {
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(DIRECTOR) && !k.includes('.unreadable'))
      .map((slot) => {
        const text = read(slot)!;
        const world = slot.slice(DIRECTOR.length);
        const saved = record(text);
        const project = isBundle(slot) ? saved?.project : saved;
        const draft = CURBSIDE + world;
        return {
          slot,
          kind: 'campaign',
          name: named(project?.title, 'Campaign'),
          detail: isBundle(slot) ? 'Imported campaign' : `Campaign on ${world === 'dead-air' ? 'Dead Air’s map' : placeFor(world).names.full}`,
          stamp: stampOf(text),
          ...(isPlaceId(world) && read(draft) !== null && { needs: draft }),
          ...(!project && { problem: 'Its draft can’t be read.' }),
        };
      });
  },
  async pack(slot, { to, linked }) {
    const text = read(slot)!;
    const world = slot.slice(DIRECTOR.length);
    if (isPlaceId(world)) return packCampaign(readDirector(text), linked(CURBSIDE + world) ?? projectRef('curbside-map', 'curbside/' + world), to);
    let bundle: ReturnType<typeof readBundle>;
    if (isBundle(slot)) bundle = readBundle(text);
    else {
      const sample = await fetch('../studio-samples/dead-air.fdirector');
      if (!sample.ok) throw Error('Dead Air’s map could not be loaded.');
      bundle = { ...readBundle(await sample.text()), project: readDirector(text) };
    }
    const map = JSON.parse(bundle.streets) as { name?: string };
    return packCampaign(bundle.project, await to.document('curbside-map', named(map.name, bundle.project.title), map), to);
  },
  identity: (data) => ({ key: (data as CampaignProjectDocument).title, parts: (data as CampaignProjectDocument).missions.map((m) => m.id) }),
  shared: () => DIRECTOR + 'import',
  async place(slot = DIRECTOR + 'import', { data }, from) {
    const campaign = data as CampaignProjectDocument;
    const project = await unpackCampaign(campaign, from);
    if (!isBundle(slot)) write(slot, JSON.stringify(project), readDirector);
    else {
      if (!campaign.map) throw Error('This campaign has no map. Give it one first.');
      const r = parseProjectRef(campaign.map)!;
      const map = r.dependency && isPlaceId(r.name) ? await shippedMap(r.name) : await from.document(campaign.map);
      write(slot, publishBundle(project, JSON.stringify(map)), readBundle);
    }
    return slot;
  },
  page: (slot) => `./director.html?map=${encodeURIComponent(slot.slice(DIRECTOR.length))}`,
};

// ---- TETHER ----------------------------------------------------------------------------------
const TETHER_MAPS = 'tethered.maps';
const TETHER_SESSION = 'tethered.editor.autosave';
const arena = (slot: string) => slot.slice(TETHER_MAPS.length + 1);
const tetherMaps: StudioEditor = {
  label: 'TETHER',
  kinds: ['tether-map'],
  owns: (slot) => slot.startsWith(TETHER_MAPS + '/'),
  async list() {
    return Object.entries(record(read(TETHER_MAPS)) ?? {}).map(([id, map]) => ({
      slot: `${TETHER_MAPS}/${id}`,
      kind: 'tether-map',
      name: named(map?.name, id),
      detail: 'Saved arena',
      stamp: stampOf(JSON.stringify(map)),
    }));
  },
  pack: async (slot) => record(read(TETHER_MAPS))![arena(slot)] as unknown,
  // Kept by ID, so whatever is under it is the same arena.
  identity: () => ({ key: 'arena' }),
  async place(slot, { data, name }) {
    const text = read(TETHER_MAPS);
    const all = text === null ? {} : record(text);
    if (!all) throw Error('The arenas saved here can’t be read, so nothing was added to them.');
    let id = slot && arena(slot);
    if (!id) {
      const own = String((data as { id?: string }).id ?? '');
      const stem = own.startsWith('custom:') ? own : 'custom:' + (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'arena');
      id = stem;
      for (let n = 2; Object.hasOwn(all, id); n++) id = `${stem}-${n}`;
    }
    write(TETHER_MAPS, JSON.stringify({ ...all, [id]: { ...(data as object), id } }), JSON.parse);
    return `${TETHER_MAPS}/${id}`;
  },
  page: (slot) => `../tethered/editor.html?map=${encodeURIComponent(arena(slot))}`,
};
const tetherSession: StudioEditor = {
  label: 'TETHER',
  kinds: ['tether-session'],
  owns: (slot) => slot === TETHER_SESSION,
  async list() {
    const saved = record(read(TETHER_SESSION));
    // Without unsaved edits it only repeats a saved arena.
    if (saved?.dirty !== true) return [];
    return [{ slot: TETHER_SESSION, kind: 'tether-session', name: named(saved.doc?.name, 'Untitled arena'), detail: 'Unsaved session', stamp: stampOf(JSON.stringify(saved.doc)) }];
  },
  pack: async () => record(read(TETHER_SESSION))!.doc as EditorDoc,
  identity: (data) => ({ key: (data as EditorDoc).id }),
  shared: () => TETHER_SESSION,
  async place(_, { data }) {
    write(TETHER_SESSION, JSON.stringify({ doc: data, savedId: null, dirty: true }), JSON.parse);
    return TETHER_SESSION;
  },
  page: () => '../tethered/editor.html',
};

// ---- Scene -----------------------------------------------------------------------------------
const SCENE = 'scene/';
const sceneEditor: StudioEditor = {
  label: 'Scene',
  kinds: ['scene'],
  owns: (slot) => slot.startsWith(SCENE),
  async list() {
    const { main, copies } = await listDrafts('latest');
    return [...(main ? [main] : []), ...copies].map((d) => ({
      slot: SCENE + d.id,
      kind: 'scene',
      name: named(d.name, 'Scene'),
      detail: `${d.id === 'main' ? 'Scene draft' : 'Recovery copy of a scene'} · ${d.nodes} objects`,
      stamp: d.version,
    }));
  },
  async pack(slot, { to }) {
    const draft = await readDraft('latest', slot.slice(SCENE.length));
    if (!draft) throw Error('That scene is no longer here.');
    return packScene(draft.project, to);
  },
  identity: (data) => ({ parts: (data as SceneDocument).nodes.slice(0, 400).map((n) => n.id) }),
  shared: () => SCENE + 'main',
  async place(_, { data }, from) {
    const project = await unpackScene(data as SceneDocument, from);
    const { main } = await listDrafts('latest');
    // Takes the place of exactly the draft that was looked at. A newer one makes this a recovery copy instead.
    const saved = await new DraftWriter('latest', main?.version).save(project);
    if (saved.id !== 'main') throw Error('The Scene editor saved something in another tab just now. Try again.');
    return SCENE + 'main';
  },
  page: (slot) => (slot === SCENE + 'main' ? './index.html?continue=1' : undefined),
};

// ---- Worlds ----------------------------------------------------------------------------------
const WORLD = 'world/';
const worldEditor: StudioEditor = {
  label: 'Worlds',
  kinds: ['world'],
  owns: (slot) => slot.startsWith(WORLD),
  async list() {
    const { worlds } = await listWorlds();
    const out: EditorWork[] = [];
    for (const w of worlds) {
      // The samples count once somebody has edited them.
      if (!w.slot.startsWith('w-') && w.slot !== 'imported' && w.generation <= 1) continue;
      const m = record((await new IndexedWorldStore(w.slot).get('manifest')) ?? null);
      out.push({ slot: WORLD + w.slot, kind: 'world', name: named(w.name, 'World'), detail: `World · ${w.tiles} ${w.tiles === 1 ? 'tile' : 'tiles'}`, stamp: `${m?.id ?? ''}:${w.generation}` });
    }
    return out;
  },
  pack: (slot, { to }) => packWorld(new IndexedWorldStore(slot.slice(WORLD.length)), to),
  // Every imported world goes to the same place, so its objects say whether this is still the one the project knows.
  identity: (data) => ({ parts: (data as WorldProjectDocument).tiles.flatMap((t) => t.nodes.map((n) => n.id)).slice(0, 2000) }),
  async place(slot, { data }, from) {
    const world = await unpackWorld(data as WorldProjectDocument, from);
    const at = slot?.slice(WORLD.length) ?? 'w-' + newWorldId();
    await createWorld(new IndexedWorldStore(at), world.name, world.tiles, world.spawn, world.assets);
    return WORLD + at;
  },
  page(slot) {
    const at = slot.slice(WORLD.length);
    const stress = /^stress-(\d+)$/.exec(at);
    return stress ? `./world.html?world=stress&n=${stress[1]}` : `./world.html?world=${encodeURIComponent(at)}`;
  },
};
const PREFAB = 'prefab/';
const prefabLibrary: StudioEditor = {
  label: 'Worlds',
  kinds: ['prefab'],
  owns: (slot) => slot.startsWith(PREFAB),
  list: async () =>
    (await listPrefabs()).map((p) => ({ slot: PREFAB + p.id, kind: 'prefab', name: named(p.name, 'Prefab'), detail: 'In the prefab library of Worlds', stamp: 'kept' })),
  async pack(slot, { to }) {
    const p = (await listPrefabs()).find((x) => PREFAB + x.id === slot);
    if (!p) throw Error('That prefab is no longer in the library.');
    const data = await prefabModels(p);
    return packPrefab(p.group, new Map(p.assets.map((a, i) => [a.id, { name: a.name, data: data[i] }])), to);
  },
  identity: () => ({ key: 'prefab' }),
  async place(_, { data, name }, from) {
    // The library only adds and deletes, so another version is another entry.
    const { group, models } = await unpackPrefab(data as PrefabProjectDocument, from);
    const id = crypto.randomUUID();
    const assets = [...models].map(([key, m]) => ({ id: key, name: m.name, bytes: m.data.byteLength })).sort((a, b) => (a.id < b.id ? -1 : 1));
    await savePrefab({ id, name: name.slice(0, 64), group, assets }, new Map([...models].map(([key, m]) => [key, m.data])));
    return PREFAB + id;
  },
  page: () => './world.html?world=sample',
};

// ---- Music -----------------------------------------------------------------------------------
const musicEditor: StudioEditor = {
  label: 'Music',
  kinds: ['music'],
  owns: (slot) => slot === MUSIC,
  async list() {
    const text = read(MUSIC);
    if (!text) return [];
    const track = record(text);
    return [{ slot: MUSIC, kind: 'music', name: named(track?.name, 'Score'), detail: 'Score draft', stamp: stampOf(text), ...(!track && { problem: 'Its draft can’t be read.' }) }];
  },
  pack: async () => JSON.parse(read(MUSIC)!) as unknown,
  // Renaming a score, or rewriting it under the same name, is still the same score.
  identity(data) {
    const { name, score } = data as MusicDef;
    return { key: name, parts: (score ?? []).map((s) => contentHash(JSON.stringify(s))) };
  },
  shared: () => MUSIC,
  async place(_, { data }) {
    write(MUSIC, JSON.stringify(data), JSON.parse);
    return MUSIC;
  },
  page: () => './music.html',
};

/** Maps before campaigns, so a campaign finds its map in the project. */
export const studioEditors: readonly StudioEditor[] = [curbsideEditor, tetherMaps, tetherSession, sceneEditor, worldEditor, prefabLibrary, musicEditor, directorEditor];
