import { extractGlbMetadata } from '../../src/experimental/assetMetadata';
import { encodeAsset, decodeAsset, sha256Sync } from '../../src/experimental/worldAssets';
import { parseGlb } from '../../src/experimental/glb';
import type { MapFile } from '../curbside-city/workshop/mapFile';
import { pictureBytes } from './modelPictures';

export interface TownModel {
  id: string;
  name: string;
  data: string;
  /** Who made it, and under which license. It goes along with the town. */
  credit?: string;
}
export interface ModelPlacement {
  id: string;
  x: number;
  z: number;
  heading: number;
  scale: number;
  solid: boolean;
}
export type ModelTown = MapFile & { modelSources?: TownModel[]; townModels?: ModelPlacement[] };
export const modelLimit = 1_490_000; // base64 and the rest of the map share a 2,000,000 character file
/** Packed forms the game has no unpacker for: it would show nothing. */
const packed: Record<string, string> = {
  KHR_draco_mesh_compression: 'Draco compression',
  EXT_meshopt_compression: 'Meshopt compression',
  KHR_meshopt_compression: 'Meshopt compression',
  KHR_texture_basisu: 'KTX2 pictures',
  EXT_mesh_gpu_instancing: 'GPU instances',
};
function measure(data: ArrayBuffer) {
  const { bounds, primitives, triangles, vertices, dependencies } = extractGlbMetadata(data);
  const pack = dependencies.extensionsUsed.find((name) => Object.hasOwn(packed, name));
  if (pack) throw Error('This model uses ' + packed[pack] + '. Export it again without.');
  const glb = parseGlb(data);
  // A list without bytes behind it can claim any length, and the loader would make room for it.
  const lists = (glb.doc.accessors ?? []) as { count?: number }[];
  if (Math.max(vertices, triangles, ...lists.map((a) => a.count ?? 0)) > 1e6)
    throw Error('Choose a model with fewer than a million points.');
  if (bounds.empty || !bounds.size.every((n) => Number.isFinite(n) && n >= 0 && n <= 500) || !triangles)
    throw Error('Choose a model with visible geometry up to 500 m across.');
  if (dependencies.skins) throw Error('Choose a static prop without a skeleton.');
  return {
    w: bounds.size[0],
    h: bounds.size[1],
    d: bounds.size[2],
    draws: primitives,
    triangles,
    pictures: pictureBytes(data, glb),
  };
}
export const modelsPerTown = 64;
const cache = new Map<string, { data: string; size: ReturnType<typeof measure> }>();
export function modelSize(source: TownModel) {
  const known = cache.get(source.id);
  if (known && known.data === source.data) {
    // The same text from another copy of the town: comparing it letter by letter once is enough.
    known.data = source.data;
    return known.size;
  }
  if (typeof source.data !== 'string' || source.data.length > 2_000_000) throw Error('Invalid model bytes.');
  const data = decodeAsset(source.data);
  if ('glb-' + sha256Sync(data) !== source.id) throw Error('Damaged model. Import the original GLB again.');
  const size = measure(data);
  if (cache.size >= modelsPerTown) cache.delete(cache.keys().next().value!);
  cache.set(source.id, { data: source.data, size });
  return size;
}
export function townModel(name: string, data: ArrayBuffer): TownModel {
  if (data.byteLength > modelLimit) throw Error('Choose a smaller GLB. The whole map must fit in 2 MB.');
  const asset: TownModel = {
    id: 'glb-' + sha256Sync(data),
    name: name.replace(/[<>]/g, '').trim().slice(0, 70) || 'Model',
    data: encodeAsset(data),
  };
  modelSize(asset);
  const { copyright } = parseGlb(data).doc.asset as { copyright?: unknown };
  if (typeof copyright === 'string' && copyright.trim()) asset.credit = copyright.trim().slice(0, 160);
  return asset;
}
/** Only what is drawn goes into a town: its sun and lamps are the game's own. */
export function dropLights<T extends { traverse(see: (o: T) => void): void; removeFromParent(): unknown }>(model: T) {
  const extra: T[] = [];
  model.traverse((o) => {
    if ('isLight' in o || 'isCamera' in o) extra.push(o);
  });
  for (const o of extra) o.removeFromParent();
}
function checkPlacement(p: ModelPlacement, source: TownModel | undefined) {
  if (
    !source ||
    ![p.x, p.z, p.heading, p.scale].every(Number.isFinite) ||
    typeof p.solid !== 'boolean' ||
    Math.max(Math.abs(p.x), Math.abs(p.z)) > 10000 ||
    p.scale < 0.01 ||
    p.scale > 100
  )
    throw Error('Invalid model placement. Use a scale between 0.01 and 100.');
  const s = modelSize(source);
  if (Math.max(s.w, s.h, s.d) * p.scale > 500) throw Error('Keep the model under 500 meters.');
}
/** `skip`: leave out what cannot be used, and tell it, in place of refusing the whole town. */
export function checkModels(town: ModelTown, skip?: (name: string, why: unknown) => void) {
  const assets = town.modelSources ?? [],
    items = town.townModels ?? [];
  if (!Array.isArray(assets) || !Array.isArray(items) || assets.length > modelsPerTown || items.length > 256)
    throw Error('Use up to 64 models and 256 placements.');
  const sources = new Map<string, TownModel>();
  for (const a of assets) {
    if (!a || typeof a.name !== 'string' || !a.name.trim() || sources.has(a.id))
      throw Error('Invalid or repeated model.');
    if (a.credit !== undefined && (typeof a.credit !== 'string' || a.credit.length > 160))
      throw Error('Use up to 160 characters for the credit of ' + a.name.slice(0, 70) + '.');
    try {
      modelSize(a);
    } catch (e) {
      if (!skip) throw e;
      skip(a.name, e);
      continue;
    }
    sources.set(a.id, a);
  }
  const placed = items.filter((p) => {
    if (!p) throw Error('Invalid model placement.');
    if (skip && assets.some((a) => a.id === p.id) && !sources.has(p.id)) return false;
    checkPlacement(p, sources.get(p.id));
    return true;
  });
  return { sources, placed };
}
export function placeModel(town: ModelTown, source: TownModel, x: number, z: number, copy?: ModelPlacement) {
  const assets = (town.modelSources ??= []);
  if (!assets.some((a) => a.id === source.id)) assets.push(source);
  (town.townModels ??= []).push({ heading: 0, scale: 1, solid: true, ...copy, id: source.id, x, z });
}
export function deleteModel(town: ModelTown, index: number) {
  const [removed] = town.townModels!.splice(index, 1);
  if (!town.townModels!.some((p) => p.id === removed.id))
    town.modelSources = town.modelSources!.filter((a) => a.id !== removed.id);
  if (!town.townModels!.length) {
    delete town.townModels;
    delete town.modelSources;
  }
}
export function modelCost(town: ModelTown) {
  let draws = 0,
    triangles = 0,
    pictures = 0;
  for (const source of town.modelSources ?? []) pictures += modelSize(source).pictures;
  for (const p of town.townModels ?? []) {
    const s = modelSize(town.modelSources!.find((a) => a.id === p.id)!);
    draws += s.draws;
    triangles += s.triangles;
  }
  return { draws, triangles, pictures };
}
