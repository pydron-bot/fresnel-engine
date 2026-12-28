/**
 * What this browser holds, for Studio home: read-only views over the stores each editor already owns. Nothing here
 * migrates or rewrites a project, so an editor opened directly finds exactly what it left.
 */
import { CUSTOM_MAP_KEY, readMap } from '../curbside-city/workshop/roads';
import { placeFor, placeList } from '../curbside-city/places/index';
import { fileForGame } from './curbsidePlants';
import { readArena } from './arenas/file.ts';

export type Game = 'curbside' | 'tether';
export interface StudioProject {
  id: string;
  name: string;
  detail: string;
  /** Editor page, relative to `examples/studio/`. */
  edit?: string;
  /** Page that plays it; `handoff` is what that page expects in session storage first. */
  play?: string;
  handoff?: [key: string, value: string];
  /** File to download as a backup. */
  file?: { name: string; text: string; /** The file to give for `text`, when it isn't kept as the game reads it, and what to ask first. */ forGame?: () => { text: string; ask?: string } };
}
type Reads = Pick<Storage, 'getItem'>;
type Writes = Pick<Storage, 'getItem' | 'setItem'>;

/** The sandbox first: the quickest to open and the one to try things on. */
export const CURBSIDE_WORLDS: readonly [string, string][] = [...placeList]
  .sort((a, b) => Number(b.id === 'testlake') - Number(a.id === 'testlake'))
  .map((p) => [p.id, p.names.full]);
/** The same worlds in an editor's list, before what it already offers. */
export const listWorlds = (list: HTMLSelectElement) =>
  list.prepend(...CURBSIDE_WORLDS.map(([id]) => new Option(placeFor(id).names.short, id)));
const CURBSIDE_DRAFT = 'studio:curbside:1:';
const CURBSIDE_SLOT = 'fresnel-curbside-map-slot-';
const DIRECTOR_DRAFT = 'studio:director:1:';
const TETHER_MAPS = 'tethered.maps';
const TETHER_AUTOSAVE = 'tethered.editor.autosave';
/** `studio`: the draft the game's "Edit town" button opens (`driveReturn.ts`). */
const CURBSIDE_PLAY = '../curbside-city/index.html?map=custom&play=1&view=chase&studio=';

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);
function parsed(text: string): Loose | null {
  try {
    const v: unknown = JSON.parse(text);
    return isObject(v) ? v : null;
  } catch {
    return null;
  }
}
const nameOf = (v: unknown, fallback: string) => (isObject(v) && typeof v.name === 'string' && v.name.trim() ? v.name.slice(0, 60) : fallback);
const count = (v: unknown) => (Array.isArray(v) ? v.length : 0);
/** The game's folder and the map editor name a town's file by its id. A map without a usable one goes by its name. */
const townFile = (map: Loose | null, name: string) =>
  typeof map?.id === 'string' && /^[\w-]{1,64}$/.test(map.id) ? map.id + '.json' : fileName(name);
const fileName = (name: string) => (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'map') + '.json';

/** Copies an editor kept of drafts it couldn't read (`keepOriginal`), so they can be exported. */
export function keptCopies(s: Reads, key: string, name: string): StudioProject[] {
  const out: StudioProject[] = [];
  for (let n = 1; ; n++) {
    const id = `${key}.unreadable${n > 1 ? `.${n}` : ''}`;
    const text = s.getItem(id);
    if (text === null) return out;
    out.push({ id, name, detail: 'Could not be opened here · kept as it was', file: { name: fileName(name), text } });
  }
}

export function localTowns(s: Reads & Partial<Pick<Storage, 'length' | 'key'>>) {
  const towns: [string, string][] = [];
  for (let i = 0; i < (s.length ?? 0); i++) {
    const key = s.key?.(i);
    if (!key?.startsWith(CURBSIDE_DRAFT + 'town-')) continue;
    const id = key.slice(CURBSIDE_DRAFT.length);
    if (/^town-[a-z0-9-]+$/.test(id)) towns.push([id, nameOf(parsed(s.getItem(key) ?? ''), id)]);
  }
  return towns.sort(([a], [b]) => a.localeCompare(b));
}
export function curbsideProjects(s: Reads): StudioProject[] {
  const out: StudioProject[] = [];
  for (const [id, title] of [...CURBSIDE_WORLDS, ...localTowns(s), ['import', 'Imported map'] as const]) {
    out.push(...keptCopies(s, CURBSIDE_DRAFT + id, title));
    const text = s.getItem(CURBSIDE_DRAFT + id);
    if (!text) continue;
    const map = parsed(text);
    const name = nameOf(map, title);
    out.push({
      id: CURBSIDE_DRAFT + id,
      name,
      detail: map ? `${id === 'import' ? title : 'Edited ' + title} · ${count(map.props)} props` : 'Unreadable draft · export it to keep it',
      edit: './curbside.html?map=' + id,
      ...(map && { play: CURBSIDE_PLAY + id, handoff: [CUSTOM_MAP_KEY, text] as [string, string] }),
      file: { name: townFile(map, name), text, forGame: () => fileForGame(text) },
    });
  }
  for (let i = 1; i <= 3; i++) {
    const text = s.getItem(CURBSIDE_SLOT + i);
    if (!text) continue;
    const map = parsed(text);
    const name = nameOf(map, 'My Map ' + i);
    out.push({
      id: CURBSIDE_SLOT + i,
      name,
      detail: map ? `My Maps, slot ${i} · edited in the game's Workshop` : 'Unreadable map · export it to keep it',
      ...(map && { play: CURBSIDE_PLAY + '1', handoff: [CUSTOM_MAP_KEY, text] as [string, string] }),
      file: { name: fileName(name), text, forGame: () => fileForGame(text) },
    });
  }
  return out;
}

