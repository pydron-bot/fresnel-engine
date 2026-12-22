/** The cars' clear coat, the shade under them and where their lamps are (`src/assets/carFinish.ts`, `src/vfx/carLights.ts`). */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { color, float, uniform } from 'three/tsl';
import { BODY_ROUNDNESS, CarPartMaterial, CarShade, carLampsOf, finishCars } from '../src/kits/vehicles/index';
import { compileNodeMaterial } from './fixtures/nodeShaders';

const SKY = { night: uniform(1), skyTint: color(0.7, 0.8, 1) };

const triangle = () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([1, 1, 0, 1, 0, 0, 1, 0, 1], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([1, 0, 0, 1, 0, 0, 1, 0, 0], 3));
  g.setAttribute('aPartKind', new THREE.Float32BufferAttribute([0, 0, 0], 1));
  return g;
};

describe('the car finish', () => {
  it('coats the engine\'s cars once, and leaves debris and the rest of the world alone', () => {
    const root = new THREE.Group();
    const mat = (name: string) => {
      const m = new CarPartMaterial({ roughness: 0.3 });
      m.name = name;
      root.add(new THREE.Mesh(triangle(), m));
      return m;
    };
    const cars = ['fe-single-car-dec', 'fe-glb-traffic-plain', 'fe-civic-batch-dec'].map(mat);
    const debris = mat('fe-car-debris');
    root.add(new THREE.Mesh(triangle(), new THREE.MeshStandardNodeMaterial()));
    expect(finishCars(root, SKY)).toBe(3);
    expect(finishCars(root, SKY)).toBe(0);
    for (const m of cars) expect(m.roundness).toBe(BODY_ROUNDNESS);
    expect(debris.roundness).toBe(0);
  });

  it('compiles on both backends', () => {
    const scene = new THREE.Scene();
    scene.add(new THREE.DirectionalLight(0xffffff, 3));
    const m = new CarPartMaterial({ roughness: 0.3 });
    m.name = 'fe-single-car-plain';
    m.roughnessNode = float(0.28);
    const mesh = new THREE.Mesh(triangle(), m);
    finishCars(mesh, SKY);
    scene.add(mesh);
    for (const backend of ['wgsl', 'glsl'] as const) {
      const out = compileNodeMaterial(mesh, scene, new THREE.PerspectiveCamera(), backend);
      expect(out.fragment.length).toBeGreaterThan(500);
      expect(out.vertex).toContain('aPartKind');
    }
  });

  it('keeps a pool of shade under each car, shrinking as it leaves the ground', () => {
    const s = new CarShade();
    const at = (i: number) => {
      const m = new THREE.Matrix4();
      s.mesh.getMatrixAt(i, m);
      return new THREE.Box3().setFromBufferAttribute(s.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).applyMatrix4(m);
    };
    s.begin();
    s.add(10, 0, 20, 0, 2, 4.5, 0);
    s.add(0, 0, 0, Math.PI / 2, 2, 4.5, 0.75);
    s.add(0, 0, 0, 0, 2, 4.5, 3);
    s.end();
    expect(s.mesh.count).toBe(2);
    const a = at(0).getSize(new THREE.Vector3());
    expect(a.x).toBeCloseTo(2.7, 5);
    expect(a.z).toBeCloseTo(5.2, 5);
    expect(at(0).getCenter(new THREE.Vector3()).z).toBeCloseTo(20, 5);
    const b = at(1).getSize(new THREE.Vector3());
    expect(b.x).toBeCloseTo(4.5 / 2 + 0.7, 5);
    s.begin();
    s.end();
    expect(s.mesh.visible).toBe(false);
    s.dispose();
  });

  it('finds the lamps on a model, not the reflectors low in its bumper', () => {
    const positions = [0.6, 0.55, 2.2, -0.6, 0.6, 2.2, 0.5, 0.75, -2.2, -0.7, 0.75, -2.2, 0.8, 0.3, -2.3, 0, 1.4, 0];
    const lamps = carLampsOf(positions, [2, 2, 3, 3, 3, 0])!;
    expect(lamps.headY).toBeCloseTo(0.575, 9);
    expect(lamps.headZ).toBeCloseTo(2.2, 9);
    expect(lamps.tailY).toBeCloseTo(0.75, 9);
    expect(lamps.tailX).toBeCloseTo(0.6, 9);
    expect(carLampsOf(positions, [0, 0, 0, 0, 0, 0])).toBeNull();
  });
});
