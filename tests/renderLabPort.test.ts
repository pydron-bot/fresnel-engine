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
  computeCascadeSplits,
  CascadedShadowMaps,
  VsmPageTable,
  CLUSTERED_LIGHTS_GLSL,
  ClusteredLightGrid,
  AREA_LIGHTS_GLSL,
  AreaLightSystem,
  evaluateShL2,
  chebyshevVisibility,
  IrradianceProbeGrid,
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

describe('Fresnel Engine v3.5.0 — CSM/VSM Shadows, Clustered Lights, Area Lights & SH L2 GI', () => {
  it('computes monotonically increasing PSSM cascade splits and snaps CSM light frustums', () => {
    const splits = computeCascadeSplits(0.2, 200, 4, 0.65);
    expect(splits).toHaveLength(4);
    for (let i = 1; i < splits.length; i++) {
      expect(splits[i]).toBeGreaterThan(splits[i - 1]);
    }
    expect(splits[3]).toBeCloseTo(200, 3);

    const scene = new THREE.Scene();
    const csm = new CascadedShadowMaps(scene, { cascades: 4, mapSize: 512, staggerFar: true });
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.2, 200);
    cam.position.set(10, 5, 10);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();

    // Frame 1: cascades 0 & 1 update; cascade 2 & 3 staggered off
    csm.update(cam, new THREE.Vector3(0.4, 0.8, 0.3));
    expect(csm.lights[0].shadow.autoUpdate).toBe(true);
    expect(csm.lights[2].shadow.autoUpdate).toBe(false);
    // Frame 4: cascade 2 & 3 both update
    csm.update(cam, new THREE.Vector3(0.4, 0.8, 0.3));
    csm.update(cam, new THREE.Vector3(0.4, 0.8, 0.3));
    csm.update(cam, new THREE.Vector3(0.4, 0.8, 0.3));
    expect(csm.lights[2].shadow.autoUpdate).toBe(true);
    expect(csm.lights[3].shadow.autoUpdate).toBe(true);
    csm.dispose();
    expect(csm.lights).toHaveLength(0);
  });

  it('enforces VsmPageTable dirty page budgets and LRU eviction', () => {
    const vsm = new VsmPageTable({ maxPhysicalPages: 16, clipLevels: 4 });
    for (let i = 0; i < 20; i++) {
      vsm.beginFrame();
      vsm.requestPage(0, i, 0);
    }
    expect(vsm.residentCount).toBe(16);
    const batch1 = vsm.consumeDirtyPages(6);
    expect(batch1).toHaveLength(6);
    const batch2 = vsm.consumeDirtyPages(20);
    expect(batch2).toHaveLength(10);
    expect(vsm.consumeDirtyPages(4)).toHaveLength(0);
    vsm.invalidateAll();
    expect(vsm.consumeDirtyPages(20)).toHaveLength(16);
  });

  it('bins local lights in ClusteredLightGrid and packs AreaLightSystem uniforms', () => {
    expect(CLUSTERED_LIGHTS_GLSL).toContain('feEvalClusteredLights');
    expect(AREA_LIGHTS_GLSL).toContain('feEvalAreaLights');

    const grid = new ClusteredLightGrid({ nx: 4, ny: 4, nz: 4 });
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 100);
    cam.position.set(0, 2, 10);
    cam.lookAt(0, 2, 0);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    for (let i = 0; i < 12; i++) {
      grid.addLight((i - 6) * 0.8, 2, 2, 0xffaa44, 3.0, 10);
    }
    const binned = grid.update(cam);
    expect(binned).toBe(12);
    expect(grid.uLightCount.value).toBe(12);
    grid.dispose();

    const areas = new AreaLightSystem();
    areas.addSphereLight(2, 4, 1, 0x88ccff, 1.2, 5.0);
    expect(areas.uCount.value).toBe(1);
    expect(areas.uPosRad.value[0].w).toBeCloseTo(1.2, 5);
  });

  it('evaluates SH L2 probes and Chebyshev leak suppression accurately', () => {
    // Unoccluded point (dist <= meanDist) has full visibility = 1.0
    expect(chebyshevVisibility(3, 5, 26)).toBe(1.0);
    // Point far behind an occluder (dist >> meanDist, low variance) is strongly attenuated
    expect(chebyshevVisibility(10, 3, 9.1)).toBeLessThan(0.1);

    const probes = new IrradianceProbeGrid({ nx: 3, ny: 2, nz: 3 });
    probes.bakeProcedural(
      new THREE.Color(0.3, 0.55, 0.95),
      new THREE.Color(0.2, 0.15, 0.1),
      new THREE.Vector3(0.4, 0.8, 0.2),
      new THREE.Color(1.0, 0.92, 0.78),
    );
    const upLit = probes.sample(new THREE.Vector3(0, 4, 0), new THREE.Vector3(0, 1, 0));
    const downLit = probes.sample(new THREE.Vector3(0, 4, 0), new THREE.Vector3(0, -1, 0));
    // Upward-facing normal receives brighter sky/sun irradiance than downward-facing normal
    expect(upLit.b).toBeGreaterThan(downLit.b);
    const directSh = evaluateShL2(probes.probes[0].sh, 0, 1, 0);
    expect(directSh.r).toBeGreaterThan(0);
  });
});
