/**
 * 7.2 (backlog item 10): occlusion bounds for shader-placed geometry. The quadtree terrain's per-leaf boxes must hold
 * every height its vertex shader can sample (bilinear from the baked 512² map, skirts, the plaza tuck); grass chunks
 * expose one batch each for whole-chunk culling.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { createWorldQuery } from '../src/webgpu/core/world';
import { buildQuadtreeTerrain, buildTerrainMaps, TERRAIN_HALF, TERRAIN_SIZE } from '../src/webgpu/terrain/terrainLod';

const RES = 512;

describe('quadtree terrain occlusion bounds', () => {
  // Rolling hills plus a narrow 30 m spike: the CPU quadtree's sparse height samples miss peaks like it.
  const heightAt = (x: number, z: number) =>
    18 * Math.sin(x * 0.021) * Math.cos(z * 0.017) + 30 * Math.exp(-((x - 233) ** 2 + (z + 151) ** 2) / 40);
  const world = createWorldQuery({ heightAt, plaza: { half: 12, top: 0.25 } });
  const maps = buildTerrainMaps(world);
  const raw = maps.heightNormalTex.image.data as Uint16Array;
  const hAt = (i: number, j: number) => THREE.DataUtils.fromHalfFloat(raw[(Math.max(0, Math.min(RES - 1, j)) * RES + Math.max(0, Math.min(RES - 1, i))) * 4]);
  /** The vertex shader's height at world (x, z): linear filtering of the map, clamp-to-edge. */
  const sampled = (x: number, z: number) => {
    const u = Math.max(0, Math.min(1, (x + TERRAIN_HALF) / TERRAIN_SIZE)) * RES - 0.5;
    const v = Math.max(0, Math.min(1, (z + TERRAIN_HALF) / TERRAIN_SIZE)) * RES - 0.5;
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    const a = hAt(i, j) * (1 - fu) + hAt(i + 1, j) * fu;
    const b = hAt(i, j + 1) * (1 - fu) + hAt(i + 1, j + 1) * fu;
    return a * (1 - fv) + b * fv;
  };

  it('holds every vertex height, skirt and plaza tuck of every drawn leaf, from several cameras', () => {
    const qt = buildQuadtreeTerrain(world, maps);
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 3000);
    let leaves = 0;
    for (const [px, py, pz] of [[230, 40, -140], [0, 3, 0], [-400, 120, 300]]) {
      cam.position.set(px, py, pz);
      cam.lookAt(0, 0, 0);
      cam.updateMatrixWorld();
      qt.update(cam, { enabled: true, culling: false, lodDebug: false });
      const b = qt.occlusionBounds.array as Float32Array;
      for (let k = 0; k < qt.leafCount; k++) {
        const [x0, lo, z0, x1, hi, z1] = b.subarray(k * 6, k * 6 + 6);
        const size = x1 - x0;
        const skirt = Math.max(1.2, size * 0.035);
        for (let iz = 0; iz <= 16; iz++) {
          for (let ix = 0; ix <= 16; ix++) {
            const x = x0 + (ix / 16) * size, z = z0 + (iz / 16) * size;
            let h = sampled(x, z);
            if (Math.abs(x) < 11.5 && Math.abs(z) < 11.5) h = Math.min(h, -0.08);
            expect(h).toBeLessThanOrEqual(hi);
            expect(h - skirt).toBeGreaterThanOrEqual(lo);
          }
        }
        leaves++;
      }
    }
    expect(leaves).toBeGreaterThan(50);
    qt.dispose();
  }, 30_000); // ~3 s alone; more under the full parallel suite

  it('the spike leaf\'s box is taller than the LOD box built from sparse samples', () => {
    const qt = buildQuadtreeTerrain(world, maps);
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 3000);
    cam.position.set(233, 60, -151);
    cam.lookAt(233, 0, -140);
    cam.updateMatrixWorld();
    qt.update(cam, { enabled: true, culling: false, lodDebug: false });
    const b = qt.occlusionBounds.array as Float32Array;
    let top = -Infinity;
    for (let k = 0; k < qt.leafCount; k++) {
      if (233 >= b[k * 6] && 233 <= b[k * 6 + 3] && -151 >= b[k * 6 + 2] && -151 <= b[k * 6 + 5]) top = Math.max(top, b[k * 6 + 4]);
    }
    expect(top).toBeGreaterThan(sampled(233, -151) - 0.01);
    qt.dispose();
  });
});

describe('grass chunks for whole-chunk occlusion', () => {
  it('exposes one batch per chunk, every blade inside its chunk\'s box', async () => {
    const { buildGrass } = await import('../src/webgpu/foliage/grass');
    const { buildWind } = await import('../src/webgpu/foliage/wind');
    const world = createWorldQuery({ heightAt: (x, z) => 0.5 + 0.02 * x - 0.01 * z, plaza: { half: 12, top: 0.25 } });
    const pbr = { grassBlade: new THREE.Texture() } as unknown as Parameters<typeof buildGrass>[2];
    const grass = buildGrass(world, buildWind(), pbr);
    expect(grass.occlusionBatches.length).toBeGreaterThan(10);
    expect(grass.occlusionBatches.every((m) => m.parent === grass.group)).toBe(true);
    const box = new THREE.Box3();
    const m4 = new THREE.Matrix4();
    const p = new THREE.Vector3();
    for (const m of grass.occlusionBatches) {
      // the chunk's blades all lie within its 24 m square
      box.makeEmpty();
      for (let i = 0; i < m.instanceMatrix.count; i++) box.expandByPoint(p.setFromMatrixPosition(m.getMatrixAt(i, m4)));
      const size = box.getSize(new THREE.Vector3());
      expect(size.x).toBeLessThanOrEqual(24);
      expect(size.z).toBeLessThanOrEqual(24);
    }
    grass.dispose();
  });
});
