/**
 * Fixes from the 6.1.0 engine audit re-check (docs/archive/engine/ENGINE_REVIEW_STATUS.md), one describe per finding.
 */
import { describe, expect, it } from 'vitest';
import { FrameOverrides } from '../src/webgpu/game/frameOverrides';

describe('B1 GamePipeline.render extra holds for one frame (FrameOverrides)', () => {
  interface F { fogMul?: number; underwater?: number; time: number }
  it('applies extra for the frame and restores the previous values after', () => {
    const f: F = { time: 1, fogMul: 1 };
    const o = new FrameOverrides<F>();
    o.apply(f, { underwater: 0.8, fogMul: 0.5 });
    expect(f.underwater).toBe(0.8);
    expect(f.fogMul).toBe(0.5);
    o.restore(f);
    expect(f.underwater).toBeUndefined();
    expect(f.fogMul).toBe(1);
    expect(f.time).toBe(1);
  });
  it('is a no-op without extra and restores cleanly across many frames', () => {
    const f: F = { time: 0, fogMul: 2 };
    const o = new FrameOverrides<F>();
    for (let i = 0; i < 100; i++) {
      o.apply(f, i % 2 ? { fogMul: i } : undefined);
      o.restore(f);
    }
    expect(f.fogMul).toBe(2);
  });
});

describe('A1 clouds.update: palette tints are module constants (no per-frame Color allocation)', () => {
  it('golden-hour and night palettes match the pre-change values and repeat exactly', async () => {
    const THREE = await import('three/webgpu');
    const { buildCloudSystem } = await import('../src/webgpu/sky/clouds');
    const c = buildCloudSystem(new THREE.Scene());
    c.quality.lightMap = false; // 6.12/6.13: the light map and distance field render; this test passes no renderer
    c.quality.skip = false;
    c.quality.skyProbes = false; // 6.25: so do the sky probes
    const cam = new THREE.PerspectiveCamera();
    const opts = { volumetric: true, coverage: 0.5, type: 0.5, phase: 'HG', noise: 'Perlin', shadows: false };
    const run = (el: number, night: number) => {
      const sun = new THREE.Vector3(0.6, el, 0.3).normalize();
      c.update({} as never, cam, 1, 1, 0.2, sun, new THREE.Color(1, 0.9, 0.8), night, opts);
      const u = c.uniforms;
      return [u.sunCol, u.skyTop, u.skyShadow, u.skyHoriz, u.cirrusCol].map((x) => (x.value as InstanceType<typeof THREE.Color>).toArray().map((v) => +v.toFixed(5)));
    };
    const golden = run(0.06, 0);
    const night = run(-0.3, 0.9);
    expect(run(0.06, 0)).toEqual(golden);
    expect(run(-0.3, 0.9)).toEqual(night);
    expect({ golden, night }).toEqual(PINNED_CLOUD_PALETTE);
    c.dispose();
  });
});
/** clouds.update's colours at 6.7.0 (before the tints became constants), rounded to 5 places. */
const PINNED_CLOUD_PALETTE = {"golden":[[1.28697,0.79095,0.49034],[0.30742,0.3692,0.67323],[0.21667,0.2052,0.33859],[0.96214,0.61626,0.46506],[1.29841,0.788,0.68653]],"night":[[0.334,0.396,0.584],[0.0595,0.1015,0.2],[0.04,0.05672,0.099],[0.092,0.128,0.204],[0.228,0.273,0.393]]};

