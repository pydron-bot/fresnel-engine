/** What a project can hold: the kinds of document and asset, where each goes and how each is checked. */
import { validateHud, type HudDocument } from '../ui/hudLayout';
import { inspectGlb } from './glb';
import { decodeMaterialPreset } from './materials';
import { refuseNewer } from './formatVersion';
import { parseProjectRef, ProjectError } from './projectManifest';
import { checkCampaign, type CampaignProjectDocument, type PrefabProjectDocument, type WorldProjectDocument } from './projectPack';
import { encodeScene, type SceneDocument, type SceneNode } from './scene';
import { validateMusic } from './sceneMusic';
import { encodeTile, tileAt, tileKey } from './worldTiles';

export interface ProjectDocumentKind {
  kind: string;
  /** Singular, as a person would say it: "score". */
  label: string;
  folder: string;
  /** After the first dot, such as `scene.json`. */
  extension: string;
  /** Throw, with a reason a person can act on, when the data isn't a document of this kind. References stay in it. */
  check(data: unknown): void;
  /** Tidy up after a reference was taken out, when what was around it means nothing alone. */
  without?(data: unknown): unknown;
  /** A few words about what is in it. */
  describe?(data: any): string;
}
export interface ProjectAssetKind {
  kind: string;
  label: string;
  folder: string;
  check?(bytes: ArrayBuffer): void;
}
export class ProjectKinds {
  readonly documents = new Map<string, ProjectDocumentKind>();
  readonly assets = new Map<string, ProjectAssetKind>();
  constructor(documents: readonly ProjectDocumentKind[] = projectDocumentKinds, assets: readonly ProjectAssetKind[] = projectAssetKinds) {
    for (const k of documents) this.documents.set(k.kind, k);
    for (const k of assets) this.assets.set(k.kind, k);
  }
  /** The engine's own kinds and a game's. */
  with(...documents: ProjectDocumentKind[]) {
    return new ProjectKinds([...this.documents.values(), ...documents], [...this.assets.values()]);
  }
  label(kind: string) {
    return this.documents.get(kind)?.label ?? this.assets.get(kind)?.label ?? kind.replaceAll('-', ' ');
  }
}

const refersTo = (value: unknown, kind: string) => parseProjectRef(value)?.kind === kind;
/** Models are named by reference here. The scene reader only wants to see that a name is there. */
function checkNodes(nodes: unknown) {
  for (const n of Array.isArray(nodes) ? (nodes as SceneNode[]) : [])
    if (n?.model !== undefined && !refersTo(n.model, 'model')) throw Error(`Object ${n.id} names a model without a reference`);
}
const many = (n: number, one: string, more = one + 's') => `${n} ${n === 1 ? one : more}`;

