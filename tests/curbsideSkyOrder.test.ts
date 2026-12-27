/**
 * Curbside's sky is drawn late, so it is only worked out where it shows. It must not cover anything: neither what stands
 * farther out than the dome does, nor what lies on the ground without writing depth.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { allAtOnce } from '../src/index';
import { WorldLift, type CityMapFile } from '../src/kits/urban/index';
import { mapFieldSteps } from '../examples/curbside-city/island/islandGround';
import { buildIslandLook } from '../examples/curbside-city/island/islandLook';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { SKY_ORDER, createIslandSky } from '../examples/curbside-city/island/sky';
import { terrainSteps } from '../examples/curbside-city/island/terrain';
import { compileNodeMaterial } from './fixtures/nodeShaders';

describe('the sky drawn after the scene', () => {
  it.each(['wgsl', 'glsl'] as const)('lies at the far plane, behind everything (%s)', (backend) => {
    const sky = createIslandSky(null, undefined, 'northpass'), scene = new THREE.Scene();
    scene.add(sky.mesh);
    const { vertex } = compileNodeMaterial(sky.mesh, scene, new THREE.PerspectiveCamera(), backend);
    const clip = vertex.match(backend === 'wgsl' ? /builtinClipSpace = (\w+);/ : /gl_Position = (\w+);/)![1];
    // z is w: a depth of 1, whatever the renderer's range.
    expect(vertex).toMatch(new RegExp(`\\b${clip} = vec4(<f32>)?\\( (\\w+)\\.xy, \\2\\.w, \\2\\.w \\);`));
    const mat = sky.mesh.material as THREE.Material;
    expect([mat.depthTest, mat.depthWrite, mat.transparent, mat.depthFunc]).toEqual([true, false, false, THREE.LessEqualDepth]);
    sky.dispose();
  });

  describe('among the ground and the roads', () => {
    beforeAll(() => {
      // The scenery's models are asked for and never come.
      vi.stubGlobal('ProgressEvent', class { constructor(readonly type: string) {} });
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    // The City's paving writes depth; Northridge's roads and verges are painted over the ground and write none.
    it.each(['city', 'northridge'])('comes after what writes depth and before what writes none (%s)', { timeout: 120_000 }, (id) => {
      const map = JSON.parse(readFileSync(resolve(__dirname, `../examples/public/assets/curbside/maps/${id}.json`), 'utf8')) as CityMapFile;
      const look = buildIslandLook(map, { tier: 'phone', assetBase: 'http://127.0.0.1:9/' });
      const before: string[] = [], after: string[] = [];
      look.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        for (const mat of [m.material].flat()) {
          if (mat.transparent) continue;
          (mat.depthWrite ? before : after).push(m.name);
          if (mat.depthWrite) expect(m.renderOrder, m.name).toBeLessThan(SKY_ORDER);
          else expect(m.renderOrder, m.name).toBeGreaterThan(SKY_ORDER);
        }
      });
      expect(before.length).toBeGreaterThan(3);
      if (id === 'northridge') expect(after).toContain('island-paving');
      else expect(before).toContain('island-paving');
      look.dispose();
    });

    it.each(['wgsl', 'glsl'] as const)('leaves the hills their rim at the far plane, though the land is pushed back (%s)', { timeout: 120_000 }, (backend) => {
      const map = JSON.parse(readFileSync(resolve(__dirname, '../examples/public/assets/curbside/maps/northpass.json'), 'utf8')) as CityMapFile;
      const graph = graphFromMap(map), field = allAtOnce(mapFieldSteps(map, graph));
      const lift = new WorldLift(allAtOnce(terrainSteps(map, graph, field))!);
      const look = buildIslandLook(map, { tier: 'phone', assetBase: 'http://127.0.0.1:9/', lift, made: { graph, field } });
      let ground!: THREE.Mesh;
      look.group.traverse((o) => { if ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material).polygonOffsetUnits === 40) ground = o as THREE.Mesh; });
      const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1.5, 0.15, 809.4);
      scene.add(ground);
      const webgpu = backend === 'wgsl';
      // The shaders are built without a device, and its renderer says WebGPU for both.
      const system = vi.spyOn(Object.getPrototypeOf(THREE.WebGPURenderer.prototype) as THREE.Renderer, 'coordinateSystem', 'get').mockReturnValue(webgpu ? THREE.WebGPUCoordinateSystem : THREE.WebGLCoordinateSystem);
      const { vertex } = compileNodeMaterial(ground, scene, camera, backend);
      system.mockRestore();
      const [, , sum] = vertex.match(/(\w+)\.z = (\( \1\.z - max\([^;]*\));/)!;
      const step = 2 ** -24 * 40, { near, far } = camera;
      const depth = (d: number): { own: number; drawn: number } => {
        const z = webgpu ? (far * (d - near)) / (far - near) : ((far + near) * d - 2 * far * near) / (far - near);
        const moved = new Function('p', 'max', `return ${sum.replace(/\b\w+(?=\.[zw]\b)/g, 'p')};`)({ z, w: d }, Math.max) as number;
        const window = (v: number): number => (webgpu ? v / d : (v / d + 1) / 2);
        return { own: window(z), drawn: window(moved) + step };
      };
      for (let d = 1; d < 780; d += 7) expect(depth(d).drawn - depth(d).own).toBeCloseTo(step, 12);
      for (let d = 780; d < 809.3; d += 0.5) expect(depth(d).drawn, `${d} m`).toBeLessThan(1);
      for (const d of [809.6, 820, 900]) expect(depth(d).drawn, `${d} m`).toBeGreaterThan(1);
      look.dispose();
    });
  });
});
