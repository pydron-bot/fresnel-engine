/** The mountains' foot as rock: closed behind, one stone and not a patchwork, as high as the hill it leans on. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { modelGeometry } from '../examples/curbside-city/island/islandModels';
import { forestMaterial, settleCliffs, shapeForestModel } from '../examples/curbside-city/island/mountainRock';
import { bakeRelief } from '../examples/curbside-city/island/relief';
import { buildMountainReliefMesh } from '../src/world/mountainRelief';
import { compileNodeMaterial } from './fixtures/nodeShaders';

const file = readFileSync(resolve(import.meta.dirname, '../examples/public/assets/curbside/forest.glb'));
let gltf: { scene: THREE.Object3D };
beforeAll(async () => {
  gltf = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '');
});
const model = (kind: string) => modelGeometry([gltf], kind)!;
const mesh = (g: THREE.BufferGeometry) => new THREE.Mesh(g, new THREE.MeshBasicMaterial());

/** From `from` along `to`: what a ray meets, front faces only. */
function hits(g: THREE.BufferGeometry, from: [number, number, number], to: [number, number, number]): number {
  const o = mesh(g);
  o.updateMatrixWorld();
  return new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...to).normalize()).intersectObject(o).length;
}

describe('the cliffs of the mountains’ foot', () => {
  for (const kind of ['cliff_face', 'cliff_face_b']) {
    it(`${kind}: nobody looks into it from behind or from its ends`, () => {
      const was = model(kind), g = shapeForestModel(model(kind), kind);
      let open = 0;
      for (let x = -10; x <= 10; x += 1) {
        // Low from behind, where the shell was open: the shelf on top hung in the air.
        open += hits(was, [x, 1.2, -30], [0, 0, 1]) ? 0 : 1;
        expect(hits(g, [x, 1.2, -30], [0, 0, 1]), `from behind at ${x}`).toBeGreaterThan(0);
        expect(hits(g, [x, 1.2, 30], [0, 0, -1]), `from the front at ${x}`).toBeGreaterThan(0);
      }
      expect(open).toBeGreaterThan(15);
      for (const s of [-1, 1]) expect(hits(g, [30 * s, 0.6, -2.5], [-s, 0, 0])).toBeGreaterThan(0);
    });

    it(`${kind}: keeps its place and size, and stays small enough for a phone`, () => {
      const was = model(kind), g = shapeForestModel(model(kind), kind);
      was.computeBoundingBox();
      g.computeBoundingBox();
      expect(g.boundingBox!.max.y).toBeCloseTo(was.boundingBox!.max.y, 0);
      expect(g.boundingBox!.max.z - was.boundingBox!.max.z).toBeLessThan(0.8);
      expect(g.getAttribute('position').count / 3).toBeLessThan(900);
      for (const v of g.getAttribute('normal').array) expect(Number.isFinite(v)).toBe(true);
    });
  }

  it('stone is stone, and plants keep their own colours', () => {
    const fern = shapeForestModel(model('fern'), 'fern');
    expect(new Set(fern.getAttribute('aRock').array)).toEqual(new Set([0]));
    expect(new Set(fern.getAttribute('color').array).size).toBeGreaterThan(1);
    for (const kind of ['talus', 'boulder_l', 'rock_cluster', 'crag']) {
      const g = shapeForestModel(model(kind), kind);
      expect(new Set(g.getAttribute('aRock').array), kind).toEqual(new Set([1]));
      expect(new Set(g.getAttribute('color').array), kind).toEqual(new Set([1]));
    }
  });

  it('a cliff runs out where its hill does', () => {
    const relief = bakeRelief([{ kind: 'mountain', poly: Float32Array.from([0, 0, 400, 0, 400, 400, 0, 400]) }])!;
    // Heading π: it faces −z, its hill behind it toward +z; the other stands with nothing behind.
    const [big, small] = settleCliffs([
      { kind: 'cliff_face', x: 200, z: 3, heading: Math.PI, sy: 1 },
      { kind: 'cliff_face', x: 200, z: 3, heading: 0, sy: 1 },
    ], relief);
    expect(big.sy).toBeGreaterThan(0.9);
    expect(small.sy).toBeLessThan(0.4);
  });
});

it.each(['wgsl', 'glsl'] as const)('the shaders of the rock and the hills build on %s', (backend) => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, 2, 0.3, 200);
  scene.add(new THREE.HemisphereLight());
  const rock = new THREE.InstancedMesh(shapeForestModel(model('cliff_face'), 'cliff_face'), forestMaterial(), 2);
  const hill = buildMountainReliefMesh([{ kind: 'mountain', poly: [[0, 0], [300, 0], [300, 300], [0, 300]] }], 'phone')!;
  scene.add(rock, hill.mesh);
  for (const o of [rock, hill.mesh]) expect(compileNodeMaterial(o, scene, camera, backend).fragment.length).toBeGreaterThan(1000);
  hill.dispose();
});
