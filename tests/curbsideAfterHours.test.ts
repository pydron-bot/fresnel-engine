import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { vec3, float } from 'three/tsl';
import { AfterHours, afterHoursBudget } from '../examples/curbside-city/afterHours';
import { harbourFinish, harbourLights } from '../examples/curbside-city/afterHoursSky';
import { createIslandSky } from '../examples/curbside-city/island/sky';
import type { PlanBuilding } from '../examples/curbside-city/cityPlan';
import { CarPartMaterial } from '../src/assets/carShading';
import { NeonReflectRenderer, packNeonSources, worldLight, lampHeads, setLampsOut } from '../src/kits/urban';
import { compileNodeMaterial } from './fixtures/nodeShaders';

describe('Curbside After Hours', () => {
  it('makes reproducible wrapping skyline textures within launch-tier budgets', () => {
    const mobile = harbourLights(false),
      high = harbourLights(true),
      again = harbourLights(false);
    expect(mobile.image.data!.byteLength).toBe(2 * 1024 * 1024);
    expect(high.image.data!.byteLength).toBe(8 * 1024 * 1024);
    expect(mobile.wrapS).toBe(THREE.RepeatWrapping);
    expect(mobile.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(
      Buffer.compare(Buffer.from(mobile.image.data as Uint8Array), Buffer.from(again.image.data as Uint8Array)),
    ).toBe(0);
    for (const t of [mobile, high]) {
      const width = t.image.width;
      let points = 0;
      for (let i = 0; i < width; i++) {
        if (t.image.data![4 * i + 3] === 255) points++;
        if (i % 32 === 0) expect(t.image.data![4 * ((t.image.height - 1) * width + i) + 3]).toBe(0);
      }
      expect(points).toBeGreaterThan(width * 0.95);
      t.dispose();
    }
    again.dispose();
  });

  it('centres a glint on its mirror point and fades it on dry asphalt and in top-down view', () => {
    const renderer = new NeonReflectRenderer(16);
    const source = packNeonSources([{ x: 0, z: -18, height: 3, length: 5, color: 0xff00aa }]);
    const sample = (y: number, wet: number) => {
      expect(renderer.update(source, new THREE.Vector3(0, y, 0), 1, wet)).toBe(1);
      return renderer.mesh.geometry.getAttribute('aStreakColor').getX(0);
    };
    const wet = sample(3, 1);
    expect(wet).toBeGreaterThan(0.1);
    const m = new THREE.Matrix4();
    renderer.mesh.getMatrixAt(0, m);
    expect(m.elements[14]).toBeCloseTo(-9);
    expect(sample(3, 0)).toBeLessThan(wet * 0.1);
    expect(sample(36, 1)).toBeLessThan(wet * 0.25);
    expect(sample(3, 2)).toBe(wet);
    expect(renderer.update(source, new THREE.Vector3(), 0, 1)).toBe(0);
    // A sign with no power has nothing to reflect.
    expect(renderer.update(source, new THREE.Vector3(0, 3, 0), 1, 1, 1, { isLit: () => false })).toBe(0);
    renderer.dispose();
  });

  it.each(['wgsl', 'glsl'] as const)('builds the shared paint, dome and projection graphs on %s', (backend) => {
    const atlas = harbourLights(false);
    const camera = new THREE.PerspectiveCamera();
    const scene = new THREE.Scene();
    const sky = createIslandSky(null, atlas);
    const road = new NeonReflectRenderer(32);
    const geo = new THREE.BoxGeometry();
    geo.setAttribute('aPartKind', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count), 1));
    const body = new CarPartMaterial();
    body.roughnessNode = float(0.22);
    body.emissiveNode = vec3(0);
    const mesh = new THREE.Mesh(geo, body);
    const untouched = new THREE.Mesh(geo, new THREE.MeshStandardNodeMaterial());
    scene.add(mesh, untouched, sky.mesh, road.mesh);
    harbourFinish(scene, atlas);
    const coat = body.emissiveNode;
    harbourFinish(scene, atlas);
    expect(body.emissiveNode).toBe(coat);
    expect(untouched.material.userData.afterHours).toBeUndefined();
    for (const obj of [mesh, sky.mesh, road.mesh]) {
      const { fragment } = compileNodeMaterial(obj, scene, camera, backend);
      expect(fragment.length).toBeGreaterThan(500);
    }
    sky.dispose();
    atlas.dispose();
  });

  it('bounds packed geometry, skips repeat uploads, drops overhead work and releases its atlas', () => {
    const ctx = {
      scale() {},
      save() {},
      restore() {},
      translate() {},
      createLinearGradient() {
        return { addColorStop() {} };
      },
      fillRect() {},
      fillText() {},
    };
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
    const before = worldLight.night.value;
    try {
      worldLight.night.value = 0.8;
      const buildings: PlanBuilding[] = Array.from({ length: 160 }, (_, lot) => ({
        lot,
        street: 15,
        district: 'arts',
        tint: 43,
        minX: -5,
        maxX: 5,
        minZ: -5,
        maxZ: 5,
        height: 12,
      }));
      const lamps = Array.from({ length: 256 }, (_, i) => ({ x: i % 4, z: Math.floor(i / 4), heading: 1 }));
      const pass = new AfterHours(buildings, lamps, 'high');
      const camera = new THREE.PerspectiveCamera();
      const [fronts, pools] = pass.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[];
      expect(pass.group.children).toHaveLength(2);
      for (const tier of ['high', 'phone'] as const) {
        const budget = afterHoursBudget(tier);
        pass.update(camera, tier, false);
        expect(fronts.geometry.drawRange.count).toBe(budget.panels * 6);
        expect(pools.geometry.drawRange.count).toBe(budget.lamps * 6);
        const xyz = fronts.geometry.getAttribute('position') as THREE.BufferAttribute;
        const version = xyz.version;
        camera.position.x += 0.1;
        pass.update(camera, tier, false);
        expect(xyz.version).toBe(version);
      }
      const heads = lampHeads(lamps);
      setLampsOut(heads, 1);
      pass.update(camera, 'phone', false);
      expect(pools.geometry.drawRange.count).toBe((afterHoursBudget('phone').lamps - 1) * 6);
      setLampsOut([], 0);
      pass.update(camera, 'phone', false);
      expect(pools.geometry.drawRange.count).toBe(afterHoursBudget('phone').lamps * 6);
      pass.update(camera, 'phone', true);
      expect(pass.group.visible).toBe(false);
      camera.position.x = 500;
      pass.update(camera, 'phone', false);
      expect(pools.geometry.drawRange.count).toBe(0);
      expect(fronts.geometry.drawRange.count).toBe(0);
      const disposed = vi.fn();
      pass.sky.addEventListener('dispose', disposed);
      fronts.material.dispose();
      expect(disposed).toHaveBeenCalledTimes(1);
    } finally {
      worldLight.night.value = before;
      setLampsOut([], 0);
      vi.unstubAllGlobals();
    }
  });
});
