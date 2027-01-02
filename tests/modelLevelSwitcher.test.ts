import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  ModelLevelSwitcher,
  defaultModelLodThresholds,
  modelLevelsToInstanceLod,
  type ModelLevelEntry,
} from '../src/experimental/imports';

function makeLevelBox(size: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(size, size, size);
  g.computeBoundingBox();
  return g;
}

describe('ModelLevelSwitcher (Job 486)', () => {
  it('crosses threshold borders back and forth with hysteresis and zero flicker', () => {
    const l0 = makeLevelBox(2);
    const l1 = makeLevelBox(2);
    const l2 = makeLevelBox(2);
    const mesh = new THREE.Mesh(l0, new THREE.MeshBasicMaterial());
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 500);
    // At fov=50 deg, height=720 px: focalY = 720 / (2 * tan(25 deg)) ~= 772 px.
    // Box half-diagonal radius = sqrt(3) ~= 1.732 m -> 2 * r * focalY ~= 2674 px*m.
    // Threshold 160 px -> dist ~= 16.71 m; with hysteresis 1.12 -> upgrade back at px > 179.2 -> dist < 14.92 m.
    const sw = new ModelLevelSwitcher([{ mesh, levels: [l0, l1, l2] }], {
      thresholds: [160, 75],
      hysteresis: 1.12,
    });

    camera.position.set(0, 0, 10);
    expect(sw.update(camera, 720)).toBe(0);
    expect(mesh.geometry).toBe(l0);

    // Step across the L0 -> L1 border (px <= 160).
    camera.position.set(0, 0, 17.5);
    expect(sw.update(camera, 720)).toBe(1);
    expect(mesh.geometry).toBe(l1);

    // Jitter back and forth inside the hysteresis band (15.3 .. 17.2 m): must stay on L1 without flickering!
    for (let i = 0; i < 40; i++) {
      camera.position.set(0, 0, i % 2 === 0 ? 15.4 : 17.2);
      expect(sw.update(camera, 720)).toBe(1);
      expect(mesh.geometry).toBe(l1);
    }

    // Move clearly closer than the hysteresis upgrade boundary (< 14.92 m): returns cleanly to L0.
    camera.position.set(0, 0, 13.5);
    expect(sw.update(camera, 720)).toBe(0);
    expect(mesh.geometry).toBe(l0);

    // Move far out past L1 -> L2 border (px <= 75 -> dist >= 35.65 m).
    camera.position.set(0, 0, 42);
    expect(sw.update(camera, 720)).toBe(2);
    expect(mesh.geometry).toBe(l2);

    sw.dispose();
    expect(mesh.geometry).toBe(l0);
    expect(sw.level).toBe(0);
  });

  it('measures the model as it stands: a part scaled and moved in its file, and a skinned one where its bones are', () => {
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 500);
    camera.position.set(0, 0, 10);
    // 200 units across in the file, 2 m in the world: 1.732 m of radius, 267 px at 10 m. Unscaled it would be 17,000 px.
    const levels = [makeLevelBox(200), makeLevelBox(200), makeLevelBox(200)];
    const part = new THREE.Mesh(levels[0], new THREE.MeshBasicMaterial());
    part.scale.setScalar(0.01);
    const root = new THREE.Group().add(part);
    const sw = new ModelLevelSwitcher([{ mesh: part, levels }], { thresholds: [300, 75] }, root);
    expect(sw.update(camera, 720)).toBe(1);
    // Its bones 20 m farther away: 89 px.
    const far = levels.map((g) => {
      const n = g.getAttribute('position').count;
      return g.clone().setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4))
        .setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4)).scale(0.01, 0.01, 0.01);
    });
    const bone = new THREE.Bone(), body = new THREE.SkinnedMesh(far[0], new THREE.MeshBasicMaterial());
    body.add(bone);
    body.bind(new THREE.Skeleton([bone]));
    bone.position.z = -20;
    const walker = new THREE.Group().add(body);
    const skinned = new ModelLevelSwitcher([{ mesh: body, levels: far }], { thresholds: [300, 100] }, walker);
    expect(skinned.update(camera, 720)).toBe(2);
    expect(body.boundingBox).toBeNull();
  });

  it('preserves SkinnedMesh skeleton and material across geometry switches', () => {
    const l0 = makeLevelBox(1.8);
    const l1 = makeLevelBox(1.8);
    const l2 = makeLevelBox(1.8);
    const mat = new THREE.MeshStandardMaterial({ color: 0xff8844 });
    const bone = new THREE.Bone();
    const skeleton = new THREE.Skeleton([bone]);
    const skinned = new THREE.SkinnedMesh(l0, mat);
    skinned.bind(skeleton);

    const sw = new ModelLevelSwitcher([{ mesh: skinned, levels: [l0, l1, l2] }], { thresholds: [160, 75] });
    sw.setLevel(1);
    expect(skinned.geometry).toBe(l1);
    expect(skinned.skeleton).toBe(skeleton);
    expect(skinned.material).toBe(mat);

    sw.setLevel(2);
    expect(skinned.geometry).toBe(l2);
    expect(skinned.skeleton).toBe(skeleton);
    expect(skinned.material).toBe(mat);

    sw.reset();
    expect(skinned.geometry).toBe(l0);
    expect(skinned.skeleton).toBe(skeleton);
    expect(skinned.material).toBe(mat);
  });

  it('keeps paired shadow mesh at the same or a coarser level and hides cleanly when culled', () => {
    const l0 = makeLevelBox(2);
    const l1 = makeLevelBox(2);
    const l2 = makeLevelBox(2);
    const mesh = new THREE.Mesh(l0, new THREE.MeshBasicMaterial());
    const shadow = new THREE.Mesh(l0, new THREE.MeshBasicMaterial());
    const sw = new ModelLevelSwitcher(
      [{ mesh, levels: [l0, l1, l2] }],
      { thresholds: [160, 75], cullPx: 10, shadowBias: 1, shadowMeshes: new Map([[mesh, shadow]]) },
    );

    sw.setLevel(0);
    expect(sw.level).toBe(0);
    expect(sw.shadowLevel).toBe(1);
    expect(mesh.geometry).toBe(l0);
    expect(shadow.geometry).toBe(l1);

    sw.setLevel(1);
    expect(sw.shadowLevel).toBe(2);
    expect(mesh.geometry).toBe(l1);
    expect(shadow.geometry).toBe(l2);

    sw.setLevel(2);
    expect(sw.shadowLevel).toBe(2);
    expect(shadow.geometry).toBe(l2);

    // Cull hides both visible and shadow meshes cleanly, and reset() restores L0 & visibility.
    sw.setLevel(-1);
    expect(mesh.visible).toBe(false);
    expect(shadow.visible).toBe(false);

    sw.reset();
    expect(mesh.visible).toBe(true);
    expect(shadow.visible).toBe(true);
    expect(mesh.geometry).toBe(l0);
    expect(shadow.geometry).toBe(l1);
  });

  it('translates modelLevels() entries into InstanceLodConfig using only coarser levels', () => {
    const l0 = makeLevelBox(1);
    const l1 = makeLevelBox(1);
    const l2 = makeLevelBox(1);
    const entry: ModelLevelEntry = { mesh: new THREE.Mesh(l0), levels: [l0, l1, l2] };
    expect(defaultModelLodThresholds(3)).toEqual([160, 75]);

    const cfg = modelLevelsToInstanceLod(entry, [80, 180], { cullPx: 4, hysteresis: 1.15 });
    expect(cfg.cullPx).toBe(4);
    expect(cfg.hysteresis).toBe(1.15);
    // Sorted descending by maxPx; excludes L0 (which InstanceCuller takes from mesh.geometry).
    expect(cfg.levels).toEqual([
      { maxPx: 180, geometry: l2 },
      { maxPx: 80, geometry: l1 },
    ]);

    const autoCfg = modelLevelsToInstanceLod(entry);
    expect(autoCfg.levels).toEqual([
      { maxPx: 160, geometry: l1 },
      { maxPx: 75, geometry: l2 },
    ]);
  });
});
