import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  addClusteredLighting,
  CLUSTERED_LIGHTING_ID,
  CLUSTERED_MAX_LIGHTS,
  CLUSTERED_MAX_PER_CLUSTER,
  CLUSTERED_TIER_BUDGETS,
  ClusteredLightManager,
  computeClusterZSlice,
  computeSpotBoundingSphere,
  projectViewSphereToUV,
  removeClusteredLighting,
} from '../src/webgpu/lighting/clusteredLights';
import { fx } from '../src/webgpu/core/shaderfx';
import { compileNodeMaterial, wgslTextureBindings, wgslVertexInputs } from './fixtures/nodeShaders';

function makeCamera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 200);
  cam.position.set(0, 5, 20);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return cam;
}

describe('clustered lighting math', () => {
  it('slices depth logarithmically and clamps boundaries', () => {
    expect(computeClusterZSlice(0.1, 0.5, 180, 16)).toBe(0);
    expect(computeClusterZSlice(0.5, 0.5, 180, 16)).toBe(0);
    expect(computeClusterZSlice(180, 0.5, 180, 16)).toBe(15);
    expect(computeClusterZSlice(500, 0.5, 180, 16)).toBe(15);
    // Logarithmic: midpoint of slices should be geometric mean sqrt(0.5 * 180) ≈ 9.487 m
    const geomMid = Math.sqrt(0.5 * 180);
    expect(computeClusterZSlice(geomMid * 1.01, 0.5, 180, 16)).toBe(8);
    expect(computeClusterZSlice(geomMid * 0.99, 0.5, 180, 16)).toBe(7);
  });

  it('computes minimal enclosing spheres for narrow and wide spot cones', () => {
    const out = { cx: 0, cy: 0, cz: 0, radius: 0 };
    // Narrow cone (30 deg)
    const range = 10;
    const narrow = Math.PI / 6;
    computeSpotBoundingSphere(0, 0, 0, 0, -1, 0, range, narrow, out);
    // Must contain apex (0,0,0) and base rim (range * sin(a), -range * cos(a), 0)
    expect(Math.hypot(0 - out.cx, 0 - out.cy, 0 - out.cz)).toBeLessThanOrEqual(out.radius + 1e-5);
    const rimX = range * Math.sin(narrow);
    const rimY = -range * Math.cos(narrow);
    expect(Math.hypot(rimX - out.cx, rimY - out.cy, 0 - out.cz)).toBeLessThanOrEqual(out.radius + 1e-5);

    // Wide cone (60 deg)
    const wide = Math.PI / 3;
    computeSpotBoundingSphere(1, 2, 3, 0, 0, -1, range, wide, out);
    expect(Math.hypot(1 - out.cx, 2 - out.cy, 3 - out.cz)).toBeLessThanOrEqual(out.radius + 1e-5);
    const wRimX = 1 + range * Math.sin(wide);
    const wRimZ = 3 - range * Math.cos(wide);
    expect(Math.hypot(wRimX - out.cx, 2 - out.cy, wRimZ - out.cz)).toBeLessThanOrEqual(out.radius + 1e-5);
  });

  it('projects view-space spheres and culls outside frustum', () => {
    const cam = makeCamera();
    const p00 = cam.projectionMatrix.elements[0];
    const p11 = cam.projectionMatrix.elements[5];
    const uv = { minU: 0, minV: 0, maxU: 0, maxV: 0 };

    // Behind camera
    expect(projectViewSphereToUV(0, 0, 10, 2, p00, p11, 0.5, 180, uv)).toBe(false);
    // Beyond zFar
    expect(projectViewSphereToUV(0, 0, -200, 5, p00, p11, 0.5, 180, uv)).toBe(false);
    // Far off to the right
    expect(projectViewSphereToUV(100, 0, -10, 2, p00, p11, 0.5, 180, uv)).toBe(false);

    // Centered in front of camera
    expect(projectViewSphereToUV(0, 0, -20, 2, p00, p11, 0.5, 180, uv)).toBe(true);
    expect(uv.minU).toBeGreaterThan(0.35);
    expect(uv.maxU).toBeLessThan(0.65);
    expect(uv.minV).toBeGreaterThan(0.35);
    expect(uv.maxV).toBeLessThan(0.65);

    // Enclosing camera / crossing near plane -> full screen conservative bounds
    expect(projectViewSphereToUV(0, 0, -1, 5, p00, p11, 0.5, 180, uv)).toBe(true);
    expect(uv).toEqual({ minU: 0, minV: 0, maxU: 1, maxV: 1 });
  });
});

