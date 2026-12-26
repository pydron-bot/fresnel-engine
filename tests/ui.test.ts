import { describe, expect, it, vi } from 'vitest';
import {
  SaveStore,
  computeStickAxes,
  DebugDiagnostics,
} from '../src/index';
import { fillHomeScreen } from '../src/offline';
import { review } from '../scripts/session-report.mjs';
import {
  MinimapRadar,
  RoadGraph,
  projectToRadar,
  worldToMapPixel,
  mapPixelToWorld,
  createGlassTowerFacadePbrMaps,
  createBrickFacadePbrMaps,
  createRooftopPbrMaps,
  createAwningCanvasPbrMaps,
  createRoadPaintPbrMaps,
  createBarkPbrMaps,
  createFoliagePbrMaps,
  createUrbanMetalPbrMaps,
  createFabricPbrMaps,
  createCarDetailPbrMaps,
  createHazardConcretePbrMaps,
  createOceanRipplePbrMaps,
} from '../src/kits/urban/index';
import type { DiagnosticsPipeline } from '../src/ui/debugDiagnostics';

describe('Fresnel Engine v0.8.0 — SaveStore & MinimapRadar projection', () => {
  it('persists, merges, resets, and migrates versioned SaveStore data safely', () => {
    const mem = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v); },
      removeItem: (k: string) => { mem.delete(k); },
    };

    const s1 = new SaveStore('test-game', 1, { bestCred: 0, tier: 'high' }, fakeStorage);
    expect(s1.data.bestCred).toBe(0);
    s1.save({ bestCred: 450 });

    // Reload same version -> keeps saved value
    const s2 = new SaveStore('test-game', 1, { bestCred: 0, tier: 'high' }, fakeStorage);
    expect(s2.data.bestCred).toBe(450);
    expect(s2.data.tier).toBe('high');

    // Bump schema version -> cleanly resets to defaults
    const s3 = new SaveStore('test-game', 2, { bestCred: 0, tier: 'medium' }, fakeStorage);
    expect(s3.data.bestCred).toBe(0);
    expect(s3.data.tier).toBe('medium');

    s1.reset();
    expect(s1.data.bestCred).toBe(0);
  });

  it('projects world targets ahead of player to UP on heading-up MinimapRadar', () => {
    // Player at origin facing +Z (yaw = 0); target at (0, +50) is directly ahead -> py < center!
    const ahead = projectToRadar(0, 50, 0, 0, 0, 100, 80, true);
    expect(ahead.px).toBeCloseTo(80, 4);
    expect(ahead.py).toBeCloseTo(40, 4);

    // Player facing +X (yaw = PI/2); target at (+50, 0) is directly ahead -> py < center!
    const aheadEast = projectToRadar(50, 0, 0, 0, Math.PI * 0.5, 100, 80, true);
    expect(aheadEast.px).toBeCloseTo(80, 4);
    expect(aheadEast.py).toBeCloseTo(40, 4);
  });

  it('draws the water it is given under the roads', () => {
    const drawn: string[] = [];
    const canvas = () => ({
      width: 0, height: 0, style: {},
      getContext: () => new Proxy({ fillStyle: '', strokeStyle: '' }, {
        get: (c, k: 'fillStyle') => k === 'fillStyle' ? c[k] : () => { if (String(k) === 'fill') drawn.push(`fill ${c.fillStyle}`); if (String(k) === 'stroke') drawn.push('road'); },
      }),
    });
    vi.stubGlobal('document', { createElement: canvas });
    try {
      const graph = new RoadGraph();
      graph.addEdge(graph.addNode(0, 0).id, graph.addNode(100, 0).id);
      const theme = { water: 'blue', roadEdge: 'transparent' };
      new MinimapRadar(graph, { theme });
      expect(drawn).toEqual(['road']);
      new MinimapRadar(graph, { theme, water: [[[10, 10], [40, 10], [40, 40]]] });
      expect(drawn).toEqual(['road', 'fill blue', 'road']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('computes clamped analog joystick axes with deadzone in TouchControls', () => {
    // Inside deadzone -> zero
    expect(computeStickAxes(1, 1, 40, 0.1).x).toBe(0);
    expect(computeStickAxes(1, 1, 40, 0.1).y).toBe(0);

    // Pushed far straight up (-dy) -> forward (+1), clamped to radius
    const up = computeStickAxes(0, -120, 40, 0.08);
    expect(up.y).toBeCloseTo(1, 4);
    expect(up.x).toBeCloseTo(0, 4);
    expect(up.clampedDy).toBeCloseTo(-40, 4);

    // Diagonal clamped to unit circle
    const diag = computeStickAxes(100, -100, 40, 0.08);
    expect(Math.hypot(diag.x, diag.y)).toBeCloseTo(1, 4);
    expect(diag.x).toBeGreaterThan(0.6);
    expect(diag.y).toBeGreaterThan(0.6);
  });

  it('round-trips worldToMapPixel and mapPixelToWorld accurately for WorldMapOverlay', () => {
    const bounds = { minX: -512, minZ: -512, maxX: 512, maxZ: 512 };
    const p = worldToMapPixel(128, -256, bounds, 560, 20);
    const back = mapPixelToWorld(p.px, p.py, bounds, 560, 20);
    expect(back.x).toBeCloseTo(128, 3);
    expect(back.z).toBeCloseTo(-256, 3);
  });

  it('captures errors, warnings, frame timing & game state in DebugDiagnostics reports', () => {
    const mockPipeline = {
      tier: 'high',
      stats: { draws: 48, triangles: 245000 },
      renderer: {
        domElement: { width: 1280, height: 720 },
        info: { memory: { geometries: 42, textures: 28 }, programs: [{}, {}] },
        capabilities: { getMaxAnisotropy: () => 8 },
        getContext: () => ({ getExtension: () => null, getParameter: () => 'MockGPU', VENDOR: 1, RENDERER: 2, MAX_TEXTURE_SIZE: 3 }),
      },
    } as unknown as DiagnosticsPipeline;

    let lastErrCount = 0;
    const dbg = new DebugDiagnostics({
      appName: 'Curbside City',
      version: '3.2.0',
      pipeline: mockPipeline,
      getState: () => ({ mode: 'onFoot', weapon: 'SHOTGUN' }),
      onErrorCountChange: (e) => { lastErrCount = e; },
    });
    dbg.recordFrame(0.016, 16.6);
    dbg.recordFrame(0.017, 17.1);
    dbg.log('error', 'test', 'Simulated shader failure', 'at test:1:1');
    expect(dbg.errorCount).toBe(1);
    expect(lastErrCount).toBe(1);
    const report = dbg.buildReport();
    expect(report).toContain('Curbside City Diagnostics v3.2.0');
    expect(report).toContain('"weapon":"SHOTGUN"');
    expect(report).toContain('Simulated shader failure');
    dbg.clear();
    expect(dbg.errorCount).toBe(0);
    dbg.dispose();
  });

  it('says in a report from the Home Screen what became of the whole screen, and nothing about it anywhere else', () => {
    const touch = (standalone: boolean) => {
      const listen = () => {};
      const doc = { querySelector: () => ({ content: 'width=device-width, viewport-fit=cover' }), createElement: () => ({ style: {} }), head: { append: listen }, documentElement: { style: {} }, body: null, addEventListener: listen, hidden: false };
      const win = { document: doc, navigator: { maxTouchPoints: 5, standalone }, innerWidth: 852, innerHeight: 393, screen: { width: 393, height: 852 }, scrollX: 0, scrollY: 0, addEventListener: listen, setTimeout: () => 0, clearTimeout: listen };
      vi.stubGlobal('window', win);
      vi.stubGlobal('navigator', win.navigator);
      fillHomeScreen(win as unknown as Window & typeof globalThis);
    };
    const pipeline = { tier: 'phone', stats: { draws: 1, triangles: 1 }, renderer: { info: { memory: { geometries: 0, textures: 0 } }, getContext: () => null } } as unknown as DiagnosticsPipeline;
    try {
      const dbg = new DebugDiagnostics({ appName: 'Test', version: '1.0.0', pipeline });
      touch(true);
      expect(dbg.buildReport()).toMatch(/^Home Screen: page 852x393, screen 393x852, .* 0 turns, .*$/m);
      touch(false);
      expect(dbg.buildReport()).toContain('page: 852×393');
      expect(dbg.buildReport()).not.toContain('Home Screen');
      dbg.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('the session file says how the page sits on the glass, and whether it was opened from the Home Screen', async () => {
    let file: File | null = null;
    const nav = { maxTouchPoints: 5, standalone: true, userAgent: 'test', canShare: () => true, share: async (d: { files: File[] }) => void (file = d.files[0]) };
    const listen = () => {};
    vi.stubGlobal('window', { navigator: nav, innerWidth: 852, innerHeight: 334, scrollX: 0, scrollY: 59, addEventListener: listen, removeEventListener: listen });
    vi.stubGlobal('navigator', nav);
    const probe = { totals: {}, warm: true, hitches: [], intervals: { count: 0 }, onFrame: () => listen };
    const pipeline = { tier: 'phone', stats: { draws: 1, triangles: 1 }, renderer: { info: { memory: { geometries: 0, textures: 0 } }, getContext: () => null }, perf: probe } as unknown as DiagnosticsPipeline;
    try {
      const dbg = new DebugDiagnostics({ appName: 'Test', version: '1.0.0', pipeline });
      expect(await dbg.saveSession()).toBe('shared');
      const saved = JSON.parse(await file!.text());
      expect(saved.view).toMatchObject({ width: 852, height: 334, margins: [0, 0, 0, 0], scrolled: [0, 59], scale: 1, fromHomeScreen: true });
      expect(review(saved).lines).toContainEqual(expect.stringMatching(/^page 852×334, from the Home Screen · margins 0 0 0 0 · scrolled 0,59/));
      dbg.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('asks a WebGL context about its GPU once, however many games run on it', () => {
    let asked = 0;
    const gl = { getExtension: () => null, getParameter: () => (asked++, 'MockGPU'), VENDOR: 1, RENDERER: 2, MAX_TEXTURE_SIZE: 3 };
    const pipeline = {
      tier: 'phone', stats: {},
      renderer: { domElement: {}, info: { memory: {} }, backend: { isWebGLBackend: true, gl } },
    } as unknown as DiagnosticsPipeline;
    const open = () => new DebugDiagnostics({ appName: 'Test', version: '1.0.0', pipeline });
    open().dispose();
    const first = asked;
    const again = open();
    expect(first).toBeGreaterThan(0);
    expect(asked).toBe(first);
    expect(again.buildReport()).toContain('gpu: MockGPU');
    again.dispose();
  });

  it('generates valid mipmapped PBR sets for every Curbside urban surface & material', () => {
    const carMaps = createCarDetailPbrMaps(64);
    const sets = [
      createGlassTowerFacadePbrMaps(1, 64),
      createBrickFacadePbrMaps(2, 64),
      createRooftopPbrMaps(64),
      createAwningCanvasPbrMaps(64),
      createRoadPaintPbrMaps(64),
      createBarkPbrMaps(64),
      createFoliagePbrMaps(64),
      createUrbanMetalPbrMaps(64),
      createFabricPbrMaps(64),
      carMaps.paint,
      carMaps.tire,
      createHazardConcretePbrMaps(64),
      createOceanRipplePbrMaps(64),
    ];
    for (const s of sets) {
      expect(s.map.image.width).toBe(64);
      expect(s.roughnessMap.image.width).toBe(64);
      expect(s.bumpMap.image.width).toBe(64);
      s.map.dispose();
      s.roughnessMap.dispose();
      s.bumpMap.dispose();
      s.emissiveMap?.dispose();
    }
  });
});
