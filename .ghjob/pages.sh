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
import { open, ready, show } from './zz-common.mjs';
for (const q of ['tier=phone', 'tier=phone&backend=webgl', 'tier=low', 'tier=medium&backend=webgl', 'tier=high']) {
  const t = Date.now();
  try {
    const { b, p, errors } = await open(q);
    await ready(p);
    console.log('\n==', q, ((Date.now() - t) / 1000).toFixed(0) + 's', JSON.stringify(await p.evaluate(async () => ({ s: __grass.stats(), c: await __grass.readCounts() }))));
    for (const cam of ['eye', 'backlit', 'high', 'closeup', 'chase']) {
      const r = await p.evaluate(async (cam) => {
        const g = __grass, seq = g.pipeline.perf.compileSequence, f = g.stats().frames; g.lab.set('cam', cam);
        while (g.stats().frames < f + 3) await new Promise((r) => setTimeout(r, 200));
        return { ev: g.pipeline.perf.compileEventsSince(seq).map((e) => `${e.kind}:${e.label}:${e.ms?.toFixed?.(0)}`), c: await g.readCounts() };
      }, cam);
      console.log(cam, 'compiled in play:', r.ev.length, r.ev.slice(0, 4).join(' | '), 'blades', r.c.totalBlades, r.c.lod0Drawn, r.c.lod1Drawn, r.c.lod2Tufts, r.c.underTufts);
    }
    show(q, errors); await b.close();
  } catch (e) { console.log(q, 'FAILED', String(e).slice(0, 300)); }
}
EOM
timeout 2400 node scripts/zz.mjs; C=$?; kill $V; exit $C