describe('ClusteredLightManager', () => {
  it('bins visible lights into overlapping clusters and culls off-screen/disabled lights', () => {
    const cam = makeCamera();
    const mgr = new ClusteredLightManager({ gridX: 16, gridY: 9, gridZ: 16, tier: 'high' });

    // Light at origin (directly in front of camera at (0,5,20) looking at (0,0,0), dist ≈ 20.6 m)
    const centerLight = mgr.addLight({ position: [0, 0, 0], color: 0xff8844, intensity: 6, radius: 6 });
    // Light behind camera
    mgr.addLight({ position: [0, 5, 45], color: 0x00ff00, intensity: 5, radius: 5 });
    // Disabled light at origin
    mgr.addLight({ position: [0, 0, 0], color: 0x0000ff, intensity: 10, radius: 10, enabled: false });

    const stats = mgr.update(cam);
    expect(stats.activeLights).toBe(2);
    expect(stats.visibleLights).toBe(1);
    expect(stats.totalAssignments).toBeGreaterThan(0);

    // Center cluster at depth ~20.6 m should contain packed light index 0
    const cz = computeClusterZSlice(Math.hypot(5, 20), mgr.zNear, mgr.zFar, mgr.gridZ);
    const centerList = mgr.getClusterLights(8, 4, cz);
    expect(centerList).toContain(0);

    // Far corner cluster should be empty
    expect(mgr.getClusterLights(0, 0, 15)).toEqual([]);

    // Removing the light clears clusters on next update
    expect(mgr.removeLight(centerLight)).toBe(true);
    const statsAfter = mgr.update(cam);
    expect(statsAfter.visibleLights).toBe(0);
    expect(statsAfter.totalAssignments).toBe(0);
    mgr.dispose();
  });

  it('ranks brighter/closer lights ahead of dimmer lights when tier caps are hit', () => {
    const cam = makeCamera();
    const mgr = new ClusteredLightManager({ tier: 'phone' }); // maxPerCluster = 4
    expect(mgr.maxLights).toBe(CLUSTERED_TIER_BUDGETS.phone.maxLights);
    expect(mgr.maxPerCluster).toBe(4);

    // Add 8 overlapping lights at the exact same spot with increasing intensity
    for (let i = 1; i <= 8; i++) {
      mgr.addLight({ position: [0, 0, 0], color: 0xffffff, intensity: i * 2, radius: 12 });
    }
    const stats = mgr.update(cam);
    expect(stats.visibleLights).toBe(8);
    expect(stats.maxLightsInCluster).toBe(4);

    // Packed texel 0..3 should be the 4 brightest lights (intensities 16, 14, 12, 10)
    const data = mgr.lightDataTex.image.data as Float32Array;
    expect(data[0 * 12 + 4]).toBeCloseTo(16, 3);
    expect(data[1 * 12 + 4]).toBeCloseTo(14, 3);
    expect(data[2 * 12 + 4]).toBeCloseTo(12, 3);
    expect(data[3 * 12 + 4]).toBeCloseTo(10, 3);

    // Switching tier updates budgets without reallocating textures
    const lightTexBefore = mgr.lightDataTex;
    const gridTexBefore = mgr.clusterGridTex;
    mgr.setTier('ultra');
    expect(mgr.maxLights).toBe(CLUSTERED_MAX_LIGHTS);
    expect(mgr.maxPerCluster).toBe(CLUSTERED_MAX_PER_CLUSTER);
    expect(mgr.lightDataTex).toBe(lightTexBefore);
    expect(mgr.clusterGridTex).toBe(gridTexBefore);
    const statsUltra = mgr.update(cam);
    expect(statsUltra.maxLightsInCluster).toBe(8);
    mgr.dispose();
  });
});

describe('clustered lighting TSL shader compilation (WGSL + GLSL)', () => {
  it('compiles cleanly on both backends within WebGPU texture and vertex-input limits', () => {
    const scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    scene.add(sun, sun.target, new THREE.HemisphereLight(0x445577, 0x111122, 0.4));
    const cam = makeCamera();
    const mgr = new ClusteredLightManager({ tier: 'high' });
    mgr.addLight({ kind: 'point', position: [0, 2, 0], color: 0xff6622, intensity: 8, radius: 12 });
    mgr.addLight({ kind: 'spot', position: [3, 5, 2], direction: [0, -1, 0], color: 0x22ccff, intensity: 12, radius: 16 });
    mgr.update(cam);

    const stdMat = new THREE.MeshStandardNodeMaterial({ color: 0xcccccc, roughness: 0.35, metalness: 0.2 });
    addClusteredLighting(stdMat, mgr);
    expect(fx(stdMat).has(CLUSTERED_LIGHTING_ID)).toBe(true);

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), stdMat);
    scene.add(mesh);

    const glsl = compileNodeMaterial(mesh, scene, cam, 'glsl');
    expect(glsl.vertex.length).toBeGreaterThan(100);
    expect(glsl.fragment.length).toBeGreaterThan(100);

    const wgsl = compileNodeMaterial(mesh, scene, cam, 'wgsl');
    expect(wgsl.vertex.length).toBeGreaterThan(100);
    expect(wgsl.fragment.length).toBeGreaterThan(100);
    expect(wgslTextureBindings(wgsl.fragment)).toBeLessThanOrEqual(16);
    expect(wgslVertexInputs(wgsl.vertex)).toBeLessThanOrEqual(8);

    // Diffuse-only variant also compiles cleanly on both backends
    const matteMat = new THREE.MeshStandardNodeMaterial({ color: 0x888888, roughness: 0.9 });
    addClusteredLighting(matteMat, mgr, { diffuseOnly: true });
    const matteMesh = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), matteMat);
    scene.add(matteMesh);
    expect(compileNodeMaterial(matteMesh, scene, cam, 'glsl').fragment.length).toBeGreaterThan(100);
    const matteWgsl = compileNodeMaterial(matteMesh, scene, cam, 'wgsl');
    expect(matteWgsl.fragment.length).toBeGreaterThan(100);
    expect(wgslTextureBindings(matteWgsl.fragment)).toBeLessThanOrEqual(16);

    // Removal leaves no trace
    removeClusteredLighting(stdMat);
    expect(fx(stdMat).has(CLUSTERED_LIGHTING_ID)).toBe(false);
    mgr.dispose();
  });
});
