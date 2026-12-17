/**
 * CPU-side behaviour of the WebGPU/TSL systems (src/webgpu): triangle BVH build + traversal, CDLOD quadtree
 * selection, VSM page budgeting, festoon light packing / tile clustering, cloth + fluid CPU fallbacks, the GI
 * Global SDF, Crest water height — and that each honours an injected WorldQuery instead of Render Lab's scene.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { createWorldQuery, type WorldQuery } from '../src/webgpu/core/world';
import { addBvhGeometry, buildPlazaTriangleBvh, buildTriangleBvh, traceBvhCpu, type RawTri, type SceneBvhData } from '../src/webgpu/compute/bvhRt';
import { buildQuadtreeTerrain, buildTerrainMaps, evalTerrainBiome, TERRAIN_SIZE } from '../src/webgpu/terrain/terrainLod';
import { buildVirtualShadowMap } from '../src/webgpu/lighting/virtualShadowMaps';
import { buildExtraLights } from '../src/webgpu/lighting/advancedLights';
import { buildClothSystem } from '../examples/render-lab/exhibits/cloth';
import { buildFluid3D } from '../src/webgpu/water/fluid3d';
import { buildGiSystem, createPlazaGlobalSdf } from '../src/webgpu/lighting/gi';
import { evalWaterHeight } from '../src/webgpu/water/water';
import { characterGroundHeight, plazaObstacles } from '../examples/render-lab/exhibits/characterIk';
import { plazaChartSpheres } from '../examples/render-lab/exhibits/computeGpu';

/** A small deterministic PRNG so the tests are reproducible. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** Render Lab-like world, but with a cheap analytic ground so tests run fast. */
function testWorld(over: Partial<Parameters<typeof createWorldQuery>[0]> = {}): WorldQuery {
  return createWorldQuery({
    heightAt: (x, z) => 0.08 + 0.02 * Math.sin(x * 0.05) * Math.cos(z * 0.05) - (Math.hypot(x, (z - 78) * 0.8) < 50 ? 4 : 0),
    waterY: -0.8,
    lake: { x: 0, z: 78, r: 58 },
    plaza: { half: 12, top: 0.25 },
    mud: { x: -20, z: 2, half: 6, y: 0.08 },
    stream: [[58, 7, 3.25, 1.05], [45, 13, 1.72, 1.4], [33, 23, 0.08, 1.75], [23.2, 36.2, -0.8, 4.3]],
    ...over,
  });
}

/** Brute-force nearest triangle hit (Möller-Trumbore over every triangle). */
function bruteForce(bvh: SceneBvhData, o: THREE.Vector3, d: THREE.Vector3): number {
  const ray = new THREE.Ray(o, d);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), hit = new THREE.Vector3();
  let best = Infinity;
  for (let i = 0; i < bvh.triCount; i++) {
    const q = i * 4;
    a.set(bvh.triV0[q], bvh.triV0[q + 1], bvh.triV0[q + 2]);
    b.set(a.x + bvh.triE1[q], a.y + bvh.triE1[q + 1], a.z + bvh.triE1[q + 2]);
    c.set(a.x + bvh.triE2[q], a.y + bvh.triE2[q + 1], a.z + bvh.triE2[q + 2]);
    if (ray.intersectTriangle(a, b, c, false, hit)) best = Math.min(best, hit.distanceTo(o));
  }
  return best;
}

