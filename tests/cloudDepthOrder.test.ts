import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { Fn, screenUV, texture, uniform, vec3, vec4 } from 'three/tsl';
import { buildCloudSystem, compositeCloudLayers, VolumetricCloudsNode } from '../src/webgpu/sky/clouds';
import { CloudFormation, FormationNode } from '../src/webgpu/sky/formation';
import { StormFront } from '../src/webgpu/sky/stormFront';
import { compileNodeMaterial, wgslTextureBindings } from './fixtures/nodeShaders';

function rig(storm: boolean, withDecks: boolean) {
  const scene = new THREE.Scene();
  const sky = buildCloudSystem(scene);
  const camera = new THREE.PerspectiveCamera(45, 16 / 9, 10, 60000);
  const depth = new THREE.DepthTexture(1, 1);
  const target = new THREE.RenderTarget(1, 1, { depthTexture: depth });
  const uniforms = {
    camPos: uniform(camera.position),
    camWorld: uniform(camera.matrixWorld),
    projInv: uniform(camera.projectionMatrixInverse),
  };
  const local = new (storm ? StormFront : CloudFormation)({ quality: 'phone' });
  const formation = new FormationNode(local, sky, texture(depth), uniforms, true, withDecks);
  const decks = new VolumetricCloudsNode(sky, texture(depth), uniforms);
  const { rt, mat } = formation as unknown as { rt: THREE.RenderTarget; mat: THREE.NodeMaterial };
  return {
    rt,
    mat,
    scene,
    camera,
    decks,
    formation,
    dispose() {
      formation.dispose();
      local.dispose();
      decks.dispose();
      target.dispose();
      sky.dispose();
    },
  };
}

describe('Cloud layer ordering', () => {
  it('keeps the single-target local pass when the distant weather decks are off', () => {
    const v = rig(false, false);
    expect(v.rt.textures).toHaveLength(1);
    v.dispose();
  });

  it.each(['wgsl', 'glsl'] as const)('exports visible distance and opacity in both marches on %s', (backend) => {
    for (const storm of [false, true]) {
      const v = rig(storm, true);
      const layer = v.rt.textures[1];
      expect(layer.format).toBe(THREE.RGFormat);
      expect(layer.type).toBe(THREE.HalfFloatType);
      expect(layer.minFilter).toBe(THREE.LinearFilter);
      const { fragment } = compileNodeMaterial(new THREE.QuadMesh(v.mat), v.scene, v.camera, backend);
      expect(fragment).not.toMatch(/NaN|Infinity/);
      expect(fragment).toMatch(/location\s*\(?\s*=?\s*1/);
      if (backend === 'wgsl') expect(wgslTextureBindings(fragment)).toBeLessThanOrEqual(storm ? 7 : 5);
      v.dispose();
    }
  });

  it.each(['wgsl', 'glsl'] as const)('reads both depth estimates in the %s composite', (backend) => {
    const v = rig(false, true);
    const mat = new THREE.NodeMaterial();
    mat.fragmentNode = Fn(() => {
      const rgb = compositeCloudLayers(
        vec3(0.1),
        v.decks.sampleOutput(screenUV),
        v.decks.sampleInverseKm(screenUV),
        v.formation.sampleOutput(screenUV),
        v.formation.sampleMoments(screenUV),
      );
      return vec4(rgb, 1);
    })();
    const { fragment } = compileNodeMaterial(new THREE.QuadMesh(mat), v.scene, v.camera, backend);
    expect(fragment).not.toMatch(/NaN|Infinity/);
    expect(fragment).toContain('smoothstep(');
    if (backend === 'wgsl') expect(wgslTextureBindings(fragment)).toBe(4);
    mat.dispose();
    v.dispose();
  });
});
