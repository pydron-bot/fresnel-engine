import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
import { holdStill, held, reseed, step } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/visual/still.mjs';
import { PAGES } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/visual/scenes.mjs';
const sc = PAGES.find((s) => s.name === 'tether');
const b = await launchGpuBrowser('swiftshader'); const p = await b.newPage({ viewport: { width: 480, height: 270 }, ...(sc.context ?? {}) });
p.on('console', (m) => { if (/lighting|DICE/.test(m.text())) console.log(m.text().slice(0, 1500)); });
await holdStill(p, { ready: sc.ready });
await p.goto(`http://127.0.0.1:5391/${sc.path}?${sc.query}&backend=webgl&webgl`); await held(p);
console.log('held', JSON.stringify(await p.evaluate(() => ({ env: window.__tether?.renderer?.sky?.env && { again: window.__tether.renderer.sky.env.again, w: window.__tether.renderer.sky.env.waiting, spare: !!window.__tether.renderer.sky.env.spare }, l: window.__fresnelPipeline?.lighting ?? window.__tether?.renderer?.pipeline?.lighting }))));
await reseed(p);
await p.evaluate(() => { const r = Math.random; window.n = 0; window.who = {}; let f = 0; const st = window.__still.step; Math.random = function () { window.n++; const s = new Error().stack.split('\n').slice(2, 7).map((l) => l.replace(/^\s*at /, '').replace(/\(?http.*\/([^/?]+)(\?[^:]*)?:(\d+):\d+\)?/, '$1:$3')).join(' < '); (window.who[s] ??= [0, window.__tether?.renderer?.time])[0]++; return r(); }; });
for (let i = 0; i < 4; i++) { await step(p, 10); console.log(i, await p.evaluate(() => JSON.stringify({ n: window.n, who: Object.entries(window.who).filter(([k]) => /UUID|check|Environment/i.test(k)) }, null, 1))); }
await b.close();
