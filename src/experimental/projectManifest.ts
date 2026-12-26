/**
 * A game project: one manifest, `project.fresnel`, that lists every document and binary file of a game under an ID
 * that never changes, so scenes, worlds, missions and scores can refer to each other however often they are renamed or
 * moved.
 *
 *   project.fresnel               the manifest: JSON with sorted keys
 *   Scenes/Harbour.scene.json     one document per file, readable and diffable
 *   Music/Night Ferry.music.json
 *   Assets/Models/crow-4f1c…glb   binary files, named by what is in them
 *   .fresnel/                     generated caches: never listed, exported or read back
 *
 * A document refers to another one, or to an asset, with a string anywhere in its data: `ref:music:d-…`. The word in
 * the middle is the kind it expects. Something a game or an extension supplies itself is `ref:curbside-map:curbside/city`.
 */
import { ENGINE_VERSION } from '../version';
import { canonicalJson, sameJson } from './canonicalJson';
import { formatVersion, refuseNewer } from './formatVersion';

export const PROJECT_FORMAT = 'fresnel-manifest-v1';
const VERSION = 1;
export const PROJECT_FILE = 'project.fresnel';
/** Everything generated lives under here in a project folder, and nothing authored may. */
export const PROJECT_CACHE_FOLDER = '.fresnel';
/** The oldest engine that can read what this one writes. Raise it when a document may use something new. */
export const PROJECT_ENGINE = '9.0.0-rc.59';
export const PROJECT_LIMITS = {
  /** Documents and assets together. */
  files: 10_000,
  manifestBytes: 8 << 20,
  documentBytes: 64 << 20,
  assetBytes: 64 << 20,
  /** A whole project, unpacked. */
  totalBytes: 1 << 30,
  nameLength: 100,
  pathLength: 240,
};
/** The folders a project is laid out in. Kinds say which one their documents go to. */
export const PROJECT_FOLDERS = [
  'Assets/Animations',
  'Assets/Audio',
  'Assets/Materials',
  'Assets/Models',
  'Assets/Textures',
  'Characters',
  'Cinematics',
  'Missions',
  'Music',
  'Prefabs',
  'Scenes',
  'Scripts',
  'Settings',
  'UI',
  'Worlds',
] as const;

/** The project is malformed, damaged, hostile or too new. Nothing was changed. */
export class ProjectError extends Error {
  constructor(message: string, readonly newer = false) {
    super(message);
    this.name = 'ProjectError';
  }
}
const bad = (message: string) => new ProjectError(message);

/** A reference inside a document: `ref:<kind>:<id>`, or `ref:<kind>:<dependency>/<name>`. */
export type ProjectRef<K extends string = string> = `ref:${K}:${string}`;
export interface ProjectDocumentEntry {
  /** What sort of document it is, such as `scene` or `music`. A kind this build doesn't know is kept as it is. */
  kind: string;
  name: string;
  /** Where the file is, from the project's folder. */
  path: string;
  /** SHA-256 of the file's text. */
  hash: string;
  /** Set on the second version of a document that two tabs or two people changed at once: the ID of the first. */
  copyOf?: string;
}
export interface ProjectAssetEntry {
  kind: string;
  name: string;
  path: string;
  /** SHA-256 of the bytes. Importing the same model again after editing it changes this and keeps the ID. */
  hash: string;
  bytes: number;
  copyOf?: string;
}
export interface ProjectBuild {
  target: 'web';
  quality: 'auto' | 'phone' | 'medium' | 'high' | 'ultra';
  /** Whether the build can be installed and played without a connection. */
  offline: boolean;
}
export interface ProjectManifest {
  format: typeof PROJECT_FORMAT;
  id: string;
  name: string;
  engine: { /** Opens in this version or a newer one. */ min: string; /** What it was last saved with. */ saved: string };
  /** What the game starts with. */
  entry: ProjectRef | null;
  /** Games and extensions it takes things from, and the oldest version of each that will do. */
  dependencies: Record<string, string>;
  builds: Record<string, ProjectBuild>;
  documents: Record<string, ProjectDocumentEntry>;
  assets: Record<string, ProjectAssetEntry>;
  /** What documents still refer to and the project no longer has, with the last known name. */
  missing: Record<string, { kind: string; name: string }>;
}

