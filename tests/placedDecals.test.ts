import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  clipMeshesToDecalBox,
  parsePlacedDecalFile,
  PlacedDecalSet,
  type PlacedDecalAtlas,
  type PlacedDecalSpec,
} from '../src/experimental/decals';

const ATLAS: PlacedDecalAtlas = {
  id: 'test-atlas',
  albedo: 'albedo.webp',
  cols: 2,
  rows: 2,
  entries: [
    { id: 'oil_stain', col: 0, row: 0, defaultSize: [1.4, 1.4, 0.6], defaultLayer: 0 },
    { id: 'poster_a', col: 1, row: 0, defaultSize: [0.8, 1.0, 0.3], defaultLayer: 2 },
    { id: 'curb_paint', col: 0, row: 1, defaultSize: [2.0, 0.4, 0.8], defaultLayer: 1 },
  ],
};

function makeCorner(): THREE.Group {
  const g = new THREE.Group();
  // Ground + curb step
  const road = new THREE.Mesh(new THREE.BoxGeometry(10, 0.2, 10), new THREE.MeshBasicMaterial());
  road.name = 'road';
  road.position.set(0, -0.1, 0);
  const curb = new THREE.Mesh(new THREE.BoxGeometry(10, 0.2, 3), new THREE.MeshBasicMaterial());
  curb.name = 'curb';
  curb.position.set(0, 0.1, -2.5);
  // Two walls meeting at a 90° corner
  const wallA = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 0.2), new THREE.MeshBasicMaterial());
  wallA.name = 'wallA';
  wallA.position.set(-2, 1.5, -4);
  const wallB = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3, 4), new THREE.MeshBasicMaterial());
  wallB.name = 'wallB';
  wallB.position.set(0, 1.5, -2);
  g.add(road, curb, wallA, wallB);
  g.updateMatrixWorld(true);
  return g;
}

describe('placedDecals schema', () => {
  it('validates a well-formed v1 document and normalizes defaults', () => {
    const parsed = parsePlacedDecalFile({
      version: 1,
      atlas: ATLAS,
      decals: [
        {
          id: 'd1',
          kind: 'oil_stain',
          position: [0, 0, 0],
          normal: [0, 2, 0],
          size: [1.5, 1.5, 0.5],
          tint: '#332211',
          wear: 0.4,
        },
      ],
    });
    expect(parsed.decals[0].normal).toEqual([0, 1, 0]);
    expect(parsed.decals[0].layer).toBe(0);
    expect(parsed.decals[0].includeMovers).toBe(false);
    expect(parsed.decals[0].fadeStart).toBe(28);
    expect(parsed.decals[0].fadeEnd).toBe(48);
  });

  it('rejects unknown schema versions, bad kinds, duplicate IDs, and malformed tints', () => {
    expect(() => parsePlacedDecalFile({ version: 2, atlas: ATLAS, decals: [] })).toThrow(/version/i);
    expect(() =>
      parsePlacedDecalFile({
        version: 1,
        atlas: ATLAS,
        decals: [{ id: 'x', kind: 'missing', position: [0, 0, 0], normal: [0, 1, 0], size: [1, 1, 1] }],
      }),
    ).toThrow(/unknown kind/i);
    expect(() =>
      parsePlacedDecalFile({
        version: 1,
        atlas: ATLAS,
        decals: [
          { id: 'dup', kind: 'oil_stain', position: [0, 0, 0], normal: [0, 1, 0], size: [1, 1, 1] },
          { id: 'dup', kind: 'oil_stain', position: [1, 0, 0], normal: [0, 1, 0], size: [1, 1, 1] },
        ],
      }),
    ).toThrow(/Duplicate decal id/i);
    expect(() =>
      parsePlacedDecalFile({
        version: 1,
        atlas: ATLAS,
        decals: [{ id: 'bad', kind: 'oil_stain', position: [0, 0, 0], normal: [0, 1, 0], size: [1, 1, 1], tint: 'red' }],
      }),
    ).toThrow(/tint/i);
  });
});

