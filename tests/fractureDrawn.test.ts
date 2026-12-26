/** Pieces drawn, falling, asleep and gone (`src/experimental/fracture/brokenPieces.ts`). */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { allAtOnce } from '../src/core/steps';
import { breakModel, pieceMesh } from '../src/experimental/fracture/broken';
import { BrokenPieces, brokenPiecesFor } from '../src/experimental/fracture/brokenPieces';
import { compileNodeMaterial, wgslVertexInputs } from './fixtures/nodeShaders';

const box = new THREE.BoxGeometry(1, 1, 1);
const crate = (pieces: number, seed = 1) => allAtOnce(breakModel({ position: box.attributes.position.array, normal: box.attributes.normal.array, uv: box.attributes.uv.array, index: box.index!.array }, { pieces, seed }));
const stand = (x = 0, y = 0.5, z = 0, scale = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7), new THREE.Vector3(scale, scale, scale));
/** Where the shader puts every point drawn. */
function drawn(p: BrokenPieces): THREE.Vector3[] {
  const { position, piece } = p.mesh.geometry.attributes, places = (p as unknown as { places: THREE.Vector4[] }).places, out: THREE.Vector3[] = [];
  for (let i = 0; i < p.mesh.geometry.drawRange.count; i++) {
    const at = places[piece.getX(i) * 2], q = places[piece.getX(i) * 2 + 1];
    if (at.w) out.push(new THREE.Vector3().fromBufferAttribute(position as THREE.BufferAttribute, i).multiplyScalar(at.w).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w)).add(new THREE.Vector3(at.x, at.y, at.z)));
  }
  return out;
}

describe('broken pieces', () => {
  it('stand where the whole stood, whatever its place, turn and size', () => {
    for (const scale of [1, 0.4, 3]) {
      const p = new BrokenPieces({ pieces: 30, triangles: 3000 }), m = stand(4, 2, -7, scale);
      expect(p.mesh.visible).toBe(false);
      expect(p.add(crate(20), m)).toBe(20);
      const back = m.clone().invert(), b = new THREE.Box3().setFromPoints(drawn(p).map((v) => v.applyMatrix4(back)));
      for (const v of [...b.max.toArray(), ...b.min.toArray().map((x) => -x)]) expect(v).toBeCloseTo(0.5, 4);
    }
  });

  it('fall, come to rest on the ground, sleep and go', () => {
    const p = new BrokenPieces({ stay: 12, ground: 1 });
    p.add(crate(16), stand(0, 1.5), { impact: [0.5, 1.6, 0], push: 3 });
    for (let t = 0; t < 10 * 60; t++) p.update(1 / 60);
    expect(p.stats).toMatchObject({ objects: 1, pieces: 16, awake: 0 });
    const at = drawn(p);
    for (const v of at) {
      expect(v.y).toBeGreaterThan(0.999);
      expect(v.y).toBeLessThan(2.1);
      expect(Math.hypot(v.x, v.z)).toBeLessThan(12);
    }
    p.push([0, 1, 0], 30, 4);
    p.update(1 / 60);
    expect(p.stats.awake).toBe(16);
    for (let t = 0; t < 3 * 60; t++) p.update(1 / 60);
    expect(p.stats).toEqual({ objects: 0, pieces: 0, awake: 0, triangles: 0 });
    expect(p.mesh.visible).toBe(false);
  });

  it('keep to the limits: the largest pieces, the newest things, none far away', () => {
    const p = new BrokenPieces({ objects: 2, pieces: 8, triangles: 200, far: 30 }), b = crate(30);
    expect(p.add(b, stand(0))).toBeLessThanOrEqual(8);
    const [largest] = [...b.pieces].sort((x, y) => y.volume - x.volume);
    expect(p.mesh.geometry.attributes.position.getX(0)).toBeCloseTo(b.position[largest.first * 9], 6);
    p.update(0.1);
    p.add(b, stand(10));
    p.update(0.1);
    p.add(b, stand(20));
    expect(p.stats.objects).toBe(2);
    expect(p.stats.triangles).toBeLessThanOrEqual(400);
    expect(Math.min(...drawn(p).map((v) => v.x))).toBeGreaterThan(8);
    p.update(0.1, { x: 45, y: 0, z: 0 });
    expect(p.stats.objects).toBe(1);
    p.clear();
    expect(p.stats.objects).toBe(0);
    expect(p.add({ ...b, pieces: [] }, stand())).toBe(0);
    expect(() => new BrokenPieces({ objects: 20, pieces: 60 })).toThrow(RangeError);
    for (const tier of ['phone', 'low', 'medium', 'high', 'ultra'] as const) new BrokenPieces(brokenPiecesFor(tier)).dispose();
  });

  it('are hit, taken away and broken again', () => {
    const p = new BrokenPieces({ ground: 0 });
    p.add(crate(6), stand(0, 0.5, 0, 2));
    for (let t = 0; t < 120; t++) p.update(1 / 60);
    const down = { x: 0, y: -1, z: 0 };
    expect(p.hit({ x: 50, y: 9, z: 0 }, down)).toBeNull();
    const hits = [-2, -1, 0, 1, 2].flatMap((x) => [-2, -1, 0, 1, 2].map((z) => p.hit({ x, y: 9, z }, down))).filter((h) => !!h);
    expect(hits.length).toBeGreaterThan(2);
    const h = hits[0]!, was = drawn(p).length;
    expect(h.point.y).toBeGreaterThan(0);
    const again = allAtOnce(breakModel(pieceMesh(h.model, h.piece), { pieces: 4 }));
    p.remove(h);
    expect(p.stats.pieces).toBe(5);
    expect(p.add(again, h.matrix, { push: 0 })).toBeGreaterThan(1);
    expect(drawn(p).length).toBeGreaterThan(was);
    // Where the piece was, and as large.
    const { first, count } = h.model.pieces[h.piece], now = drawn(p).slice(-again.inside.length * 3);
    const piece = Array.from(h.model.position.subarray(first * 9, (first + count) * 9));
    const world = new THREE.Box3().setFromPoints(now).getSize(new THREE.Vector3()), moved = Array.from({ length: piece.length / 3 }, (_, i) => new THREE.Vector3().fromArray(piece, i * 3).applyMatrix4(h.matrix));
    expect(world.distanceTo(new THREE.Box3().setFromPoints(moved).getSize(new THREE.Vector3()))).toBeLessThan(0.02);
  });

  it('stand still while paused, and fall the same for the same seed', () => {
    const run = (): THREE.Vector3[] => {
      const p = new BrokenPieces();
      p.add(crate(10), stand(), { seed: 4 });
      for (let t = 0; t < 30; t++) p.update(1 / 60);
      const was = drawn(p);
      p.update(0);
      expect(drawn(p)).toEqual(was);
      return was;
    };
    expect(run()).toEqual(run());
  });

  it('are one draw on both backends, with their shadow', () => {
    const p = new BrokenPieces({ material: new THREE.MeshStandardNodeMaterial({ map: new THREE.Texture() }) }), scene = new THREE.Scene();
    scene.add(p.mesh, new THREE.DirectionalLight());
    p.add(crate(5), stand(), { inside: 0xaa7744 });
    for (const backend of ['wgsl', 'glsl'] as const) {
      const shader = compileNodeMaterial(p.mesh, scene, new THREE.PerspectiveCamera(), backend);
      expect(shader.fragment).not.toMatch(/NaN|Infinity/);
      if (backend === 'wgsl') expect(wgslVertexInputs(shader.vertex)).toBeLessThanOrEqual(8);
    }
  });
});
