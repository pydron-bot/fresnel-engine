/**
 * Exo Genesis engine modules on node materials (`PrintedConstruction`, `ShieldDomes`, `ComputeSwarmField`,
 * `toNodeMaterial` + flash lights): no GLSL patches, and the TSL graphs compile to WGSL and GLSL in Node for the real
 * objects (lights and shadows included).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { ComputeSwarmField } from '../src/index';
import { ShieldDomes } from '../src/kits/combat/index';
import { DynamicFlashLights, PrintedConstruction } from '../src/kits/stylized/index';
import { PRINT_CUT_FEATURE_ID } from '../src/webgpu/stylized/printedConstruction';
import { FLASH_FEATURE_ID } from '../src/webgpu/stylized/flashLights';
import { hasNodeTwin, toNodeMaterial } from '../src/webgpu/materials/toNodeMaterial';
import { fx, fxOf } from '../src/webgpu/core/shaderfx';
import { compileNodeMaterial, wgslTextureBindings } from './fixtures/nodeShaders';

function litScene(): { scene: THREE.Scene; camera: THREE.PerspectiveCamera } {
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  scene.add(sun, sun.target, new THREE.HemisphereLight(0x8899aa, 0x332211, 0.6));
  const camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.4, 520);
  camera.position.set(20, 20, 30);
  camera.lookAt(0, 0, 0);
  return { scene, camera };
}

function compileBoth(object: THREE.Object3D, scene: THREE.Scene, camera: THREE.Camera, material?: THREE.Material): { vertex: string; fragment: string } {
  const glsl = compileNodeMaterial(object, scene, camera, 'glsl', material);
  expect(glsl.vertex.length).toBeGreaterThan(100);
  expect(glsl.fragment.length).toBeGreaterThan(100);
  return compileNodeMaterial(object, scene, camera, 'wgsl', material);
}

const isNode = (m: THREE.Material): boolean => (m as { isNodeMaterial?: boolean }).isNodeMaterial === true;

describe('toNodeMaterial', () => {
  it('turns GLTF-style classic materials into node twins with every property carried over', () => {
    const map = new THREE.Texture();
    const src = new THREE.MeshStandardMaterial({ color: '#336699', emissive: '#112233', emissiveIntensity: 2, roughness: 0.4, metalness: 0.7, map, vertexColors: true });
    src.name = 'hull';
    const m = toNodeMaterial<THREE.MeshStandardNodeMaterial>(src);
    expect(m.isMeshStandardNodeMaterial).toBe(true);
    expect(m.name).toBe('hull');
    expect(m.color.getHexString()).toBe('336699');
    expect(m.emissive.getHexString()).toBe('112233');
    expect(m.emissiveIntensity).toBe(2);
    expect(m.roughness).toBeCloseTo(0.4);
    expect(m.metalness).toBeCloseTo(0.7);
    expect(m.map).toBe(map);
    expect(m.vertexColors).toBe(true);
    expect(m.color).not.toBe(src.color);
    expect(hasNodeTwin(new THREE.MeshPhysicalMaterial())).toBe(true);
    expect((toNodeMaterial(new THREE.MeshPhysicalMaterial()) as THREE.MeshPhysicalNodeMaterial).isMeshPhysicalNodeMaterial).toBe(true);
    expect(hasNodeTwin(new THREE.LineBasicMaterial())).toBe(false);
  });

  it('clones node materials with their shaderfx features (flash lights survive) and compiles them', () => {
    const { scene, camera } = litScene();
    const flashes = new DynamicFlashLights();
    const twin = toNodeMaterial<THREE.MeshStandardNodeMaterial>(new THREE.MeshStandardMaterial({ color: '#808080' }));
    flashes.injectMaterial(twin);
    expect(fx(twin).ids()).toEqual([FLASH_FEATURE_ID]);
    const copy = toNodeMaterial(twin);
    expect(copy).not.toBe(twin);
    expect(fxOf(copy)?.ids()).toEqual([FLASH_FEATURE_ID]);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), copy);
    scene.add(mesh);
    const { fragment } = compileBoth(mesh, scene, camera);
    expect(fragment).toContain('fn main');
  });
});

describe('PrintedConstruction (TSL)', () => {
  function model(): { root: THREE.Group; flashes: DynamicFlashLights } {
    const flashes = new DynamicFlashLights();
    const root = new THREE.Group();
    const body = toNodeMaterial<THREE.MeshStandardNodeMaterial>(new THREE.MeshStandardMaterial({ color: '#cccccc', emissive: '#000000' }));
    flashes.injectMaterial(body);
    const box = new THREE.Mesh(new THREE.BoxGeometry(2, 4, 2), body);
    box.position.y = 2;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.4 }));
    glass.position.y = 3;
    root.add(box, glass);
    return { root, flashes };
  }

  it('builds node-material solids (cut feature stacked after flash lights), a wireframe twin and sprite sparks', () => {
    const { scene, camera } = litScene();
    const { root } = model();
    const sourceMat = (root.children[0] as THREE.Mesh).material as THREE.Material;
    const printed = new PrintedConstruction(root, '#5ff4ff');
    printed.root.position.set(14, 0.5, 10);
    scene.add(printed.root);
    printed.setProgress(0.5, 1.2);

    expect(printed.height).toBeCloseTo(4, 2);
    expect(printed.cutHeight).toBeGreaterThan(1.5);
    expect(printed.cutHeight).toBeLessThan(2.5);
    expect(printed.uniforms.base.value.x).toBeCloseTo(14);
    expect(printed.uniforms.time.value).toBeCloseTo(1.2);

    const solid = root.children[0] as THREE.Mesh;
    const solidMat = solid.material as THREE.MeshStandardNodeMaterial;
    expect(solidMat).not.toBe(sourceMat);
    expect(isNode(solidMat)).toBe(true);
    expect(solidMat.side).toBe(THREE.DoubleSide);
    expect(fx(solidMat).ids()).toEqual([FLASH_FEATURE_ID, PRINT_CUT_FEATURE_ID]);
    // The source keeps only its own features (non-destructive).
    expect(fxOf(sourceMat)?.ids()).toEqual([FLASH_FEATURE_ID]);
    // Transparent parts are hidden while printing.
    expect(root.children[1].visible).toBe(false);

    const wire = root.children.find((c) => c.name === 'fresnel-print-wire') as THREE.Mesh;
    expect(wire).toBeTruthy();
    const wireMat = wire.material as THREE.MeshBasicNodeMaterial;
    expect(isNode(wireMat)).toBe(true);
    expect(wireMat.wireframe).toBe(true);
    expect(wireMat.blending).toBe(THREE.AdditiveBlending);
    expect(wire.geometry).toBe(solid.geometry);

    // Sparks: instanced camera-facing quads (no THREE.Points: WebGPU draws them 1 px wide), all at the cut line.
    let points = 0;
    printed.root.traverse((o) => { if ((o as THREE.Points).isPoints) points++; });
    expect(points).toBe(0);
    expect((printed.sparks.mesh as THREE.InstancedMesh).isInstancedMesh).toBe(true);
    for (let i = 0; i < printed.sparks.count; i++) {
      const y = printed.sparks.positions[i * 3 + 1];
      expect(y).toBeGreaterThanOrEqual(printed.cutHeight - 1e-6);
      expect(y).toBeLessThanOrEqual(printed.cutHeight + 0.56);
    }

    // Both materials compile on both backends; the solid discards above the cut and branches on the face direction.
    const solidWgsl = compileBoth(solid, scene, camera);
    expect(solidWgsl.fragment).toMatch(/discard/);
    expect(solidWgsl.fragment).toMatch(/front_facing/);
    expect(wgslTextureBindings(solidWgsl.fragment)).toBeLessThanOrEqual(16);
    const wireWgsl = compileBoth(wire, scene, camera);
    expect(wireWgsl.fragment).toMatch(/discard/);
    compileBoth(printed.sparks.mesh, scene, camera);

    printed.dispose();
  });

  it('progress clamps to the printable range', () => {
    const { root } = model();
    const printed = new PrintedConstruction(root);
    printed.setProgress(-1, 0);
    const lo = printed.cutHeight;
    printed.setProgress(2, 0);
    expect(printed.cutHeight).toBeCloseTo(4, 2);
    expect(lo).toBeCloseTo(0.04 * 4, 2);
    printed.dispose();
  });
});

describe('ShieldDomes (TSL)', () => {
  it('syncs domes, pulses the hit uniform on charge drops and compiles the Fresnel lattice', () => {
    const { scene, camera } = litScene();
    const domes = new ShieldDomes({ heightAt: () => 1.0, color: '#72f0ff' });
    scene.add(domes.group);
    domes.sync([{ id: 's1', x: -4, z: 13, radius: 14.5, charge: 1.0, up: true }], 0.5, 0.016);
    expect(domes.activeCount).toBe(1);
    const mesh = domes.group.children[0] as THREE.Mesh;
    const mat = mesh.material as THREE.MeshBasicNodeMaterial;
    expect(isNode(mat)).toBe(true);
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.side).toBe(THREE.DoubleSide);
    expect(mat.blending).toBe(THREE.AdditiveBlending);
    expect(mesh.position.y).toBe(1);
    expect(mesh.scale.x).toBeCloseTo(14.5);
    expect(domes.hitLevel('s1')).toBe(0);

    domes.sync([{ id: 's1', x: -4, z: 13, radius: 14.5, charge: 0.88, up: true }], 0.6, 0);
    expect(domes.hitLevel('s1')).toBe(1);
    const u = domes.uniformsOf('s1')!;
    expect(u.hit.value).toBe(1);
    expect(u.charge.value).toBeCloseTo(0.88);
    expect(u.time.value).toBeCloseTo(0.6);
    domes.sync([{ id: 's1', x: -4, z: 13, radius: 14.5, charge: 0.88, up: true }], 0.7, 0.1);
    expect(domes.hitLevel('s1')).toBeCloseTo(0.7);

    const { fragment } = compileBoth(mesh, scene, camera);
    expect(fragment).toMatch(/atan2?\(/);

    domes.sync([{ id: 's1', x: -4, z: 13, radius: 14.5, charge: 0.88, up: false }], 0.8, 0.1);
    expect(domes.activeCount).toBe(0);
    domes.sync([], 0.9, 0.016);
    expect(domes.group.children.length).toBe(0);
    domes.dispose();
  });
});

describe('ComputeSwarmField (node material)', () => {
  it('steps the swarm and draws it with an unlit additive node material', () => {
    const { scene, camera } = litScene();
    const swarm = new ComputeSwarmField(scene, { count: 64, radius: 20, minY: 1.5, maxY: 9, speed: 2.2, color: 0x7ef7e4, size: 0.14 });
    expect(isNode(swarm.material)).toBe(true);
    expect(swarm.mesh.material).toBe(swarm.material);
    swarm.material.opacity = 0.5;
    for (let i = 0; i < 30; i++) swarm.update(1 / 60);
    for (let i = 0; i < swarm.count; i++) {
      expect(Number.isFinite(swarm.pos[i * 3])).toBe(true);
    }
    compileBoth(swarm.mesh, scene, camera);
    swarm.dispose();
  });
});
