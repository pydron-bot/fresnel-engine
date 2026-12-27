import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downOnScreen, lean, tankTilt } from '../examples/features/liquids/phoneTilt';
import {
  BASIN_DIMS,
  CpuLiquidSolver,
  LIQUID_MATERIAL_ORDER,
  LIQUID_TIER_BUDGETS,
  WebGpuLiquids,
  type LiquidState,
} from '../src/experimental/liquids';
import { FLOATER_SPECS, LIQUID_MATERIALS } from '../src/experimental/liquids/types';
import { moveFloater, type LatePush } from '../src/experimental/liquids/latePush';
import { LiquidClock } from '../src/experimental/liquids/clock';
import { basinView, multiply, pointInBasin, projection, viewMatrix } from '../src/experimental/liquids/view';

describe('liquids MLS-MPM solver (Job 100)', () => {
  it('defines exact tier particle budgets (phone 12-20k, high >= 60k, ultra >= 150k)', () => {
    expect(LIQUID_TIER_BUDGETS.phone.gpuParticles).toBeGreaterThanOrEqual(12_000);
    expect(LIQUID_TIER_BUDGETS.phone.gpuParticles).toBeLessThanOrEqual(20_000);
    expect(LIQUID_TIER_BUDGETS.high.gpuParticles).toBeGreaterThanOrEqual(60_000);
    expect(LIQUID_TIER_BUDGETS.ultra.gpuParticles).toBeGreaterThanOrEqual(150_000);
  });

  it('conserves mass and keeps every particle strictly inside the basin across all 5 materials', () => {
    for (const mat of LIQUID_MATERIAL_ORDER) {
      const s = new CpuLiquidSolver(240, 18, 12, 12, mat === 'sand' ? 'cone' : mat === 'snow' ? 'block' : 'dam');
      s.materialId = mat;
      for (let step = 0; step < 300; step++) s.step(0.004);
      expect(s.gridTotal).toBeCloseTo(240, 2);
      for (let i = 0; i < s.count; i++) {
        expect(Number.isFinite(s.px[i])).toBe(true);
        expect(Number.isFinite(s.py[i])).toBe(true);
        expect(Number.isFinite(s.pz[i])).toBe(true);
        expect(s.px[i]).toBeGreaterThanOrEqual(-BASIN_DIMS.halfW);
        expect(s.px[i]).toBeLessThanOrEqual(BASIN_DIMS.halfW);
        expect(s.py[i]).toBeGreaterThanOrEqual(0);
        expect(s.py[i]).toBeLessThanOrEqual(BASIN_DIMS.height);
        expect(s.pz[i]).toBeGreaterThanOrEqual(-BASIN_DIMS.halfD);
        expect(s.pz[i]).toBeLessThanOrEqual(BASIN_DIMS.halfD);
      }
    }
  });

  it('keeps still water calm after settling', () => {
    const s = new CpuLiquidSolver(200, 16, 12, 12, 'still');
    s.materialId = 'water';
    for (let step = 0; step < 350; step++) s.step(0.004);
    let maxSpeed = 0;
    for (let i = 0; i < s.count; i++) {
      maxSpeed = Math.max(maxSpeed, Math.hypot(s.vx[i], s.vy[i], s.vz[i]));
    }
    expect(maxSpeed).toBeLessThan(0.55);
  });

  it('remains NaN-free and bounded after 10,000 fixed steps', () => {
    const s = new CpuLiquidSolver(96, 14, 10, 10, 'dam');
    s.dropFloater('duck', 0.1, 0.7, 0);
    s.dropFloater('ball', -0.2, 0.8, 0.1);
    for (let step = 0; step < 10_000; step++) {
      if (step === 2000) s.materialId = 'honey';
      if (step === 4000) s.materialId = 'slime';
      if (step === 6000) s.materialId = 'snow';
      if (step === 8000) s.materialId = 'sand';
      s.step(0.004);
    }
    for (let i = 0; i < s.count; i++) {
      expect(Number.isFinite(s.px[i]) && Number.isFinite(s.py[i]) && Number.isFinite(s.pz[i])).toBe(true);
      expect(Number.isFinite(s.vx[i]) && Number.isFinite(s.vy[i]) && Number.isFinite(s.vz[i])).toBe(true);
    }
  });
});

