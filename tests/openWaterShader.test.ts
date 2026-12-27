/** The sea with all that `OpenWaterPro` adds builds for both backends, and the parts that move by themselves with it. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { OpenWaterPro, shoreRollerAt, WaterSpecks, type OpenWaterProOptions } from '../src/experimental/openWaterPro';
import { buildNodeMaterial, compileNodeMaterial } from './fixtures/nodeShaders';

const gpu = { backend: { isWebGPUBackend: true } } as unknown as THREE.WebGPURenderer;
const coast = { depthAt: (x: number) => -x / 20, coastSize: 200, coastResolution: 32 };
const seas: Record<string, OpenWaterProOptions> = {
  high: { tier: 'high', softShore: true, floaterCount: 6, barriers: [{ x: 0, z: 0, nx: 1, nz: 0, width: 4, height: 0 }] },
  phone: { tier: 'phone', softShore: true },
  'high without refraction': { tier: 'high', refraction: false, hullCutout: true },
  plain: { baselineOnly: true },
};

describe('OpenWaterPro', () => {
  for (const [name, options] of Object.entries(seas)) for (const backend of ['wgsl', 'glsl'] as const) {
    it(`${name}, ${backend}: every shader is made`, () => {
      const water = new OpenWaterPro(backend === 'wgsl' ? gpu : null, { ...coast, ...options }), scene = new THREE.Scene().add(water.group), camera = new THREE.PerspectiveCamera();
      let shaders = 0;
      water.group.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh) return;
        const { vertex, fragment } = compileNodeMaterial(o as THREE.Mesh, scene, camera, backend);
        expect(vertex.length).toBeGreaterThan(200);
        expect(fragment.length).toBeGreaterThan(100);
        shaders++;
      });
      expect(shaders).toBe(name === 'high' ? 5 : 1);
      water.dispose();
      water.dispose();
    });
  }

  it('is the sea on the processor too: wake and rollers', () => {
    const water = new OpenWaterPro(null, { ...coast, tier: 'high' }), camera = new THREE.PerspectiveCamera();
    water.sea.state = 0.6;
    let most = 0;
    for (let i = 0; i < 200; i++) {
      water.update(null, 0.05, camera, { x: 40, z: 0, yaw: 0, speed: 8, length: 9, beam: 3 });
      most = Math.max(most, water.heightAt(-40, 0) - water.sea.heightAt(-40, 0));
    }
    expect(most).toBeGreaterThan(0.2);
    // Where the boat's bow is the water stands higher.
    expect(water.heightAt(40, 4) - water.sea.heightAt(40, 4)).toBeGreaterThan(0.05);
    water.dispose();
  });

  it('specks have their shader', () => {
    const specks = new WaterSpecks(10), scene = new THREE.Scene().add(specks.mesh);
    for (const backend of ['wgsl', 'glsl'] as const) expect(compileNodeMaterial(specks.mesh, scene, new THREE.PerspectiveCamera(), backend).fragment.length).toBeGreaterThan(100);
    specks.dispose();
  });
});

describe('waves on a beach', () => {
  it('come in, stand up, break where it is shallow, and are gone on the sand and in deep water', () => {
    // The crest between 5 m and 1 m of water moves towards the sand.
    const crest = (t: number): number => {
      let at = 0, high = 0;
      for (let d = 0.8; d < 5; d += 0.02) {
        const h = shoreRollerAt(0, 0, d, t, 0.5).height;
        if (h > high) [high, at] = [h, d];
      }
      return at;
    };
    const from = [0, 1, 2, 3, 4, 5, 6].map((t) => crest(t));
    let ashore = 0;
    for (let i = 1; i < from.length; i++) if (from[i] < from[i - 1]) ashore++;
    expect(ashore).toBeGreaterThanOrEqual(4);
    const foam = (depth: number, state: number): number => {
      let most = 0;
      for (let t = 0; t < 40; t += 0.1) most = Math.max(most, shoreRollerAt(0, 0, depth, t, state).foam);
      return most;
    };
    expect(foam(0.6, 0.5)).toBeGreaterThan(0.5);
    expect(foam(4, 0.5)).toBe(0);
    expect(foam(1.6, 1)).toBeGreaterThan(foam(1.6, 0));
    for (const depth of [-1, 0, 9, 24, NaN]) expect(shoreRollerAt(5, 5, depth, 3, 1)).toEqual({ height: 0, foam: 0 });
  });
  it('makes no steps from one wave to the next', () => {
    let last = shoreRollerAt(3, 8, 2, 0, 0.7).height;
    for (let t = 0.01; t < 30; t += 0.01) {
      const h = shoreRollerAt(3, 8, 2, t, 0.7).height;
      expect(Math.abs(h - last)).toBeLessThan(0.05);
      last = h;
    }
  });
});

describe('what the open water leaves behind', () => {
  it('frees the picture behind the surface with its target, and all of them with the water', () => {
    const water = new OpenWaterPro(gpu, { ...coast, tier: 'high' }), scene = new THREE.Scene().add(water.group);
    const { builder } = buildNodeMaterial(water.mesh, scene, new THREE.PerspectiveCamera(), 'wgsl');
    // Three's own node, as a frame uses it. (Should three keep its pictures elsewhere one day, this says so.)
    const node = (builder as unknown as { updateBeforeNodes: { getTextureForReference?(target: object): THREE.Texture; getBase(): { getTextureForReference(target: object): THREE.Texture } }[] }).updateBeforeNodes.find((n) => n.getTextureForReference)!.getBase();
    const targets = [0, 1, 2].map(() => new THREE.RenderTarget(8, 8)), gone: number[] = [];
    targets.forEach((t, i) => node.getTextureForReference(t).addEventListener('dispose', () => gone.push(i)));
    expect(node.getTextureForReference(targets[1])).toBe(node.getTextureForReference(targets[1]));
    targets[1].dispose();
    expect(gone).toEqual([1]);
    water.dispose();
    expect(gone.sort()).toEqual([0, 1, 1, 2]);
  });

  it('lets the wake die down and closes the hole when there is no boat', () => {
    const water = new OpenWaterPro(null, { ...coast, tier: 'high', hullCutout: true }), camera = new THREE.PerspectiveCamera(), boat = { x: 40, z: 0, yaw: 0, speed: 8, length: 9, beam: 3 };
    const on = (): number => water.heightAt(40, 4) - water.sea.heightAt(40, 4);
    for (let i = 0; i < 10; i++) water.update(null, 0.05, camera, boat);
    expect(on()).toBeGreaterThan(0.05);
    for (let i = 0; i < 60; i++) water.update(null, 0.05, camera, null);
    expect(on()).toBe(0);
    water.dispose();
  });
});
