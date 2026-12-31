import { WebGPURenderer } from 'three/webgpu';
import { flags, type Reading } from './data';

/**
 * Other animated pages don't all use GamePipeline. Count their visible three render calls in
 * the presentation callback. No substitute GPU times or compile times on this path.
 */
export function watch(mode: 'test' | 'photo') {
  const host = window as Window & { __qualityResult?: Reading };
  let current: WebGPURenderer | undefined;
  const render = WebGPURenderer.prototype.render;
  WebGPURenderer.prototype.render = function (...args) {
    if (this.domElement.isConnected) current = this;
    return render.apply(this, args);
  };
  const raf = window.requestAnimationFrame.bind(window);
  let base = 0,
    frame = 0,
    prev = 0,
    hidden = document.hidden,
    begin = 0,
    lastStamp = -1;
  let cpu = 0,
    draws = 0,
    tris = 0;
  const times: number[] = [];
  document.addEventListener('visibilitychange', () => {
    hidden ||= document.hidden;
  });
  window.requestAnimationFrame = (fn) =>
    raf((now) => {
      if (host.__qualityResult && mode === 'photo') return;
      const t = performance.now();
      current = undefined;
      if (now !== lastStamp) {
        lastStamp = now;
        if (!base) base = now;
        else base += 1000 / 60;
      }
      fn(mode === 'photo' ? base : now);
      const elapsed = performance.now() - t;
      const r = current as WebGPURenderer | undefined;
      if (!r || host.__qualityResult || document.querySelector('#lab-loader:not(.ll-hide)')) return;
      if (++frame <= 5) return;
      if (!begin) begin = t;
      if (prev) times.push(t - prev);
      prev = t;
      const n = frame - 5;
      cpu += elapsed;
      draws += r.info.render.drawCalls;
      tris += r.info.render.triangles;
      if (mode === 'photo' ? n < 5 : t - begin < 5000) return;
      const m = r.info.memory as { total?: number; programs?: number };
      host.__qualityResult = {
        backend: (r.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2',
        resolution: r.domElement.width + ' × ' + r.domElement.height,
        notes: flags(times, hidden),
        frames: n,
        cpu: cpu / n,
        draws: draws / n,
        triangles: Number.isFinite(tris) ? tris / n : undefined,
        memory: m.total ? m.total / 1048576 : undefined,
        shaders: m.programs || undefined,
      };
    });
}
