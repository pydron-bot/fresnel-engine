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
const css = '.lab-bar,.lab-panel{display:none!important}';
for (const q of ['tier=phone&backend=webgl&auto=0&cam=eye', 'tier=phone&auto=0&cam=eye', 'tier=phone&cam=eye']) {
  const { b, p, errors } = await open(q); await ready(p, 5); await p.addStyleTag({ content: css }); await sleep(1500);
  const f0 = await p.evaluate(() => __grass.stats().frames), a = await pixels(p); await sleep(6000); const c = await pixels(p), f1 = await p.evaluate(() => __grass.stats().frames);
  let n = 0; for (let i = 0; i < a.d.length; i += 4) if (Math.abs(a.d[i] - c.d[i]) + Math.abs(a.d[i + 1] - c.d[i + 1]) + Math.abs(a.d[i + 2] - c.d[i + 2]) > 6) n++;
  console.log(q, `frames ${f0} -> ${f1}: ${n} of ${a.d.length / 4} pixels changed`);
  if (q.includes('webgl')) { const d = async (v) => { await p.evaluate((v) => __grass.lab.set('density', v), v); await sleep(3000); return p.evaluate(async () => (await __grass.readCounts()).totalBlades); }; console.log('webgl, camera still: blades at density 1:', await d(1), 'at 0.3:', await d(0.3)); }
  show(q, errors); await b.close();
}
{ // A graphics device that is lost again and again.
  let loads = 0; const { b, p } = await open('tier=phone', undefined, `const r = GPUAdapter.prototype.requestDevice; GPUAdapter.prototype.requestDevice = async function (...a) { const d = await r.apply(this, a); let go; const l = new Promise((k) => { go = k; }); Object.defineProperty(d, 'lost', { value: l }); setTimeout(() => go({ reason: 'unknown', message: 'test loss' }), 6000); return d; };`);
  p.on('framenavigated', () => loads++); await sleep(90000);
  console.log('device lost 6 s after each start: page loaded again', loads, 'times in 90 s; asks the visitor:', await p.evaluate(() => !!document.querySelector('.moments-again')).catch(() => 'navigating')); await b.close();
}
EOM
timeout 2400 node scripts/zz.mjs; C=$?; kill $V; exit $C
