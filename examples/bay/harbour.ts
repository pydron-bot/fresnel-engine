import { fx } from '../../src/webgpu/core/shaderfx';
import { wetGround } from '../../src/webgpu/materials/wetGround';
import { toNodeMaterial } from '../../src/webgpu/materials/toNodeMaterial';
import { finishFor, harbourFinishes, lanternLight } from './finishes';
import * as T from 'three/webgpu';
import { worldMatrices } from '../../src/experimental/hierarchy';
import type { SceneDocument, SceneNode } from '../../src/experimental/scene';
import { lift } from './district';
import { createSurfaceMaterial, disposeSurfaceMaterial } from '../../tools/editor/materials';

import type { Project } from '../../src/experimental/project';

export async function buildHarbour(scene: T.Scene, doc: SceneDocument, project?: Project, phone = false) {
  const surfaces = await harbourFinishes(phone);
  const windows: T.MeshStandardMaterial[] = [];
  const sources: T.Vector3[] = [];
  function litPane(node: SceneNode) {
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
      if (!n.model && !n.light && !n.prop) continue;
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
    if (n.group || n.model || n.prop || n.light) continue;
    const key = JSON.stringify([
      finishFor(n.name ?? ''),
      litPane(n),
      n.surface.roughness,
      n.surface.metalness,
      n.surface.map,
      n.surface.roughnessMap,
      /^(Lamp|Lantern)$/.test(n.name ?? ''),
      /^(Boulevard|Avenue|Paving)$/.test(n.name ?? ''),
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
    if (litPane(first)) windows.push(mat);
    materials.push(mat);
    if (/^(Lamp|Lantern)$/.test(first.name ?? '')) lamps.push(mat);
    if (/^(Boulevard|Avenue|Paving)$/.test(first.name ?? '')) road.push({ mat, brightness: mat.color.r });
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
        if (phone) surfaces.apply(base, item.finish, true);
        const wet = toNodeMaterial<T.MeshStandardNodeMaterial>(base);
        base.dispose();
        wet.roughness = item.finish[0] === 'cedar' ? 0.68 : 0.83;
        wet.color.setScalar(phone ? 1 : item.finish[0] === 'asphalt' ? 2.1 : 1.38);
        fx(wet).add(film!.feature);
        item.wet = wet;
      }
      item.mesh.material = enabled ? item.wet! : item.base;
    }
  }
  const glow = lanternLight(scene, sources);
  // Single shared sail geometry. The headsail and main have different luffs.
  const sails = new T.BufferGeometry();
  sails.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      [0, 0.8, 0, 2.35, 1, 0, 0.08, 5.4, 0, -0.15, 1.22, 0, -1.95, 1.12, 0, -0.15, 4.44, 0],
      3,
    ),
  );
  sails.computeVertexNormals();
  const sail = new T.MeshStandardMaterial({ color: 0xfff7e4, side: T.DoubleSide });
  const hull = new T.CylinderGeometry(1, 0.63, 0.82, 10);
  const mast = new T.MeshStandardMaterial({ color: 0x24394a });
  const boats = [
    [-9, -22],
    [6, -27],
    [19, -40],
    [36, -27],
    [-38, -49],
    [-61, -29],
    [-10, -65],
  ].map(([x, z], i) => {
    const group = new T.Group();
    const boat = new T.Mesh(hull, new T.MeshStandardMaterial({ color: [0xcb4d31, 0x136a77, 0xf0ca72][i % 3] }));
    boat.scale.set(2.8, 1, 0.95);
    group.add(boat);
    cleanup.push(() => {
      boat.material.dispose();
      group.removeFromParent();
    });
    const pole = new T.Mesh(cube, mast);
    pole.scale.set(0.07, 5.7, 0.07);
    pole.position.y = 2.85;
    group.add(new T.Mesh(sails, sail), pole);
    group.position.set(x, -0.55, z);
    group.rotation.y = i * 0.73 - 0.4;
    scene.add(group);
    return group;
  });
  return {
    setDetail,
    get detailed() {
      return detailed;
    },
    update(time: number, rain: number, day: number) {
      if (detailed) film?.update(time, rain, day);
      for (const mixer of mixers) mixer.setTime(time);
      boats.forEach((boat, i) => {
        boat.rotation.x = Math.sin(time * 1.2 + i) * 0.063;
        boat.rotation.z = Math.sin(time + i) * 0.035;
        boat.position.y = -0.55 + Math.sin(time * 1.4 + i * 2) * 0.09;
      });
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
      for (const item of [cube, sails, sail, hull, mast, glow, surfaces]) item.dispose();
      for (const item of ground) item.wet?.dispose();
      for (const m of materials) disposeSurfaceMaterial(m);
    },
  };
}
