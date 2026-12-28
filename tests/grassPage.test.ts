/** The meadow page (examples/features/grass): how its blades move on the screen, and that every feature page is published. */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FEATURES } from '../examples/features/catalog';
import { MeadowTrail } from '../examples/features/grass/meadow';
import { buildMeadowField } from '../examples/features/grass/meadowField';
import { buildMeadowFlora } from '../examples/features/grass/meadowFlora';
import { buildBladeCloseupPatch } from '../examples/features/grass/realBlade';
import { buildNodeMaterial, previousIsPlaced } from './fixtures/nodeShaders';

const ROOT = resolve(__dirname, '..');

describe('the meadow', () => {
  beforeAll(() => {
    // The turf is painted on a canvas, which Node has not.
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (own, key) => (key === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : own[key as string] ?? (() => {})),
      set: () => true,
    });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  });
  afterAll(() => { vi.unstubAllGlobals(); });

  const renderer = (webgpu: boolean) => ({ backend: { isWebGPUBackend: webgpu }, domElement: { height: 720 }, compute() {} }) as unknown as THREE.WebGPURenderer;
  const planted = (webgpu: boolean) => {
    const scene = new THREE.Scene(), trail = new MeadowTrail();
    const field = buildMeadowField(renderer(webgpu), scene, { tier: 'phone', trail });
    const flora = buildMeadowFlora(scene, trail, 'phone'), closeup = buildBladeCloseupPatch(scene, 8);
    const meshes: THREE.Mesh[] = [];
    for (const g of [field.grassGroup, flora.group, closeup.group]) g.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    return { scene, field, meshes };
  };

  it.each([['wgsl', true], ['glsl', false]] as const)('tells temporal anti-aliasing where each blade stood before (%s)', (language, webgpu) => {
    const { scene, meshes } = planted(webgpu), camera = new THREE.PerspectiveCamera();
    expect(meshes).toHaveLength(7);
    for (const mesh of meshes) {
      const moving = buildNodeMaterial(mesh, scene, camera, language, { velocity: true });
      expect(previousIsPlaced(moving.vertex), `${mesh.name}: last place`).toBe(true);
      // The place on the screen comes from the same place in the world, not from the template's own corner.
      expect(moving.vertex, mesh.name).toMatch(/^\s*positionLocal = (?!position;).*;$/m);
      // Ultra's scene pass has a second target: a material with its own `fragmentNode` leaves it empty and is refused.
      expect((mesh.material as THREE.NodeMaterial).fragmentNode, mesh.name).toBeNull();
      // Nobody pays for it where no motion is asked for.
      expect(buildNodeMaterial(mesh, scene, camera, language).vertex, mesh.name).not.toContain('positionPrevious');
    }
  });

  it('on WebGL 2 the density counts while the camera stands, and no list runs over', async () => {
    const { field } = planted(false), camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.08, 700), r = renderer(false);
    camera.position.set(3, 1.5, 3);
    const count = async (density: number) => {
      field.uniforms.density.value = density;
      field.update(r, camera, 0, new THREE.Vector3(0, 1, 0), new THREE.Color(), new THREE.Color(), 0, 0, 0);
      return field.readCounts(r);
    };
    const full = await count(1), thin = await count(0.3);
    expect(thin.totalBlades).toBeGreaterThan(0);
    expect(thin.totalBlades).toBeLessThan(full.totalBlades * 0.4);
    for (const n of [full.lod0Drawn, full.lod1Drawn, full.lod2Tufts, full.underTufts]) {
      expect(n).toBeGreaterThan(100);
      expect(n).toBeLessThan(2500);
    }
  });
});

describe('the feature pages', () => {
  it('every page of the catalog is built for the site', () => {
    const config = readFileSync(resolve(ROOT, 'vite.config.ts'), 'utf8');
    for (const { slug } of FEATURES) {
      const page = `examples/features/${slug}/index.html`;
      expect(existsSync(resolve(ROOT, page)), page).toBe(true);
      expect(config.includes(page), `${page} in vite.config.ts`).toBe(true);
    }
  });
});
