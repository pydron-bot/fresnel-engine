/**
 * CPU-side logic of the WebGPU/TSL modules (src/webgpu): world coupling, stream spline, quality presets,
 * octahedral impostor mapping, asset URLs and app info.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  createStreamSpline,
  createWorldQuery,
  noStream,
  holdShadows,
  NO_DEPTH,
  TRANSMISSIVE,
  RENDER_LAYERS,
} from '../src/webgpu/core/world';
import { DEFAULTS, GROUPS, PRESETS } from '../src/webgpu/core/features';
import { hemiOctDecode, hemiOctEncode } from '../src/webgpu/foliage/impostor';
import { gpuAssetBase, gpuAssetUrl, setGpuAssetBase } from '../src/webgpu/core/assets';
import { appInfo, setAppInfo } from '../src/webgpu/core/appInfo';
import { ENGINE_VERSION } from '../src/version';
import * as gpu from '../src/webgpu';
import { gpu as gpuNs } from '../src/index';

const RL_STREAM: [number, number, number, number][] = [
  [58, 7, 3.25, 1.05],
  [51, 13, 2.42, 1.25],
  [45, 13, 1.72, 1.4],
  [39, 18, 1.08, 1.55],
  [33, 23, 0.08, 1.75],
  [29.5, 27.5, -0.68, 2.15],
  [26.8, 31.2, -0.8, 2.95],
  [23.2, 36.2, -0.8, 4.3],
];

describe('WorldQuery', () => {
  it('defaults to a flat, empty world', () => {
    const w = createWorldQuery();
    expect(w.heightAt(123, -45)).toBe(0);
    expect(w.waterY).toBe(-1);
    expect(w.plaza.half).toBe(0);
    expect(w.stream.infoAt(0, 0).dist).toBe(Infinity);
    expect(w.stream.points.length).toBe(0);
  });

  it('keeps injected values and functions', () => {
    const heightAt = (x: number, z: number) => x * 0.1 + z;
    const w = createWorldQuery({ heightAt, waterY: 2, lake: { x: 1, z: 2, r: 3 }, plaza: { half: 4, top: 5 }, mud: { x: 6, z: 7, half: 8, y: 9 } });
    expect(w.heightAt(10, 1)).toBeCloseTo(2);
    expect(w.waterY).toBe(2);
    expect(w.lake).toEqual({ x: 1, z: 2, r: 3 });
    expect(w.plaza).toEqual({ half: 4, top: 5 });
    expect(w.mud.half).toBe(8);
  });

  it('accepts stream control points or a ready spline', () => {
    const fromPts = createWorldQuery({ stream: RL_STREAM, waterY: -0.8 });
    const spline = createStreamSpline(RL_STREAM, -0.8);
    const fromSpline = createWorldQuery({ stream: spline });
    expect(fromSpline.stream).toBe(spline);
    expect(fromPts.stream.infoAt(40, 18).dist).toBeCloseTo(spline.infoAt(40, 18).dist, 6);
  });

  it('exports the render-layer conventions', () => {
    expect(NO_DEPTH).toBe(1);
    expect(TRANSMISSIVE).toBe(2);
    expect(RENDER_LAYERS).toEqual({ NO_DEPTH: 1, TRANSMISSIVE: 2 });
  });

  it('holdShadows clears and restores shadow update flags', () => {
    const scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    sun.shadow.autoUpdate = true;
    sun.shadow.needsUpdate = true;
    scene.add(sun);
    const undo = holdShadows(scene);
    expect(sun.shadow.autoUpdate).toBe(false);
    expect(sun.shadow.needsUpdate).toBe(false);
    undo();
    expect(sun.shadow.autoUpdate).toBe(true);
    expect(sun.shadow.needsUpdate).toBe(true);
  });
});

describe('stream spline', () => {
  const s = createStreamSpline(RL_STREAM, -0.8);
  it('passes through its end control points', () => {
    const a = s.sample(0);
    const b = s.sample(1);
    expect(a.x).toBeCloseTo(58, 3);
    expect(a.z).toBeCloseTo(7, 3);
    expect(b.x).toBeCloseTo(23.2, 2);
    expect(b.z).toBeCloseTo(36.2, 2);
  });
  it('returns unit tangents and non-negative slope', () => {
    for (let t = 0; t <= 1; t += 0.05) {
      const p = s.sample(t);
      expect(Math.hypot(p.tx, p.tz)).toBeCloseTo(1, 5);
      expect(p.slope).toBeGreaterThanOrEqual(0);
    }
  });
  it('infoAt is ~0 on the centreline and grows away from it', () => {
    const p = s.sample(0.4);
    const on = s.infoAt(p.x, p.z);
    expect(on.dist).toBeLessThan(0.15);
    expect(on.t).toBeGreaterThan(0.3);
    expect(on.t).toBeLessThan(0.5);
    const off = s.infoAt(p.x - p.tz * 5, p.z + p.tx * 5);
    expect(off.dist).toBeGreaterThan(4.5);
    expect(off.dist).toBeLessThan(5.5);
  });
  it('degrades to noStream for fewer than two points', () => {
    expect(createStreamSpline([[0, 0, 0, 1]]).infoAt(0, 0).dist).toBe(Infinity);
    expect(noStream(3).infoAt(1, 1).waterY).toBe(3);
  });
});

describe('features: settings schema and quality presets', () => {
  const keys = new Set(GROUPS.flatMap((g) => g.controls.map((c) => c.key)));
  it('every default belongs to a control', () => {
    // `sky` is Render Lab's hidden master switch (no panel control; the atmosphere select drives it).
    for (const k of Object.keys(DEFAULTS)) if (k !== 'sky') expect(keys.has(k), k).toBe(true);
  });
  it('has the five tiers Phone → Ultra', () => {
    expect(Object.keys(PRESETS)).toEqual(['Phone', 'Low', 'Medium', 'High', 'Ultra']);
  });
  it('preset values are valid for their controls', () => {
    const byKey = new Map(GROUPS.flatMap((g) => g.controls.map((c) => [c.key, c] as const)));
    for (const [name, preset] of Object.entries(PRESETS)) {
      for (const [k, v] of Object.entries(preset)) {
        const c = byKey.get(k);
        expect(c, `${name}.${k}`).toBeDefined();
        if (!c) continue;
        if (c.kind === 'toggle') expect(typeof v, `${name}.${k}`).toBe('boolean');
        if (c.kind === 'select') expect(c.options, `${name}.${k}`).toContain(v);
        if (c.kind === 'slider') {
          expect(typeof v).toBe('number');
          expect(v as number).toBeGreaterThanOrEqual(c.min ?? -Infinity);
          expect(v as number).toBeLessThanOrEqual(c.max ?? Infinity);
        }
      }
    }
  });
  it('tiers get monotonically richer in grass density', () => {
    const g = ['Phone', 'Low', 'Medium', 'High', 'Ultra'].map((p) => Number(PRESETS[p].grass ?? DEFAULTS.grass));
    for (let i = 1; i < g.length; i++) expect(g[i]).toBeGreaterThanOrEqual(g[i - 1]);
  });
  it('every control documents what it is and what it costs', () => {
    for (const g of GROUPS) for (const c of g.controls) {
      if (c.kind === 'action') continue;
      expect(c.what?.length ?? 0, c.key).toBeGreaterThan(10);
      expect(['free', 'low', 'medium', 'high', 'very high', undefined]).toContain(c.cost);
    }
  });
});

describe('hemi-octahedral impostor mapping', () => {
  it('encode ∘ decode is the identity on the upper hemisphere', () => {
    const d = new THREE.Vector3();
    for (let i = 0; i <= 10; i++) {
      for (let j = 0; j <= 10; j++) {
        const u = i / 10, v = j / 10;
        hemiOctDecode(u, v, d);
        expect(d.length()).toBeCloseTo(1, 6);
        expect(d.y).toBeGreaterThanOrEqual(0);
        // Only the inner diamond (|ox| + |oz| ≤ 1 after rotation) maps 1:1; it covers the whole hemisphere.
        const ox = u * 2 - 1, oz = v * 2 - 1;
        if (Math.abs((ox + oz) / 2) + Math.abs((ox - oz) / 2) > 1) continue;
        const e = hemiOctEncode(d.x, d.y, d.z);
        expect(e.x).toBeCloseTo(u, 5);
        expect(e.y).toBeCloseTo(v, 5);
      }
    }
  });
  it('zenith maps to the atlas centre', () => {
    const e = hemiOctEncode(0, 1, 0);
    expect(e.x).toBeCloseTo(0.5);
    expect(e.y).toBeCloseTo(0.5);
  });
});

describe('assets and app info', () => {
  it('resolves asset URLs against a configurable base', () => {
    const prev = gpuAssetBase();
    setGpuAssetBase('https://cdn.example.com/rl');
    expect(gpuAssetUrl('textures/a.webp')).toBe('https://cdn.example.com/rl/textures/a.webp');
    expect(gpuAssetUrl('basis/', 'https://x.test/assets/')).toBe('https://x.test/assets/basis/');
    setGpuAssetBase(prev);
  });
  it('stamps the engine version by default', () => {
    expect(appInfo().version).toBe(ENGINE_VERSION);
    setAppInfo({ name: 'Game' });
    expect(appInfo().name).toBe('Game');
    setAppInfo({ name: 'Fresnel Engine' });
  });
});

describe('barrels', () => {
  it('src/webgpu exports the public API and src/index exposes it as `gpu`', () => {
    for (const k of ['createGpuRenderer', 'createWorldQuery', 'buildPost', 'buildCrestWater', 'buildForest', 'buildGiSystem', 'buildTriangleBvh', 'PRESETS', 'installGpuLeakWorkarounds']) {
      expect((gpu as Record<string, unknown>)[k], k).toBeDefined();
      expect((gpuNs as Record<string, unknown>)[k], k).toBe((gpu as Record<string, unknown>)[k]);
    }
  });
});
