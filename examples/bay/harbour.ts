import { facadeWall, facades } from './facades';
import { marketDetail } from './marketDetail';
import { sailboats } from './sailboats';
import { beacon } from './beacon';
import { fx } from '../../src/webgpu/core/shaderfx';
import { wetGround } from '../../src/webgpu/materials/wetGround';
import { toNodeMaterial } from '../../src/webgpu/materials/toNodeMaterial';
import { finishFor, harbourFinishes, lanternLight, limewash } from './finishes';
import * as T from 'three/webgpu';
import { worldMatrices } from '../../src/experimental/hierarchy';
import type { SceneDocument, SceneNode } from '../../src/experimental/scene';
import { lift } from './district';
import { createSurfaceMaterial, disposeSurfaceMaterial } from '../../tools/editor/materials';

import type { Project } from '../../src/experimental/project';

export async function buildHarbour(
  scene: T.Scene,
  doc: SceneDocument,
  project?: Project,
  phone = false,
  photo = false,
) {
  const surfaces = await harbourFinishes(phone && !photo);
  const plaster = project ? null : limewash(phone);
  const wall = (n: SceneNode) => !!plaster && /^(Tower|Penthouse)$/.test(n.name ?? '');
  const windows: T.MeshStandardMaterial[] = [];
  const sources: T.Vector3[] = [];
  function litPane(node: SceneNode) {
    if (!project) return false;
    if (node.name !== 'Pane' && node.name !== 'Glazing') return false;
    let h = 0;
    for (const c of node.id) h = Math.imul(h, 31) + c.charCodeAt(0);
    return (h >>> 0) % 3 === 0;
  }
  const cleanup: (() => void)[] = [];
  const mixers: T.AnimationMixer[] = [];
  const matrices = worldMatrices(doc),
    batches = new Map<string, SceneNode[]>();
  const cube = new T.BoxGeometry(),
    materials: T.MeshStandardMaterial[] = [];
  const road: { mat: T.MeshStandardMaterial; brightness: number }[] = [],
    lamps: T.MeshStandardMaterial[] = [];
  if (project) {
    const [{ ModelCatalog }, { createObject, releaseObject }] = await Promise.all([
      import('../../tools/editor/models'),
      import('../../tools/editor/parts'),
    ]);
    const models = new ModelCatalog();
    for (const [id, asset] of project.models) await models.add(id, asset);
    if (doc.terrain) {
      const { Ground } = await import('../../tools/editor/ground');
      const ground = new Ground(scene);
      ground.sync(doc.terrain);
      ground.terrain.mesh.position.y = lift;
      cleanup.push(() => ground.dispose());
    }
    for (const n of doc.nodes) {
      if (!n.model && !n.light && !n.prop && !n.surface.shader) continue;
      const obj = createObject(n, models);
      obj.matrixAutoUpdate = false;
      obj.matrix.makeTranslation(0, lift, 0).multiply(matrices.get(n.id)!);
      if (obj.userData.handle) obj.userData.handle.visible = false;
      if (n.model) {
        const clip = models.clips(n.model)?.[0];
        if (clip) {
          const mixer = new T.AnimationMixer(obj);
          mixer.clipAction(clip).play();
          mixers.push(mixer);
        }
      }
      scene.add(obj);
      cleanup.push(() => {
        obj.removeFromParent();
        releaseObject(obj);
      });
    }
    cleanup.push(() => models.dispose());
  }
  for (const n of doc.nodes) {
    if (n.group || n.model || n.prop || n.light || (project && n.surface.shader)) continue;
    if (!project && (n.parent === 'Beacon' || n.name === 'Foliage' || n.name === 'Pane' || facadeWall(n)))
      continue;
    const key = JSON.stringify([
      finishFor(n.name ?? ''),
      litPane(n),
      wall(n),
      n.surface.roughness,
      n.surface.metalness,
      n.surface.map,
      n.surface.roughnessMap,
      /^(Lamp|Lantern)$/.test(n.name ?? ''),
      /^(Boulevard|Avenue|Parking|Paving)$/.test(n.name ?? ''),
    ]);
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key)!.push(n);
  }
  const ground: {
    mesh: T.InstancedMesh<T.BoxGeometry, T.Material>;
    base: T.MeshStandardMaterial;
    finish: NonNullable<ReturnType<typeof finishFor>>;
    wet?: T.MeshStandardNodeMaterial;
  }[] = [];
  for (const batch of batches.values()) {
    const first = batch[0],
      mat = createSurfaceMaterial({ ...first.surface, color: '#ffffff' });
    const finish = finishFor(first.name ?? '');
    if (finish && !first.surface.map && !first.surface.roughnessMap) surfaces.apply(mat, finish);
    if (wall(first)) mat.map = plaster;
    if (litPane(first)) windows.push(mat);
    materials.push(mat);
    if (/^(Lamp|Lantern)$/.test(first.name ?? '')) lamps.push(mat);
    if (/^(Boulevard|Avenue|Parking|Paving)$/.test(first.name ?? '')) road.push({ mat, brightness: mat.color.r });
    const mesh = new T.InstancedMesh(cube, mat, batch.length);
    if (finish && !first.surface.map && !first.surface.roughnessMap) ground.push({ mesh, base: mat, finish });
    mesh.position.y = lift;
    batch.forEach((n, i) => {
      mesh.setMatrixAt(i, matrices.get(n.id)!);
      if (n.name === 'Lamp') sources.push(new T.Vector3().setFromMatrixPosition(matrices.get(n.id)!));
      mesh.setColorAt(i, new T.Color(n.surface.color));
    });
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    scene.add(mesh);
    cleanup.push(() => {
      mesh.removeFromParent();
      mesh.dispose();
    });
  }
  let film: ReturnType<typeof wetGround> | undefined;
  let detailed = false;
  function setDetail(enabled: boolean) {
    if (enabled === detailed) return;
    detailed = enabled;
    if (enabled)
      film ??= wetGround({
        lamps: [...sources].sort((a, b) => Math.abs(a.x) - Math.abs(b.x)).slice(0, 4),
        ripples: phone ? 1 : 2,
      });
    for (const item of ground) {
      if (enabled && !item.wet) {
        const base = item.base.clone();
        if (phone && !photo) surfaces.apply(base, item.finish, true);
        const wet = toNodeMaterial<T.MeshStandardNodeMaterial>(base);
        base.dispose();
        wet.roughness = item.finish[0] === 'cedar' ? 0.68 : 0.83;
        wet.color.setScalar(phone && !photo ? 1 : item.finish[0] === 'asphalt' ? 2.1 : 1.38);
        fx(wet).add(film!.feature);
        item.wet = wet;
      }
      item.mesh.material = enabled ? item.wet! : item.base;
    }
  }
  const glow = lanternLight(scene, sources);
  const row = project ? null : facades(scene, doc, matrices, phone);
  const boats = sailboats(scene, phone);
  const landmark = project ? null : beacon(scene, phone);
  const market = project ? null : marketDetail(scene, phone);
  return {
    setDetail,
    get detailed() {
      return detailed;
    },
    update(time: number, rain: number, day: number) {
      if (detailed) film?.update(time, rain, day);
      for (const mixer of mixers) mixer.setTime(time);
      row?.update(day, rain);
      boats.update(time, day, rain);
      landmark?.update(time, day, rain);
      market?.update(time, day, rain);
      glow.update(day, rain);
      for (const m of windows) m.emissive.setRGB(1.25, 0.61, 0.18).multiplyScalar(1 - day);
      for (const m of lamps) m.emissive.setRGB(4, 1.5, 0.3).multiplyScalar(1.08 - day);
      for (const { mat: m, brightness } of road) {
        m.roughness = 0.75 - 0.6 * rain;
        m.color.setScalar(brightness * (1 - 0.48 * rain));
      }
    },
    dispose() {
      for (const mixer of mixers) mixer.stopAllAction();
      for (const done of cleanup.reverse()) done();
      plaster?.dispose();
      row?.dispose();
      landmark?.dispose();
      market?.dispose();
      for (const item of [cube, boats, glow, surfaces]) item.dispose();
      for (const item of ground) item.wet?.dispose();
      for (const m of materials) disposeSurfaceMaterial(m);
    },
  };
}
