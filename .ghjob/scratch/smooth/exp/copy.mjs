import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { readdirSync } from 'node:fs';
const { launchGpuBrowser } = await import(process.cwd() + '/scripts/headless-gpu.mjs');
const dir = 'examples/public/assets/curbside/materials/'; const files = readdirSync(dir).filter((f) => /1024\.webp$/.test(f)).slice(0, 4);
const srv = createServer(async (q, r) => { if (q.url === '/') return r.setHeader('content-type', 'text/html'), r.end('<canvas></canvas>'); try { r.end(await readFile(dir + q.url.slice(1))); } catch { r.statusCode = 404; r.end(); } }); await new Promise((r) => srv.listen(0, r));
const b = await launchGpuBrowser({}); const browser = b.browser ?? b; const p = await browser.newPage(); p.on('console', (m) => console.log(m.text()));
await p.goto(`http://127.0.0.1:${srv.address().port}/`);
await p.evaluate(async (files) => {
  const load = async (f) => createImageBitmap(await (await fetch('/' + f)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const t = async (name, fn) => { const s = performance.now(); fn(); console.log(name, (performance.now() - s).toFixed(1), 'ms'); };
  const a = await navigator.gpu?.requestAdapter(); const d = await a.requestDevice(); const q = d.queue;
  for (const format of ['rgba8unorm-srgb', 'rgba8unorm']) for (const f of files) {
    const im = await load(f), w = im.width, h = im.height;
    const mk = () => d.createTexture({ size: [w, h], format, usage: 0x17 });
    const T = mk(), U = mk(), V = mk();
    console.log(f, w, h, format);
    await t(' whole', () => q.copyExternalImageToTexture({ source: im }, { texture: T }, [w, h]));
    await q.onSubmittedWorkDone(); await t(' whole again', () => q.copyExternalImageToTexture({ source: im }, { texture: U }, [w, h])); await q.onSubmittedWorkDone();
    const n = 8; const s = []; for (let i = 0; i < n; i++) { const a = performance.now(); q.copyExternalImageToTexture({ source: im, origin: [0, i * h / n] }, { texture: V, origin: [0, i * h / n] }, [w, h / n]); s.push((performance.now() - a).toFixed(1)); await new Promise((r) => setTimeout(r, 20)); }
    console.log(' strips', s.join(' '));
    const im2 = await load(f); await t(' part of a new one', () => q.copyExternalImageToTexture({ source: im2 }, { texture: V }, [w, 16]));
    const s2 = performance.now(); const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true }); c.drawImage(im2, 0, 0); const data = c.getImageData(0, 0, w, h); console.log(' read back', (performance.now() - s2).toFixed(1)); await t(' writeTexture', () => q.writeTexture({ texture: V }, data.data, { bytesPerRow: w * 4 }, [w, h]));
  }
  const gl = document.querySelector('canvas').getContext('webgl2');
  for (const f of files) { const im = await load(f), w = im.width, h = im.height; const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.SRGB8_ALPHA8, w, h); await t(f + ' gl whole', () => gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, im)); const s = []; for (let i = 0; i < 4; i++) { gl.pixelStorei(gl.UNPACK_SKIP_ROWS, i * h / 4); const a = performance.now(); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, i * h / 4, w, h / 4, gl.RGBA, gl.UNSIGNED_BYTE, im); s.push((performance.now() - a).toFixed(1)); } console.log(' gl strips', s.join(' '), gl.getError()); }
}, files);
await browser.close(); srv.close(); process.exit(0);
