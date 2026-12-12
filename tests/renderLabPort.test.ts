import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  POM_GLSL,
  INTERIOR_MAPPING_GLSL,
  ADVANCED_BRDF_GLSL,
  applyPomMaterial,
  applyInteriorMapping,
  applyAdvancedBrdf,
  octahedralHemiEncode,
  octahedralHemiDecode,
  QuadtreeTerrain,
  TerrainVirtualTexture,
} from '../src/index';

describe('Fresnel Engine v3.4.0 — Render Lab Materials, Octahedral Impostors & Quadtree Terrain VT', () => {
  it('injects POM, Interior Mapping, and Multi-Scatter/Thin-Film/Charlie/Burley BRDFs cleanly', () => {
    expect(POM_GLSL).toContain('feParallaxOcclusion');
    expect(POM_GLSL).toContain('fePomSelfShadow');
    expect(INTERIOR_MAPPING_GLSL).toContain('feInteriorRoomSample');
    expect(ADVANCED_BRDF_GLSL).toContain('feThinFilmEval');
    expect(ADVANCED_BRDF_GLSL).toContain('feCharlieSheen');
    expect(ADVANCED_BRDF_GLSL).toContain('feBurleySss');

    const dummyTex = new THREE.DataTexture(new Uint8Array(16), 2, 2);
    const m1 = new THREE.MeshStandardMaterial();
    const pom = applyPomMaterial(m1, dummyTex, { heightScale: 0.05, maxSteps: 10 });
    expect(pom.uHeightScale.value).toBeCloseTo(0.05, 5);

    const m2 = new THREE.MeshStandardMaterial();
    const intr = applyInteriorMapping(m2, { roomsPerTile: 8, roomDepth: 0.8 });
    expect(intr.uRoomDepth.value).toBeCloseTo(0.8, 5);

    const m3 = new THREE.MeshStandardMaterial();
    const brdf = applyAdvancedBrdf(m3, { thinFilmStrength: 0.8, charlieSheen: 0.5, burleySss: 0.6 });
    expect(brdf.uThinFilmThickness.value).toBe(420);
  });

  it('round-trips octahedral upper-hemisphere encode/decode accurately', () => {
    const samples = [
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(1, 0.4, 0).normalize(),
      new THREE.Vector3(-0.6, 0.5, 0.6).normalize(),
      new THREE.Vector3(0.2, 0.8, -0.5).normalize(),
    ];
    for (const d of samples) {
      const [u, v] = octahedralHemiEncode(d.x, d.y, d.z);
      const back = octahedralHemiDecode(u, v);
      expect(back.dot(d)).toBeGreaterThan(0.999);
    }
  });

  it('subdivides QuadtreeTerrain densely near camera and evicts LRU pages in TerrainVirtualTexture', () => {
    const scene = new THREE.Scene();
    const qt = new QuadtreeTerrain(scene, {
      worldSize: 256,
      maxDepth: 4,
      patchGrid: 8,
      heightAt: (x, z) => Math.sin(x * 0.05) * Math.cos(z * 0.05) * 4,
    });
    const leaves = qt.selectLeaves(10, 8, 12);
    expect(leaves.length).toBeGreaterThan(10);
    // Near patches must be smaller (higher detail) than far patches
    const minSize = Math.min(...leaves.map((l) => l.size));
    const maxSize = Math.max(...leaves.map((l) => l.size));
    expect(minSize).toBeLessThan(maxSize);
    expect(qt.update(new THREE.Vector3(10, 8, 12))).toBe(leaves.length);
    qt.dispose();

    const vt = new TerrainVirtualTexture({ gridPages: 8, atlasPages: 2, tileSize: 16 });
    // 2×2 atlas = 4 slots; requesting 6 pages triggers clean LRU eviction keeping residentPages === 4
    for (let i = 0; i < 6; i++) {
      vt.requestPage(i, 0, () => [100 + i * 10, 120, 80]);
    }
    expect(vt.residentPages).toBe(4);
    vt.dispose();
  });
});
