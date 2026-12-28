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
const { b, p, errors } = await open('tier=high&auto=0'); await ready(p); await sleep(1500);
await p.addStyleTag({ content: '.lab-bar,.lab-panel{display:none!important}' });
await p.evaluate(() => { __grass.loop.stop(); __grass.lab.set('cam', 'chase'); __grass.pipeline.exposure; });
for (const rays of [true, false]) {
  await p.evaluate((r) => { __grass.pipeline.godRaysStrength = r ? 1 : 0; }, rays);
  let row = [], sun = [];
  for (let k = 0; k < 45; k++) {
    sun.push(await p.evaluate(() => { __grass.step(0.1); const c = __grass.camera, q = c.position.clone().addScaledVector(__grass.sky.sunDir, 100).project(c); return q.z < 1 ? q.x.toFixed(2) + '/' + q.y.toFixed(2) : 'behind'; }));
    const i = await pixels(p); let r = 0, g = 0, n = 0; for (let y = i.h * 0.7 | 0; y < i.h * 0.95; y += 2) for (let x = i.w * 0.03 | 0; x < i.w * 0.25; x += 2) { const o = (y * i.w + x) * 4; r += i.d[o]; g += i.d[o + 1]; n++; } row.push((r / n).toFixed(0) + '/' + (g / n).toFixed(0));
  }
  console.log('god rays', rays, 'grass red/green every 0.1 s:', row.join(' ')); console.log('sun on the screen x/y:', sun.join(' '));
}
show('haze', errors); await b.close();
EOM
timeout 2400 node scripts/zz.mjs; C=$?; kill $V; exit $C
