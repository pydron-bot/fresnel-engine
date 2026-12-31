import { describe, expect, it, beforeAll } from 'vitest';
import * as THREE from 'three';
import {
  ensureClusterizerReady,
  buildMeshletsFromPositions,
  extractFrustumPlanesFromViewProj,
  cullMeshletsCpu,
  isMeshletConeCulled,
  compactVisibleMeshletIndices,
  writeClusterIndirectArgs,
  packMeshletBoundsBuffer,
} from '../src/experimental/clusters';

describe('meshletBuilder', () => {
  beforeAll(async () => {
    await ensureClusterizerReady();
  });

  it('preserves every triangle and enforces cluster limits on a closed mesh', () => {
    const geo = new THREE.TorusKnotGeometry(1.5, 0.45, 96, 16);
    const pos = geo.getAttribute('position').array as Float32Array;
    const idx = new Uint32Array(geo.getIndex()!.array);

    const built = buildMeshletsFromPositions(pos, idx, { maxVertices: 64, maxTriangles: 124, coneWeight: 0.25 });
    expect(built.triangleCount).toBe(idx.length / 3);
    expect(built.indices.length).toBe(idx.length);
    expect(built.meshlets.length).toBeGreaterThan(10);

    for (const m of built.meshlets) {
      expect(m.vertexCount).toBeLessThanOrEqual(64);
      expect(m.indexCount / 3).toBeLessThanOrEqual(124);
      expect(m.radius).toBeGreaterThan(0);
    }

    const packed = packMeshletBoundsBuffer(built);
    expect(packed.length).toBe(built.meshlets.length * 16);
    const u32 = new Uint32Array(packed.buffer);
    expect(u32[13]).toBe(built.meshlets[0].indexCount);
    geo.dispose();
  });

  it('never backface-culls a meshlet that contains any front-facing triangle', () => {
    const geo = new THREE.SphereGeometry(2, 32, 20);
    const pos = geo.getAttribute('position').array as Float32Array;
    const idx = new Uint32Array(geo.getIndex()!.array);
    const built = buildMeshletsFromPositions(pos, idx, { maxVertices: 64, maxTriangles: 64, coneWeight: 0.5 });

    const camX = 6, camY = 1.5, camZ = 4;
    let culled = 0;

    for (const m of built.meshlets) {
      if (!isMeshletConeCulled(m, camX, camY, camZ)) continue;
      culled++;
      for (let i = m.firstIndex; i < m.firstIndex + m.indexCount; i += 3) {
        const a = built.indices[i] * 3;
        const b = built.indices[i + 1] * 3;
        const c = built.indices[i + 2] * 3;
        const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
        const e1x = pos[b] - ax, e1y = pos[b + 1] - ay, e1z = pos[b + 2] - az;
        const e2x = pos[c] - ax, e2y = pos[c + 1] - ay, e2z = pos[c + 2] - az;
        const nx = e1y * e2z - e1z * e2y;
        const ny = e1z * e2x - e1x * e2z;
        const nz = e1x * e2y - e1y * e2x;
        const vx = ax - camX, vy = ay - camY, vz = az - camZ;
        // Front-facing iff dot(vertex - cam, normal) < 0 (allow tiny float slack).
        expect(nx * vx + ny * vy + nz * vz).toBeGreaterThanOrEqual(-1e-4);
      }
    }

    expect(culled).toBeGreaterThan(built.meshlets.length * 0.25);
    geo.dispose();
  });

  it('culls off-frustum clusters, compacts indices, and writes indirect args', () => {
    const geo = new THREE.PlaneGeometry(40, 40, 48, 48);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position').array as Float32Array;
    const idx = new Uint32Array(geo.getIndex()!.array);
    const built = buildMeshletsFromPositions(pos, idx, { maxVertices: 64, maxTriangles: 124 });

    const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.5, 100);
    cam.position.set(0, 4, 22);
    cam.lookAt(0, 0, -20);
    cam.updateMatrixWorld();
    const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const planes = extractFrustumPlanesFromViewProj(vp.elements, 'webgl');

    const mask = new Uint8Array(built.meshlets.length);
    const stats = cullMeshletsCpu(built, planes, cam.position.x, cam.position.y, cam.position.z, mask);
    expect(stats.visible).toBeGreaterThan(0);
    expect(stats.visible).toBeLessThan(stats.total);

    const outIdx = new Uint32Array(built.indices.length);
    const written = compactVisibleMeshletIndices(built, mask, outIdx);
    expect(written).toBe(stats.visibleTriangles * 3);

    const args = new Uint32Array(built.meshlets.length * 5);
    const offsets = writeClusterIndirectArgs(built, args, mask, 1);
    expect(offsets.length).toBe(built.meshlets.length);
    let nonZero = 0;
    for (let i = 0; i < built.meshlets.length; i++) {
      if (args[i * 5] > 0) nonZero++;
      expect(offsets[i]).toBe(i * 20);
    }
    expect(nonZero).toBe(stats.visible);
    geo.dispose();
  });
});
