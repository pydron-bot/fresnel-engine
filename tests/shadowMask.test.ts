import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { positionWorld } from 'three/tsl';
import { addSeeThrough, createSeeThroughUniforms } from '../src/render/seeThrough';
import { fx } from '../src/webgpu/core/shaderfx';
import { PrintedConstruction, PRINT_CUT_FEATURE_ID } from '../src/webgpu/stylized/printedConstruction';
import { buildNodeMaterial, compileNodeMaterial } from './fixtures/nodeShaders';

it('combines a wall opening and a moving print edge with the previous cut, and restores it on removal', () => {
  const box = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardNodeMaterial());
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const original = positionWorld.x.greaterThan(0.25);
  box.material.maskShadowNode = original;
  addSeeThrough(box.material, createSeeThroughUniforms(), { opaqueShadow: true });
  expect(box.material.maskShadowNode).not.toBe(original);
  const printed = new PrintedConstruction(box);
  scene.add(printed.root);
  try {
    const set = fx(box.material);
    expect(set.ids()).toEqual(['see-through', PRINT_CUT_FEATURE_ID]);
    for (const backend of ['wgsl', 'glsl'] as const) {
      const { builder } = buildNodeMaterial(box, scene, camera, backend);
      const renderer = builder.renderer as unknown as {
        _getShadowNodes(m: THREE.Material): Pick<THREE.NodeMaterial, 'colorNode'>;
      };
      const shadow = new THREE.MeshBasicNodeMaterial();
      shadow.colorNode = renderer._getShadowNodes(box.material).colorNode;
      const { fragment } = compileNodeMaterial(box, scene, camera, backend, shadow);
      expect(fragment).toContain('discard');
      expect(fragment).toContain('0.25');
      expect(fragment).toContain('smoothstep');
      expect(fragment).toContain('dot(');
      shadow.dispose();
    }
    set.remove('see-through');
    expect(box.material.maskShadowNode).not.toBe(original);
    set.remove(PRINT_CUT_FEATURE_ID);
    expect(box.material.maskShadowNode).toBe(original);
  } finally {
    printed.dispose();
    box.geometry.dispose();
  }
});