describe('A8 holdShadows: pooled, order-independent, scene held weakly', () => {
  it('clears and restores every shadow flag, nested holds undone in any order, undos reused', async () => {
    const THREE = await import('three/webgpu');
    const { holdShadows } = await import('../src/webgpu/core/world');
    const scene = new THREE.Scene();
    const a = new THREE.DirectionalLight(); a.castShadow = true; scene.add(a);
    const b = new THREE.SpotLight(); b.castShadow = true; scene.add(b);
    a.shadow.autoUpdate = true; a.shadow.needsUpdate = true;
    b.shadow.autoUpdate = false; b.shadow.needsUpdate = true;
    const outer = holdShadows(scene);
    expect([a.shadow.autoUpdate, a.shadow.needsUpdate, b.shadow.autoUpdate, b.shadow.needsUpdate]).toEqual([false, false, false, false]);
    const inner = holdShadows(scene);
    outer(); // out of order: the outer restores the originals...
    expect([a.shadow.autoUpdate, a.shadow.needsUpdate, b.shadow.autoUpdate, b.shadow.needsUpdate]).toEqual([true, true, false, true]);
    inner(); // ...and the inner puts back what it saw (all held), as before the change
    expect(a.shadow.autoUpdate).toBe(false);
    a.shadow.autoUpdate = true;
    // Steady state: a hold/undo cycle reuses the same undo (no allocation per pass).
    const u1 = holdShadows(scene); u1();
    const u2 = holdShadows(scene); u2();
    expect(u2).toBe(u1);
    expect(a.shadow.autoUpdate).toBe(true);
  });
});

describe('A4 VolShadow.render: hidden objects restored from a reused scratch', () => {
  it('hides `hide` during the depth pass and restores each object\'s own visibility', async () => {
    const THREE = await import('three/webgpu');
    const { VolShadow } = await import('../src/webgpu/post/volumetric');
    const seen: boolean[][] = [];
    const objs = [new THREE.Object3D(), new THREE.Object3D(), new THREE.Object3D()];
    objs[1].visible = false;
    const renderer = {
      coordinateSystem: THREE.WebGPUCoordinateSystem,
      getRenderTarget: () => null, setRenderTarget: () => {}, clear: () => {},
      render: () => { seen.push(objs.map((o) => o.visible)); },
    };
    const v = new VolShadow(renderer as never, 64);
    const m = new THREE.Matrix4();
    v.render(renderer as never, new THREE.Scene(), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0.2).normalize(), m, objs);
    v.render(renderer as never, new THREE.Scene(), new THREE.Vector3(50, 0, 0), new THREE.Vector3(0.3, 1, 0).normalize(), m, objs.slice(0, 2));
    expect(seen).toEqual([[false, false, false], [false, false, true]]);
    expect(objs.map((o) => o.visible)).toEqual([true, false, true]);
  });
});

describe('A6 ClothSimulation.step default wind is a shared constant', () => {
  it('stepping with the default wind equals passing (4.5, 0.2, 1.4) and never changes it', async () => {
    const THREE = await import('three/webgpu');
    const { ClothSimulation } = await import('../src/physics/simulations');
    const a = new ClothSimulation({ cols: 5, rows: 5 });
    const b = new ClothSimulation({ cols: 5, rows: 5 });
    for (let i = 0; i < 30; i++) { a.step(1 / 60); b.step(1 / 60, new THREE.Vector3(4.5, 0.2, 1.4)); }
    expect(Array.from(a.pos)).toEqual(Array.from(b.pos));
    const c = new ClothSimulation({ cols: 5, rows: 5 });
    for (let i = 0; i < 30; i++) c.step(1 / 60);
    expect(Array.from(c.pos)).toEqual(Array.from(a.pos));
  });
});

