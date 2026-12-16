import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  classifyVrsRateCpu,
  createDistantMaterial,
  evalDistantDetailFactor,
} from '../src/webgpu/core/distantShading';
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

describe('distantShading (Item 8: Cheaper shading for distant pixels)', () => {
  it('createDistantMaterial strips PBR maps into a lightweight Lambert or matte-standard material', () => {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const nrm = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    const pbr = new THREE.MeshStandardNodeMaterial({
      color: 0xcc3344,
      map: tex,
      normalMap: nrm,
      roughness: 0.25,
      metalness: 0.85,
      vertexColors: true,
      alphaTest: 0.4,
    });
    pbr.name = 'car-body';

    const lambert = createDistantMaterial(pbr) as THREE.MeshLambertNodeMaterial;
    expect(lambert).toBeInstanceOf(THREE.MeshLambertNodeMaterial);
    expect(lambert.name).toBe('car-body (distant)');
    expect(lambert.color.getHex()).toBe(0xcc3344);
    expect(lambert.map).toBe(tex);
    expect(lambert.vertexColors).toBe(true);
    expect(lambert.alphaTest).toBeCloseTo(0.4, 5);
    expect((lambert as unknown as { normalMap?: unknown }).normalMap ?? null).toBeNull();

    const matte = createDistantMaterial(pbr, { mode: 'matte-standard', keepMap: false }) as THREE.MeshStandardNodeMaterial;
    expect(matte).toBeInstanceOf(THREE.MeshStandardNodeMaterial);
    expect(matte.map).toBeNull();
    expect(matte.normalMap).toBeNull();
    expect(matte.metalness).toBe(0);
    expect(matte.roughness).toBeGreaterThan(0.9);
    expect(matte.envMapIntensity).toBe(0);

    lambert.dispose();
    matte.dispose();
    pbr.dispose();
    tex.dispose();
    nrm.dispose();
  });

  it('evalDistantDetailFactor fades smoothly from 1 to 0 and pulls inward with governor bias', () => {
    expect(evalDistantDetailFactor(10, 40, 120, 0)).toBe(1);
    expect(evalDistantDetailFactor(140, 40, 120, 0)).toBe(0);
    const midNoBias = evalDistantDetailFactor(70, 40, 120, 0);
    const midHighBias = evalDistantDetailFactor(70, 40, 120, 1);
    expect(midNoBias).toBeGreaterThan(0.5);
    expect(midHighBias).toBeLessThan(midNoBias);
    expect(midHighBias).toBe(0); // 120 * (1 - 0.45) = 66 < 70
  });

  it('classifyVrsRateCpu distinguishes 1x1, 2x1, 1x2, 2x2 and coarsens distant pixels with distanceBias', () => {
    // Flat region -> 2x2
    expect(classifyVrsRateCpu({ lC: 0.5, lL: 0.5, lR: 0.5, lD: 0.5, lU: 0.5, dX: 0, dY: 0 })).toBe('2x2');
    // Horizontal edge only -> 2x1
    expect(classifyVrsRateCpu({ lC: 0.5, lL: 0.5, lR: 0.9, lD: 0.5, lU: 0.5, dX: 0, dY: 0 })).toBe('2x1');
    // Vertical edge only -> 1x2
    expect(classifyVrsRateCpu({ lC: 0.5, lL: 0.5, lR: 0.5, lD: 0.5, lU: 0.9, dX: 0, dY: 0 })).toBe('1x2');
    // Corner / depth edge in both axes -> 1x1
    expect(classifyVrsRateCpu({ lC: 0.5, lL: 0.5, lR: 0.5, lD: 0.5, lU: 0.5, dX: 0.5, dY: 0.5 })).toBe('1x1');
    // Distant subtle contrast (dH = 0.12 > 0.08) stays 2x1 at bias=0, drops to 2x2 when far (depth=0.97) + bias=1 (thr = 0.08 * 2.2 = 0.176)
    expect(classifyVrsRateCpu({ lC: 0.5, lL: 0.5, lR: 0.56, lD: 0.5, lU: 0.5, dX: 0, dY: 0, depth: 0.97, distanceBias: 0 })).toBe('2x1');
    expect(classifyVrsRateCpu({ lC: 0.5, lL: 0.5, lR: 0.56, lD: 0.5, lU: 0.5, dX: 0, dY: 0, depth: 0.97, distanceBias: 1 })).toBe('2x2');
  });

  it('InstanceCuller builds and disposes a Lambert distant material twin when distantMaterial is true', () => {
    const renderer = makeMockRenderer(720);
    const culler = new InstanceCuller(renderer);
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 2000);
    cam.position.set(0, 2, 0);
    cam.lookAt(0, 2, -100);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();

    const geo = new THREE.SphereGeometry(2, 16, 12);
    const mat = new THREE.MeshStandardNodeMaterial({ color: 0x3388ff, roughness: 0.3, metalness: 0.7 });
    const mesh = new THREE.InstancedMesh(geo, mat, 2);
    const m = new THREE.Matrix4();
    m.makeTranslation(0, 2, -20); mesh.setMatrixAt(0, m);
    m.makeTranslation(0, 2, -260); mesh.setMatrixAt(1, m);
    mesh.instanceMatrix.needsUpdate = true;

    culler.register(mesh, {
      pad: 0,
      lod: { autoLevels: [{ maxPx: 14, proxy: true, distantMaterial: true }] },
    });
    culler.begin(cam);

    // Child 0 is LOD0 twin (MeshStandardNodeMaterial), Child 1 is LOD1 twin (MeshLambertNodeMaterial)
    const twins = mesh.children as THREE.InstancedMesh[];
    expect(twins.length).toBe(2);
    expect(twins[0].material).toBe(mat);
    expect(twins[1].material).toBeInstanceOf(THREE.MeshLambertNodeMaterial);
    expect(culler.stats.lodSwapped).toBe(1);

    culler.dispose();
    geo.dispose();
    mat.dispose();
  });
});
