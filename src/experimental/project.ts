import { decodeScene, encodeScene, type SceneDocument } from './scene';
import { sourceManifest } from './glb';

/** Asset bytes stay outside undo snapshots. Export only referenced assets. */
export interface ModelAsset {
  name: string;
  data: ArrayBuffer;
}
export interface Project {
  scene: SceneDocument;
  models: Map<string, ModelAsset>;
}
function references(scene: SceneDocument) {
  return new Set(scene.nodes.flatMap((n) => (n.model ? [n.model] : [])));
}
function base64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let result = '';
  // All non-final chunks must contain a multiple of three bytes.
  for (let i = 0; i < bytes.length; i += 24576)
    result += btoa(String.fromCharCode(...bytes.subarray(i, i + 24576)));
  return result;
}
export function exportProject({ scene, models }: Project) {
  const plain = encodeScene(scene);
  const ids = references(scene);
  if (!ids.size) return plain;
  const assets = Array.from(ids, (id) => {
    const asset = models.get(id);
    if (!asset) throw Error('Missing asset ' + id);
    return { id, source: sourceManifest(asset.data), name: asset.name, glb: base64(asset.data) };
  });
  return JSON.stringify({ format: 'fresnel-project-v2', scene, assets });
}
export function importProject(text: string): Project {
  const raw = JSON.parse(text);
  const models = new Map<string, ModelAsset>();
  if (!raw || typeof raw !== 'object') throw Error('Invalid scene');
  const packed = 'format' in raw;
  if (packed && (!['fresnel-project-v1', 'fresnel-project-v2'].includes(raw.format) || !Array.isArray(raw.assets)))
    throw Error('Unsupported project');
  const scene = decodeScene(packed ? JSON.stringify(raw.scene) : text);
  const missing = references(scene);
  for (const entry of packed ? raw.assets : []) {
    if (!missing.delete(entry?.id) || typeof entry.name !== 'string' || typeof entry.glb !== 'string')
      throw Error('Unexpected asset entry');
    const data = Uint8Array.from(atob(entry.glb), (c) => c.charCodeAt(0)).buffer;
    const source = sourceManifest(data);
    if (raw.format === 'fresnel-project-v2' && Object.entries(source).some(([k, v]) => entry.source?.[k] !== v))
      throw Error('Source manifest mismatch for ' + entry.id);
    models.set(entry.id, { name: entry.name, data });
  }
  if (missing.size) throw Error('Missing asset ' + [...missing].join(', '));
  return { scene, models };
}

/** Duplicate an authored subtree, keeping references to the original catalog. */
export function duplicateSubtree(scene: SceneDocument, root: string) {
  const taken = new Set(scene.nodes.map((n) => n.id));
  if (!taken.has(root)) throw Error('Unknown node');
  const children = new Map<string, string[]>();
  for (const n of scene.nodes)
    if (n.parent !== null) {
      if (!children.has(n.parent)) children.set(n.parent, []);
      children.get(n.parent)!.push(n.id);
    }
  const names = new Map<string, string>();
  const todo = [root];
  for (const id of todo) {
    if (names.has(id)) throw Error('Broken hierarchy');
    let i = 2,
      copy = id + ' copy';
    while (taken.has(copy)) copy = id + ' copy ' + i++;
    names.set(id, copy);
    taken.add(copy);
    for (const child of children.get(id) ?? []) todo.push(child);
  }
  const copies = scene.nodes
    .filter((n) => names.has(n.id))
    .map((n) => {
      const copy = structuredClone(n);
      copy.id = names.get(n.id)!;
      if (n.id === root) copy.position[0] += 1.4;
      else copy.parent = names.get(n.parent!)!;
      return copy;
    });
  scene.nodes = scene.nodes.concat(copies);
  return names.get(root)!;
}