describe('triangle BVH (binned SAH, stackless preorder)', () => {
  const rand = rng(7);
  const tris: RawTri[] = [];
  const m = new THREE.Matrix4();
  for (let i = 0; i < 60; i++) {
    const g = i % 3 === 0 ? new THREE.BoxGeometry(rand() + 0.2, rand() + 0.2, rand() + 0.2) : new THREE.SphereGeometry(0.3 + rand() * 0.4, 6, 4);
    m.makeRotationY(rand() * 6).setPosition((rand() - 0.5) * 30, rand() * 6, (rand() - 0.5) * 30);
    addBvhGeometry(tris, g, m, [rand(), rand(), rand()], rand(), rand());
    g.dispose();
  }
  const bvh = buildTriangleBvh(tris);

  it('keeps every triangle and lays nodes out in preorder', () => {
    expect(bvh.triCount).toBe(tris.length);
    let leafTris = 0;
    for (let i = 0; i < bvh.nodeCount; i++) {
      const start = bvh.nodeMin[i * 4 + 3];
      const n = bvh.nodeMax[i * 4 + 3];
      if (start >= 0) {
        expect(n).toBeGreaterThan(0);
        expect(n).toBeLessThanOrEqual(4);
        leafTris += n;
      } else {
        // Internal: the miss link skips the whole subtree, which starts right after the node.
        expect(n).toBeGreaterThan(i + 1);
        expect(n).toBeLessThanOrEqual(bvh.nodeCount);
      }
    }
    expect(leafTris).toBe(tris.length);
  });

  it('stackless traversal finds the same nearest hit as brute force', () => {
    const r = rng(99);
    const o = new THREE.Vector3(), d = new THREE.Vector3();
    let hits = 0, totalSteps = 0;
    for (let k = 0; k < 300; k++) {
      o.set((r() - 0.5) * 50, r() * 12, (r() - 0.5) * 50);
      // Two thirds of the rays aim at a random triangle's centroid (hits), the rest go anywhere (mostly misses).
      if (k % 3) {
        const t = tris[Math.floor(r() * tris.length)];
        d.set(t.cx - o.x, t.cy - o.y, t.cz - o.z).normalize();
      } else d.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
      const ref = bruteForce(bvh, o, d);
      const got = traceBvhCpu(bvh, o.x, o.y, o.z, d.x, d.y, d.z);
      totalSteps += got.steps;
      if (Number.isFinite(ref)) { hits++; expect(got.t).toBeCloseTo(ref, 3); } else expect(got.t).toBe(Infinity);
    }
    expect(hits).toBeGreaterThan(150);
    // The hierarchy must actually prune: far fewer node visits than nodes per ray on average.
    expect(totalSteps / 300).toBeLessThan(bvh.nodeCount * 0.6);
  });

  it('builds the plaza scene on top of the injected plaza height', () => {
    const low = buildPlazaTriangleBvh(testWorld());
    const high = buildPlazaTriangleBvh(testWorld({ plaza: { half: 12, top: 10.25 } }));
    expect(low.triCount).toBe(high.triCount);
    expect(low.triCount).toBeGreaterThan(1000);
    // Root bounds shift up by exactly the plaza-top difference.
    expect(high.nodeMin[1] - low.nodeMin[1]).toBeCloseTo(10, 3);
    expect(high.nodeMax[1] - low.nodeMax[1]).toBeCloseTo(10, 3);
  });

  it('path-tracer spheres follow the plaza top', () => {
    const a = plazaChartSpheres(testWorld());
    const b = plazaChartSpheres(testWorld({ plaza: { half: 12, top: 3.25 } }));
    expect(a.length).toBe(19);
    a.forEach((s, i) => expect(b[i].y - s.y).toBeCloseTo(3));
  });
});

