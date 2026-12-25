/**
 * Between what one editor saves and what a project holds. An editor's file carries copies of the models, recordings and
 * scores it uses. Packing takes those out into files of their own and leaves references; unpacking puts them back.
 */
import type { MusicDef } from '../audio/musicTypes';
import { readDirector, type DirectorProject } from './director';
import { DIRECTOR_VOICE_RATE } from './directorSound';
import { refuseNewer } from './formatVersion';
import type { ModelAsset, Project } from './project';
import { parseProjectRef, type ProjectRef } from './projectManifest';
import type { SceneDocument, SceneNode } from './scene';
import { assetId, decodeAsset, encodeAsset, type AssetEntry } from './worldAssets';
import { loadAsset, loadTile, validateManifest, WorldDocument, type StudioTile, type WorldStore } from './worldTiles';

/** Takes what is taken out, and says how to refer to it. The same content gives the same reference. */
export interface ProjectPacker {
  asset(kind: string, name: string, data: ArrayBuffer, extension: string): Promise<ProjectRef>;
  document(kind: string, name: string, data: unknown): Promise<ProjectRef>;
}
export interface ProjectUnpacker {
  asset(ref: ProjectRef): Promise<{ name: string; data: ArrayBuffer }>;
  document(ref: ProjectRef): Promise<unknown>;
}
const isRef = (v: unknown): v is ProjectRef => parseProjectRef(v) !== null;
const packMusic = async (m: MusicDef | undefined, to: ProjectPacker) => m && ((await to.document('music', m.name, m)) as unknown as MusicDef);
const unpackMusic = async (m: unknown, from: ProjectUnpacker) => (isRef(m) ? ((await from.document(m)) as MusicDef) : (m as MusicDef | undefined));

function packNodes(nodes: readonly SceneNode[], refs: ReadonlyMap<string, ProjectRef>) {
  return nodes.map((n) => {
    if (n.model === undefined) return n;
    const ref = refs.get(n.model);
    if (!ref) throw Error(`The model of ${n.name ?? n.id} is missing`);
    return { ...n, model: ref };
  });
}
async function packModels(nodes: readonly SceneNode[], models: ReadonlyMap<string, ModelAsset>, to: ProjectPacker) {
  const refs = new Map<string, ProjectRef>();
  for (const id of new Set(nodes.flatMap((n) => n.model ?? []))) {
    const m = models.get(id);
    if (m) refs.set(id, await to.asset('model', m.name, m.data, 'glb'));
  }
  return refs;
}
/** The models some nodes refer to, by content ID, and the nodes using those. */
async function unpackNodes(nodes: readonly SceneNode[], from: ProjectUnpacker, models: Map<string, ModelAsset>, ids: Map<string, string>) {
  const out: SceneNode[] = [];
  for (const n of nodes) {
    if (!isRef(n.model)) {
      out.push(n);
      continue;
    }
    let id = ids.get(n.model);
    if (!id) {
      const asset = await from.asset(n.model);
      id = await assetId(asset.data);
      ids.set(n.model, id);
      if (!models.has(id)) models.set(id, asset);
    }
    out.push({ ...n, model: id });
  }
  return out;
}

// ---- scenes ----------------------------------------------------------------------------------
export async function packScene({ scene, models }: Project, to: ProjectPacker): Promise<SceneDocument> {
  const refs = await packModels(scene.nodes, models, to);
  const { music, ...rest } = scene;
  return { ...rest, nodes: packNodes(scene.nodes, refs), ...(music && { music: await packMusic(music, to) }) };
}
export async function unpackScene(data: SceneDocument, from: ProjectUnpacker): Promise<Project> {
  const models = new Map<string, ModelAsset>();
  const nodes = await unpackNodes(data.nodes, from, models, new Map());
  const { music, ...rest } = data;
  return { scene: { ...rest, nodes, ...(music && { music: await unpackMusic(music, from) }) }, models };
}

// ---- worlds ----------------------------------------------------------------------------------
/** A tiled world as one readable document: every tile whole, its models by reference. */
export interface WorldProjectDocument {
  version: 1;
  name: string;
  spawn: [number, number];
  tiles: StudioTile[];
}
/** The committed state of a stored world. Only reads: an interrupted save is left for the editor to finish. */
export async function packWorld(store: WorldStore, to: ProjectPacker): Promise<WorldProjectDocument> {
  const text = await store.get('manifest');
  if (text === undefined) throw Error('That world is no longer stored here');
  const doc = new WorldDocument(validateManifest(JSON.parse(text)));
  const refs = new Map<string, ProjectRef>();
  for (const a of doc.manifest.assets ?? []) refs.set(a.id, await to.asset('model', a.name, await loadAsset(store, doc, a.id), 'glb'));
  const tiles: StudioTile[] = [];
  for (const key of doc.keys) {
    const { music, ...tile } = (await loadTile(store, doc, key))!;
    tiles.push({ ...tile, nodes: packNodes(tile.nodes, refs), ...(music && { music: await packMusic(music, to) }) });
    doc.detach(key);
  }
  tiles.sort((a, b) => a.z - b.z || a.x - b.x);
  return { version: 1, name: doc.manifest.name, spawn: doc.manifest.spawn, tiles };
}
/** What `createWorld` takes. */
export async function unpackWorld(data: WorldProjectDocument, from: ProjectUnpacker) {
  const models = new Map<string, ModelAsset>(),
    ids = new Map<string, string>();
  const tiles: StudioTile[] = [];
  for (const { music, ...tile } of data.tiles)
    tiles.push({ ...tile, nodes: await unpackNodes(tile.nodes, from, models, ids), ...(music && { music: await unpackMusic(music, from) }) });
  const assets: { entry: AssetEntry; data: string }[] = [];
  for (const [id, m] of models) assets.push({ entry: { id, name: m.name, bytes: m.data.byteLength }, data: encodeAsset(m.data) });
  return { name: data.name, spawn: data.spawn, tiles, assets };
}