// ---- IDs and references ----------------------------------------------------------------------
const ID = /^[adp]-[a-z0-9]{16}$/;
const KIND = /^[a-z][a-z0-9-]{0,31}$/;
const HASH = /^[0-9a-f]{64}$/;
const REF = /^ref:([a-z][a-z0-9-]{0,31}):([ad]-[a-z0-9]{16}|([a-z][a-z0-9-]{0,31})\/([A-Za-z0-9][A-Za-z0-9_.-]{0,63}))$/;
/** `d` for a document, `a` for an asset, `p` for a project. Random, so two people adding things never collide. */
export function newProjectId(type: 'd' | 'a' | 'p') {
  const letters = 'abcdefghijkmnpqrstuvwxyz23456789';
  return type + '-' + Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => letters[n & 31]).join('');
}
export const projectRef = <K extends string>(kind: K, id: string): ProjectRef<K> => `ref:${kind}:${id}`;
/** What a reference points at, or null when the text isn't one. */
export function parseProjectRef(text: unknown) {
  const m = typeof text === 'string' && text.length < 140 ? REF.exec(text) : null;
  return m && { kind: m[1], id: m[2], ...(m[3] && { dependency: m[3], name: m[4] }) };
}
export interface FoundReference {
  ref: ProjectRef;
  /** Where in the data it is, such as `missions[0].sound.intro`. */
  at: string;
}
/** Every reference in some data, in reading order. */
export function findProjectRefs(data: unknown): FoundReference[] {
  const found: FoundReference[] = [];
  const walk = (v: unknown, at: string) => {
    if (typeof v === 'string') {
      if (v.startsWith('ref:') && parseProjectRef(v)) found.push({ ref: v as ProjectRef, at });
    } else if (Array.isArray(v)) v.forEach((item, i) => walk(item, `${at}[${i}]`));
    else if (v !== null && typeof v === 'object') for (const [k, item] of Object.entries(v)) walk(item, at ? `${at}.${k}` : k);
  };
  walk(data, '');
  return found;
}
/** A copy of `data` with each reference replaced by what `change` returns. `undefined` takes its field out. */
export function mapProjectRefs<T>(data: T, change: (ref: ProjectRef, at: string) => unknown): T {
  const walk = (v: unknown, at: string): unknown => {
    if (typeof v === 'string') return v.startsWith('ref:') && parseProjectRef(v) ? change(v as ProjectRef, at) : v;
    if (Array.isArray(v)) return v.map((item, i) => walk(item, `${at}[${i}]`)).filter((item) => item !== undefined);
    if (v === null || typeof v !== 'object') return v;
    return Object.fromEntries(
      Object.entries(v).flatMap(([k, item]) => {
        const next = walk(item, at ? `${at}.${k}` : k);
        return next === undefined ? [] : [[k, next]];
      }),
    );
  };
  return walk(data, '') as T;
}

export type ReferenceState =
  | 'ok'
  /** The project has nothing under that ID. */
  | 'missing'
  /** It has, but of another kind. */
  | 'wrong-kind'
  /** A game or extension the project depends on supplies it. */
  | 'external'
  /** It is meant to, but the project doesn't list it, or the one here has nothing by that name. */
  | 'unavailable';
export interface ProjectReference extends FoundReference {
  /** The document it is in, or null for the manifest's own start. */
  from: string | null;
  /** The kind it expects. */
  kind: string;
  /** The ID, or `dependency/name`. */
  target: string;
  state: ReferenceState;
  /** What it points at, or was last seen pointing at. */
  name: string;
}
/** What the games and extensions on this machine supply. */
export interface ProjectDependency {
  version: string;
  /** Its name for something, or undefined when it has no such thing. */
  name(kind: string, name: string): string | undefined;
}
export function resolveProjectRef(
  manifest: ProjectManifest,
  from: string | null,
  { ref, at }: FoundReference,
  dependencies: Readonly<Record<string, ProjectDependency>> = {},
): ProjectReference {
  const r = parseProjectRef(ref)!;
  const base = { from, ref, at, kind: r.kind, target: r.id };
  if (r.dependency) {
    const here = Object.hasOwn(dependencies, r.dependency) ? dependencies[r.dependency] : undefined;
    const name = here?.name(r.kind, r.name!);
    const listed = Object.hasOwn(manifest.dependencies, r.dependency);
    return { ...base, state: listed && (!here || name !== undefined) ? 'external' : 'unavailable', name: name ?? r.name! };
  }
  const entry = entryOf(manifest, r.id);
  if (!entry) return { ...base, state: 'missing', name: Object.hasOwn(manifest.missing, r.id) ? manifest.missing[r.id].name : '' };
  return { ...base, state: entry.kind === r.kind ? 'ok' : 'wrong-kind', name: entry.name };
}
export const isBroken = (r: Pick<ProjectReference, 'state'>) => r.state !== 'ok' && r.state !== 'external';