describe('CDLOD quadtree terrain', () => {
  const world = testWorld();
  const maps = buildTerrainMaps(world);
  const qt = buildQuadtreeTerrain(world, maps);
  const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.25, 6000);

  function leaves(): { x: number; z: number; size: number; depth: number; morph: number }[] {
    const arr = (qt.mesh.geometry.getAttribute('aQuadNode') as THREE.InstancedBufferAttribute).array as Float32Array;
    return Array.from({ length: qt.leafCount }, (_, i) => ({ x: arr[i * 4], z: arr[i * 4 + 1], size: arr[i * 4 + 2], depth: Math.floor(arr[i * 4 + 3]), morph: (arr[i * 4 + 3] % 1) / 0.99 }));
  }

  it('without culling, the selected leaves tile the whole terrain exactly once', () => {
    cam.position.set(9, 5.5, -19);
    cam.lookAt(0, 1.6, 4);
    cam.updateMatrixWorld();
    qt.update(cam, { enabled: true, culling: false, lodDebug: false });
    const ls = leaves();
    expect(ls.length).toBeGreaterThan(10);
    expect(ls.length).toBeLessThanOrEqual(320);
    const area = ls.reduce((a, l) => a + l.size * l.size, 0);
    expect(area).toBeCloseTo(TERRAIN_SIZE * TERRAIN_SIZE, -2);
    for (const l of ls) {
      expect(l.morph).toBeGreaterThanOrEqual(0);
      expect(l.morph).toBeLessThanOrEqual(1.0001);
    }
  });

  it('refines near the camera and coarsens far away', () => {
    const ls = leaves();
    const at = (x: number, z: number) => ls.find((l) => x >= l.x && x < l.x + l.size && z >= l.z && z < l.z + l.size)!;
    expect(at(9, -19).depth).toBe(6);
    expect(at(650, 650).depth).toBeLessThan(at(9, -19).depth);
  });

  it('frustum culling drops leaves behind the camera', () => {
    qt.update(cam, { enabled: true, culling: false, lodDebug: false });
    const all = qt.leafCount;
    qt.update(cam, { enabled: true, culling: true, lodDebug: false });
    expect(qt.leafCount).toBeLessThan(all);
    expect(qt.leafCount).toBeGreaterThan(0);
  });

  it('tile normals point straight up everywhere, skirts and patch edges included', () => {
    // Normals computed with the skirts bent the edge vertices sideways: dark lines along every patch border.
    const geo = qt.mesh.geometry;
    const n = geo.getAttribute('normal') as THREE.BufferAttribute;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    expect(n.count).toBe(pos.count);
    let skirtVerts = 0;
    for (let i = 0; i < n.count; i++) {
      expect([n.getX(i), n.getY(i), n.getZ(i)]).toEqual([0, 1, 0]);
      if (pos.getY(i) === 1) skirtVerts++;
    }
    expect(skirtVerts).toBe(4 * 17);
  });

  it('bakes its height map from the injected heightAt', () => {
    const flat = buildTerrainMaps(createWorldQuery({ heightAt: () => 7 }));
    const data = flat.heightNormalTex.image.data as Uint16Array;
    for (const i of [0, 1000, 99_000]) expect(THREE.DataUtils.fromHalfFloat(data[i * 4])).toBeCloseTo(7, 2);
    flat.dispose();
  });

  it('biome weights read the injected lake / mud / stream', () => {
    const w = testWorld();
    const onMud = evalTerrainBiome(w, w.mud.x, w.mud.z, 0.08, 0);
    const movedMud = evalTerrainBiome(testWorld({ mud: { x: 200, z: 200, half: 6, y: 0.08 } }), w.mud.x, w.mud.z, 0.08, 0);
    expect(onMud[3]).toBeGreaterThan(0.5);
    expect(movedMud[3]).toBe(0);
  });

  it('dispose is idempotent', () => {
    qt.dispose();
    qt.dispose();
    maps.dispose();
    maps.dispose();
  });
});