describe('B5 GPU systems build without `navigator` (Node 20 / SSR)', () => {
  it('cloth builds with navigator undefined (trees and fluid3d use the same guarded check)', async () => {
    const { vi } = await import('vitest');
    const THREE = await import('three/webgpu');
    const { buildClothSystem } = await import('../examples/render-lab/exhibits/cloth');
    const { createWorldQuery } = await import('../src/webgpu/core/world');
    // Node 21+ has a global `navigator`, Node 20 doesn't: whatever it was, it must be back after the test.
    const before = typeof navigator;
    vi.stubGlobal('navigator', undefined);
    try {
      expect(typeof navigator).toBe('undefined');
      const cloth = buildClothSystem(createWorldQuery(), new THREE.Scene(), false);
      expect(cloth).toBeTruthy();
      cloth.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(typeof navigator).toBe(before);
  });
});

describe('B3 EngineLoop: first manual step and timeScale', () => {
  it('a step before start() with a large clock is a zero-length first frame', async () => {
    const { EngineLoop } = await import('../src/core/loop');
    let fixed = 0;
    let lastDt = -1;
    const loop = new EngineLoop({ onFixedUpdate: () => { fixed++; }, onRender: (dt) => { lastDt = dt; } });
    loop.step(123456.7);
    expect(fixed).toBe(0);
    expect(lastDt).toBe(0);
    expect(loop.averageFrameMs).toBeCloseTo(16.67, 2);
    loop.step(123456.7 + 50);
    expect(fixed).toBe(3);
  });
  it('timeScale 0 pauses the simulation, 0.5 halves it, render still runs', async () => {
    const { EngineLoop } = await import('../src/core/loop');
    let fixed = 0;
    let renders = 0;
    const loop = new EngineLoop({ onFixedUpdate: () => { fixed++; }, onRender: () => { renders++; } });
    loop.step(0);
    loop.timeScale = 0;
    for (let t = 1; t <= 10; t++) loop.step(t * 50);
    expect(fixed).toBe(0);
    expect(renders).toBe(11);
    loop.timeScale = 0.5;
    for (let k = 1; k <= 6; k++) loop.step(500 + k * 40); // 240 ms of wall time → 120 ms of game time
    expect(fixed).toBe(7); // floor(120 / 16.67)
  });
});

describe('G5 BatchEPostDeps: every system optional', () => {
  it('accepts a single system (typechecked by tsconfig.examples.json)', async () => {
    type Deps = import('../src/webgpu/post/post').BatchEPostDeps;
    const onlyCull: Deps = { prePassCull: undefined };
    const none: Deps = {};
    expect(onlyCull).toBeTruthy();
    expect(Object.keys(none)).toHaveLength(0);
  });
});

describe('P1 package.json: three is a peer dependency only', () => {
  it('is not in dependencies (consumers never get a second copy) but is a peer and a dev dependency', async () => {
    const { readFileSync } = await import('node:fs');
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(pkg.dependencies?.three).toBeUndefined();
    expect(pkg.peerDependencies.three).toBe('>=0.186.0');
    expect(pkg.devDependencies.three).toMatch(/0\.186/);
  });
});

describe('P2 / D1 safeArea: no import-time listeners; disposable probe', () => {
  it('importing the module registers nothing on window, and reads are safe without a DOM', async () => {
    const { vi } = await import('vitest');
    const add = vi.fn();
    vi.stubGlobal('window', { addEventListener: add, innerWidth: 390, innerHeight: 844 });
    try {
      vi.resetModules();
      const m = await import('../src/input/safeArea');
      expect(add).not.toHaveBeenCalled();
      expect(m.safeInsets()).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
      m.disposeSafeArea();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('D2 Haptics.dispose removes the hidden iOS switch', () => {
  it('takes the label out of the page and is idempotent', async () => {
    const { vi } = await import('vitest');
    const removed: string[] = [];
    const el = () => {
      const e = { className: '', style: { cssText: '' }, tabIndex: 0, type: '', children: [] as unknown[],
        setAttribute() {}, append(c: unknown) { e.children.push(c); }, addEventListener() {},
        querySelector() { return e.children[0] ?? null; }, click() {}, remove() { removed.push(e.className || 'input'); } };
      return e;
    };
    vi.stubGlobal('navigator', { userAgent: 'iPhone', maxTouchPoints: 5, vibrate: () => true });
    vi.stubGlobal('document', { createElement: el, body: { append() {} } });
    try {
      const { Haptics } = await import('../src/input/haptics');
      const h = new Haptics({ device: () => 'touch', pad: () => null });
      h.dispose();
      h.dispose();
      expect(removed).toEqual(['haptic-switch']);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('D4 urban texture pixel cache can be cleared', () => {
  it('caches a baked set, clears it, and bakes again on the next request', async () => {
    const m = await import('../src/world/urbanTextures');
    m.clearUrbanTextureCache();
    const a = m.createBarkPbrMaps(16);
    expect(m.urbanTextureCacheSize()).toBe(1);
    m.clearUrbanTextureCache();
    expect(m.urbanTextureCacheSize()).toBe(0);
    const b = m.createBarkPbrMaps(16);
    expect(m.urbanTextureCacheSize()).toBe(1);
    expect(Array.from(b.map.image.data as Uint8Array)).toEqual(Array.from(a.map.image.data as Uint8Array));
  });
});
