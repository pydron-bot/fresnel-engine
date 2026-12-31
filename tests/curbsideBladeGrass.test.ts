import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CurbsideBladeGrass } from '../examples/curbside-city/foliage/bladeGrass';
import { CURBSIDE_SKYLIGHT } from '../examples/curbside-city/curbsideLook';
import { compileNodeMaterial } from './fixtures/nodeShaders';

it.each(['glsl', 'wgsl'] as const)('lights all four grass layers with the ground material on %s', (backend) => {
  const data = new Uint8Array([255, 255, 0, 0]);
  const texture = new THREE.DataTexture(data, 1, 1);
  const mask = {
    data, texture, size: 1, minX: -1, minZ: -1, spanX: 2, spanZ: 2,
    sample: () => ({ grow: 1, lawn: 1, elev: 0, edge: 0 }),
    dispose: () => texture.dispose(),
  };
  const sky = new THREE.CubeTexture();
  sky.isPMREMTexture = true;
  sky.mipmaps = [{ width: 256, height: 256, data: new Uint8Array(0) }];
  const renderer = { backend: { isWebGPUBackend: backend === 'wgsl' } } as unknown as THREE.WebGPURenderer;
  const grass = new CurbsideBladeGrass({}, mask, 'phone', renderer, null, sky);
  const scene = new THREE.Scene();
  scene.add(grass.group, new THREE.DirectionalLight());
  const camera = new THREE.PerspectiveCamera();
  try {
    expect(grass.group.children).toHaveLength(4);
    for (const object of grass.group.children) {
      const material = (object as THREE.Mesh).material as THREE.MeshStandardNodeMaterial;
      expect(material).toBeInstanceOf(THREE.MeshStandardNodeMaterial);
      expect(material.envMap).toBe(sky);
      expect(material.envMapIntensity).toBe(CURBSIDE_SKYLIGHT);
      expect(material.roughness).toBe(1);
      expect(material.metalness).toBe(0);
      expect(material.positionNode).toBeTruthy();
      expect(material.vertexNode).toBeNull();
      const { vertex, fragment } = compileNodeMaterial(object, scene, camera, backend);
      expect(vertex).toContain('vGCov');
      expect(fragment).toContain('vGCov');
    }
  } finally {
    grass.dispose();
    sky.dispose();
  }
});
