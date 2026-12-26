import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, Sphere, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { allAtOnce } from '../src/index';
import { joinKit, kitModels, type KitExtra } from '../examples/curbside-city/modelKit';

const load = async (file: string): Promise<Group> => {
  const bytes = readFileSync(new URL(`../examples/public/assets/curbside/${file}`, import.meta.url));
  return (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, '')).scene as unknown as Group;
};

describe('the towns\' modelled kits', () => {
  it.each(['resort.glb', 'park.glb'])('%s: every corner stands where three.js itself puts it', async (file) => {
    const scene = await load(file), real = new Map<string, Mesh>();
    scene.updateMatrixWorld(true);
    scene.traverse((o) => { if (o instanceof Mesh) { const copy = new Mesh(o.geometry.clone()); copy.geometry.computeVertexNormals(); copy.matrixWorld.copy(o.matrixWorld); copy.userData = o.userData; real.set(o.name, copy); } });
    const models = allAtOnce(kitModels(scene));
    expect([...models.keys()]).toEqual([...real.keys()]);
    let own = 0;
    for (const [name, mesh] of real) {
      const put = { model: name, x: 31.7 + own, z: -412.3, rot: 0.37 * ++own, y: 2.25 }, g = allAtOnce(joinKit([put], models));
      const { position, normal, color } = mesh.geometry.attributes, count = position.count, v = new Vector3(), n = new Vector3();
      const turned = mesh.userData.half ? [put.rot, put.rot + Math.PI] : [put.rot];
      expect(g.attributes.position.count).toBe(count * turned.length);
      const place = new Float32Array(count * 3 * turned.length), facing = new Int8Array(count * 4 * turned.length), paint = new Uint8Array(count * 4 * turned.length);
      turned.forEach((rot, t) => {
        const cs = Math.cos(rot), sn = Math.sin(rot);
        for (let k = 0; k < count; k++) {
          const c = t * count + k;
          v.fromBufferAttribute(position, k).applyMatrix4(mesh.matrixWorld);
          n.fromBufferAttribute(normal, k);
          place.set([put.x + v.x * cs + v.z * sn, v.y + put.y, put.z - v.x * sn + v.z * cs], c * 3);
          facing.set([(n.x * cs + n.z * sn) * 127, n.y * 127, (-n.x * sn + n.z * cs) * 127, 0], c * 4);
          for (let j = 0; j < 4; j++) paint[c * 4 + j] = Math.round(color.getComponent(k, j) * 255);
        }
      });
      // (Compared as bytes: a list of a hundred thousand numbers takes the test runner minutes.)
      expect(Buffer.from(g.attributes.position.array.buffer).equals(Buffer.from(place.buffer)), name).toBe(true);
      expect(Buffer.from(g.attributes.normal.array.buffer).equals(Buffer.from(facing.buffer)), name).toBe(true);
      expect(Buffer.from(g.attributes.color.array.buffer).equals(Buffer.from(paint.buffer)), name).toBe(true);
      expect(g.index!.count).toBe(mesh.geometry.index!.count * turned.length);
    }
  });

  it('rests between pieces, and tells each corner whose it is', () => {
    const flat = new BufferGeometry();
    flat.setAttribute('position', new BufferAttribute(new Float32Array(9000 * 3).map((_, i) => i % 7), 3));
    flat.setAttribute('color', new BufferAttribute(new Float32Array(9000 * 4).fill(0.5), 4));
    flat.setIndex(new BufferAttribute(new Uint16Array(9000).map((_, i) => i), 1));
    const mesh = new Mesh(flat, new MeshBasicMaterial()), scene = new Group();
    mesh.name = 'Hut';
    mesh.applyMatrix4(new Matrix4().makeTranslation(1, 2, 3));
    scene.add(mesh);
    const models = allAtOnce(kitModels(scene));
    const whose: KitExtra = { name: 'aOwn', size: 1, write(out, at, _p, own) { out[at] = own; } };
    const steps = joinKit([0, 1, 2].map((k) => ({ model: 'Hut', x: k * 50, z: 0, rot: 0 })), models, whose);
    let rests = 0, r = steps.next();
    for (; !r.done; r = steps.next()) rests++;
    expect(rests).toBe(3);
    const g = r.value;
    expect(g.attributes.aOwn.getX(0)).toBe(0);
    expect(g.attributes.aOwn.getX(26_999)).toBe(2);
    expect(g.index!.getX(9000)).toBe(9000);
    expect(g.boundingSphere).toBeInstanceOf(Sphere);
    expect(g.boundingSphere!.center.x).toBeCloseTo(54, 0);
  });
});
