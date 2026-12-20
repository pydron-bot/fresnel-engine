import { reparent, collisionScene } from './hierarchy';
import { exportProject, importProject, type Project } from './project';
import { decodeScene, encodeScene, type Triple } from './scene';
import { surfacesEqual } from './materials';

/** A prefab uses the project format, restricted to one rooted hierarchy and its dependencies. */
export function exportPrefab(project: Project, root: string) {
  const scene = decodeScene(encodeScene(project.scene));
  const children = new Map<string, string[]>();
  if (!scene.nodes.some((n) => n.id === root)) throw Error('Unknown prefab root');
  for (const n of scene.nodes)
    if (n.parent !== null) {
      if (!children.has(n.parent)) children.set(n.parent, []);
      children.get(n.parent)!.push(n.id);
    }
  const included = new Set([root]);
  for (const id of included) for (const child of children.get(id) ?? []) included.add(child);
  reparent(scene, new Set([root]), null);
  return exportProject({
    scene: { version: 1, nodes: scene.nodes.filter((n) => included.has(n.id)) },
    models: project.models,
  });
}

function fresh(base: string, used: Set<string>) {
  let id = base;
  for (let i = 2; used.has(id); i++) id = base + ' ' + i;
  used.add(id);
  return id;
}
function sameBytes(a: ArrayBuffer, b: ArrayBuffer) {
  if (a.byteLength !== b.byteLength) return false;
  const bytes = new Uint8Array(b);
  return new Uint8Array(a).every((value, i) => value === bytes[i]);
}

/** Returns an isolated candidate project. Existing model buffers remain shared read-only. */
export function instantiatePrefab(project: Project, text: string, position?: Triple) {
  const incoming = importProject(text);
  const { nodes, spawn, terrain } = incoming.scene;
  const roots = nodes.filter((n) => n.parent === null);
  if (roots.length !== 1 || spawn || terrain) throw Error('Choose a single prefab without terrain or spawn');
  const root = roots[0];
  const scene = decodeScene(encodeScene(project.scene));
  const used = new Set([...scene.nodes, ...nodes].map((n) => n.id));
  const remap = new Map(nodes.map((n) => [n.id, fresh(n.id + ' instance', used)]));
  const models = new Map(project.models),
    modelKeys = new Map<string, string>();
  const taken = new Set([...models.keys(), ...incoming.models.keys()]);
  for (const [key, asset] of incoming.models) {
    const existing = models.get(key);
    const id = existing && !sameBytes(existing.data, asset.data) ? fresh(key, taken) : key;
    if (!models.has(id)) models.set(id, asset);
    modelKeys.set(key, id);
  }
  const presets = new Map(scene.nodes.flatMap((n) => (n.preset ? [[n.preset, n.surface] as const] : [])));
  const reserved = new Set([...presets.keys(), ...nodes.flatMap((n) => (n.preset ? [n.preset] : []))]);
  const aliases = new Map<string, string>();
  for (const n of nodes) {
    if (n.preset && presets.has(n.preset) && !surfacesEqual(n.surface, presets.get(n.preset)!)) {
      if (!aliases.has(n.preset)) aliases.set(n.preset, fresh(n.preset, reserved));
      n.preset = aliases.get(n.preset)!;
    }
    n.id = remap.get(n.id)!;
    if (n.parent !== null) n.parent = remap.get(n.parent)!;
    if (n.model) n.model = modelKeys.get(n.model)!;
    scene.nodes.push(n);
  }
  if (position) root.position = [...position];
  encodeScene(scene);
  collisionScene(scene);
  return { scene, models, rootId: root.id };
}