const sceneKind: ProjectDocumentKind = {
  kind: 'scene',
  label: 'scene',
  folder: 'Scenes',
  extension: 'scene.json',
  check(data) {
    const { music, ...rest } = data as SceneDocument;
    checkNodes(rest.nodes);
    encodeScene((refersTo(music, 'music') || music === undefined ? rest : { ...rest, music }) as SceneDocument);
  },
  describe: (d: SceneDocument) => many(d.nodes.length, 'object') + (d.terrain ? ' · terrain' : ''),
};
const worldKind: ProjectDocumentKind = {
  kind: 'world',
  label: 'world',
  folder: 'Worlds',
  extension: 'world.json',
  check(data) {
    const w = data as WorldProjectDocument;
    refuseNewer('world', w?.version, 1);
    if (w?.version !== 1 || typeof w.name !== 'string' || !Array.isArray(w.tiles) || !w.tiles.length) throw Error('Expected a world with at least one tile');
    if (!Array.isArray(w.spawn) || w.spawn.length !== 2 || !w.spawn.every(Number.isFinite)) throw Error('Invalid spawn');
    const keys = new Set<string>(),
      ids = new Set<string>();
    for (const t of w.tiles) {
      const key = tileKey(t?.x, t?.z);
      if (keys.has(key)) throw Error(`Tile ${key} is there twice`);
      keys.add(key);
      checkNodes(t.nodes);
      encodeTile(refersTo(t.music, 'music') ? { ...t, music: undefined } : t);
      for (const n of t.nodes) {
        if (ids.has(n.id)) throw Error(`Object ${n.id} is there twice`);
        ids.add(n.id);
      }
    }
    if (!keys.has(tileKey(...tileAt(w.spawn[0], w.spawn[1])))) throw Error('The spawn point is not on a tile');
  },
  describe: (d: WorldProjectDocument) => `${many(d.tiles.length, 'tile')} · ${many(d.tiles.reduce((n, t) => n + t.nodes.length, 0), 'object')}`,
};
const prefabKind: ProjectDocumentKind = {
  kind: 'prefab',
  label: 'prefab',
  folder: 'Prefabs',
  extension: 'prefab.json',
  check(data) {
    const p = data as PrefabProjectDocument;
    refuseNewer('prefab', p?.version, 1);
    if (p?.version !== 1 || !Array.isArray(p.items) || !p.items.length) throw Error('Expected a prefab with at least one object');
    if (![p.x, p.z].every(Number.isFinite)) throw Error('Invalid prefab position');
    for (const { tree, dx, dz, clear } of p.items) if (!Array.isArray(tree) || !tree.length || ![dx, dz, clear].every(Number.isFinite)) throw Error('Invalid prefab position');
    const nodes = p.items.flatMap((i) => i.tree);
    checkNodes(nodes);
    encodeScene({ version: 1, nodes });
  },
  describe: (d: PrefabProjectDocument) => many(d.items.reduce((n, i) => n + i.tree.length, 0), 'object'),
};
const campaignKind: ProjectDocumentKind = {
  kind: 'campaign',
  label: 'campaign',
  folder: 'Missions',
  extension: 'campaign.json',
  check: checkCampaign,
  without(data) {
    // A line without its recording is still a line, with its caption and sound.
    for (const m of (data as CampaignProjectDocument).missions) for (const cue of m.sound?.cues ?? []) if (cue.voice && cue.voice.pcm === undefined) delete cue.voice;
    return data;
  },
  describe: (d: { missions: unknown[] }) => many(d.missions.length, 'mission'),
};
const musicKind: ProjectDocumentKind = {
  kind: 'music',
  label: 'score',
  folder: 'Music',
  extension: 'music.json',
  check: validateMusic,
  describe: (d: { score?: { name: string }[]; pulseRate?: number }) =>
    [d.score && many(d.score.length, 'section'), d.pulseRate && `${d.pulseRate} bpm`].filter(Boolean).join(' · ') || 'Mood',
};
const materialKind: ProjectDocumentKind = {
  kind: 'material',
  label: 'material',
  folder: 'Assets/Materials',
  extension: 'material.json',
  check: (data) => void decodeMaterialPreset(JSON.stringify(data)),
};
/** Opt in with new ProjectKinds().with(hudKind). Keep the v1 document set readable in older tools. */
export const hudKind: ProjectDocumentKind = {
  kind: 'hud',
  label: 'interface',
  folder: 'UI',
  extension: 'hud.json',
  check: validateHud,
  describe: (d: HudDocument) => many(d.widgets.length, 'widget'),
};
export const projectDocumentKinds: readonly ProjectDocumentKind[] = [sceneKind, worldKind, prefabKind, campaignKind, musicKind, materialKind];

const startsWith = (bytes: ArrayBuffer, text: string, at = 0) =>
  bytes.byteLength >= at + text.length && String.fromCharCode(...new Uint8Array(bytes, at, text.length)) === text;
export const projectAssetKinds: readonly ProjectAssetKind[] = [
  { kind: 'model', label: 'model', folder: 'Assets/Models', check: (b) => void inspectGlb(b) },
  {
    kind: 'audio',
    label: 'recording',
    folder: 'Assets/Audio',
    check(b) {
      if (!startsWith(b, 'RIFF') || !startsWith(b, 'WAVE', 8)) throw new ProjectError('Expected a WAV recording.');
    },
  },
];