describe('virtual shadow map page budgeting', () => {
  /** A renderer stand-in that records draws (the VSM only needs these calls). */
  function mockRenderer() {
    const calls = { render: 0 };
    const r = {
      autoClear: true,
      getRenderTarget: () => null,
      setRenderTarget: () => {},
      getScissorTest: () => false,
      setScissorTest: () => {},
      getClearColor: (c: THREE.Color) => c.set(0),
      getClearAlpha: () => 1,
      setClearColor: () => {},
      render: () => { calls.render++; },
    };
    return { r: r as unknown as THREE.WebGPURenderer, calls };
  }
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(55, 1.6, 0.25, 6000);
  cam.position.set(9, 5.5, -19);
  cam.lookAt(0, 1.6, 4);
  cam.updateMatrixWorld();
  const sun = new THREE.Vector3(0.4, 0.7, 0.3).normalize();

  it('bakes at most 4 pages a frame until all 16 are cached, then none', () => {
    const vsm = buildVirtualShadowMap();
    const { r, calls } = mockRenderer();
    const baked: number[] = [];
    for (let f = 0; f < 6; f++) {
      vsm.update(r, scene, cam, sun, { enabled: true, night: 0 });
      baked.push(vsm.pagesBakedThisFrame);
    }
    expect(baked).toEqual([4, 4, 4, 4, 0, 0]);
    // Each page: one scissored far-plane clear quad + one scene draw.
    expect(calls.render).toBe(32);
    vsm.dispose();
    vsm.dispose();
  });

  it('re-bakes everything when the sun moves, and only moved pages when the camera pans', () => {
    const vsm = buildVirtualShadowMap();
    const { r } = mockRenderer();
    for (let f = 0; f < 4; f++) vsm.update(r, scene, cam, sun, { enabled: true, night: 0 });
    vsm.update(r, scene, cam, sun, { enabled: true, night: 0 });
    expect(vsm.pagesBakedThisFrame).toBe(0);
    vsm.update(r, scene, cam, new THREE.Vector3(0.5, 0.6, 0.3).normalize(), { enabled: true, night: 0 });
    expect(vsm.pagesBakedThisFrame).toBe(4);
    let total = 4;
    for (let f = 0; f < 5; f++) { vsm.update(r, scene, cam, new THREE.Vector3(0.5, 0.6, 0.3).normalize(), { enabled: true, night: 0 }); total += vsm.pagesBakedThisFrame; }
    expect(total).toBe(16);
    // A small pan stays inside the snapped pages: nothing to re-bake.
    cam.position.x += 0.5;
    cam.updateMatrixWorld();
    vsm.update(r, scene, cam, new THREE.Vector3(0.5, 0.6, 0.3).normalize(), { enabled: true, night: 0 });
    expect(vsm.pagesBakedThisFrame).toBe(0);
  });

  it('a tier\'s lookup matrix always matches the depth origin and placement its pages were baked with', () => {
    // Regression: the depth origin followed the camera every frame while the page keys only tracked X/Y, so after
    // a camera move cached pages were read with a different depth origin (dark blocks, missing shadows).
    const SPANS = [36, 84, 196, 440];
    const RANGE = 240;
    const views: (THREE.Matrix4 | null)[][] = SPANS.map(() => [null, null, null, null]);
    const queue: { span: number; view: THREE.Matrix4 }[] = [];
    const r = {
      autoClear: true,
      getRenderTarget: () => null,
      setRenderTarget: () => {},
      getScissorTest: () => false,
      setScissorTest: () => {},
      getClearColor: (c: THREE.Color) => c.set(0),
      getClearAlpha: () => 1,
      setClearColor: () => {},
      render: (_s: THREE.Scene, c: THREE.Camera) => {
        // The VSM reuses one light camera: copy its pose at draw time (the clear quad's camera has far = 2).
        if (c instanceof THREE.OrthographicCamera && c.far > 2) queue.push({ span: c.right - c.left, view: c.matrixWorldInverse.clone() });
      },
    } as unknown as THREE.WebGPURenderer;
    const vsm = buildVirtualShadowMap();
    const c = new THREE.PerspectiveCamera(55, 1.6, 0.25, 6000);
    const sunDir = new THREE.Vector3(0.45, 0.62, -0.35).normalize();
    const p = new THREE.Vector3();
    const lp = new THREE.Vector3();
    const vp = new THREE.Vector3();
    let checked = 0;
    let zChanges = 0;
    let lastZ = NaN;

    const frame = (x: number, y: number, z: number) => {
      c.position.set(x, y, z);
      c.lookAt(x + 10, 0, z - 20);
      c.updateMatrixWorld();
      queue.length = 0;
      vsm.update(r, scene, c, sunDir, { enabled: true, night: 0 });
      // Pages are baked tier by tier in (qz, qx) order; a tier's page size is half its span.
      let i = 0;
      while (i < queue.length) {
        const t = SPANS.findIndex((s) => Math.abs(queue[i].span - s / 2) < 1e-6);
        for (let k = 0; k < 4; k++) views[t][k] = queue[i + k].view;
        i += 4;
      }
      const m0 = vsm.uTierMats[0].value.elements[14];
      if (m0 !== lastZ) { zChanges++; lastZ = m0; }
      // Probe the ground around the camera: wherever a tier would be sampled, its page must hold the same depth.
      for (let gx = -60; gx <= 60; gx += 15) {
        for (let gz = -60; gz <= 60; gz += 15) {
          p.set(x + gx, 0.5, z + gz);
          for (let t = 0; t < 4; t++) {
            lp.copy(p).applyMatrix4(vsm.uTierMats[t].value);
            if (views[t][0] === null) { expect(lp.z).toBe(-1); continue; }
            if (lp.x <= 0 || lp.x >= 1 || lp.y <= 0 || lp.y >= 1 || lp.z <= 0 || lp.z >= 1) continue;
            const qx = Math.floor(lp.x * 2), qy = Math.floor(lp.y * 2);
            vp.copy(p).applyMatrix4(views[t][qy * 2 + qx]!);
            expect(-vp.z / RANGE).toBeCloseTo(lp.z, 5);
            expect(vp.x).toBeCloseTo((lp.x * 2 - qx - 0.5) * SPANS[t] / 2, 3);
            expect(vp.y).toBeCloseTo((lp.y * 2 - qy - 0.5) * SPANS[t] / 2, 3);
            checked++;
          }
        }
      }
    };

    // Walk 300 m (rebaking as pages fall behind), jump like the feature page's camera presets, and come back.
    for (let f = 0; f < 60; f++) frame(f * 3, 4 + f * 0.25, -f * 4);
    for (let f = 0; f < 3; f++) frame(-22, 20, 18);
    for (let f = 0; f < 3; f++) frame(7, 4, 5);
    for (let f = 0; f < 6; f++) frame(-22, 20, 18);
    expect(zChanges).toBeGreaterThan(3);
    expect(checked).toBeGreaterThan(1000);
    // Settled: nothing left to bake.
    frame(-22, 20, 18);
    expect(vsm.pagesBakedThisFrame).toBe(0);
    vsm.dispose();
  });

  it('a camera move along the sun that only shifts the depth origin dirties the pages', () => {
    const vsm = buildVirtualShadowMap();
    const { r } = mockRenderer();
    const c = new THREE.PerspectiveCamera(55, 1.6, 0.25, 6000);
    const sunDir = new THREE.Vector3(0.45, 0.62, -0.35).normalize();
    // The focus point is camera + 12 m forward with its height scaled by 0.35: move the camera so the focus moves
    // straight along the sun direction (light-space X/Y unchanged, depth changed by 60 m).
    const place = (k: number) => {
      c.position.set(sunDir.x * k, 20 + (sunDir.y * k) / 0.35, sunDir.z * k);
      c.lookAt(c.position.x, c.position.y - 100, c.position.z - 0.001);
      c.updateMatrixWorld();
    };
    place(0);
    for (let f = 0; f < 5; f++) vsm.update(r, scene, c, sunDir, { enabled: true, night: 0 });
    expect(vsm.pagesBakedThisFrame).toBe(0);
    const z0 = vsm.uTierMats[3].value.elements[14];
    place(-60);
    vsm.update(r, scene, c, sunDir, { enabled: true, night: 0 });
    expect(vsm.pagesBakedThisFrame).toBe(4);
    let total = 4;
    for (let f = 0; f < 5; f++) { vsm.update(r, scene, c, sunDir, { enabled: true, night: 0 }); total += vsm.pagesBakedThisFrame; }
    expect(total).toBe(16);
    expect(vsm.uTierMats[3].value.elements[14]).not.toBeCloseTo(z0, 3);
    vsm.dispose();
  });

  it('does nothing at night or when disabled', () => {
    const vsm = buildVirtualShadowMap();
    const { r, calls } = mockRenderer();
    vsm.update(r, scene, cam, sun, { enabled: false, night: 0 });
    vsm.update(r, scene, cam, sun, { enabled: true, night: 0.9 });
    expect(calls.render).toBe(0);
    expect(vsm.uEnabled.value).toBe(1);
  });
});

