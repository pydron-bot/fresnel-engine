cat > scripts/zz-play.mjs <<'EOF_PLAY'
// Scenarios beside the official check: early drop into the breaking wave, wave button, stirring, tilting, a crowd, honey, snow.
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { launchGpuBrowser } from './headless-gpu.mjs';
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const { outputFiles } = await build({ stdin: { contents: `export { WebGpuLiquids } from ${JSON.stringify(resolve(args.src ?? 'src/experimental/liquids', 'gpuLiquids.ts'))};`, resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'Liquids' });
const browser = await launchGpuBrowser();
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('console', (m) => console.log(m.text()));
await page.route('http://localhost/', (r) => r.fulfill({ contentType: 'text/html', body: '<canvas width="64" height="64"></canvas>' }));
await page.goto('http://localhost/');
await page.addScriptTag({ content: outputFiles[0].text });
for (const late of args.late.split(',').map(Number)) for (const tier of args.tiers.split(',')) for (const what of (args.what ?? 'early,play,honey,snow,crowd').split(',')) {
  const from = Date.now();
  const line = await page.evaluate(async ([tier, late, what]) => {
    const L = new globalThis.Liquids.WebGpuLiquids(document.querySelector('canvas').cloneNode(), tier);
    const make = GPUDevice.prototype.createBuffer; GPUDevice.prototype.createBuffer = function (d) { return make.call(this, d.usage & GPUBufferUsage.STORAGE ? { ...d, usage: d.usage | GPUBufferUsage.COPY_SRC } : d); };
    await L.init();
    GPUDevice.prototype.createBuffer = make;
    const faults = []; L.device.addEventListener('uncapturederror', (e) => faults.push(e.error.message));
    const read = async (from) => { const b = L.device.createBuffer({ size: from.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }); const e = L.device.createCommandEncoder(); e.copyBufferToBuffer(from, 0, b, 0, from.size); L.device.queue.submit([e.finish()]); await b.mapAsync(GPUMapMode.READ); const a = new Float32Array(b.getMappedRange().slice(0)); b.destroy(); return a; };
    const level = async () => { const p = await read(L.posBuf), v = await read(L.velBuf), ys = [], js = []; for (let i = 0; i < p.length; i += 4) { ys.push(p[i + 1]); js.push(v[i + 3]); } const at = (a, q) => a.sort((x, y) => x - y)[Math.floor(a.length * q)].toFixed(3); const h = mat === 'water' ? Array.from(await read(L.waterHeightA)) : [0]; return `particles 50% ${at(ys, 0.5)} 95% ${at(ys, 0.95)} J 10% ${at(js, 0.1)} 50% ${at(js, 0.5)} 90% ${at(js, 0.9)} drawn surface ${at(h, 0.1)} ${at(h, 0.5)} ${at(h, 0.9)}`; };
    const levels = [];
    const mat = { early: 'water', play: 'water', crowd: 'water' }[what] ?? what;
    L.setMaterial(mat);
    let tick = 0, held = [];
    for (const b of L.forceStage) { const map = b.mapAsync.bind(b); b.mapAsync = async (m) => { const due = tick + late; await map(m); await new Promise((go) => held.push({ due, go })); }; }
    const drops = { early: [[0.1, 'crate', 0.34, -0.1], [0.1, 'duck', 0.3, 0.14], [1, 'ball', 0.14, -0.04]],
      play: [[1.5, 'crate', 0.34, -0.1], [1.5, 'duck', -0.26, 0.14], [2, 'ball', 0.14, -0.04]],
      honey: [[0.5, 'crate', 0.34, -0.1], [0.5, 'duck', 0.05, 0], [6, 'duck', -0.26, 0.14], [6, 'ball', 0.14, -0.04]],
      snow: [[0.5, 'crate', 0.34, -0.1], [2, 'duck', 0, 0], [2, 'ball', 0.14, -0.04]],
      crowd: [0, 1, 2, 3, 4, 5].map((i) => [2 + i * 0.4, i % 2 ? 'crate' : 'duck', 0.1, 0]) }[what];
    const end = { play: 17, crowd: 12 }[what] ?? 10;
    const seen = new Map(); let phases = [];
    for (tick = 1; tick <= end * 60; tick++) {
      const t = tick / 60;
      held = held.filter((h) => h.due > tick || void h.go());
      await new Promise((r) => setTimeout(r));
      while (drops.length && t >= drops[0][0]) { const [, k, x, z] = drops.shift(); L.dropFloater(k, x, 0.88, z); }
      if (what === 'play') {
        if (tick === 240 || tick === 270 || tick === 300) L.addWave();
        const s = t > 6 && t < 7.5;
        L.stirActive = s;
        if (s) { const a = (t - 6) * 8; L.stirPos = [0.4 * Math.cos(a), 0.2, 0.3 * Math.sin(a)]; L.stirVel = [-3 * Math.sin(a), 0, 2.4 * Math.cos(a)]; }
        L.tiltX = t > 8 && t < 10 ? 0.49 : 0;
      }
      L.tick(t);
      await L.device.queue.onSubmittedWorkDone();
      for (const b of L.floaters) {
        let r = seen.get(b.id); if (!r) seen.set(b.id, r = { kind: b.kind, top: 0, up: 0, side: 0, low: 9, high: 0, bad: 0 });
        if (![b.x, b.y, b.z, b.vx, b.vy, b.vz].every(Number.isFinite)) r.bad++;
        if (b.vy > 0.05) r.top = Math.max(r.top, b.y);
        r.up = Math.max(r.up, b.vy); r.side = Math.max(r.side, Math.hypot(b.vx, b.vz));
        if (t > end - 3) { r.low = Math.min(r.low, b.y); r.high = Math.max(r.high, b.y); }
      }
      if (tick === end * 60 || tick === 230 || tick === 600) levels.push('   at ' + (tick / 60).toFixed(1) + ' s ' + await level());
      if (tick % 60 === 0) phases.push(L.floaters.map((b) => b.y.toFixed(2)).join('/'));
    }
    L.dispose();
    return [...seen.values()].map((r) => `   ${r.kind}: top ${r.top.toFixed(3)} up ${r.up.toFixed(2)} side ${r.side.toFixed(2)} last3s ${r.low.toFixed(3)}-${r.high.toFixed(3)}${r.bad ? ' NAN ' + r.bad : ''}`).join('\n') + '\n   each s: ' + phases.join(' ') + '\n' + levels.join('\n') + (faults.length ? '\n   FAULT ' + faults[0] : '');
  }, [tier, late, what]);
  console.log(`== ${tier} ${what} late ${late} (${Math.round((Date.now() - from) / 1000)} s)\n${line}`);
}
await browser.close();
EOF_PLAY
mkdir -p old/src/experimental; git fetch -q origin wip/next-land --depth=60; git archive 73aba16a src/experimental/liquids | tar x -C old
node scripts/zz-play.mjs --tiers=high,phone --late=9 --what=play,honey,snow --src=old/src/experimental/liquids