export function directorProjects(s: Reads): StudioProject[] {
  const out: StudioProject[] = [];
  for (const [id, title] of [...CURBSIDE_WORLDS, ['dead-air', 'Dead Air'] as const, ['import', 'Imported'] as const]) {
    const text = s.getItem(DIRECTOR_DRAFT + id);
    if (!text) continue;
    out.push({ id: DIRECTOR_DRAFT + id, name: title + ' campaign', detail: 'Missions, story and cinematics', edit: './director.html?map=' + id });
  }
  return out;
}

/** The TETHER designer's last session, when it holds edits no stored map has. */
export function tetherUnsaved(s: Reads): string | null {
  const a = parsed(s.getItem(TETHER_AUTOSAVE) ?? '');
  return a?.dirty === true ? nameOf(a.doc, 'Untitled map') : null;
}

export function tetherProjects(s: Reads): StudioProject[] {
  const out: StudioProject[] = [];
  const unsaved = tetherUnsaved(s);
  out.push(...keptCopies(s, TETHER_MAPS, 'TETHER maps'), ...keptCopies(s, TETHER_AUTOSAVE, 'TETHER session'));
  if (unsaved) out.push({ id: TETHER_AUTOSAVE, name: unsaved, detail: 'Unsaved session', edit: '../tethered/editor.html' });
  for (const [id, map] of Object.entries(parsed(s.getItem(TETHER_MAPS) ?? '') ?? {})) {
    const q = '?map=' + encodeURIComponent(id);
    const name = nameOf(map, id);
    out.push(...keptCopies(s, `${TETHER_MAPS}.${id}`, name));
    const shape = isObject(map) ? `${map.assault ? 'Attack / defend' : 'Team deathmatch'} · ${count(map.boxes)} boxes` : 'Unreadable map';
    out.push({
      id,
      name,
      detail: shape,
      edit: '../tethered/editor.html' + q,
      play: '../tethered/index.html' + q,
      file: { name: fileName(name), text: JSON.stringify(map) },
    });
  }
  return out;
}

/** Which game a map file is for, and a checked copy of it. Throws with a reason a player can act on. */
export function readGameMap(text: string): { game: Game; name: string; store: (s: Writes) => string; replaces: (s: Reads) => string | null } {
  const raw = parsed(text);
  if (!raw) throw Error('That file is not a map (it is not JSON).');
  // Curbside maps have roads; TETHER maps have boxes.
  if (isObject(raw.roads)) {
    const map = readMap(text);
    const key = CURBSIDE_DRAFT + 'import';
    return {
      game: 'curbside',
      name: map.name,
      replaces: (s) => (s.getItem(key) ? nameOf(parsed(s.getItem(key)!), 'the imported map') : null),
      store(s) {
        s.setItem(key, text);
        return './curbside.html?map=import';
      },
    };
  }
  if (Array.isArray(raw.boxes)) {
    const map = readArena(text);
    const id = map.id.startsWith('custom:') ? map.id : ('custom:' + map.id).slice(0, 64); // As long as the game reads.
    const all = (s: Reads) => {
      const stored = s.getItem(TETHER_MAPS);
      const maps = stored ? parsed(stored) : {};
      if (!maps) throw Error('Stored TETHER maps cannot be read, so nothing was added.');
      return maps;
    };
    return {
      game: 'tether',
      name: map.name,
      replaces: (s) => (Object.hasOwn(all(s), id) ? nameOf(all(s)[id], id) : null),
      store(s) {
        s.setItem(TETHER_MAPS, JSON.stringify({ ...all(s), [id]: { ...map, id } }));
        return '../tethered/editor.html?map=' + encodeURIComponent(id);
      },
    };
  }
  throw Error('Choose a Curbside or TETHER map. Scenes and worlds import from their own editors.');
}
