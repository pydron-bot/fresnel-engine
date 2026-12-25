import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { positionWorld, vec4 } from 'three/tsl';
import { installStableShaderCode } from '../src/webgpu/core/stableShaders';
import { addWorldLight, powerAt } from '../src/world/worldLight';
import { buildNodeMaterial } from './fixtures/nodeShaders';

describe('DualWorldLightNode', () => {
  it('emits valid backend-native single functions on both WGSL and GLSL', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    for (const lang of ['wgsl', 'glsl'] as const) {
      const mat = new THREE.MeshStandardNodeMaterial();
      mat.emissiveNode = vec4(powerAt(positionWorld.xz), 0, 0, 1).xyz;
      addWorldLight(mat, { sirens: true, blasts: true });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(), mat);
      scene.add(mesh);
      const { fragment } = buildNodeMaterial(mesh, scene, camera, lang, { material: mat });
      scene.remove(mesh);
      expect(fragment).toContain('fePowerAt');
      expect(fragment).toContain('feStreetLight');
      expect(fragment).toContain('feSirenWash');
      expect(fragment).toContain('feBlastFlash');
      if (lang === 'glsl') {
        expect(fragment).not.toMatch(/\btextureLoad\b|->\s*f32/);
        expect(fragment).toContain('texelFetch');
        // The lamp table and the power grid reach the function as the uniforms themselves: GLSL has no separate sampler.
        expect(fragment).toMatch(/feStreetLight\([^;]*\bnodeUniform\d+,/);
        expect(fragment).not.toContain('_sampler');
      } else {
        expect(fragment).not.toContain('texelFetch');
        expect(fragment).toContain('textureLoad');
      }
    }
  });
});

describe('stableShaders _getBindGroup', () => {
  it('sorts named uniforms alphabetically before nodeUniform* and caches by exact name:node.id order', () => {
    installStableShaderCode();
    const proto = (THREE as unknown as { WGSLNodeBuilder?: { prototype: any } }).WGSLNodeBuilder?.prototype;
    expect(typeof proto?._getBindGroup).toBe('function');

    class FakeBindGroup {
      constructor(public name: string, public bindings: any[]) {}
    }
    const ctx = {};
    const makeGroup = (uniforms: { name: string; nodeUniform: { node: { id: number } } }[]) => ({
      groupNode: { shared: true },
      isNodeUniformsGroup: true,
      uniforms,
    });
    const fakeBuilder: any = { renderer: { _currentRenderContext: ctx } };
    const a = makeGroup([
      { name: 'nodeUniform2', nodeUniform: { node: { id: 1 } } },
      { name: 'zebra', nodeUniform: { node: { id: 2 } } },
      { name: 'alpha', nodeUniform: { node: { id: 3 } } },
      { name: 'nodeUniform0', nodeUniform: { node: { id: 4 } } },
    ]);
    const bg1 = proto._getBindGroup.call(fakeBuilder, 'render', [a]);
    expect(bg1.bindings[0].uniforms.map((u: any) => u.name)).toEqual(['alpha', 'zebra', 'nodeUniform0', 'nodeUniform2']);

    const b = makeGroup([
      { name: 'nodeUniform2', nodeUniform: { node: { id: 10 } } },
      { name: 'zebra', nodeUniform: { node: { id: 20 } } },
      { name: 'alpha', nodeUniform: { node: { id: 30 } } },
      { name: 'nodeUniform0', nodeUniform: { node: { id: 40 } } },
    ]);
    const bg2 = proto._getBindGroup.call(fakeBuilder, 'render', [b]);
    expect(bg2).not.toBe(bg1);
    expect(bg2.bindings[0].uniforms.map((u: any) => u.name)).toEqual(['alpha', 'zebra', 'nodeUniform0', 'nodeUniform2']);

    const aAgain = proto._getBindGroup.call(fakeBuilder, 'render', [a]);
    expect(aAgain).toBe(bg1);
    void FakeBindGroup;
  });
});
