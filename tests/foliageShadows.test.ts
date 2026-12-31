import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { buildBiomeSystem, buildBiomeTextureLibrary } from '../src/webgpu/foliage/hyperBiomes';
import { buildHyperForest, createHyperTreeMaterial } from '../src/webgpu/foliage/hyperTrees';
import { buildHyperTextureLibrary } from '../src/webgpu/foliage/hyperTextures';
import { buildHyperUndergrowth } from '../src/webgpu/foliage/hyperUndergrowth';
import { buildWind } from '../src/webgpu/foliage/wind';
import { buildNodeMaterial, compileNodeMaterial } from './fixtures/nodeShaders';

it('cuts the visible leaf and distance mask out of opaque shadows on both renderers', () => {
  const wind = buildWind();
  const tex = buildHyperTextureLibrary(64, 64);
  const biomeTex = buildBiomeTextureLibrary(64, 64);
  const p = { x: 0, y: 0, z: 0, scale: 1, scaleXZ: 1, scaleY: 1, rotY: 0, seed: 0.5 };
  const forest = buildHyperForest([{ ...p, species: 'oak' }], [], null as never, wind, tex);
  const biome = buildBiomeSystem({
    trees: [{ ...p, species: 'pine' }, { ...p, species: 'palm' }],
    sagebrush: [], agave: [], boulders: [], tropical: [p],
  }, wind, biomeTex);
  const under = buildHyperUndergrowth({
    shrubs: [p], hedges: [p], grass: [], tallGrass: [], flowers: [], groundcover: [], ferns: [],
  }, wind, tex);
  const oak = createHyperTreeMaterial('oak', tex);
  const scene = new THREE.Scene();
  scene.add(forest.group, biome.group, under.group);
  const camera = new THREE.PerspectiveCamera();
  try {
    expect(oak.material.maskShadowNode).toBeTruthy();
    expect(oak.material.maskShadowNode).toBe(oak.material.maskNode);
    for (const group of scene.children) {
      const casters = group.children.filter((child) => child.castShadow);
      expect(casters.length, group.name).toBeGreaterThan(0);
      for (const mesh of casters) {
        const mat = (mesh as THREE.Mesh).material as THREE.NodeMaterial;
        expect(mat.maskShadowNode, mat.name).toBeTruthy();
        expect(mat.maskShadowNode, mat.name).toBe(mat.maskNode);
      }
      // Exercise three's actual shadow override. r188 omits opaque colour nodes.
      const mesh = casters[0] as THREE.Mesh;
      for (const backend of ['wgsl', 'glsl'] as const) {
        const { builder } = buildNodeMaterial(mesh, scene, camera, backend);
        const renderer = builder.renderer as unknown as {
          _getShadowNodes(m: THREE.Material): Pick<THREE.NodeMaterial, 'colorNode' | 'positionNode'>;
        };
        const nodes = renderer._getShadowNodes(mesh.material as THREE.Material);
        const shadow = new THREE.MeshBasicNodeMaterial();
        shadow.colorNode = nodes.colorNode;
        shadow.positionNode = nodes.positionNode;
        const { fragment } = compileNodeMaterial(mesh, scene, camera, backend, shadow);
        expect(fragment).toContain('discard');
        expect(fragment).toMatch(/texture(SampleLevel|Lod)/);
        shadow.dispose();
      }
    }
  } finally {
    for (const part of [oak, forest, biome, under, tex, biomeTex]) part.dispose();
  }
});
