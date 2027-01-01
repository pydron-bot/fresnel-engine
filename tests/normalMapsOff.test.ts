import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { applyStreetMaterials } from '../examples/curbside-city/streetMaterials';
import { CAR_FINISH, finishCar } from '../src/assets/carFinish';
import { CarPartMaterial } from '../src/assets/carShading';
import { fx } from '../src/webgpu/core/shaderfx';
import { uniform } from 'three/tsl';

describe('Job 324 normal maps stay strictly off by default', () => {
  it('game.ts only loads street normal maps when ?normalMaps=1 is explicitly set', () => {
    const src = readFileSync('examples/curbside-city/game.ts', 'utf8');
    expect(src).toContain("const useNormalMaps = urlParams.get('normalMaps') === '1';");
    expect(src).toMatch(/useNormalMaps\s*\?\s*timer\.span\('asset: street normals',\s*loadStreetNormals\(/);
    expect(src).toContain(': Promise.resolve(null);');
  });

  it('finishCar adds no cnorm shader variant when coatNormal is omitted', () => {
    const m = new CarPartMaterial({ color: 0x3b82f6, roughness: 0.35 });
    m.name = 'fe-single-car-test';
    finishCar(m, { night: uniform(0), skyTint: uniform(new THREE.Color(0xffffff)) });
    const f = fx(m).features().find((x) => x.id === CAR_FINISH);
    const shape = typeof f?.shape === 'function' ? (f.shape() ?? '') : (f?.shape ?? '');
    expect(shape).not.toContain('cnorm');
  });

  it('applyStreetMaterials adds no normal-map shader or texture when normals option is omitted', () => {
    const root = new THREE.Group();
    const walkMat = new THREE.MeshStandardNodeMaterial();
    walkMat.name = 'curbside-paving-walks';
    const wallMat = new THREE.MeshStandardNodeMaterial();
    wallMat.name = 'curbside-island-walls';
    root.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), walkMat));
    root.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), wallMat));

    applyStreetMaterials(root, {}, { tier: 'phone' });
    expect(walkMat.normalMap).toBeNull();
    expect(wallMat.normalMap).toBeNull();
    const wallIds = fx(wallMat).ids();
    expect(wallIds).not.toContain('island-wood-normal');
  });
});
