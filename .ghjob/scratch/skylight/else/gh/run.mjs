// run.mjs <case>: the live game as an iPhone would open it, on a GitHub machine. Pictures leave in the log as base64.

import path from 'node:path'; import { pathToFileURL } from 'node:url';
const what = process.argv[2];
const { launchGpuBrowser } = await import(pathToFileURL(path.resolve('scripts/headless-gpu.mjs')).href);
const b = await launchGpuBrowser('vulkan').catch(() => launchGpuBrowser());
const p = await b.newPage({ viewport: { width: 852, height: 393 }, deviceScaleFactor: what === 'at328' ? 1.5 : 1, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1' });
const t0 = Date.now(); const say = (m) => console.log(((Date.now() - t0) / 1000).toFixed(1) + ' ' + String(m).slice(0, 1200));
p.on('console', (m) => { if (/error|warn/.test(m.type()) && !/count of 0/.test(m.text())) say(m.type() + ' ' + m.text()); }); p.on('pageerror', (e) => say('PAGE ' + e.message));
await p.addInitScript((what) => {
  const raf = requestAnimationFrame.bind(window), now = performance.now.bind(performance); let off = 0, at = null;
  window.__freeze = (on) => { if (on && at === null) at = now() - off; else if (!on && at !== null) { off = now() - at; at = null; } };
  performance.now = () => (at !== null ? at : now() - off); window.requestAnimationFrame = (f) => raf((t) => f(at !== null ? at : t - off));
  const H = (window.__h = { tex: [], dev: null, dropped: 0, bakes: 0, uses: 0 }); const byTex = new WeakMap();
  const ct = GPUDevice.prototype.createTexture;
  GPUDevice.prototype.createTexture = function (d) {
    if (H.brief && /sky-view LUT/.test(d.label ?? '')) { H.brief(); H.brief = null; } H.dev = this; const mine = /DFG|PMREM\.cubeUv/.test(d.label ?? '');
    const t = ct.call(this, mine ? { ...d, usage: d.usage | 3 } : d);
    if (mine) { const x = { t, label: d.label, format: d.format, w: d.size.width ?? d.size[0], h: d.size.height ?? d.size[1] }; H.tex.push(x); byTex.set(t, x); }
    return t;
  };
  const wt = GPUQueue.prototype.writeTexture; H.wt = wt;
  GPUQueue.prototype.writeTexture = function (d, data, l, s) {
    const x = byTex.get(d.texture);
    if (x && /DFG/.test(x.label)) { H.lut = { x, data: data.slice ? data.slice() : data, l: { offset: l.offset, bytesPerRow: l.bytesPerRow, rowsPerImage: l.rowsPerImage }, s: [s.width ?? s[0], s.height ?? s[1], s.depthOrArrayLayers ?? 1] }; if (/^droplut|^cure/.test(what)) { H.dropped++; return; } } // as WebKit loses a command buffer: no error, no lost device
    return wt.call(this, d, data, l, s);
  };
  const brief = what.startsWith('hidebrief'); const win = brief ? [0, 1e6, 1e6 + 1] : /^hide(\d+)to(\d+)$/.exec(what); H.sent = {};
  if (win) {
    let from = +win[1] * 1000, to = +win[2] * 1000; const start = now(); H.brief = () => { from = now() - start; to = from + 1200; const say = () => document.dispatchEvent(new Event('visibilitychange')); setTimeout(say, 0); setTimeout(say, 1210); };
    const hidden = () => { const t = now() - start; return t >= from && t < to; };
    Object.defineProperty(document, 'visibilityState', { get: () => (hidden() ? 'hidden' : 'visible') }); Object.defineProperty(document, 'hidden', { get: hidden });
    if (!brief) setTimeout(() => document.dispatchEvent(new Event('visibilitychange')), from + 5); if (!brief) setTimeout(() => document.dispatchEvent(new Event('visibilitychange')), to + 5);
    const r0 = window.requestAnimationFrame; window.requestAnimationFrame = (f) => (hidden() ? (setTimeout(() => r0(f), to - (now() - start) + 1), 0) : r0(f));
    const drop = (proto, name) => { const o = proto[name]; proto[name] = function (...a) { if (!hidden()) return o.apply(this, a); H.sent[name] = (H.sent[name] ?? 0) + 1; const l = a[0]?.texture?.label ?? a[1]?.texture?.label; if (l) (H.lost ??= []).push(l); }; };
    drop(GPUQueue.prototype, 'submit'); drop(GPUQueue.prototype, 'writeTexture'); drop(GPUQueue.prototype, 'copyExternalImageToTexture');
  }
  // read back the environment: largest value, NaNs
  H.read = async () => { const out = []; for (const x of H.tex) { const bpp = x.format === 'rg16float' ? 4 : 8, row = Math.ceil(x.w * bpp / 256) * 256; const buf = H.dev.createBuffer({ size: row * x.h, usage: 9 }); const e = H.dev.createCommandEncoder(); e.copyTextureToBuffer({ texture: x.t }, { buffer: buf, bytesPerRow: row }, [x.w, x.h]); H.dev.queue.submit([e.finish()]); await buf.mapAsync(1); const a = new Uint16Array(buf.getMappedRange()); let nan = 0, inf = 0, max = 0, neg = 0, n = 0, sum = 0; for (let y = 0; y < x.h; y++) for (let i = 0; i < x.w * bpp / 2; i++) { const v = a[y * row / 2 + i], ex = (v >> 10) & 31, m = v & 1023; n++; if (ex === 31) { if (m) nan++; else inf++; continue; } const f = ex ? (1 + m / 1024) * 2 ** (ex - 15) : m / 1024 * 2 ** -14; if (v >> 15 && f) neg++; if (f > max) max = f; sum += f; } buf.unmap(); buf.destroy(); out.push(`${x.label} max ${max.toFixed(3)} mean ${(sum / n).toFixed(4)} nan ${nan} inf ${inf} negative ${neg}`); } return out; };
}, what);
await p.goto(process.argv[3] ?? 'https://deeek.org/fresnel-engine/curbside/');
const txt = () => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')).catch(() => '');
const clock = async () => (/(\d+:\d\d [ap]m)/.exec(await txt()) ?? [])[1];
for (;;) { await p.waitForTimeout(2000); const t = await txt(); if (/World map Drive|Drive After/.test(t) || Date.now() - t0 > 400000) { say('title: ' + t.slice(0, 200)); break; } }
await p.waitForTimeout(4000);
const shot = async (n) => {
  const j = await p.screenshot({ type: 'jpeg', quality: 70 });
  // the share of black in the right half of the picture, where no menu lies
  const black = await p.evaluate(async (u) => { const i = new Image(); i.src = u; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(420, 60, 430, 270).data; let z = 0; for (let k = 0; k < d.length; k += 4) if (d[k] + d[k + 1] + d[k + 2] < 9) z++; return z / (d.length / 4); }, 'data:image/jpeg;base64,' + j.toString('base64'));
  say(`SHOT ${n} clock ${await clock()} black ${black.toFixed(3)}`); console.log('@@@ pic ' + what + '-' + n); console.log(j.toString('base64').replace(/(.{900})/g, '$1\n')); console.log('@@@ endpic');
};
const fill = (re, vals) => p.evaluate(([re, vals]) => { const H = window.__h, R = new RegExp(re); let n = 0; for (const x of H.tex) if (R.test(x.label)) { const c = vals.length;
  if (!x.keep) x.keep = H.dev.createTexture({ size: [x.w, x.h], format: x.format, usage: 3 }); const e = H.dev.createCommandEncoder(); e.copyTextureToTexture({ texture: x.t }, { texture: x.keep }, [x.w, x.h]); H.dev.queue.submit([e.finish()]);
  const row = Math.ceil(x.w * c * 2 / 256) * 256, a = new Uint16Array(row / 2 * x.h); for (let i = 0; i < a.length; i++) a[i] = vals[i % c]; H.wt.call(H.dev.queue, { texture: x.t }, a, { bytesPerRow: row }, [x.w, x.h]); n++; } return n; }, [re, vals]);
const back = (re) => p.evaluate((re) => { const H = window.__h, R = new RegExp(re); for (const x of H.tex) if (R.test(x.label) && x.keep) { const e = H.dev.createCommandEncoder(); e.copyTextureToTexture({ texture: x.keep }, { texture: x.t }, [x.w, x.h]); H.dev.queue.submit([e.finish()]); } }, re);
const N = 0x7e00, I = 0x7c00, ONE = 0x3c00, L = 'DFG', E = 'PMREM';
if (what === 'at328') { // the owner's own view: the title's camera at 3:28 pm
  for (let i = 0; i < 900; i++) { if ((await clock()) === '3:28 pm') break; await p.waitForTimeout(150); }
  await p.waitForTimeout(400);
}
if (what.startsWith('frozen') || what === 'at328') {
  if (what === 'frozenplay') { await p.getByText('Drive', { exact: true }).first().click({ timeout: 9000, force: true }).catch((e) => say(e.message)); await p.waitForTimeout(20000); }
  await p.evaluate(() => window.__freeze(true)); await p.waitForTimeout(3000); await shot('0-good');
  for (const [n, re, v] of [['1-lutzero', L, [0, 0]], ['2-lutnan', L, [N, N]], ['3-envnan', E, [N, N, N, ONE]], ['4-envinf', E, [I, I, I, ONE]], ['5-envzero', E, [0, 0, 0, 0]]]) { await fill(re, v); await p.waitForTimeout(2500); await shot(n); await back(re); await p.waitForTimeout(800); }
  await p.waitForTimeout(1500); await shot('9-back');
} else {
  if (what === 'envnan') { say('env NaN into ' + await fill(E, [N, N, N, ONE])); }
  if (what.startsWith('hide')) say('sent while hidden, and dropped: ' + JSON.stringify(await p.evaluate(() => [window.__h.sent, window.__h.lost?.slice(0, 60)])).slice(0, 900));
  for (let i = 0; i < (what === 'cure' ? 2 : what.startsWith('hide') ? 3 : 9); i++) { await p.waitForTimeout(i ? 13000 : 2500); await shot(String(i)); for (const s of await p.evaluate(() => window.__h.read())) say('  ' + s); }
  if (what === 'cure') { say('dropped ' + await p.evaluate(() => window.__h.dropped)); await p.evaluate(() => { const h = window.__h; h.wt.call(h.dev.queue, { texture: h.lut.x.t }, h.lut.data, h.lut.l, h.lut.s); }); await p.waitForTimeout(2500); for (let i = 0; i < 3; i++) { await shot('sent-again' + i); for (const s of await p.evaluate(() => window.__h.read())) say('  ' + s); await p.waitForTimeout(8000); } }
}
await b.close();
