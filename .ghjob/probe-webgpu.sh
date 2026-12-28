set -e
cat > vite.one.config.ts <<'C'
import base from './vite.config';
const b = base as any;
export default { ...b, build: { ...b.build, rollupOptions: { ...b.build.rollupOptions, input: { index: 'examples/index.html', scans: 'examples/features/scans/index.html' } } } };
C
npx vite build -c vite.one.config.ts > /tmp/scratch/build.log 2>&1 || { tail -40 /tmp/scratch/build.log; exit 1; }
cat > probe.mjs <<'P'
import { spawn } from 'node:child_process';
import { launchGpuBrowser } from './scripts/headless-gpu.mjs';
const srv = spawn('npx', ['vite', 'preview', '--port', '5392', '--strictPort'], { stdio: 'ignore', detached: true });
for (let i = 0; i < 100; i++) { try { if ((await fetch('http://localhost:5392/features/scans/index.html')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }
let bad = 0; const check = (ok, what) => { console.log(ok ? 'ok  ' : 'BAD ', what); if (!ok) bad++; };
for (const backend of [process.argv[2]]) {
  const b = await launchGpuBrowser('vulkan'), p = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage(), errors = [];
  p.setDefaultTimeout(1000000);
  p.on('pageerror', (e) => errors.push(e.message.slice(0, 300)));
  p.on('console', (m) => { if (m.type() === 'error' || /validation/i.test(m.text())) errors.push(m.text().slice(0, 300)); });
  await p.goto(`http://localhost:5392/features/scans/index.html?tier=ultra&backend=${backend}&scale=0.15&reveal=1&hold`);
  await p.waitForFunction(() => window.done);
  const rest = async (what) => {
    const r = await p.evaluate(async () => {
      const s = window.__scans, frame = () => new Promise((r) => requestAnimationFrame(r)), sorter = () => s.splats.sorter;
      let same = 0, was = -1, n = 0; const t = performance.now();
      while (same < 240 && performance.now() - t < 120000) { await frame(); s.step(1 / 60); n++; if (sorter().sorts === was && !sorter().busy) same++; else same = 0; was = sorter().sorts; }
      const m = s.splats.mesh; m.updateMatrixWorld();
      const e = s.camera.position.clone().applyMatrix4(m.matrixWorld.clone().invert()), o = m.geometry.attributes.order.array, q = s.splats.cloud.position;
      const near = s.splats.radius / 2, d = (i) => Math.hypot(q[i * 3] - e.x, q[i * 3 + 1] - e.y, q[i * 3 + 2] - e.z);
      let wrong = 0; for (let i = 1; i < o.length; i++) { const a = d(o[i - 1]), c = d(o[i]); if (c > a + 0.03 + 2 * (a + near) ** 2 / near / 65535) wrong++; }
      return { rested: same >= 240, frames: n, sorts: was, ms: +sorter().took.toFixed(1), worker: sorter().inWorker, splats: o.length, wrong, backend: window.__fresnel.stats().backend, size: window.__fresnel.stats().size, pipelines: window.__fresnel.stats().pipelines, madeAtStart: window.__fresnel.stats().madeAtStart };
    });
    console.log(backend, what, JSON.stringify(r));
    check(r.rested, `${what}: the sorter rests`); check(r.wrong === 0, `${what}: the order is the one for where the eye stands`);
    return r;
  };
  const swing = async () => {
    await p.mouse.move(480, 200); await p.mouse.down();
    for (let i = 1; i <= 8; i++) { await p.mouse.move(480 + i * 45, 200 + i * 4); await p.evaluate(async () => { for (let k = 0; k < 3; k++) { await new Promise((r) => requestAnimationFrame(r)); window.__scans.step(1 / 60); } }); }
    await p.mouse.up();
  };
  const toLook = async () => { await p.evaluate(() => { const s = window.__scans; s.renderer.render = () => {}; s.setMode('look'); }); await p.addStyleTag({ content: '#lab-loader,#scan-ui,body>*:not(canvas){pointer-events:none!important}' }); };
  await toLook(); const a = await rest('garden, still'); await swing(); const c = await rest('garden, after a quick turn');
  check(c.sorts > a.sorts, 'the turn asked for orders');
  await p.evaluate(() => { delete window.__scans.renderer.render; window.__scans.step(1 / 60); });
  await p.evaluate(async () => {
    // A place of 20 m with a million splats: a floor, four walls, and trees 400 m away.
    const n = 1e6, buf = new ArrayBuffer(n * 32), f = new Float32Array(buf), u = new Uint8Array(buf); let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < n; i++) {
      const k = r(), o = i * 8, w = r() * 20 - 10; let x = w, y = 0, z = r() * 20 - 10;
      if (k > 0.98) { const an = r() * 6.283; x = Math.sin(an) * (300 + r() * 100); z = Math.cos(an) * (300 + r() * 100); y = r() * 12; } else if (k > 0.6) { y = r() * 4; if (r() < 0.5) z = r() < 0.5 ? -10 : 10; else { z = w; x = r() < 0.5 ? -10 : 10; } }
      f[o] = x; f[o + 1] = y; f[o + 2] = z; f[o + 3] = f[o + 4] = f[o + 5] = 0.02;
      const c = i * 32 + 24; u[c] = r() * 255; u[c + 1] = 140; u[c + 2] = 90; u[c + 3] = 230; u[c + 4] = 255; u[c + 5] = u[c + 6] = u[c + 7] = 128;
    }
    await window.__scans.open(new File([buf], 'million.splat'));
  });
  check(await p.evaluate(() => window.__scans.splats.count) === 1e6, 'a scan of a million splats is open, none left out');
  await toLook(); const m = await rest('a million, still'); await swing(); const q = await rest('a million, after a quick turn');
  check(q.sorts > m.sorts, 'the turn asked for orders');
  await p.evaluate(async () => { const s = window.__scans; delete s.renderer.render; s.step(1 / 60); await new Promise((r) => setTimeout(r, 30000)); });
  check(errors.length === 0, 'no errors ' + errors.slice(0, 5).join(' | '));
  await b.close();
}
process.kill(-srv.pid); console.log('bad', bad); process.exit(bad ? 1 : 0);
P
node probe.mjs webgpu