describe('the liquid\'s clock', () => {
  const run = (hz: number, seconds: number) => {
    const clock = new LiquidClock();
    let ticks = 0;
    for (let i = 0; i < hz * seconds; i++) ticks += clock.advance(1 / hz);
    return { ticks, clock };
  };

  it('runs the liquid equally fast at 30, 60, 90, 120 and 144 Hz', () => {
    for (const hz of [30, 60, 90, 120, 144]) {
      const { ticks, clock } = run(hz, 10);
      expect(Math.abs(ticks - 600), `${hz} Hz`).toBeLessThanOrEqual(2);
      expect(clock.elapsed).toBeCloseTo(ticks / 60, 6);
      expect(clock.speed).toBeCloseTo(1, 6);
    }
  });

  it('slows down on a slow device, and does not catch up after a pause', () => {
    const { ticks, clock } = run(15, 10);
    expect(ticks).toBeLessThanOrEqual(300);
    expect(clock.speed).toBeCloseTo(0.5, 1);
    expect(clock.advance(3600)).toBe(2);
    expect(clock.advance(1 / 60)).toBe(1);
    expect(clock.advance(NaN)).toBe(0);
  });
});

describe('objects and a liquid that answers late', () => {
  /** A duck or crate dropped into still water 0.4 deep, whose push arrives `late` ticks after it was asked for. Returns how far it still moves after ten seconds. */
  const settle = (kind: 'duck' | 'crate', late: number) => {
    const { radius, density, mass } = FLOATER_SPECS[kind];
    const b = { id: 1, kind, x: 0, y: 0.8, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, vrx: 0, vry: 0, vrz: 0, radius, density, mass, color: [1, 1, 1] as [number, number, number] };
    const perVolume = 25_000;
    const answers: LatePush[] = [];
    let low = 9, high = 0;
    for (let i = 0; i < 1200; i++) {
      const h = Math.max(0, Math.min(2 * radius, 0.4 - b.y + radius));
      const around = perVolume * Math.PI * h * h * (radius - h / 3);
      const f = -0.88 * 0.28 * (around / 3);
      answers.push({ fx: f * b.vx, fy: f * b.vy, fz: f * b.vz, around, y: b.y, vx: b.vx, vy: b.vy, vz: b.vz });
      moveFloater(b, answers[Math.max(0, i - late)], LIQUID_MATERIALS.water, 0, 0, perVolume, 1 / 60);
      if (b.y < radius) { b.y = radius; b.vy = Math.abs(b.vy) * 0.28; }
      if (i > 600) { low = Math.min(low, b.y); high = Math.max(high, b.y); }
    }
    return { moves: high - low, high };
  };

  it('come to rest at the surface, also when the push is up to 8 ticks (0.13 s) late', () => {
    for (const kind of ['duck', 'crate'] as const) {
      const { high } = settle(kind, 0);
      for (const late of [0, 1, 2, 3, 4, 6, 8]) {
        const s = settle(kind, late);
        expect(s.moves, `${kind}, ${late} ticks late`).toBeLessThan(0.02);
        expect(s.high).toBeCloseTo(high, 1);
      }
    }
  });
});

describe('the camera on the tank', () => {
  const cam = (inset = { top: 0, right: 0, bottom: 0, left: 0 }) => ({ camYaw: 0.2, camPitch: 0.24, camDist: 2.48, inset });
  /** Where a point of the tank lands in the picture, 0 to 1 from the top left. */
  const seen = (v: ReturnType<typeof basinView>, p: number[], backend: 'webgpu' | 'webgl') => {
    const proj = new Float32Array(16), inv = new Float32Array(16), vp = new Float32Array(16);
    projection(v, backend, proj, inv);
    const one = multiply(proj, inv, new Float32Array(16));
    one.forEach((x, i) => expect(x).toBeCloseTo(i % 5 ? 0 : 1, 4));
    multiply(proj, viewMatrix(v, new Float32Array(16)), vp);
    const clip = [0, 1, 3].map((r) => vp[r] * p[0] + vp[4 + r] * p[1] + vp[8 + r] * p[2] + vp[12 + r]);
    return [(clip[0] / clip[2] + 1) / 2, (1 - clip[1] / clip[2]) / 2];
  };

  it('keeps the whole tank in the part of the picture that no panel covers', () => {
    const { halfW, halfD, height } = BASIN_DIMS;
    for (const [w, h, inset] of [
      [390, 844, { top: 0.13, right: 0, bottom: 0.2, left: 0 }],
      [852, 393, { top: 0.18, right: 0.225, bottom: 0, left: 0 }],
      [1920, 1080, { top: 0, right: 0, bottom: 0, left: 0 }],
    ] as const) {
      const v = basinView(cam(inset), w, h);
      for (const backend of ['webgpu', 'webgl'] as const) {
        for (const x of [-halfW, halfW]) for (const y of [0, height]) for (const z of [-halfD, halfD]) {
          const [px, py] = seen(v, [x, y, z], backend);
          expect(px, `${w}x${h}`).toBeGreaterThan(inset.left);
          expect(px, `${w}x${h}`).toBeLessThan(1 - inset.right);
          expect(py, `${w}x${h}`).toBeGreaterThan(inset.top);
          expect(py, `${w}x${h}`).toBeLessThan(1 - inset.bottom);
        }
      }
    }
  });

  it('finds the point under the finger, from the front and from behind', () => {
    for (const camYaw of [0.2, Math.PI]) {
      const v = basinView({ ...cam({ top: 0.1, right: 0.2, bottom: 0, left: 0 }), camYaw }, 852, 393);
      const [x, y] = seen(v, [0, 0.38, 0], 'webgpu');
      const p = pointInBasin(v, x + 0.05, y + 0.05);
      const back = seen(v, p, 'webgpu');
      expect(back[0]).toBeCloseTo(x + 0.05, 3);
      expect(back[1]).toBeCloseTo(y + 0.05, 3);
      expect(Math.sign(p[0])).toBe(camYaw === 0.2 ? 1 : -1);
    }
    const far = pointInBasin(basinView(cam(), 390, 844), 0, 0);
    expect(Math.abs(far[0])).toBeLessThan(BASIN_DIMS.halfW);
    expect(far[1]).toBeLessThan(BASIN_DIMS.height);
  });
});