export const documentOf = (m: ProjectManifest, id: string) => (Object.hasOwn(m.documents, id) ? m.documents[id] : undefined);
export const assetOf = (m: ProjectManifest, id: string) => (Object.hasOwn(m.assets, id) ? m.assets[id] : undefined);
export const entryOf = (m: ProjectManifest, id: string): ProjectDocumentEntry | ProjectAssetEntry | undefined => documentOf(m, id) ?? assetOf(m, id);

// ---- names and paths -------------------------------------------------------------------------
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
/** Why a file can't be called that, or null when it can. The same rules everywhere: what one computer allows, all must. */
export function pathProblem(path: unknown): string | null {
  if (typeof path !== 'string' || !path) return 'it has no name';
  if (path.length > PROJECT_LIMITS.pathLength) return 'its name is too long';
  if (/^[/\\]|^[A-Za-z]:|\\/.test(path) || path.split('/').some((s) => s === '..' || s === '.')) return 'it points outside the project';
  if (path !== path.normalize('NFC')) return 'its name is not in the usual form of Unicode';
  for (const part of path.split('/')) {
    if (!part) return 'part of its name is empty';
    // eslint-disable-next-line no-control-regex
    if (/[\x00-\x1f\x7f<>:"|?*]/.test(part)) return 'its name has a character that not every computer allows';
    if (/^node_modules$/i.test(part)) return 'other tools run what is in “node_modules”';
    if (part.startsWith('.')) return 'its name starts with a dot, which makes it hidden';
    if (/[. ]$/.test(part) || part.startsWith(' ')) return 'part of its name starts or ends with a space or a dot';
    if (RESERVED.test(part)) return `"${part}" is a name Windows keeps for itself`;
  }
  return null;
}
/** Two paths with the same key are the same file on a Mac or on Windows. */
export const pathKey = (path: string) => path.normalize('NFC').toLowerCase();
/** A file name for something a person named. */
export function fileNameFor(name: string, fallback = 'Untitled') {
  const clean = name
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f\x7f<>:"|?*/\\]+/g, ' ')
    .replaceAll('.', '-')
    .replace(/\s+/g, ' ')
    .slice(0, 60)
    .replace(/^[. ]+|[. ]+$/g, '');
  return !clean ? fallback : RESERVED.test(clean) ? '_' + clean : clean;
}
/** `folder/file.extension`, with a number when the project already has a file there. */
export function freePath(m: ProjectManifest, folder: string, file: string, extension: string, except?: string) {
  const taken = new Set<string>();
  for (const [id, e] of [...Object.entries(m.documents), ...Object.entries(m.assets)]) if (id !== except) taken.add(pathKey(e.path));
  for (let n = 1; ; n++) {
    const path = `${folder ? folder + '/' : ''}${file}${n > 1 ? ` ${n}` : ''}${extension ? '.' + extension : ''}`;
    if (!taken.has(pathKey(path))) return path;
  }
}
export function checkProjectName(name: unknown, what = 'a name'): asserts name is string {
  // eslint-disable-next-line no-control-regex
  if (typeof name !== 'string' || !name.trim() || name.length > PROJECT_LIMITS.nameLength || /[\x00-\x1f\x7f]/.test(name))
    throw bad(`Give it ${what} of 1 to ${PROJECT_LIMITS.nameLength} characters.`);
}

// ---- the manifest ----------------------------------------------------------------------------
export function newManifest(name: string): ProjectManifest {
  checkProjectName(name);
  return {
    format: PROJECT_FORMAT,
    id: newProjectId('p'),
    name: name.trim(),
    engine: { min: PROJECT_ENGINE, saved: ENGINE_VERSION },
    entry: null,
    dependencies: {},
    builds: {
      phone: { target: 'web', quality: 'phone', offline: true },
      web: { target: 'web', quality: 'auto', offline: true },
    },
    documents: {},
    assets: {},
    missing: {},
  };
}
const version = (v: string) => {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-rc\.(\d+))?$/.exec(v);
  return m && [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? Infinity : Number(m[4])];
};
/** Below zero when `a` is the older version. Null when either isn't a version. */
export function compareEngineVersions(a: string, b: string) {
  const x = version(a),
    y = version(b);
  if (!x || !y) return null;
  for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Nothing beyond the fields this version knows, so a typing mistake in a hand-edited manifest is noticed. */
function only(v: Record<string, unknown>, fields: string[], what: string) {
  const other = Object.keys(v).find((k) => !fields.includes(k));
  if (other !== undefined) throw bad(`The project file has a field it shouldn't: "${other.slice(0, 40)}" in ${what}.`);
}
const qualities = ['auto', 'phone', 'medium', 'high', 'ultra'];

/** Check a manifest whole: format, engine, names, paths, kinds and that no ID or file is used twice. */
export function validateProjectManifest(value: unknown): asserts value is ProjectManifest {
  if (!isObject(value)) throw bad('This is not a Fresnel project: its project file is not a JSON record.');
  refuseNewer('project', formatVersion(value.format, 'fresnel-manifest'), VERSION);
  if (value.format !== PROJECT_FORMAT) throw bad('This is not a Fresnel project file.');
  only(value, ['format', 'id', 'name', 'engine', 'entry', 'dependencies', 'builds', 'documents', 'assets', 'missing'], 'the project');
  const m = value as unknown as ProjectManifest;
  if (typeof m.id !== 'string' || !ID.test(m.id) || m.id[0] !== 'p') throw bad('The project file has no valid ID.');
  checkProjectName(m.name, 'a project name');
  const min = isObject(m.engine) && typeof m.engine.min === 'string' ? compareEngineVersions(m.engine.min, ENGINE_VERSION) : null;
  if (min === null || typeof m.engine.saved !== 'string' || m.engine.saved.length > 40) throw bad('The project file does not say which engine it needs.');
  if (min > 0) throw new ProjectError(`This project needs Fresnel ${m.engine.min} or newer. This is ${ENGINE_VERSION}.`, true);
  for (const key of ['dependencies', 'builds', 'documents', 'assets', 'missing'] as const)
    if (!isObject(m[key])) throw bad(`The project file has no list of ${key}.`);
  if (m.entry !== null && !parseProjectRef(m.entry)) throw bad('The project’s start is not a reference.');
  for (const [name, needs] of Object.entries(m.dependencies))
    if (!KIND.test(name) || typeof needs !== 'string' || !needs || needs.length > 40) throw bad(`The dependency "${name.slice(0, 40)}" is not valid.`);
  for (const [name, b] of Object.entries(m.builds)) {
    if (!KIND.test(name) || !isObject(b) || b.target !== 'web' || !qualities.includes(b.quality) || typeof b.offline !== 'boolean')
      throw bad(`The build "${name.slice(0, 40)}" is not valid.`);
    only(b as unknown as Record<string, unknown>, ['target', 'quality', 'offline'], `the build "${name}"`);
  }
  const files = Object.keys(m.documents).length + Object.keys(m.assets).length;
  if (files > PROJECT_LIMITS.files) throw bad(`The project lists ${files} files. The most is ${PROJECT_LIMITS.files}.`);
  const paths = new Map<string, string>([[pathKey(PROJECT_FILE), PROJECT_FILE]]);
  const check = (id: string, e: ProjectDocumentEntry | ProjectAssetEntry, type: 'a' | 'd') => {
    if (!ID.test(id) || id[0] !== type) throw bad(`"${id.slice(0, 40)}" is not a valid ID.`);
    if (!isObject(e)) throw bad(`${id} is not described.`);
    checkProjectName(e.name, 'a name');
    if (typeof e.kind !== 'string' || !KIND.test(e.kind)) throw bad(`"${e.name}" does not say what kind of file it is.`);
    const problem = pathProblem(e.path);
    if (problem) throw bad(`The project can't have a file "${String(e.path).slice(0, 80)}": ${problem}.`);
    if (typeof e.hash !== 'string' || !HASH.test(e.hash)) throw bad(`"${e.name}" has no valid checksum.`);
    if (e.copyOf !== undefined && (typeof e.copyOf !== 'string' || !ID.test(e.copyOf))) throw bad(`"${e.name}" is a copy of nothing valid.`);
    const at = paths.get(pathKey(e.path));
    if (at !== undefined) throw bad(at === e.path ? `Two entries use the file "${e.path}".` : `"${at}" and "${e.path}" would be the same file on some computers.`);
    paths.set(pathKey(e.path), e.path);
    only(e as unknown as Record<string, unknown>, ['kind', 'name', 'path', 'hash', 'copyOf', ...(type === 'a' ? ['bytes'] : [])], `"${e.name}"`);
  };
  for (const [id, e] of Object.entries(m.documents)) check(id, e, 'd');
  let total = 0;
  for (const [id, e] of Object.entries(m.assets)) {
    check(id, e, 'a');
    if (!Number.isSafeInteger(e.bytes) || e.bytes < 1 || e.bytes > PROJECT_LIMITS.assetBytes)
      throw bad(`"${e.name}" is larger than ${PROJECT_LIMITS.assetBytes >> 20} MB, or has no size.`);
    total += e.bytes;
  }
  if (total > PROJECT_LIMITS.totalBytes) throw bad('The project’s files are larger than 1 GB together.');
  // A folder can't have the name of a file.
  for (const path of paths.values())
    for (let i = path.indexOf('/'); i > 0; i = path.indexOf('/', i + 1)) {
      const file = paths.get(pathKey(path.slice(0, i)));
      if (file) throw bad(`"${file}" is a file, and "${path}" is inside it.`);
    }
  for (const [id, e] of Object.entries(m.missing)) {
    if (!ID.test(id) || !isObject(e) || typeof e.kind !== 'string' || !KIND.test(e.kind) || typeof e.name !== 'string' || e.name.length > PROJECT_LIMITS.nameLength)
      throw bad(`The missing entry "${id.slice(0, 40)}" is not valid.`);
    if (entryOf(m, id)) throw bad(`"${e.name}" is listed as missing and as present.`);
  }
}
/** Find an ID the text of a manifest gives twice. `JSON.parse` would keep the last and say nothing. */
function repeatedId(text: string) {
  const seen = new Set<string>();
  for (const [, id] of text.matchAll(/"([ad]-[a-z0-9]{16})"\s*:/g)) {
    if (seen.has(id)) return id;
    seen.add(id);
  }
  return null;
}
export function readProjectManifest(text: string): ProjectManifest {
  if (text.length > PROJECT_LIMITS.manifestBytes) throw bad('The project file is too large.');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw bad('The project file is damaged: it is not valid JSON.');
  }
  if (isObject(value) && typeof value.format === 'string' && /^fresnel-project-v\d+$/.test(value.format))
    throw bad('This is a single scene from the Scene editor, not a whole project. Import it into a project instead.');
  validateProjectManifest(value);
  const twice = repeatedId(text);
  if (twice) throw bad(`The ID ${twice} is used twice. Give one of the two a new ID, or export the project again.`);
  return value;
}
export const writeProjectManifest = (m: ProjectManifest) => {
  validateProjectManifest(m);
  return canonicalJson(m);
};

// ---- merging ---------------------------------------------------------------------------------
/** A document or asset both sides changed. Theirs keeps the ID, and mine is beside it under a new one. */
export interface ProjectConflict {
  id: string;
  /** Where my version is now. */
  copy: string;
  name: string;
}
export interface ProjectMerge {
  manifest: ProjectManifest;
  conflicts: ProjectConflict[];
  /** What was settled without a copy, for a person to read. */
  notes: string[];
}
/**
 * Put two sets of changes to the same manifest together. Something only one side changed is taken from that side. When
 * both changed the content of the same file, both are kept. When both renamed or moved it, or changed the same setting,
 * theirs stays and a note says what mine was. A file one side deleted and the other edited is kept.
 */
export function mergeProjects(base: ProjectManifest, mine: ProjectManifest, theirs: ProjectManifest): ProjectMerge {
  const out = structuredClone(theirs);
  const conflicts: ProjectConflict[] = [];
  const notes: string[] = [];
  type Entry = ProjectDocumentEntry | ProjectAssetEntry;
  const three = <T>(b: T, m: T, t: T, both: () => void): T => {
    if (sameJson(m, b) || sameJson(m, t)) return t;
    if (sameJson(t, b)) return m;
    both();
    return t;
  };
  const place = (id: string, e: Entry) => {
    const taken = new Set([...Object.entries(out.documents), ...Object.entries(out.assets)].filter(([other]) => other !== id).map(([, x]) => pathKey(x.path)));
    if (!taken.has(pathKey(e.path))) return e;
    const slash = e.path.lastIndexOf('/') + 1;
    const dot = e.path.indexOf('.', slash + 1);
    return { ...e, path: freePath(out, e.path.slice(0, Math.max(0, slash - 1)), e.path.slice(slash, dot < 0 ? undefined : dot), dot < 0 ? '' : e.path.slice(dot + 1), id) };
  };
  for (const section of ['documents', 'assets'] as const) {
    const [b, m, t] = [base[section], mine[section], theirs[section]] as Record<string, Entry>[];
    const target = out[section] as Record<string, Entry>;
    const at = (from: Record<string, Entry>, id: string) => (Object.hasOwn(from, id) ? from[id] : undefined);
    for (const id of new Set([...Object.keys(b), ...Object.keys(m), ...Object.keys(t)])) {
      const [x, y, z] = [at(b, id), at(m, id), at(t, id)];
      if (sameJson(y, x) || sameJson(y, z)) continue;
      if (sameJson(z, x)) {
        if (y) target[id] = place(id, y);
        else delete target[id];
        continue;
      }
      if (!y || !z) {
        const kept = (y ?? z)!;
        target[id] = y ? place(id, y) : z!;
        notes.push(`“${kept.name}” was deleted in one place and changed in another. It was kept.`);
        continue;
      }
      const next: Entry = { ...z };
      const from = x ?? z;
      next.name = three(from.name, y.name, z.name, () => notes.push(`“${z.name}” was renamed twice. The other name was “${y.name}”.`));
      next.path = three(from.path, y.path, z.path, () => notes.push(`“${z.name}” was moved twice. The other place was “${y.path}”.`));
      if (y.hash !== z.hash && y.hash !== x?.hash) {
        if (z.hash === x?.hash) {
          next.hash = y.hash;
          if ('bytes' in y) (next as ProjectAssetEntry).bytes = (y as ProjectAssetEntry).bytes;
        } else {
          const copy = newProjectId(section === 'assets' ? 'a' : 'd');
          const name = `${y.name.slice(0, PROJECT_LIMITS.nameLength - 16)} (other version)`;
          const slash = y.path.lastIndexOf('/');
          target[copy] = { ...y, name, copyOf: id, path: freePath(out, y.path.slice(0, Math.max(0, slash)), fileNameFor(name), y.path.slice(y.path.indexOf('.', slash + 2) + 1)) };
          conflicts.push({ id, copy, name: z.name });
        }
      }
      target[id] = place(id, next);
    }
  }
  out.name = three(base.name, mine.name, theirs.name, () => notes.push(`The project was renamed twice. The other name was “${mine.name}”.`));
  out.entry = three(base.entry, mine.entry, theirs.entry, () => notes.push('The start was changed twice. The one already in the project stays.'));
  if (compareEngineVersions(mine.engine.min, out.engine.min)! > 0) out.engine.min = mine.engine.min;
  for (const section of ['dependencies', 'builds'] as const) {
    const [b, m, t] = [base[section], mine[section], theirs[section]] as Record<string, unknown>[];
    for (const key of new Set([...Object.keys(b), ...Object.keys(m), ...Object.keys(t)])) {
      const next = three<unknown>(b[key], m[key], t[key], () => notes.push(`“${key}” was changed twice. The setting already in the project stays.`));
      if (next === undefined) delete (out[section] as Record<string, unknown>)[key];
      else (out[section] as Record<string, unknown>)[key] = next;
    }
  }
  return { manifest: out, conflicts, notes };
}