describe('festoon / area light packing', () => {
  const world = testWorld();
  const scene = new THREE.Scene();
  const lights = buildExtraLights(world, scene);
  const half = (u: number) => THREE.DataUtils.fromHalfFloat(u);

  it('packs 96 bulbs into a 128×2 half-float buffer (xyz+radius, rgb+1)', () => {
    expect(lights.bulbCount).toBe(96);
    const d = lights.bulbTex.image.data as Uint16Array;
    expect(lights.bulbTex.image.width).toBe(128);
    for (let i = 0; i < lights.bulbCount; i++) {
      const y = half(d[i * 4 + 1]);
      expect(y).toBeGreaterThan(world.plaza.top + 2);
      expect(y).toBeLessThan(world.plaza.top + 4.2);
      expect(half(d[i * 4 + 3])).toBeGreaterThan(0);
      expect(half(d[(128 + i) * 4 + 3])).toBe(1);
    }
    // Unused slots stay zero.
    expect(d[100 * 4 + 3]).toBe(0);
  });

  it('bulbs hang relative to the injected plaza height', () => {
    const raised = buildExtraLights(testWorld({ plaza: { half: 12, top: 5.25 } }), new THREE.Scene());
    const a = lights.bulbTex.image.data as Uint16Array, b = raised.bulbTex.image.data as Uint16Array;
    expect(half(b[1]) - half(a[1])).toBeCloseTo(5, 1);
    raised.dispose();
  });

  it('clusters visible bulbs into 16×9 screen tiles, top-4 per tile', () => {
    const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.25, 6000);
    cam.position.set(0, 2.2, -6);
    cam.lookAt(0, 3, 6);
    cam.updateMatrixWorld();
    lights.update(cam, 1, -0.2, { festoon: 'clustered', areaLights: true, sphereNewton: true });
    const t = lights.tileTex.image.data as Uint8Array;
    let used = 0;
    for (let i = 0; i < 16 * 9; i++) {
      for (let k = 0; k < 4; k++) {
        const idx = t[i * 4 + k];
        if (idx !== 255) { used++; expect(idx).toBeLessThan(lights.bulbCount); }
      }
      expect(t[(16 * 9 + i) * 4 + 3]).toBe(255);
    }
    expect(used).toBeGreaterThan(8);
    expect(lights.uFestoonMode.value).toBe(1);
  });

  it('dispose is idempotent', () => {
    lights.dispose();
    lights.dispose();
  });
});

