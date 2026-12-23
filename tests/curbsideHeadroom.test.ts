/** What keeps a phone's busiest frame inside its budget: models merged to one draw, and people out of view left out. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { onePart, onePartMaterial } from '../examples/curbside-city/onePart';
import { VIEW_CULLED, viewFrustum } from '../examples/curbside-city/viewCull';
import { CharacterBatch, ContactShadows, HeldWeapons } from '../src/assets/characterBatch';

const box = (color: number, roughness: number, x: number) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color, roughness }));
  m.position.x = x;
  return m;
};

describe('onePart', () => {
  it('keeps every part where it was with its own colour and roughness, in the model’s space', () => {
    const model = new THREE.Group();
    model.name = 'crate';
    model.position.set(50, 0, 0); // the shelf the models stand on in their file
    model.add(box(0xff0000, 0.3, 0), box(0x0000ff, 0.9, 2));
    const mesh = onePart(model, onePartMaterial('test', {}))!;
    expect(mesh.name).toBe('crate');
    const g = mesh.geometry;
    expect(g.getAttribute('position').count).toBe(72);
    g.computeBoundingBox();
    expect(g.boundingBox!.min.x).toBeCloseTo(-0.5);
    expect(g.boundingBox!.max.x).toBeCloseTo(2.5);
    const at = (name: string, i: number) => Array.from({ length: g.getAttribute(name).itemSize }, (_, k) => g.getAttribute(name).getComponent(i, k));
    expect(at('color', 0)).toEqual([1, 0, 0]);
    expect(at('color', 71)).toEqual([0, 0, 1]);
    expect(at('partRoughness', 0)[0]).toBeCloseTo(0.3);
    expect(at('partRoughness', 71)[0]).toBeCloseTo(0.9);
  });

  it('leaves a model alone when a part has no texture coordinates', () => {
    const model = new THREE.Group();
    const part = box(0xffffff, 1, 0);
    part.geometry.deleteAttribute('uv');
    model.add(part);
    expect(onePart(model, new THREE.MeshStandardMaterial())).toBeNull();
  });

  it('has the same triangles as the game’s own weapons and crates', async () => {
    for (const file of ['weapons', 'pickups']) {
      const bytes = readFileSync(`examples/public/assets/curbside/${file}.glb`);
      const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
      for (const model of gltf.scene.children) {
        let triangles = 0;
        model.traverse((o) => {
          const g = (o as THREE.Mesh).geometry;
          if (!g) return;
          triangles += (g.index?.count ?? g.getAttribute('position').count) / 3;
          g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
        });
        expect(onePart(model, new THREE.MeshStandardMaterial())!.geometry.getAttribute('position').count / 3, `${file} ${model.name}`).toBe(triangles);
      }
    }
  });
});

describe('people out of view', () => {
  function crowd() {
    const rig = new THREE.Group();
    const hips = new THREE.Object3D();
    hips.name = 'hips';
    hips.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.8, 0.3), new THREE.MeshStandardMaterial({ name: 'shirt' })));
    rig.add(hips);
    const scene = new THREE.Scene();
    const batch = new CharacterBatch('', 'slim', 8, 64, true);
    batch.useModel(rig, [new THREE.AnimationClip('Walk', 1, [new THREE.VectorKeyframeTrack('hips.position', [0, 1], [0, 0.9, 0, 0, 0.9, 0])])]);
    scene.add(batch.mesh);
    const [ahead, behind, edge] = [[0, -10], [0, 10], [7.5, -10]].map(([x, z]) => {
      const p = batch.create({});
      p.root.position.set(x, 0, z);
      scene.add(p.root);
      p.update(0.1, 0, false, Infinity, true);
      return p;
    });
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    camera.position.y = 1.7;
    return { batch, ahead, behind, edge, camera };
  }

  it('are drawn, with their shadows, only when the camera sees them', () => {
    const { batch, ahead, behind, edge, camera } = crowd();
    const shadows = new ContactShadows(8);
    shadows.begin();
    batch.flush(shadows, undefined, camera.position, viewFrustum(camera));
    shadows.end();
    // The view ends 5.8 m to the side at 10 m; the one at 7.5 m is kept for what may reach in.
    expect(batch.shown).toEqual([ahead, edge]);
    expect(shadows.mesh.count).toBe(2);
    camera.rotation.y = Math.PI;
    batch.flush(undefined, undefined, camera.position, viewFrustum(camera));
    expect(batch.shown).toEqual([behind]);
    batch.flush();
    expect(batch.shown).toEqual([ahead, behind, edge]);
  });

  it('are still where they stand for a shot fired from behind the camera', () => {
    const { batch, behind, camera } = crowd();
    batch.flush(undefined, undefined, camera.position, viewFrustum(camera));
    expect(new THREE.Vector3().setFromMatrixPosition(behind.instanceMatrix).z).toBeCloseTo(10);
  });

  it('a body thrown into view by its ragdoll is drawn where it lies', () => {
    const { batch, behind, camera } = crowd();
    const thrown = behind.cloneRig()!;
    thrown.position.set(0, 0.5, -8);
    thrown.updateMatrixWorld(true);
    behind.followRig(thrown);
    batch.flush(undefined, undefined, camera.position, viewFrustum(camera));
    expect(batch.shown).toContain(behind);
  });
});

it('culls the held weapons and contact shadows by the names they carry', () => {
  for (const mesh of [new HeldWeapons().mesh, new ContactShadows(4).mesh]) expect(mesh.name).toMatch(VIEW_CULLED);
  for (const name of ['flourish:motes', 'sky', 'dogs', '']) expect(name).not.toMatch(VIEW_CULLED);
});
