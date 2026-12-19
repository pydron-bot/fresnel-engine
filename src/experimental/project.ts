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
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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
function decodeBase64(text: string, id: string): ArrayBuffer {
  if (!BASE64_PATTERN.test(text)) throw Error('Invalid base64 for asset ' + id);
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer;
  } catch {
    throw Error('Invalid base64 for asset ' + id);
  }
}
export function exportProject({ scene, models }: Project) {
  const plain = encodeScene(scene);
  const ids = Array.from(references(scene)).sort();
  if (!ids.length) return plain;
  const assets = ids.map((id) => {
    const asset = models.get(id);
    if (!asset) throw Error('Missing asset ' + id);
    if (typeof asset.name !== 'string' || !asset.name.trim()) throw Error('Invalid asset name for ' + id);
    if (!(asset.data instanceof ArrayBuffer)) throw Error('Invalid asset bytes for ' + id);
    return { id, source: sourceManifest(asset.data), name: asset.name, glb: base64(asset.data) };
  });
  return JSON.stringify({ format: 'fresnel-project-v2', scene, assets });
}
export function importProject(text: string): Project {
  const raw = JSON.parse(text);
  const models = new Map<string, ModelAsset>();
  if (!isPlainObject(raw)) throw Error('Invalid scene');
  const packed = 'format' in raw;
  if (packed) {
    if (
      (raw.format !== 'fresnel-project-v1' && raw.format !== 'fresnel-project-v2') ||
      !Array.isArray(raw.assets) ||
      !isPlainObject(raw.scene)
    )
      throw Error('Unsupported project');
  }
  const scene = decodeScene(packed ? JSON.stringify(raw.scene) : text);
  const missing = references(scene);
  const seen = new Set<string>();
  for (const entry of packed ? (raw.assets as unknown[]) : []) {
    if (
      !isPlainObject(entry) ||
      typeof entry.id !== 'string' ||
      !entry.id.trim() ||
      typeof entry.name !== 'string' ||
      !entry.name.trim() ||
      typeof entry.glb !== 'string'
    )
      throw Error('Unexpected asset entry');
    if (seen.has(entry.id)) throw Error('Duplicate asset entry ' + entry.id);
    if (!missing.delete(entry.id)) throw Error('Unexpected asset entry ' + entry.id);
    seen.add(entry.id);
    const data = decodeBase64(entry.glb, entry.id);
    const source = sourceManifest(data);
    if (raw.format === 'fresnel-project-v2') {
      const entrySource = entry.source;
      if (!isPlainObject(entrySource)) throw Error('Missing source manifest for ' + entry.id);
      if (Object.entries(source).some(([k, v]) => entrySource[k] !== v))
        throw Error('Source manifest mismatch for ' + entry.id);
    }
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
