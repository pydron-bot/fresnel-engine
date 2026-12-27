/**
 * Curbside's sky is drawn late, so it is only worked out where it shows. It must not cover anything: neither what stands
 * farther out than the dome does, nor what lies on the ground without writing depth.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { CityMapFile } from '../src/kits/urban/index';
import { buildIslandLook } from '../examples/curbside-city/island/islandLook';
import { SKY_ORDER, createIslandSky } from '../examples/curbside-city/island/sky';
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
  });
});