describe('cloth CPU Verlet fallback', () => {
  it('pins the banner tops at the injected plaza height and keeps particles above the floor', () => {
    const world = testWorld({ plaza: { half: 12, top: 2.25 } });
    const cloth = buildClothSystem(world, new THREE.Scene(), false);
    expect(cloth.isGpuCompute).toBe(false);
    const cam = new THREE.PerspectiveCamera();
    const pos = cloth.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const before = Float32Array.from(pos.array as Float32Array);
    for (let i = 0; i < 60; i++) cloth.update(null as unknown as THREE.WebGPURenderer, cam, { dt: 1 / 60, time: i / 60, wind: 1.5, enabled: true });
    const after = pos.array as Float32Array;
    let moved = 0, maxY = -Infinity, minY = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const y = after[i * 3 + 1];
      maxY = Math.max(maxY, y); minY = Math.min(minY, y);
      expect(Number.isFinite(after[i * 3]) && Number.isFinite(y) && Number.isFinite(after[i * 3 + 2])).toBe(true);
      if (Math.abs(after[i * 3 + 2] - before[i * 3 + 2]) > 1e-3) moved++;
    }
    expect(moved).toBeGreaterThan(pos.count * 0.3); // wind is blowing
    expect(maxY).toBeCloseTo(world.plaza.top + 4.72, 1); // pinned rod
    expect(minY).toBeGreaterThanOrEqual(world.plaza.top + 0.12 - 1e-4); // floor collision
    cloth.dispose();
    cloth.dispose();
  });
});