describe('the phone\'s tilt', () => {
  const pose = (beta: number, gamma: number, angle: number) => lean(downOnScreen(beta, gamma, angle));

  it('knows the right side of the picture in both ways of holding the phone', () => {
    expect(pose(40, 0, 0).side).toBeCloseTo(0, 6);
    expect(pose(40, 20, 0).side).toBeGreaterThan(0.2);
    // On its left side and held up towards the viewer: level, and turned like a wheel it leans.
    expect(pose(0, -60, 90).side).toBeCloseTo(0, 6);
    expect(pose(0, -60, 90).back).toBeCloseTo(Math.PI / 3, 6);
    expect(pose(-20, -60, 90).side).toBeCloseTo(-pose(20, -60, 90).side, 6);
    expect(Math.abs(pose(20, -60, 90).side)).toBeGreaterThan(0.3);
    expect(pose(0, 60, 270).back).toBeCloseTo(Math.PI / 3, 6);
  });

  it('takes the first pose as level, follows the camera and stops at 28 degrees', () => {
    const level = pose(40, 5, 0);
    expect(Object.values(tankTilt(level, level, 0.2)).map(Math.abs)).toEqual([0, 0]);
    expect(tankTilt(pose(40, 25, 0), level, 0).x).toBeGreaterThan(0.2);
    expect(tankTilt(pose(40, 25, 0), level, Math.PI).x).toBeLessThan(-0.2);
    expect(tankTilt(pose(60, 5, 0), level, 0).z).toBeGreaterThan(0.2);
    expect(tankTilt(pose(40, 85, 0), level, 0).x).toBeCloseTo((28 * Math.PI) / 180, 6);
  });
});

