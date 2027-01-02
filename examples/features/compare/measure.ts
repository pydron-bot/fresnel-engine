import type { WebGPURenderer } from 'three/webgpu';
import type { Reading } from './data';
import { GpuTimer } from '../../../src/webgpu/core/timing';

const mode = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('qualityRun');
export const measuring = mode === 'test' || mode === 'photo';
if (measuring) {
  let seed = 17;
  Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  document.documentElement.classList.add('measuring');
}
// A regular visit needs neither capture timings nor the comparison report helpers.
const readings = measuring ? await import('./data') : undefined;
type Source = {
  renderer?: WebGPURenderer;
  canvas?: HTMLCanvasElement;
  backend?: () => string;
  stats?: { draws: number; triangles: number };
};
type ResultWindow = Window & { __qualityResult?: Reading };
export function meter(source: Source) {
  if (!readings) return;
  const { flags, shots } = readings;
  const renderer = source.renderer;
  const frames = shots[location.pathname.split('/').at(-2)!]?.[1] ?? 6;
  // Its own, around all that a frame draws and computes: a pipeline's covers only what the pipeline draws.
  const own = renderer && new GpuTimer(renderer);
  const backend = (renderer?.backend ?? {}) as unknown as {
    isWebGPUBackend?: boolean;
    createRenderPipeline?: (object: unknown, promises?: Promise<unknown>[]) => void;
  };
  // Time submission through completion of the backend's render pipeline promises. Concurrent intervals count once.
  const create = backend.createRenderPipeline;
  let count = 0,
    busy = 0,
    begin = 0,
    compile = 0;
  if (create)
    backend.createRenderPipeline = function (o, list) {
      if (!busy++) begin = performance.now();
      count++;
      const from = list?.length ?? 0;
      const finish = () => {
        if (--busy === 0) compile += performance.now() - begin;
      };
      try {
        return create.call(this, o, list);
      } finally {
        if (list && list.length > from) void Promise.allSettled(list.slice(from)).then(finish);
        else finish();
      }
    };
  return (draw: (ms: number) => void) => {
    let frame = 0,
      start = 0,
      record = 0,
      last = 0,
      hidden = document.hidden;
    document.addEventListener('visibilitychange', () => {
      hidden ||= document.hidden;
    });
    const cpu: number[] = [],
      times: number[] = [],
      draws: number[] = [],
      triangles: number[] = [],
      device: number[] = [];
    const average = (values: number[]) =>
      values.length ? values.reduce((s, n) => s + n, 0) / values.length : undefined;
    const done = (data: Reading) => {
      (window as ResultWindow).__qualityResult = data;
    };
    function next() {
      try {
        const now = performance.now();
        if (!frame) start = now;
        const measure = frame >= 3 && now - start >= 700;
        if (measure && !record) record = now;
        const t = performance.now();
        own?.begin('main');
        draw(++frame * (1000 / 60));
        own?.end();
        const ms = performance.now() - t;
        own?.poll();
        if (measure || mode === 'photo') {
          cpu.push(ms);
          if (last) times.push(now - last);
          last = now;
          const render = renderer?.info.render;
          const d = source.stats?.draws ?? render?.drawCalls,
            tr = source.stats?.triangles ?? render?.triangles;
          if (d !== undefined && Number.isFinite(d)) draws.push(d);
          if (tr !== undefined && Number.isFinite(tr)) triangles.push(tr);
          if (own && own.total > 0) device.push(own.total);
        }
        if (mode === 'photo' ? frame < frames : !record || now - record < 5000) {
          requestAnimationFrame(next);
          return;
        }
        const canvas = renderer?.domElement ?? source.canvas!;
        const mem = (renderer?.info.memory ?? {}) as { total?: number; programs?: number };
        const notes = flags(times, hidden);
        if (cpu.length < 4) notes.push('Too few frames');
        done({
          backend: source.backend?.() ?? (backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2'),
          frames: cpu.length,
          notes,
          resolution: canvas.width + ' × ' + canvas.height,
          cpu: average(cpu),
          gpu: average(device),
          draws: mode === 'photo' ? draws.at(-1) : average(draws),
          triangles: mode === 'photo' ? triangles.at(-1) : average(triangles),
          memory: mem.total ? mem.total / 1048576 : undefined,
          shaders: mem.programs || undefined,
          compile: count && !busy && backend.isWebGPUBackend ? compile : undefined,
        });
      } catch (e) {
        done({ error: String(e).slice(0, 136) });
      }
    }
    requestAnimationFrame(next);
  };
}