// ---- prefabs ----------------------------------------------------------------------------------
/** Objects kept together, for placing many times. */
export interface PrefabProjectDocument {
  version: 1;
  /** Where the group stood when it was made. */
  x: number;
  z: number;
  items: { tree: SceneNode[]; dx: number; dz: number; /** Height above the ground. */ clear: number }[];
}
export async function packPrefab({ x, z, items }: Omit<PrefabProjectDocument, 'version'>, models: ReadonlyMap<string, ModelAsset>, to: ProjectPacker): Promise<PrefabProjectDocument> {
  const refs = await packModels(items.flatMap((i) => i.tree), models, to);
  return { version: 1, x, z, items: items.map((i) => ({ ...i, tree: packNodes(i.tree, refs) })) };
}
export async function unpackPrefab({ x, z, items }: PrefabProjectDocument, from: ProjectUnpacker) {
  const models = new Map<string, ModelAsset>(),
    ids = new Map<string, string>();
  const out: PrefabProjectDocument['items'] = [];
  for (const i of items) out.push({ ...i, tree: await unpackNodes(i.tree, from, models, ids) });
  return { group: { x, z, items: out }, models };
}

// ---- campaigns -------------------------------------------------------------------------------
/** A Director campaign: its scores, recordings and map by reference. */
export interface CampaignProjectDocument extends Omit<DirectorProject, 'missions'> {
  map?: ProjectRef;
  missions: DirectorProject['missions'];
}
const phases = ['intro', 'drive', 'pressure'] as const;
const text = (bytes: DataView, at: number, s: string) => [...s].forEach((c, i) => bytes.setUint8(at + i, c.charCodeAt(0)));
/** Director's recordings are bare samples. A WAV file around them opens anywhere. */
export function voiceToWav(pcm: string): ArrayBuffer {
  const samples = decodeAsset(pcm);
  const out = new ArrayBuffer(44 + samples.byteLength);
  const v = new DataView(out);
  text(v, 0, 'RIFF');
  v.setUint32(4, 36 + samples.byteLength, true);
  text(v, 8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, DIRECTOR_VOICE_RATE, true);
  v.setUint32(28, DIRECTOR_VOICE_RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(v, 36, 'data');
  v.setUint32(40, samples.byteLength, true);
  new Uint8Array(out, 44).set(new Uint8Array(samples));
  return out;
}
export function wavToVoice(wav: ArrayBuffer): string {
  const v = new DataView(wav);
  if (wav.byteLength < 46 || v.getUint32(24, true) !== DIRECTOR_VOICE_RATE || v.getUint16(22, true) !== 1 || v.getUint16(34, true) !== 16 || v.getUint32(36) !== 0x64617461)
    throw Error('Director takes 16-bit mono recordings at 16 kHz');
  return encodeAsset(new Uint8Array(wav, 44, Math.min(v.getUint32(40, true), wav.byteLength - 44)));
}
export async function packCampaign(project: DirectorProject, map: ProjectRef | undefined, to: ProjectPacker): Promise<CampaignProjectDocument> {
  const out: CampaignProjectDocument = structuredClone(project);
  if (map) out.map = map;
  for (const m of out.missions) {
    for (const phase of phases) if (m.sound?.[phase]) m.sound[phase] = await packMusic(m.sound[phase], to);
    for (const cue of m.sound?.cues ?? [])
      if (cue.voice) cue.voice = { ...cue.voice, pcm: await to.asset('audio', cue.voice.name.replace(/\.\w+$/, '') || 'Recording', voiceToWav(cue.voice.pcm), 'wav') };
  }
  return out;
}
export async function unpackCampaign(data: CampaignProjectDocument, from: ProjectUnpacker): Promise<DirectorProject> {
  const { map: _, ...out } = structuredClone(data);
  for (const m of out.missions) {
    for (const phase of phases) if (m.sound?.[phase]) m.sound[phase] = await unpackMusic(m.sound[phase], from);
    for (const cue of m.sound?.cues ?? []) if (cue.voice && isRef(cue.voice.pcm)) cue.voice.pcm = wavToVoice((await from.asset(cue.voice.pcm)).data);
  }
  return readDirector(JSON.stringify(out));
}
/** Check a campaign as a project holds it, without fetching what it refers to. */
export function checkCampaign(data: unknown) {
  refuseNewer('campaign', (data as DirectorProject | null)?.version, 1);
  const copy = structuredClone(data) as CampaignProjectDocument;
  if (copy?.map !== undefined && !isRef(copy.map)) throw Error('Its map is not a reference');
  delete copy.map;
  for (const m of Array.isArray(copy.missions) ? copy.missions : []) {
    for (const phase of phases) if (parseProjectRef(m?.sound?.[phase])?.kind === 'music') delete m.sound![phase];
    for (const cue of Array.isArray(m?.sound?.cues) ? m.sound!.cues : []) if (parseProjectRef(cue?.voice?.pcm)?.kind === 'audio') delete cue.voice;
  }
  readDirector(JSON.stringify(copy));
}
