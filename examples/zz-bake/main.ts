import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { GamePipeline } from '../../src/webgpu/game/gamePipeline';
import { GameSky } from '../../src/webgpu/game/gameSky';
import { CurbsideStorm } from '../curbside-city/localStorm';
const q = new URLSearchParams(location.search);
const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 4000); camera.position.set(0, 3, 0);
const errs: string[] = []; const say = (...a: unknown[]) => console.log('@@', ...a);
const half = THREE.DataUtils.fromHalfFloat;
(async () => {
  const pipeline = await GamePipeline.create(scene, camera, { tier: 'phone', ...(({}) as object) });
  const r = pipeline.renderer as unknown as THREE.WebGPURenderer; const be = (r.backend as any);
  be.device?.addEventListener('uncapturederror', (e: any) => { if (errs.length < 5) say('GPUERROR', e.error.message.slice(0, 600)); errs.push(e.error.message); });
  const sky: any = new GameSky(scene, pipeline, { hour: 15.2, shadowMapSize: 1024, shadowHalfSpan: 72, timeOfDay: (q.get('mode') as any) ?? 'keyframes' });
  const read = async (rt: any) => { const w = rt.width, h = rt.height; const a: any = await r.readRenderTargetPixelsAsync(rt, 0, 0, w, h); return { a, w, h }; };
  // Bad values, extremes, and which level (y band) holds the first.
  const look = async (rt: any) => {
    const { a, w, h } = await read(rt); let nan = 0, inf = 0, neg = 0, max = -Infinity, min = Infinity; let first = '';
    let sum = 0, zero = 0; const n = w * h;
    for (let i = 0; i < n; i++) { let z = true; for (let c = 0; c < 3; c++) { const v = a[i * 4 + c], e = v & 0x7c00, m = v & 0x3ff;
      if (e === 0x7c00) { if (m) nan++; else inf++; if (!first) first = `${i % w},${(i / w) | 0},c${c}:${m ? 'nan' : 'inf'}`; z = false; continue; }
      const f = half(v); if (f < 0) neg++; if (f > max) max = f; if (f < min) min = f; sum += f; if (f !== 0) z = false; } if (z) zero++; }
    return { nan, inf, neg, max: +max.toFixed(3), min: +min.toFixed(5), mean: +(sum / n / 3).toFixed(4), zero, n, first };
  };
  const same = (x: any, y: any) => { let d = 0, m = 0; for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) { d++; const e = Math.abs(half(x[i]) - half(y[i])); if (!(e <= m)) m = e; } return `${d} differ, by at most ${m}`; };
  say('backend', be.isWebGPUBackend ? 'webgpu' : 'webgl2', be.isWebGPUBackend ? '' : String(!!be.gl));
  const bake = (hour: number) => { sky.hour = hour; sky.invalidateEnvironment(); sky.update(camera.position, 1 / 60); return sky.envRT; };
  (window as any).run = async (job: any) => {
    const out: any[] = [];
    if (job.kind === 'sweep') {
      const storms: any = {};
      for (const [weather, hour] of job.states) {
        const t = performance.now(); sky.rain = weather === 'rain' ? 1 : weather === 'drizzle' ? 0.4 : 0; sky.snow = weather === 'snow' ? 1 : 0; sky.cloudCoverage = weather === 'overcast' || weather === 'rain' ? 0.95 : 0.5;
        if (weather === 'storm' || weather === 'tornado') sky.setStormFront((storms[weather] ??= new CurbsideStorm(new URLSearchParams(), true, weather === 'tornado', { x: 0, z: 0 })).front);
        else sky.setStormFront(null);
        const x = await read(bake(hour)); const a = await look(sky.envRT); bake(hour); const y = await read(sky.envRT); const b = await look(sky.envRT);
        const o = { weather, hour: +hour.toFixed(3), sunY: +sky.sunDir.y.toFixed(4), a, bBad: b.nan + b.inf, twice: same(x.a, y.a), pp: undefined as any, envI: +scene.environmentIntensity.toFixed(4), ms: Math.round(performance.now() - t) };
        const pp = sky.pmrem._pingPongRenderTarget; const p = await look(pp); o.pp = { nan: p.nan, inf: p.inf, max: p.max };
        say(JSON.stringify(o)); out.push(o);
      }
    }
    if (job.kind === 'spread') { const { spread } = await import('./spread'); return spread({ THREE, TSL, r, sky, scene, camera, bake, look, read, half, say, pipeline }); }
    return { out, errs: errs.length };
  };
  (window as any).ready = true;
})().catch((e) => { say('FAIL', e.stack); (window as any).failed = String(e.stack); });
