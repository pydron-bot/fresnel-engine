set -u
npx vite --port 4300 --strictPort > /tmp/scratch/vite.log 2>&1 &
V=$!
for i in $(seq 60); do curl -sf http://localhost:4300/features/grass/index.html >/dev/null && break; sleep 1; done

cat > scripts/zz-common.mjs <<'EOC'
import { launchGpuBrowser } from "./headless-gpu.mjs";
import { setTimeout as sleep } from "node:timers/promises";
export const open = async (q, vp = { width: 480, height: 270 }, init) => {
  const b = await launchGpuBrowser("vulkan"); const c = await b.newContext({ viewport: vp }); const p = await c.newPage(); const errors = [];
  p.on("pageerror", (e) => errors.push("pageerror: " + e.message.split("\n")[0].slice(0, 300)));
  p.on("console", (m) => { const t = m.text(); if (m.type() === "error" || /validation|Invalid|WebGPU.*error/i.test(t)) errors.push(m.type() + ": " + t.slice(0, 400)); });
  if (init) await p.addInitScript(init);
  await p.goto("http://localhost:4300/features/grass/index.html?" + q, { timeout: 120000 });
  return { b, p, errors };
};
export const ready = (p, n = 2) => p.waitForFunction((n) => (globalThis.__grass?.stats().frames ?? 0) >= n, n, { timeout: 600000, polling: 500 });
export const show = (l, e) => { const m = new Map(); for (const x of e) m.set(x, (m.get(x) ?? 0) + 1); console.log(l, "errors:", m.size, "kinds"); for (const [k, v] of [...m].slice(0, 6)) console.log("   x" + v, k); };
export const pixels = async (p) => { const png = (await p.screenshot({ timeout: 240000 })).toString("base64"); return p.evaluate(async (s) => { const i = await createImageBitmap(await (await fetch("data:image/png;base64," + s)).blob()); const c = new OffscreenCanvas(i.width, i.height), g = c.getContext("2d"); g.drawImage(i, 0, 0); return { w: i.width, h: i.height, d: [...g.getImageData(0, 0, i.width, i.height).data] }; }, png); };
export { sleep };

EOC
cat > scripts/zz.mjs <<'EOM'
import { open, ready, show, pixels, sleep } from './zz-common.mjs';
{
  const { b, p, errors } = await open('tier=ultra');
  await ready(p); await sleep(2000);
  console.log('ultra', JSON.stringify(await p.evaluate(() => { const s = __grass.pipeline.settings ?? {}; return { aa: s.aa, up: s.upscaler, st: __grass.stats() }; })));
  show('ultra meadow', errors); errors.length = 0;
  await p.evaluate(() => { __grass.lab.set('cam', 'closeup'); }); const f = await p.evaluate(() => __grass.stats().frames);
  await ready(p, f + 4); show('ultra after choosing Close-up', errors); errors.length = 0;
  await p.evaluate(() => { __grass.lab.set('cam', 'chase'); __grass.pipeline.set('view', 'velocity'); });
  await ready(p, f + 12); await sleep(3000);
  await p.addStyleTag({ content: '.lab-bar,.lab-panel{display:none!important}' });
  await p.evaluate(() => { __grass.loop.stop(); });
  const med = (l) => l.sort((a, b) => a - b)[l.length >> 1];
  for (const cam of ['chase', 'eye', 'high']) {
    await p.evaluate((c) => { __grass.setCam(c); for (let i = 0; i < 3; i++) __grass.step(1 / 30); }, cam);
    for (const on of [false, true]) {
      const want = await p.evaluate((on) => {
        const g = __grass, c = g.camera; g.setGrass(on); g.step(1 / 30);
        const at = (v) => { const q = v.clone().applyMatrix4(c.matrixWorldInverse); const w = -q.z; q.applyMatrix4(c.projectionMatrix); return [q.x, q.y, w]; };
        c.updateMatrixWorld(); const o = c.position.clone().set(0, 0, 0), a = at(o); g.step(1 / 30); c.updateMatrixWorld(); const d = at(o);
        return { originNdcVelocity: [(d[0] - a[0]).toFixed(4), (d[1] - a[1]).toFixed(4)], originInFront: d[2].toFixed(1) };
      }, on);
      const i = await pixels(p), out = [];
      for (const [x0, x1] of [[0.05, 0.3], [0.7, 0.95]]) { const R = [], G = [], B = []; for (let y = i.h * 0.8 | 0; y < i.h * 0.97; y++) for (let x = i.w * x0 | 0; x < i.w * x1; x++) { const o = (y * i.w + x) * 4; R.push(i.d[o]); G.push(i.d[o + 1]); B.push(i.d[o + 2]); } out.push([med(R), med(G), med(B)]); }
      console.log(cam, on ? 'grass on ' : 'grass off', 'velocity colour left', out[0].join(','), 'right', out[1].join(','), JSON.stringify(want));
    }
  }
  show('velocity view', errors); await b.close();
}
EOM
timeout 2400 node scripts/zz.mjs; C=$?; kill $V; exit $C
