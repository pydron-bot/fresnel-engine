import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { vec3 } from 'three/tsl';
import { applyBandedRimShader, createStylizedRimController } from '../src/webgpu/stylized/stylizedShaders';

it('switches the direct lighting graph between soft bands and one hard edge on the same material', () => {
  const material = new THREE.MeshLambertNodeMaterial();
  const controller = createStylizedRimController(0, 0, 1);
  const bands = (shadowEdge?: number) => {
    applyBandedRimShader(material, controller, { shadowEdge });
    const model = (material as unknown as { setupLightingModel(): { direct(input: unknown): void } }).setupLightingModel();
    const calls: string[] = [];
    const directDiffuse = {
      addAssign(node: THREE.Node) {
        node.traverse((n) => {
          if ('method' in n && typeof n.method === 'string') calls.push(n.method);
        });
      },
    };
    model.direct({ lightDirection: vec3(0, 0, 1), lightColor: vec3(1), reflectedLight: { directDiffuse } });
    return calls.filter((op) => op === 'smoothstep' || op === 'step');
  };
  expect(bands()).toEqual(['smoothstep', 'smoothstep']);
  expect(bands(0.17)).toEqual(['step']);
  expect(bands(0)).toEqual(['step']);
  expect(bands()).toEqual(['smoothstep', 'smoothstep']);
  material.dispose();
});
