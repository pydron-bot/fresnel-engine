/** Files into a project: whatever any editor exports, and models and recordings by themselves. */
import {
  decodeMaterialPreset,
  importProject,
  importWorld,
  MemoryWorldStore,
  packCampaign,
  packScene,
  packWorld,
  projectPacker,
  readMusic,
  type GameProject,
  type ProjectDraft,
} from 'fresnel-engine/experimental';
import { plainLines } from '../../../src/experimental/projectScript';
import { maxBundleBytes, readBundle } from '../director/release';
import { gameOf } from './kinds';

export const FILE_TYPES = '.ts,.json,.fworld,.fdirector,.glb,.wav,application/json,model/gltf-binary,audio/wav';
const LARGEST = 256 << 20;
const isObject = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Whether it is a ZIP, whatever it is called. A phone may drop the end of the name. */
export const isArchive = async (file: Blob) => (await file.slice(0, 4).text()) === 'PK\x03\x04';

/** Add one file. Throws, with nothing added, when it is none a project can hold. */
export async function addFile(project: GameProject, file: File): Promise<{ name: string; model?: string }> {
  if (await isArchive(file)) throw Error('That is a whole project. Import it from Studio home.');
  if (!file.size || file.size > LARGEST) throw Error('That file is empty or too large.');
  const name = (file.name.replace(/\.[^.]+$/, '').trim() || 'Untitled').slice(0, 100);
  const result: { name: string; model?: string } = { name };
  await project.commit(`Added “${name}”`, async (draft) => {
    const asset = /\.glb$/i.test(file.name) ? 'model' : /\.wav$/i.test(file.name) ? 'audio' : undefined;
    if (asset) {
      const id = await draft.addAsset(asset, name, await file.arrayBuffer(), asset === 'model' ? 'glb' : 'wav');
      if (asset === 'model') result.model = id;
    } else result.name = await fill(draft, file, name);
  });
  return result;
}
async function fill(draft: ProjectDraft, file: File, name: string): Promise<string> {
  const to = projectPacker(draft);
  const add = async (kind: string, title: string, data: unknown) => {
    await draft.add(kind, title.trim().slice(0, 100) || name, data);
    if (gameOf[kind]) draft.needs(gameOf[kind]);
    return title;
  };
  if (/\.ts$/i.test(file.name)) {
    if (file.size > 64000) throw Error('Use a script with up to 16,000 characters.');
    let source: string;
    try {
      source = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    } catch {
      throw Error('Save the TypeScript file as UTF-8.');
    }
    source = plainLines(source);
    // Import drafts too. Compile and report diagnostics on inspection or Play, never execute on import.
    return add('behavior', name, { format: 'fresnel-behavior-v1', source });
  }
  if (/\.fworld$/i.test(file.name)) {
    const store = new MemoryWorldStore();
    const { manifest } = await importWorld(file, store);
    return add('world', manifest.name, await packWorld(store, to));
  }
  const text = await file.text();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw Error('A project can’t hold that kind of file.');
  }
  if (!isObject(raw)) throw Error('A project can’t hold that kind of file.');
  if (raw.format === 'fresnel-director') {
    if (file.size > maxBundleBytes) throw Error('Choose a campaign under 8 MB.');
    const bundle = readBundle(text);
    const map = JSON.parse(bundle.streets) as { name?: string };
    const ref = await to.document('curbside-map', map.name?.trim().slice(0, 100) || bundle.project.title, map);
    return add('campaign', bundle.project.title, await packCampaign(bundle.project, ref, to));
  }
  if (isObject(raw.roads)) return add('curbside-map', String(raw.name ?? name), raw);
  if (Array.isArray(raw.boxes)) return add('tether-map', String(raw.name ?? name), raw);
  if (Array.isArray(raw.nodes) || String(raw.format).startsWith('fresnel-project-')) return add('scene', name, await packScene(importProject(text), to));
  if (String(raw.format).startsWith('fresnel-material')) {
    const preset = decodeMaterialPreset(text);
    return add('material', preset.id, preset);
  }
  return add('music', String(raw.name ?? name), readMusic(text));
}
