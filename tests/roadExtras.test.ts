import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  computeRoadHeat,
  createHeadlightScatterUniforms,
  createRoadShimmerUniforms,
  evalDryingThresholdCpu,
  evalHeadlightScatterCpu,
  evalPatchyWetnessCpu,
  HEADLIGHT_SCATTER_MAX_RGB,
  hotRoadShimmerCpu,
  hotRoadShimmerNode,
  patchyWetnessNode,
  wetGround,
  fx,
  type HeadlightScatterCone,
} from '../src/webgpu';
import { ParticleSystem, WeatherSystem } from '../src/index';
import { pavingMaterials } from '../examples/curbside-city/island/islandPaving';
import { islandEnv } from '../examples/curbside-city/island/ubTsl';
import { compileNodeMaterial } from './fixtures/nodeShaders';

describe('Job 279 road extras', () => {
  describe('hot road shimmer', () => {
    it('activates only on warm, dry, snow-free daylight', () => {
      expect(computeRoadHeat({ sunY: 0.85, rain: 0, snow: 0, wetness: 0 })).toBeGreaterThan(0.95);
      expect(computeRoadHeat({ sunY: 0.1, rain: 0, snow: 0, wetness: 0 })).toBe(0);
      expect(computeRoadHeat({ sunY: -0.2, rain: 0, snow: 0, wetness: 0 })).toBe(0);
      expect(computeRoadHeat({ sunY: 0.85, rain: 0.3, snow: 0, wetness: 0 })).toBe(0);
      expect(computeRoadHeat({ sunY: 0.85, rain: 0, snow: 0.25, wetness: 0 })).toBe(0);
      expect(computeRoadHeat({ sunY: 0.85, rain: 0, snow: 0, wetness: 0.5 })).toBe(0);
      expect(computeRoadHeat({ sunY: 0.85, rain: 0, snow: 0, wetness: 0, enabled: false })).toBe(0);
    });

    it('shimmers far down the road from a chase camera, fades before arrival, and hides overhead', () => {
      const far = hotRoadShimmerCpu({ worldX: 0, worldY: 0, worldZ: -75, camX: 0, camY: 3.2, camZ: 0, time: 1.5, heat: 1 });
      const close = hotRoadShimmerCpu({ worldX: 0, worldY: 0, worldZ: -12, camX: 0, camY: 3.2, camZ: 0, time: 1.5, heat: 1 });
      const horizon = hotRoadShimmerCpu({ worldX: 0, worldY: 0, worldZ: -260, camX: 0, camY: 3.2, camZ: 0, time: 1.5, heat: 1 });
      const overhead = hotRoadShimmerCpu({ worldX: 0, worldY: 0, worldZ: -75, camX: 0, camY: 38, camZ: 0, time: 1.5, heat: 1 });
      const wall = hotRoadShimmerCpu({ worldX: 0, worldY: 0, worldZ: -75, camX: 0, camY: 3.2, camZ: 0, time: 1.5, heat: 1, normalY: 0 });
      expect(far).toBeGreaterThan(0.25);
      expect(close).toBe(0);
      expect(horizon).toBe(0);
      expect(overhead).toBe(0);
      expect(wall).toBe(0);
    });

    it('builds a TSL node and updates uniforms without reallocating', () => {
      const u = createRoadShimmerUniforms();
      const s = hotRoadShimmerNode(new THREE.Vector3(0, 0, -60) as never, new THREE.Vector3(0, 3, 0) as never, u);
      expect(s.amount).toBeTruthy();
      expect(s.color).toBeTruthy();
      u.update(2.5, 0.8, 0.7, 0.8, 0.9);
      expect(u.uHeat.value).toBeCloseTo(0.8);
      expect(u.uTime.value).toBeCloseTo(2.5);
    });
  });

  describe('patchy road drying', () => {
    it('dries tire tracks first, then open road, shade, gutters, and puddles last', () => {
      const tire = evalDryingThresholdCpu({ tire: 1 });
      const openRoad = evalDryingThresholdCpu({});
      const shade = evalDryingThresholdCpu({ shade: 1 });
      const gutter = evalDryingThresholdCpu({ gutter: 1 });
      const puddle = evalDryingThresholdCpu({ puddle: 1 });
      expect(tire).toBeGreaterThan(openRoad);
      expect(openRoad).toBeGreaterThan(shade);
      expect(shade).toBeGreaterThan(gutter);
      expect(gutter).toBeGreaterThan(puddle);

      for (const w of [0.25, 0.45, 0.62, 0.8]) {
        const wt = evalPatchyWetnessCpu(w, { tire: 1 });
        const wr = evalPatchyWetnessCpu(w, {});
        const ws = evalPatchyWetnessCpu(w, { shade: 1 });
        const wg = evalPatchyWetnessCpu(w, { gutter: 1 });
        const wp = evalPatchyWetnessCpu(w, { puddle: 1 });
        expect(wt).toBeLessThanOrEqual(wr);
        expect(wr).toBeLessThanOrEqual(ws);
        expect(ws).toBeLessThanOrEqual(wg);
        expect(wg).toBeLessThanOrEqual(wp);
      }
      expect(evalPatchyWetnessCpu(0, { puddle: 1 })).toBe(0);
      expect(evalPatchyWetnessCpu(1, { tire: 1 })).toBe(1);
    });

    it('reverses identically when wetting vs drying and integrates with wetGround', () => {
      const places = [{ tire: 1 }, {}, { shade: 1 }, { gutter: 1 }, { puddle: 1 }];
      for (const p of places) {
        const drying = [1, 0.75, 0.5, 0.25, 0].map((w) => evalPatchyWetnessCpu(w, p));
        const wetting = [0, 0.25, 0.5, 0.75, 1].map((w) => evalPatchyWetnessCpu(w, p)).reverse();
        expect(drying).toEqual(wetting);
      }
      expect(patchyWetnessNode(0.5)).toBeTruthy();
      const mat = new THREE.MeshStandardNodeMaterial();
      const g = wetGround({ patchy: true, ripples: 1 });
      expect(g.localWet).toBeTruthy();
      fx(mat).add(g.feature);
      const rev = mat.version;
      g.update(5, 0.5, 0.8);
      expect(mat.version).toBe(rev);
      fx(mat).remove(g.feature.id);
      mat.dispose();
    });
  });

  describe('headlight-lit rain and dust', () => {
    const cone = (x: number, strength = 1.2): HeadlightScatterCone => ({
      x, y: 0.75, z: 0, dx: 0, dy: 0, dz: 1, range: 40, cosOuter: Math.cos(0.45), r: 1, g: 0.92, b: 0.75, strength,
    });

    it('brightens points inside a cone, respects maxCones, and soft-clamps against whiteout', () => {
      const inside = evalHeadlightScatterCpu(0, 0.8, 12, [cone(0)], 1, 0);
      const outside = evalHeadlightScatterCpu(25, 0.8, 12, [cone(0)], 1, 0);
      const behind = evalHeadlightScatterCpu(0, 0.8, -10, [cone(0)], 1, 0);
      expect(inside.boost).toBeGreaterThan(0.25);
      expect(outside.boost).toBe(0);
      expect(behind.boost).toBe(0);

      // 3rd cone ignored when capped at 2 (phone default).
      const capped = evalHeadlightScatterCpu(10, 0.8, 12, [cone(-100), cone(-80), cone(10)], 1, 0, 2);
      expect(capped.boost).toBe(0);

      // Overlapping ultra-bright cones + dense fog never blow out past max cap, and fog dials scatter down.
      const clearOverlap = evalHeadlightScatterCpu(0, 0.8, 6, [cone(0, 5), cone(0, 5)], 2, 0);
      const foggyOverlap = evalHeadlightScatterCpu(0, 0.8, 6, [cone(0, 5), cone(0, 5)], 2, 1.0);
      expect(clearOverlap.r).toBeLessThanOrEqual(HEADLIGHT_SCATTER_MAX_RGB);
      expect(clearOverlap.boost).toBeLessThanOrEqual(1);
      expect(foggyOverlap.r).toBeLessThan(clearOverlap.r);
    });

    it('wires into ParticleSystem without extra meshes or draws', () => {
      const scene = new THREE.Scene();
      const particles = new ParticleSystem(scene, 32, 8, { headlightCones: 2 });
      expect(scene.children.length).toBe(2); // soft smoke/dust, additive glow
      particles.setHeadlightCones([cone(0)], { gain: 0.9, fog: 0.2 });
      particles.setHeadlightCones([], { gain: 0 });
      const u = createHeadlightScatterUniforms(2);
      u.setCones([cone(0), cone(2), cone(4)], { gain: 1, fog: 0 });
      expect(u.uGain.value).toBe(1);
      particles.dispose();
    });

    it('wires into WeatherSystem behind opt-in headlightCones without changing default layout', () => {
      const scene = new THREE.Scene();
      const defaultWeather = new WeatherSystem(scene, 64, 16);
      expect(defaultWeather.hasHeadlightCones).toBe(false);
      const beamWeather = new WeatherSystem(scene, 64, 16, { headlightCones: 2 });
      expect(beamWeather.hasHeadlightCones).toBe(true);
      beamWeather.setHeadlightCones([cone(0)], { gain: 1.4, fog: 0.1 });
      beamWeather.setHeadlightCones([], { gain: 0 });
      // Default weather stays a safe no-op.
      defaultWeather.setHeadlightCones([cone(0)], { gain: 1.4, fog: 0.1 });
      defaultWeather.rainMesh.geometry.dispose();
      beamWeather.rainMesh.geometry.dispose();
    });
  });

  describe('Job 384 — zero shader-graph nodes when ?shimmer is off', () => {
    it('compiles WGSL without roadHeat, roadShimmerOn, miragePos, or mirageCol when off', () => {
      const named = [
        [islandEnv.roadHeat, 'j384_roadHeat'],
        [islandEnv.roadShimmerOn, 'j384_roadShimmerOn'],
        [islandEnv.miragePos[0], 'j384_miragePos0'],
        [islandEnv.miragePos[1], 'j384_miragePos1'],
        [islandEnv.mirageCol[0], 'j384_mirageCol0'],
        [islandEnv.mirageCol[1], 'j384_mirageCol1'],
      ] as const;
      const savedNames = named.map(([u]) => u.name);
      const prev = islandEnv.roadShimmerOn.value;
      const compile = (mat: THREE.Material): string => {
        const g = new THREE.BoxGeometry();
        for (const attr of ['aSurf', 'aMarks', 'aStops', 'aKind', 'aRoad']) {
          g.setAttribute(attr, new THREE.BufferAttribute(new Float32Array(24 * 4), 4));
        }
        const out = compileNodeMaterial(new THREE.Mesh(g, mat), new THREE.Scene(), new THREE.PerspectiveCamera(), 'wgsl');
        return `${out.vertex}\n${out.fragment}`;
      };
      try {
        named.forEach(([u, tag]) => { u.name = tag; });
        islandEnv.roadShimmerOn.value = 0;
        const offMats = pavingMaterials({ city: true, country: false, zones: null, glyph: () => [0, 0, 0, 0, 0, 0, 0], hasMedian: true });
        for (const m of offMats) {
          const wgsl = compile(m);
          for (const [, tag] of named) expect(wgsl).not.toContain(tag);
        }

        islandEnv.roadShimmerOn.value = 1;
        const onMats = pavingMaterials({ city: true, country: false, zones: null, glyph: () => [0, 0, 0, 0, 0, 0, 0], hasMedian: true });
        // Ground/walks (`onMats[0]`) still never reads shimmer uniforms; roads (`onMats[1]`) does.
        const walksWgsl = compile(onMats[0]);
        for (const [, tag] of named) expect(walksWgsl).not.toContain(tag);
        const roadsWgsl = compile(onMats[1]);
        expect(roadsWgsl).toContain('j384_roadHeat');
        expect(roadsWgsl).toContain('j384_miragePos0');
        expect(roadsWgsl).toContain('j384_mirageCol0');
      } finally {
        named.forEach(([u], i) => { u.name = savedNames[i]; });
        islandEnv.roadShimmerOn.value = prev;
      }
    });
  });
});
