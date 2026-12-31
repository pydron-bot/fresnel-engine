import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { curbsideFill } from '../examples/curbside-city/curbsideLook';
import { buildNodeMaterial } from './fixtures/nodeShaders';

it.each(['wgsl', 'glsl'] as const)('keeps the fill diffuse on wet asphalt without changing other scenes (%s)', (backend) => {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.18 });
  const road = new THREE.Mesh(new THREE.PlaneGeometry(), material);
  const camera = new THREE.PerspectiveCamera();
  function compile(local: boolean) {
    const scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight(0x709ad0, 0x292e34, 1.4);
    const ambient = new THREE.AmbientLight(0x7088b8, 0.1);
    if (local) curbsideFill(hemi, ambient);
    scene.add(road, hemi, ambient);
    return buildNodeMaterial(road, scene, camera, backend, { lights: [hemi, ambient] }).fragment;
  }
  try {
    const local = compile(true);
    const original = compile(false);
    // With no environment or key light, each contribution here must come from one of the fills.
    const diffuse = /\birradiance\s*=\s*\(\s*irradiance\s*\+/g;
    const reflected = /\bradiance\s*=\s*\(\s*radiance\s*\+/g;
    expect(local.match(diffuse)).toHaveLength(2);
    expect(local).not.toMatch(reflected);
    expect(original.match(diffuse)).toHaveLength(2);
    expect(original.match(reflected)).toHaveLength(2);
  } finally {
    material.dispose();
    road.geometry.dispose();
  }
});
