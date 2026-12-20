import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  blockImpostorUv,
  buildBoxProxyGeometry,
  cameraFocalY,
  encodeAzimuthCell,
  geometryTriangleCount,
  projectedScreenDiameter,
  selectLodIndex,
  simplifyGeometry,
} from '../src/webgpu/core/meshLod';
import { InstanceCuller } from '../src/webgpu/core/instanceCuller';

function makeMockRenderer(height = 720): THREE.WebGPURenderer {
  let renderFn: unknown = null;
  return {
    getRenderObjectFunction: () => renderFn,
    setRenderObjectFunction: (fn: unknown) => { renderFn = fn; },
    renderObject: () => {},
    getDrawingBufferSize: (v: THREE.Vector2) => v.set(1280, height),
  } as unknown as THREE.WebGPURenderer;
}

describe('meshLod (Item 5: LOD beyond trees)', () => {
  it('simplifyGeometry reduces triangle count while preserving attributes and bounds', () => {
    const sphere = new THREE.SphereGeometry(2, 24, 16);
    const n = sphere.getAttribute('position').count;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { cols[i * 3] = 0.8; cols[i * 3 + 1] = 0.2; cols[i * 3 + 2] = 0.4; }
    sphere.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));

    const srcTris = geometryTriangleCount(sphere);
    expect(srcTris).toBeGreaterThan(500);

    const lod1 = simplifyGeometry(sphere, 0.3);
    const lod1Tris = geometryTriangleCount(lod1);
    expect(lod1Tris).toBeLessThan(srcTris * 0.65);
    expect(lod1Tris).toBeGreaterThanOrEqual(12);
    expect(lod1.getAttribute('normal')).toBeDefined();
    expect(lod1.getAttribute('uv')).toBeDefined();
    expect(lod1.getAttribute('color')).toBeDefined();
    expect(lod1.boundingBox).not.toBeNull();
    expect(lod1.boundingSphere).not.toBeNull();
    sphere.dispose();
    lod1.dispose();
  });

  it('keeps wind and authored car channels aligned across a distance change, excluding instance streams', () => {
    const g = new THREE.SphereGeometry(2, 24, 16);
    const pos = g.getAttribute('position');
    const data = new THREE.InterleavedBuffer(new Float32Array(pos.count * 3), 3);
    const paint = new Uint8Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const top = pos.getY(i) > 0;
      data.array.set([i, top ? 2 : 7, top ? 1 : 0], 3 * i);
      paint.set([top ? 255 : 0, 128, 17], i * 3);
    }
    g.setAttribute('aPartKind', new THREE.InterleavedBufferAttribute(data, 1, 1));
    g.setAttribute('canopyFlex', new THREE.InterleavedBufferAttribute(data, 1, 2));
    g.setAttribute('aPartColor', new THREE.BufferAttribute(paint, 3, true));
    g.setAttribute('aWear', new THREE.InstancedBufferAttribute(new Float32Array(pos.count), 1));
    const stream = new THREE.InstancedInterleavedBuffer(new Float32Array(pos.count * 2), 2);
    g.setAttribute('aCarState', new THREE.InterleavedBufferAttribute(stream, 2, 0));
    for (const far of [simplifyGeometry(g, 0.3), buildBoxProxyGeometry(g)]) {
      const kind = far.getAttribute('aPartKind'), flex = far.getAttribute('canopyFlex');
      const color = far.getAttribute('aPartColor');
      expect(kind.count).toBe(far.getAttribute('position').count);
      expect(kind.count).toBeLessThan(pos.count);
      expect(new Set(Array.from({length: kind.count}, (_, i) => kind.getX(i)))).toEqual(new Set([2, 7]));
      expect(kind).toBeInstanceOf(THREE.InterleavedBufferAttribute);
      expect(kind.array).toBe(flex.array);
      expect(kind.array).not.toBe(data.array);
      expect(color.array).toBeInstanceOf(Uint8Array);
      expect(color.normalized).toBe(true);
      expect(far.hasAttribute('aWear')).toBe(false);
      expect(far.hasAttribute('aCarState')).toBe(false);
      for (let i = 0; i < kind.count; i++) {
        const high = kind.getX(i) === 2;
        expect(flex.getX(i)).toBe(high ? 1 : 0);
        expect(color.getX(i)).toBe(flex.getX(i));
        expect(color.getY(i)).toBeCloseTo(128 / 255);
        if (Math.abs(far.getAttribute('position').getY(i)) > 1) {
          expect(high).toBe(far.getAttribute('position').getY(i) > 0);
        }
      }
    }
  });

  it('buildBoxProxyGeometry builds a 12-triangle proxy matching bounds and average vertex colour', () => {
    const geo = new THREE.CylinderGeometry(1.5, 1.5, 4, 16);
    geo.translate(0, 2, 0);
    const n = geo.getAttribute('position').count;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { cols[i * 3] = 0.25; cols[i * 3 + 1] = 0.5; cols[i * 3 + 2] = 0.75; }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));

    const proxy = buildBoxProxyGeometry(geo);
    expect(geometryTriangleCount(proxy)).toBe(12);
    const bb = proxy.boundingBox!;
    expect(bb.min.y).toBeCloseTo(0, 3);
    expect(bb.max.y).toBeCloseTo(4, 3);
    const pCol = proxy.getAttribute('color') as THREE.BufferAttribute;
    expect(pCol).toBeDefined();
    expect(pCol.getX(0)).toBeCloseTo(0.25, 3);
    expect(pCol.getY(0)).toBeCloseTo(0.5, 3);
    expect(pCol.getZ(0)).toBeCloseTo(0.75, 3);
    geo.dispose();
    proxy.dispose();
  });

  it('projectedScreenDiameter and selectLodIndex apply hysteresis cleanly', () => {
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
    cam.updateProjectionMatrix();
    const focalY = cameraFocalY(cam, 720);
    // At fov=60°, 2*tan(30°) ≈ 1.1547 → focalY ≈ 623.5 px
    expect(focalY).toBeCloseTo(720 / (2 * Math.tan(Math.PI / 6)), 1);

    // Radius 2m at distance 100m -> diameter 4m -> ~24.9 px
    const px = projectedScreenDiameter(2, 100, focalY);
    expect(px).toBeGreaterThan(24);
    expect(px).toBeLessThan(26);

    const thresholds = [36, 14];
    expect(selectLodIndex(50, thresholds, 3, 0, 1.15)).toBe(0);
    expect(selectLodIndex(25, thresholds, 3, 0, 1.15)).toBe(1);
    expect(selectLodIndex(10, thresholds, 3, 1, 1.15)).toBe(2);
    expect(selectLodIndex(2, thresholds, 3, 2, 1.15)).toBe(-1);

    // Hysteresis: already at LOD1 (threshold 36 * 1.15 = 41.4), px=38 stays at LOD1
    expect(selectLodIndex(38, thresholds, 3, 1, 1.15)).toBe(1);
    // Above 41.4 upgrades back to LOD0
    expect(selectLodIndex(43, thresholds, 3, 1, 1.15)).toBe(0);
    // Already culled (cullPx 3 * 1.15 = 3.45), px=3.2 stays culled
    expect(selectLodIndex(3.2, thresholds, 3, -1, 1.15)).toBe(-1);
  });

  it('encodeAzimuthCell and blockImpostorUv wrap cleanly over 360 degrees', () => {
    expect(encodeAzimuthCell(0, 1, 8)).toBe(0);
    expect(encodeAzimuthCell(1, 0, 8)).toBe(2);
    expect(encodeAzimuthCell(0, -1, 8)).toBe(4);
    expect(encodeAzimuthCell(-1, 0, 8)).toBe(6);

    const [u0, v0] = blockImpostorUv(2, 8, 0.5, 0.25);
    expect(u0).toBeCloseTo(2.5 / 8, 6);
    expect(v0).toBeCloseTo(0.25, 6);
  });

  it('InstanceCuller routes near/mid/far instances across LOD twins and culls sub-pixel instances', () => {
    const renderer = makeMockRenderer(720);
    const culler = new InstanceCuller(renderer);
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 2000);
    cam.position.set(0, 2, 0);
    cam.lookAt(0, 2, -100);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();

    const geo = new THREE.SphereGeometry(2, 20, 14);
    const mat = new THREE.MeshStandardMaterial();
    const mesh = new THREE.InstancedMesh(geo, mat, 4);
    const m = new THREE.Matrix4();
    // 0: near (z=-15 -> ~166 px -> LOD0)
    m.makeTranslation(0, 2, -15); mesh.setMatrixAt(0, m);
    // 1: mid (z=-100 -> ~25 px -> LOD1)
    m.makeTranslation(0, 2, -100); mesh.setMatrixAt(1, m);
    // 2: far (z=-260 -> ~9.6 px -> LOD2 proxy)
    m.makeTranslation(0, 2, -260); mesh.setMatrixAt(2, m);
    // 3: sub-pixel (z=-1500 -> ~1.6 px -> culled)
    m.makeTranslation(0, 2, -1500); mesh.setMatrixAt(3, m);
    mesh.instanceMatrix.needsUpdate = true;

    expect(culler.register(mesh, {
      pad: 0,
      lod: {
        autoLevels: [{ maxPx: 40, ratio: 0.3 }, { maxPx: 14, proxy: true }],
        cullPx: 3.0,
        hysteresis: 1.1,
      },
    })).toBe(true);

    culler.begin(cam);
    expect(culler.stats.instances).toBe(4);
    expect(culler.stats.drawn).toBe(3); // 3 drawn, 1 sub-pixel culled
    expect(culler.stats.culled).toBe(1);
    expect(culler.stats.lodSwapped).toBe(2); // mid + far
    expect(culler.stats.lodTrianglesSaved).toBeGreaterThan(500);

    // Toggle lodEnabled = false -> all 4 in frustum drawn at LOD0
    culler.lodEnabled = false;
    culler.begin(cam);
    expect(culler.stats.drawn).toBe(4);
    expect(culler.stats.lodSwapped).toBe(0);
    expect(culler.stats.lodTrianglesSaved).toBe(0);

    // Prewarm makes all twins drawable and restores afterward
    const undo = culler.prewarm();
    undo();
    culler.dispose();
    geo.dispose();
    mat.dispose();
  });
});
