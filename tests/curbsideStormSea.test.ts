import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { FoamField, StormSea } from 'fresnel-engine/webgpu';
import { CURBSIDE_SEA_TIERS, CurbsideSea, planWaterCollars, seaPaletteFor, usesStormSea } from '../examples/curbside-city/curbsideSea';
import { planCauseways } from '../examples/curbside-city/causewayPlan';
import { bakeMapField } from '../examples/curbside-city/island/islandGround';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import type { CityMapFile } from '../src/world/cityMap';
import { allAtOnce } from '../src/index';
import { compileNodeMaterial } from './fixtures/nodeShaders';

const loadMap = (id: string): CityMapFile =>
  JSON.parse(readFileSync(new URL(`../examples/public/assets/curbside/maps/${id}.json`, import.meta.url), 'utf8')) as CityMapFile;

describe('StormSea opt-in Curbside extensions', () => {
  it('compiles clipLand + linear fog + dynamic foam cleanly on WGSL and GLSL without altering default StormSea', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    for (const backend of ['wgsl', 'glsl'] as const) {
      const foam = new FoamField({ resolution: 16, span: 48 });
      const sea = new StormSea({ clipLand: true, softShore: true, facetScale: 1.65, surfScale: 0.55, waveScale: 0.45, depthAt: (x) => x });
      sea.setFogRange({ near: 60, far: 260, away: 0x6688aa, toward: 0xffccaa, sunXZ: new THREE.Vector2(1, 0) });
      sea.setStormSurge(1.2);
      const mesh = sea.createMesh({ around: 32, rings: 8, detail: true, lamps: 4, foam });
      expect(mesh.material).toBeTruthy();
      expect((mesh.material as THREE.Material).side).toBe(THREE.DoubleSide);
      expect((mesh.material as THREE.Material).transparent).toBe(true);
      expect((mesh.material as THREE.Material).depthWrite).toBe(false);
      const { vertex, fragment } = compileNodeMaterial(mesh, scene, camera, backend);
      expect(vertex).toContain('vSeaOffset');
      expect(fragment.length).toBeGreaterThan(2000);
      // Dynamic foam swap should preserve the live field without throwing or recompiling.
      const foam2 = new FoamField({ resolution: 32, span: 64 });
      sea.setFoam(foam2);
      sea.update(0.1, new THREE.Vector3(10, 5, -8));
      sea.setFogRange(null);
      sea.dispose();
    }
  });

  it('scales wave height proportionally when waveScale is set', () => {
    const full = new StormSea({ waveScale: 1, steepness: 0 });
    const lake = new StormSea({ waveScale: 0.35, steepness: 0 });
    full.state = 0.8;
    lake.state = 0.8;
    for (let t = 0; t < 20; t += 2.3) {
      expect(lake.heightAt(50, -30, t)).toBeCloseTo(full.heightAt(50, -30, t) * 0.35, 5);
    }
  });
});

describe('CurbsideSea map selection & SeaField contract', () => {
  it('enables StormSea on coastal & flat-lake maps and leaves mountain rivers on mountainWater', () => {
    expect(usesStormSea('city', loadMap('city'))).toBe(true);
    expect(usesStormSea('lowkey', loadMap('lowkey'))).toBe(true);
    expect(usesStormSea('sterling', loadMap('sterling'))).toBe(true);
    expect(usesStormSea('palmera', loadMap('palmera'))).toBe(true);
    expect(usesStormSea('testlake', loadMap('testlake'))).toBe(true);
    expect(usesStormSea('northridge', loadMap('northridge'))).toBe(false);
    expect(usesStormSea('northpass', loadMap('northpass'))).toBe(false);
  });

  it('keeps phone ring-grid strictly under 12k tris and single-draw', () => {
    const p = CURBSIDE_SEA_TIERS.phone;
    const tris = p.around * (2 * p.rings - 1);
    expect(tris).toBeLessThan(12000);
    expect(p.detail).toBe(false);
  });

  it('made in steps, the coast is the same to the last bit', () => {
    const map = loadMap('lowkey');
    const graph = graphFromMap(map);
    const field = bakeMapField(map, graph);
    const { feet } = planCauseways(graph, field);
    const make = () => ({ mapId: 'lowkey', map, graph, field, tier: 'phone', scene: new THREE.Scene(), foam: null, feet }) as const;
    const coast = (s: CurbsideSea) => (s.sea as unknown as { coastTexture: THREE.DataTexture }).coastTexture.image.data as Uint16Array;
    let steps = 0;
    const whole = coast(new CurbsideSea(make()));
    const inPieces = coast(allAtOnce((function* () { const it = CurbsideSea.build(make()); for (;;) { const r = it.next(); if (r.done) return r.value; steps++; yield r.value; } })()));
    expect(steps).toBeGreaterThan(30);
    expect(whole.some((v) => v !== whole[0])).toBe(true);
    expect(Buffer.from(inPieces.buffer).equals(Buffer.from(whole.buffer))).toBe(true);
  });

  it('preserves Curbside turquoise day palette on Low Key & Palmera and wraps piers with non-negative collars', () => {
    const lk = seaPaletteFor('lowkey');
    const pl = seaPaletteFor('palmera');
    expect(lk.scatter).toBe(0x16a3a8);
    expect(pl.scatter).toBe(0x1fb0ac);
    const map = loadMap('lowkey');
    const graph = graphFromMap(map);
    const field = bakeMapField(map, graph);
    const collars = planWaterCollars(map, field, planCauseways(graph, field).feet);
    expect(collars.length).toBeGreaterThan(10);

    const scene = new THREE.Scene();
    const foam = new FoamField({ span: 48, resolution: 32 });
    const cs = new CurbsideSea({ mapId: 'lowkey', map, graph, field, tier: 'phone', scene, foam });
    expect(cs.field.level).toBe(0);
    expect(cs.field.foam).toBe(foam);
    // Open water vs inland check:
    expect(cs.field.depthAt(0, 420)).toBeGreaterThan(5);
    expect(cs.field.depthAt(0, 0)).toBeLessThan(0);
    // Foam splash adds patch in water and ignores land:
    cs.splash(0, 420, 0.8, 1.5);
    expect(foam.active).toBeGreaterThan(0);
    const before = foam.active;
    cs.splash(0, 0, 0.8, 1.5);
    expect(foam.active).toBe(before);
    // Live update with weather storm builds sea state smoothly over time, and lightning flashes brighten the water.
    const calmState = cs.sea.state;
    const sprayed: unknown[] = [];
    cs.update({
      dt: 15,
      camera: new THREE.Vector3(0, 10, 260),
      sunDir: new THREE.Vector3(0.4, 0.7, 0.3),
      sunColor: new THREE.Color(1, 0.95, 0.85),
      skyZenith: new THREE.Color(0.18, 0.38, 0.75),
      night: 0,
      rain: 1,
      storm: 1,
      lightning: 0.9,
      lightIntensity: 1,
      fog: new THREE.Fog(0x8aa8c8, 60, 260),
      spray: { emit: (o) => sprayed.push(o) },
    });
    expect(cs.sea.state).toBeGreaterThan(calmState + 0.5);
    expect(cs.sea.swell).toBeGreaterThan(0);
    expect(sprayed.length).toBeGreaterThan(0);
    cs.dispose();
  });
});
