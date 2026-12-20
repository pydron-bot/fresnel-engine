import { describe, expect, it } from 'vitest';
import * as T from 'three/webgpu';
import { CarPartMaterial } from '../src/assets/carShading';
import { applyStreetMaterials, surfaces } from '../examples/curbside-city/streetMaterials';
import { drawSearchlights } from '../examples/curbside-city/worldFx';
import { compileNodeMaterial } from './fixtures/nodeShaders';

describe('RC27 Curbside environmental visuals', () => {
  describe('streetMaterials procedural fallback, normals, and tier shaders', () => {
    function buildScene() {
      const scene = new T.Scene();
      const camera = new T.PerspectiveCamera();
      const names = [
        'curbside-paving-streets',
        'curbside-paving-walks',
        'fe-city-brick-pbr-ao',
        'fe-city-glass-pbr-ao',
        'street-enamel',
        'fe-single-car-dec',
      ];
      for (const name of names) {
        const m = name.startsWith('fe-single') ? new CarPartMaterial() : new T.MeshStandardNodeMaterial();
        m.name = name;
        if (name.startsWith('fe-city')) m.roughnessMap = new T.Texture();
        const geo = new T.BoxGeometry();
        geo.setAttribute('aPartKind', new T.Float32BufferAttribute(new Float32Array(24), 1));
        scene.add(new T.Mesh(geo, m));
      }
      return { scene, camera };
    }

    it('compiles textured finishes with normal-map variation on both GLSL and WGSL for high and phone tiers', () => {
      for (const tier of ['phone', 'high'] as const) {
        const { scene, camera } = buildScene();
        const maps = Object.fromEntries(surfaces.map((k) => [k, new T.Texture()]));
        expect(applyStreetMaterials(scene, maps, { tier })).toEqual({
          paving: 2,
          masonry: 1,
          glazing: 1,
          alloy: 1,
          vehicles: 1,
        });
        for (const obj of scene.children) {
          const mesh = obj as T.Mesh;
          const mat = mesh.material as T.MeshStandardNodeMaterial;
          if (['curbside-paving-streets', 'curbside-paving-walks', 'fe-city-brick-pbr-ao', 'street-enamel'].includes(mat.name)) {
            expect(mat.normalNode).toBeTruthy();
          }
          for (const lang of ['glsl', 'wgsl'] as const) {
            expect(compileNodeMaterial(mesh, scene, camera, lang).fragment).toBeTruthy();
          }
        }
      }
    });

    it('falls back to native procedural shading when surface tiles are unavailable', () => {
      const { scene, camera } = buildScene();
      const counts = applyStreetMaterials(scene, {}, { tier: 'high' });
      expect(counts).toEqual({
        paving: 2,
        masonry: 1,
        glazing: 1,
        alloy: 1,
        vehicles: 1,
      });
      for (const obj of scene.children) {
        const mesh = obj as T.Mesh;
        for (const lang of ['glsl', 'wgsl'] as const) {
          expect(compileNodeMaterial(mesh, scene, camera, lang).fragment).toBeTruthy();
        }
      }
    });
  });

  describe('worldFx atmospheric searchlight scatter', () => {
    it('keeps exact dry output at rain=0 and widens/brightens beam haze when raining', () => {
      const lights = [{ x: 10, y: 18, z: -20, heading: 0.4, phase: 0 }];
      const shapes = { disc: 1, search: 2 };
      const record = (rain: number) => {
        const calls: number[][] = [];
        drawSearchlights({ addFlat: (...args) => { calls.push(args); } }, shapes, lights, 5, 1, 1, rain);
        return calls;
      };
      const dry = record(0);
      const wet = record(1);
      expect(dry).toHaveLength(2);
      expect(wet).toHaveLength(2);
      // Beam width (index 4) and RGB intensity (indices 6..8) increase in rain.
      expect(dry[0][4]).toBe(16);
      expect(wet[0][4]).toBeGreaterThan(dry[0][4]);
      expect(wet[0][6]).toBeGreaterThan(dry[0][6]);
      expect(wet[0][7]).toBeGreaterThan(dry[0][7]);
      expect(wet[0][8]).toBeGreaterThan(dry[0][8]);
    });
  });
});
