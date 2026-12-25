/** What `buildModel` put into a file, found again after three.js has loaded it. */
import type { BufferGeometry, Mesh, Object3D } from 'three';
import type { ModelExtras } from './buildModel';

/** As much of a loaded GLTF as is needed here. */
export interface LoadedGltf {
  scene: Object3D;
  parser: { json: Record<string, any>; getDependency(type: string, index: number): Promise<any>; associations: Map<unknown, { nodes?: number }> }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** Game settings, points and collision shapes, or null for a file that wasn't built here. */
export function modelExtras(gltf: LoadedGltf): ModelExtras | null {
  const e = gltf.parser.json.extras?.fresnel as ModelExtras | undefined;
  return e?.version === 1 ? e : null;
}

/** The loaded parts by the ID they have in the project: an ID stays when the file calls its part something else. */
export function modelParts(gltf: LoadedGltf): Map<string, Object3D> {
  const out = new Map<string, Object3D>();
  gltf.scene.traverse((o) => {
    const id = (o.userData.fresnel as { part?: string } | undefined)?.part;
    if (id) out.set(id, o);
  });
  return out;
}

/**
 * The points set on parts, by part ID and name. Look here and not by the objects' names: three.js renames the second
 * `spring` of a model.
 */
export function modelPoints(gltf: LoadedGltf): Map<string, Map<string, Object3D>> {
  const out = new Map<string, Map<string, Object3D>>();
  gltf.scene.traverse((o) => {
    const p = o.userData.fresnel_point as { part: string; name: string } | undefined;
    if (p) (out.get(p.part) ?? out.set(p.part, new Map()).get(p.part)!).set(p.name, o);
  });
  return out;
}

/**
 * The coarser levels of every mesh that has some, finest first, the full one included. They share its material and
 * its corners. Take the one that fits the size on screen, with `selectLodIndex` for example, and put it in `geometry`.
 */
export async function modelLevels(gltf: LoadedGltf): Promise<{ mesh: Mesh; levels: BufferGeometry[] }[]> {
  const { json, associations, getDependency } = gltf.parser, out: { mesh: Mesh; levels: BufferGeometry[] }[] = [];
  const jobs: Promise<void>[] = [];
  gltf.scene.traverse((o) => {
    const node = associations.get(o)?.nodes, ids = node === undefined ? undefined : (json.nodes[node].extensions?.MSFT_lod?.ids as number[] | undefined);
    if (!ids) return;
    const meshesOf = (x: Object3D): Mesh[] => ((x as Mesh).isMesh ? [x as Mesh] : (x.children.filter((c) => (c as Mesh).isMesh) as Mesh[]));
    const shown = meshesOf(o), levels = shown.map((m) => [m.geometry]);
    out.push(...shown.map((mesh, i) => ({ mesh, levels: levels[i] })));
    jobs.push(
      Promise.all(ids.map((id) => getDependency.call(gltf.parser, 'mesh', json.nodes[id].mesh) as Promise<Object3D>)).then((far) => {
        for (const f of far) meshesOf(f).forEach((m, i) => levels[i]?.push(m.geometry));
      }),
    );
  });
  await Promise.all(jobs);
  return out;
}