describe('OBB Sutherland–Hodgman clipping', () => {
  it('wraps cleanly over a curb step and rejects back-facing triangles', () => {
    const corner = makeCorner();
    const spec: PlacedDecalSpec = {
      id: 'curb-wrap',
      kind: 'curb_paint',
      position: [0, 0.08, -1.0],
      normal: [0, 0.85, 0.52],
      size: [2.0, 1.2, 1.0],
      layer: 1,
    };
    const res = clipMeshesToDecalBox([corner], spec);
    expect(res.triangleCount).toBeGreaterThanOrEqual(4);
    // Every clipped vertex lies strictly inside the world-space normal hemisphere (+Y/+Z faces only, never bottom of road)
    for (let i = 0; i < res.vertexCount; i++) {
      const ny = res.normals[i * 3 + 1];
      const nz = res.normals[i * 3 + 2];
      expect(ny * 0.85 + nz * 0.52).toBeGreaterThan(0.15);
    }
  });

  it('wraps around a 90° wall corner facing diagonally outward', () => {
    const corner = makeCorner();
    const spec: PlacedDecalSpec = {
      id: 'corner-wrap',
      kind: 'poster_a',
      position: [-0.08, 1.5, -3.9],
      normal: [0.707, 0, 0.707],
      size: [1.6, 1.2, 1.2],
    };
    const res = clipMeshesToDecalBox([corner], spec);
    expect(res.triangleCount).toBeGreaterThanOrEqual(2);
  });

  it('skips mover meshes unless includeMovers is explicitly true', () => {
    const scene = new THREE.Group();
    const car = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 4), new THREE.MeshBasicMaterial());
    car.name = 'car';
    car.userData.isMover = true;
    scene.add(car);
    scene.updateMatrixWorld(true);

    const base: PlacedDecalSpec = {
      id: 'skip-car',
      kind: 'oil_stain',
      position: [0, 0.5, 0],
      normal: [0, 1, 0],
      size: [1.5, 1.5, 1.0],
    };
    expect(clipMeshesToDecalBox([scene], base).triangleCount).toBe(0);
    expect(clipMeshesToDecalBox([scene], { ...base, includeMovers: true }).triangleCount).toBeGreaterThan(0);
  });

  it('raises higher layers farther along the surface normal to prevent z-fighting', () => {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial());
    floor.rotation.x = -Math.PI / 2;
    floor.updateMatrixWorld(true);

    const lo = clipMeshesToDecalBox([floor], { id: 'lo', kind: 'oil_stain', position: [0, 0, 0], normal: [0, 1, 0], size: [1, 1, 0.5], layer: 0 });
    const hi = clipMeshesToDecalBox([floor], { id: 'hi', kind: 'poster_a', position: [0, 0, 0], normal: [0, 1, 0], size: [1, 1, 0.5], layer: 5 });
    expect(hi.positions[1]).toBeGreaterThan(lo.positions[1]);
  });
});

describe('PlacedDecalSet batching & serialization', () => {
  it('batches 200 placed decals into 1 draw call well under 8 MB geometry budget', () => {
    const corner = makeCorner();
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const set = new PlacedDecalSet(ATLAS, { albedo: tex });
    const decals: PlacedDecalSpec[] = [];
    for (let i = 0; i < 200; i++) {
      decals.push({
        id: `d_${i}`,
        kind: i % 3 === 0 ? 'oil_stain' : i % 3 === 1 ? 'curb_paint' : 'poster_a',
        position: [-4 + (i % 20) * 0.4, 0, -0.5 + Math.floor(i / 20) * 0.4],
        normal: [0, 1, 0],
        size: [0.6, 0.6, 0.4],
        layer: i % 4,
        seed: i + 1,
        wear: (i % 10) / 10,
      });
    }
    const tris = set.loadJSON({ version: 1, atlas: ATLAS, decals }, [corner]);
    const stats = set.stats();
    expect(tris).toBeGreaterThan(200);
    expect(stats.count).toBe(200);
    expect(stats.drawCalls).toBe(1);
    expect(stats.geometryBytes).toBeLessThan(8 * 1024 * 1024);
    expect(set.toJSON().decals.length).toBe(200);
    set.dispose();
    tex.dispose();
  });
});