describe('the WebGPU version on a pretend device', () => {
  let devices: ReturnType<typeof makeDevice>[] = [];
  let adapters = Infinity;
  let fault: { message: string } | null = null;

  /** Takes every call and counts what is made, freed and sent. */
  function makeDevice() {
    const made = { buffers: 0, textures: 0, pipelines: 0, freed: 0, submits: 0, steps: 0 };
    const pass = { setPipeline() {}, setBindGroup() {}, setVertexBuffer() {}, dispatchWorkgroups() {}, draw() {}, end() {} };
    let lose!: (info: { reason: string }) => void;
    let alive = true;
    const pipeline = () => { made.pipelines++; return { getBindGroupLayout: () => ({}) }; };
    const device = {
      lost: new Promise<{ reason: string }>((r) => { lose = r; }),
      queue: {
        // The solver's numbers go up once a step, with the time step among them.
        writeBuffer(_b: unknown, _o: number, data: ArrayBufferView) { if (data.byteLength === 192 && Math.abs((data as Float32Array)[8] - 0.0054) < 1e-6) made.steps++; },
        submit() { made.submits++; },
      },
      createBuffer({ size }: { size: number }) {
        made.buffers++;
        const buffer = {
          mapState: 'unmapped',
          mapAsync() {
            if (!alive) return Promise.reject(new Error('lost'));
            buffer.mapState = 'mapped';
            return Promise.resolve();
          },
          getMappedRange: () => new ArrayBuffer(size),
          unmap() { buffer.mapState = 'unmapped'; },
          destroy() { made.freed++; },
        };
        return buffer;
      },
      createTexture() { made.textures++; return { createView: () => ({}), destroy() { made.freed++; } }; },
      createSampler: () => ({}), createShaderModule: () => ({}), createBindGroupLayout: () => ({}), createPipelineLayout: () => ({}), createBindGroup: () => ({}),
      createComputePipeline: pipeline, createRenderPipeline: pipeline,
      createCommandEncoder: () => ({ copyBufferToBuffer() {}, beginComputePass: () => pass, beginRenderPass: () => pass, finish: () => ({}) }),
      pushErrorScope() {}, popErrorScope: async () => fault,
      destroy() { alive = false; lose({ reason: 'destroyed' }); },
    };
    return { device, made, lose: () => { alive = false; lose({ reason: 'unknown' }); } };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    devices = [];
    adapters = Infinity;
    fault = null;
    vi.stubGlobal('navigator', { gpu: {
      getPreferredCanvasFormat: () => 'bgra8unorm',
      requestAdapter: async () => (adapters-- > 0 ? { features: new Set(), requestDevice: async () => { const d = makeDevice(); devices.push(d); return d.device; } } : null),
    } });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  const canvas = () => ({ width: 390, height: 844, getContext: () => ({ configure() {}, getCurrentTexture: () => ({ createView: () => ({}) }) }) }) as unknown as HTMLCanvasElement;
  const start = async () => {
    const states: LiquidState[] = [];
    const liquids = new WebGpuLiquids(canvas(), 'phone', (s) => states.push(s));
    await liquids.init();
    return { liquids, states };
  };

  it('steps the liquid by real time and makes no pipeline when the material changes', async () => {
    const { liquids } = await start();
    const { made } = devices[0], pipelines = made.pipelines;
    expect(pipelines).toBeGreaterThan(10);
    for (const mat of LIQUID_MATERIAL_ORDER) {
      liquids.setMaterial(mat);
      liquids.dropFloater('duck');
      const before = made.steps;
      for (let i = 0; i < 120; i++) liquids.stepAndRender(1 / 120);
      expect(Math.abs(made.steps - before - 60), mat).toBeLessThanOrEqual(1);
    }
    expect(made.pipelines).toBe(pipelines);
    expect(liquids.getStats().pipelinesCreatedOnSwitch).toBe(0);
    expect(liquids.getStats().timed).toBe(false);
  });

  it('frees everything it made, also after a new size', async () => {
    const { liquids } = await start();
    liquids.resize(844, 390);
    liquids.stepAndRender(1 / 60);
    liquids.dispose();
    const { buffers, textures, freed } = devices[0].made;
    expect(freed).toBe(buffers + textures);
    liquids.stepAndRender(1 / 60);
  });

  it('comes back after a lost device with the same material and objects', async () => {
    const { liquids, states } = await start();
    liquids.setMaterial('sand');
    liquids.dropFloater('crate');
    liquids.stepAndRender(1 / 60);
    devices[0].lose();
    for (let i = 0; i < 5; i++) { await Promise.resolve(); liquids.stepAndRender(1 / 60); liquids.resize(400 + i, 800); }
    expect(states).toEqual(['lost']);
    await vi.advanceTimersByTimeAsync(10);
    expect(states).toEqual(['lost', 'back']);
    expect(devices).toHaveLength(2);
    liquids.stepAndRender(1 / 60);
    expect(devices[1].made.submits).toBeGreaterThan(0);
    expect(liquids.getStats()).toMatchObject({ material: 'sand', floaters: 1, pipelinesCreatedOnSwitch: 0 });
  });

  it('tries again for a while when the device stays away, and then says that it is gone', async () => {
    const { liquids, states } = await start();
    adapters = 0;
    devices[0].lose();
    await vi.advanceTimersByTimeAsync(4000);
    expect(states).toEqual(['lost']);
    await vi.advanceTimersByTimeAsync(2000);
    expect(states).toEqual(['lost', 'gone']);
    liquids.stepAndRender(1 / 60);
  });

  it('does not start with a faulty shader, so that the page can take WebGL 2', async () => {
    fault = { message: 'bad shader' };
    await expect(start()).rejects.toThrow('bad shader');
  });
});
