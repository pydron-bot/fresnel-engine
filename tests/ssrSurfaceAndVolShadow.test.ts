/**
 * SSR surface inputs reach the pre-pass per material (not baked into a program that plain materials share), and the
 * volumetric sun depth map is redrawn after a frame that may not have drawn it (the prewarm's record frames).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { float, mrt, normalView, uniform, vec4 } from 'three/tsl';
import {
  installSsrProgramCacheKey, ssrProgramCacheKey, ssrSurfaceValues, SurfaceSsrNode,
} from '../src/webgpu/post/post';
import { VolShadow } from '../src/webgpu/post/volumetric';
import { buildNodeMaterial } from './fixtures/nodeShaders';

const v3 = () => new THREE.Vector3();

describe('SSR surface inputs (pre-pass MRT)', () => {
  it('reads each material\'s own reflectivity and roughness at draw time', () => {
    const floor = new THREE.MeshStandardNodeMaterial({ roughness: 0.1 });
    floor.userData.reflectivity = float(0.8);
    const stone = new THREE.MeshStandardNodeMaterial({ roughness: 0.75 });
    expect(ssrSurfaceValues(floor, v3()).toArray()).toEqual([0.8, 0.1, 0]);
    expect(ssrSurfaceValues(stone, v3()).toArray()).toEqual([0, 0.75, 0]);
    // Plain numbers work too, and changing them takes effect without a rebuild.
    stone.userData.reflectivity = 0.3;
    stone.roughness = 0.4;
    expect(ssrSurfaceValues(stone, v3()).toArray()).toEqual([0.3, 0.4, 0]);
  });

  it('picks ssrRoughness, then clearcoat roughness (clearcoat > 0.5), then roughnessNode, then roughness', () => {
    const chrome = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.12, clearcoat: 0.6, clearcoatRoughness: 0.05 });
    const ceramic = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.3, clearcoat: 0.4 });
    const water = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
    water.userData.ssrRoughness = 0.08;
    const noded = new THREE.MeshStandardNodeMaterial();
    noded.roughnessNode = float(0.5);
    expect(ssrSurfaceValues(chrome, v3()).y).toBeCloseTo(0.05);
    expect(ssrSurfaceValues(ceramic, v3()).y).toBeCloseTo(0.3);
    expect(ssrSurfaceValues(water, v3()).y).toBeCloseTo(0.08);
    expect(ssrSurfaceValues(noded, v3()).toArray()).toEqual([0, 1, 1]);
  });

  it('builds one pre-pass shader for plain materials whatever their values (no baked constants)', () => {
    const pre = mrt({ output: vec4(normalView, 1), reflectivity: new SurfaceSsrNode() });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry());
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const a = new THREE.MeshStandardNodeMaterial({ roughness: 0.1 });
    a.userData.reflectivity = float(0.8125);
    const b = new THREE.MeshStandardNodeMaterial({ roughness: 0.6875 });
    const fa = buildNodeMaterial(mesh, scene, camera, 'wgsl', { material: a, mrt: pre }).fragment;
    const fb = buildNodeMaterial(mesh, scene, camera, 'wgsl', { material: b, mrt: pre }).fragment;
    expect(fa).not.toMatch(/0\.8125|0\.6875/);
    expect(fb).not.toMatch(/0\.8125|0\.6875/);
    // Same program key and same code: sharing one program is now correct.
    expect(a.customProgramCacheKey()).toBe(b.customProgramCacheKey());
    expect(fa.replace(/\d+/g, '#')).toBe(fb.replace(/\d+/g, '#'));
    // A reflectivity graph is compiled in, and still builds on both backends.
    const g = new THREE.MeshStandardNodeMaterial();
    g.userData.reflectivity = uniform(0.5).mul(0.5);
    expect(() => buildNodeMaterial(mesh, scene, camera, 'glsl', { material: g, mrt: pre })).not.toThrow();
  });

  it('compiles a wet film\'s roughness graph into the reflections, not into the roughness view', () => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry()), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const road = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
    const dry = ssrProgramCacheKey(road);
    road.userData.ssrRoughness = uniform(0.5).mul(0.4375);
    road.userData.reflectivity = uniform(0.5).mul(0.6875);
    expect(ssrProgramCacheKey(road)).not.toBe(dry);
    const code = (reflections: boolean) => buildNodeMaterial(mesh, scene, camera, 'wgsl', { material: road, mrt: mrt({ output: vec4(normalView, 1), reflectivity: new SurfaceSsrNode(reflections) }) }).fragment;
    expect(code(true)).toMatch(/0\.4375/);
    expect(code(true)).toMatch(/0\.6875/);
    expect(code(false)).not.toMatch(/0\.4375|0\.6875/);
    // The view reads the road's own roughness, by the per-object value.
    expect(ssrSurfaceValues(road, v3()).toArray()).toEqual([0, 0.9, 0]);
    // A film that takes the place of painted light says so in the program and its key.
    const wet = ssrProgramCacheKey(road);
    road.userData.ssrReplace = true;
    expect(ssrProgramCacheKey(road)).not.toBe(wet);
  });

  it('splits the program key only for a reflectivity graph', () => {
    installSsrProgramCacheKey();
    const plain = new THREE.MeshStandardNodeMaterial();
    const c1 = new THREE.MeshStandardNodeMaterial();
    c1.userData.reflectivity = float(0.8);
    const c2 = new THREE.MeshStandardNodeMaterial();
    c2.userData.reflectivity = 0.2;
    const g1 = new THREE.MeshStandardNodeMaterial();
    g1.userData.reflectivity = uniform(0.5).mul(0.9);
    const g2 = new THREE.MeshStandardNodeMaterial();
    g2.userData.reflectivity = uniform(0.5).mul(0.2);
    expect(ssrProgramCacheKey(c1)).toBe('');
    expect(ssrProgramCacheKey(c2)).toBe('');
    expect(ssrProgramCacheKey(g1)).not.toBe('');
    expect(c1.customProgramCacheKey()).toBe(plain.customProgramCacheKey());
    expect(c2.customProgramCacheKey()).toBe(plain.customProgramCacheKey());
    expect(g1.customProgramCacheKey()).not.toBe(plain.customProgramCacheKey());
    expect(g1.customProgramCacheKey()).not.toBe(g2.customProgramCacheKey());
  });
});

describe('VolShadow: redrawn after a frame that may not have drawn it', () => {
  it('skips a steady view, but draws again after invalidate() (prewarm record frames)', () => {
    let draws = 0;
    const renderer = {
      coordinateSystem: THREE.WebGPUCoordinateSystem,
      getRenderTarget: () => null, setRenderTarget: () => {}, clear: () => {},
      render: () => { draws++; },
    };
    const v = new VolShadow(renderer as never, 64);
    const scene = new THREE.Scene();
    const focus = new THREE.Vector3(3, 0, 4);
    const sun = new THREE.Vector3(0.2, 1, 0.3).normalize();
    const m = new THREE.Matrix4();
    v.render(renderer as never, scene, focus, sun, m); // e.g. a record frame: walked, not drawn
    expect(draws).toBe(1);
    v.render(renderer as never, scene, focus, sun, m);
    expect(draws).toBe(1); // still camera and sun: skipped
    const drawnMat = m.clone();
    v.invalidate();
    m.identity();
    v.render(renderer as never, scene, focus, sun, m);
    expect(draws).toBe(2);
    expect(m.equals(drawnMat)).toBe(true);
    v.dispose();
  });
});
