import { extractGlbMetadata } from '../../src/experimental/assetMetadata';
import { encodeAsset, decodeAsset, sha256Sync } from '../../src/experimental/worldAssets';
import type { MapFile } from '../curbside-city/workshop/mapFile';

export interface TownModel {
  id: string;
  name: string;
  data: string;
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
function measure(data: ArrayBuffer) {
  const { bounds, primitives, triangles, dependencies } = extractGlbMetadata(data);
  if (bounds.empty || !bounds.size.every((n) => Number.isFinite(n) && n >= 0 && n <= 500) || !triangles)
    throw Error('Choose a model with visible geometry up to 500 m across.');
  if (dependencies.skins) throw Error('Choose a static prop without a skeleton.');
  return { w: bounds.size[0], h: bounds.size[1], d: bounds.size[2], draws: primitives, triangles };
}
const cache = new Map<string, { data: string; size: ReturnType<typeof measure> }>();
export function modelSize(source: TownModel) {
  const known = cache.get(source.id);
  if (known && known.data === source.data) return known.size;
  if (typeof source.data !== 'string' || source.data.length > 2_000_000) throw Error('Invalid model bytes.');
  const data = decodeAsset(source.data);
  if ('glb-' + sha256Sync(data) !== source.id) throw Error('Damaged model. Import the original GLB again.');
  const size = measure(data);
  if (cache.size >= 16) cache.delete(cache.keys().next().value!);
  cache.set(source.id, { data: source.data, size });
  return size;
}
export function townModel(name: string, data: ArrayBuffer): TownModel {
  if (data.byteLength > modelLimit) throw Error('Choose a smaller GLB. The whole map must fit in 2 MB.');
  const asset = {
    id: 'glb-' + sha256Sync(data),
    name: name.replace(/[<>]/g, '').trim().slice(0, 70) || 'Model',
    data: encodeAsset(data),
  };
  modelSize(asset);
  return asset;
}
export function checkModels(town: ModelTown) {
  const assets = town.modelSources ?? [],
    items = town.townModels ?? [];
  if (!Array.isArray(assets) || !Array.isArray(items) || assets.length > 64 || items.length > 256)
    throw Error('Use up to 64 models and 256 placements.');
  const sources = new Map<string, TownModel>();
  for (const a of assets) {
    if (!a || typeof a.name !== 'string' || !a.name.trim() || sources.has(a.id))
      throw Error('Invalid or repeated model.');
    modelSize(a);
    sources.set(a.id, a);
  }
  for (const p of items) {
    if (
      !p ||
      !sources.has(p.id) ||
      ![p.x, p.z, p.heading, p.scale].every(Number.isFinite) ||
      typeof p.solid !== 'boolean' ||
      Math.max(Math.abs(p.x), Math.abs(p.z)) > 10000 ||
      p.scale < 0.01 ||
      p.scale > 100
    )
      throw Error('Invalid model placement. Use a scale between 0.01 and 100.');
    const s = modelSize(sources.get(p.id)!);
    if (Math.max(s.w, s.h, s.d) * p.scale > 500) throw Error('Keep the model under 500 metres.');
  }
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
    triangles = 0;
  for (const p of town.townModels ?? []) {
    const s = modelSize(town.modelSources!.find((a) => a.id === p.id)!);
    draws += s.draws;
    triangles += s.triangles;
  }
  return { draws, triangles };
}