describe('3D fluid CPU fallback', () => {
  it('advects heat and smoke into the slice atlas', () => {
    const fluid = buildFluid3D(false);
    expect(fluid.isGpuCompute).toBe(false);
    for (let i = 0; i < 40; i++) fluid.update(null as unknown as THREE.WebGPURenderer, { dt: 1 / 30, time: i / 30, wind: 1, fireIntensity: 1, enabled: true });
    const tex = fluid.atlasTex as THREE.DataTexture;
    const data = tex.image.data as Uint8Array;
    let smoke = 0, heat = 0;
    for (let i = 0; i < data.length; i += 4) { smoke += data[i]; heat += data[i + 1]; }
    expect(smoke).toBeGreaterThan(0);
    expect(heat).toBeGreaterThan(0);
    fluid.dispose();
    fluid.dispose();
  });
});

describe('GI Global SDF and probes honour the WorldQuery', () => {
  it('ground distance follows the injected heightAt', () => {
    const sdf = createPlazaGlobalSdf(createWorldQuery({ heightAt: () => 5, waterY: -10, plaza: { half: 0, top: 0 } }));
    expect(sdf.evalCpu(300, 8, 300).d).toBeCloseTo(3);
    const sdf2 = createPlazaGlobalSdf(createWorldQuery({ heightAt: () => 1, waterY: -10, plaza: { half: 0, top: 0 } }));
    expect(sdf2.evalCpu(300, 8, 300).d).toBeCloseTo(7);
  });
  it('water clamps the ground and tints the bounce', () => {
    const s = createPlazaGlobalSdf(createWorldQuery({ heightAt: () => -5, waterY: -0.8 })).evalCpu(300, 1.2, 300);
    expect(s.d).toBeCloseTo(2);
    expect(s.ab).toBeGreaterThan(s.ar);
  });
  it('builds the 8×3×8 probe grid and exposes its SDF', () => {
    const gi = buildGiSystem(testWorld(), new THREE.Scene());
    expect(gi.gridTex.image.width).toBe(64);
    expect(gi.gridTex.image.height).toBe(12);
    expect(gi.sdf.evalCpu(0, 50, 0).d).toBeGreaterThan(10);
    gi.dispose();
    gi.dispose();
  });
});

describe('water and character queries', () => {
  it('Crest water height sits on the injected water level and calms in the shallows', () => {
    const deep = testWorld({ heightAt: () => -30, waterY: 2 });
    const dry = testWorld({ heightAt: () => 10, waterY: 2 });
    let sum = 0;
    for (let i = 0; i < 50; i++) sum += evalWaterHeight(deep, i * 3.1, i * 1.7, i * 0.2, 1);
    expect(sum / 50).toBeCloseTo(2, 0);
    expect(evalWaterHeight(dry, 5, 5, 1, 1)).toBe(2);
  });
  it('character ground snaps to the plaza top inside the plaza only', () => {
    const w = testWorld({ heightAt: () => -1, plaza: { half: 12, top: 0.5 } });
    expect(characterGroundHeight(w, 0, 0)).toBe(0.5);
    expect(characterGroundHeight(w, 40, 0)).toBe(-1);
    const obs = plazaObstacles(w);
    expect(obs.cylinders.length).toBe(10);
    expect(obs.boxes[0][4]).toBeCloseTo(0.5 + 0.56);
  });
});
