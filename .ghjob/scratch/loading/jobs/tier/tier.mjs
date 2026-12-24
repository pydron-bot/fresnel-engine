import { launchGpuBrowser } from './scripts/headless-gpu.mjs';
import { serve } from './scripts/visual/run.mjs';
const backend = process.argv[2];
const server = await serve();
const browser = await launchGpuBrowser('vulkan');
const page = await (await browser.newContext({ viewport: { width: 480, height: 270 } })).newPage();
let bad = 0;
page.on('pageerror', (e) => { bad++; console.log('pageerror', e.message.slice(0, 300)); });
page.on('console', (m) => { if (m.type() === 'error' || /Shader.*error|validation/i.test(m.text())) { if (/404|favicon/.test(m.text())) return; bad++; console.log('console', m.text().slice(0, 300)); } });
await page.goto(`${server.url}curbside-city/index.html?map=city&tier=high&play=1&fresneldev=1${backend === 'webgl' ? '&backend=webgl&webgl' : ''}`);
await page.waitForFunction(() => window.curbsideDemo && window.__fresnel?.stats?.().frames >= 3, null, { timeout: 300000, polling: 500 });
const say = (what, ms) => page.evaluate(([w, ms]) => { const r = window.__fresnelPipeline.renderer; const m = r.info.memory; return `${w}: ${ms} ms, tier ${window.__fresnelPipeline.tier}, textures ${m.textures} geometries ${m.geometries} programs ${m.programs}`; }, [what, ms]).then(console.log);
await say('loaded', 0);
for (const t of ['ultra', 'phone', 'high', 'ultra', 'phone', 'high']) {
  const t0 = Date.now();
  const r = await Promise.race([page.evaluate((x) => window.curbsideDemo.applyTier(x).then(() => 'done'), t), new Promise((d) => setTimeout(() => d('NEVER FINISHED'), 300000))]);
  if (r !== 'done') { bad++; console.log(t, r); break; }
  const f = await page.evaluate(() => window.__fresnel.stats().frames);
  await page.waitForFunction((n) => window.__fresnel.stats().frames > n + 5, f, { timeout: 120000, polling: 250 });
  await say(t, Date.now() - t0);
}
await browser.close(); await server.close(); console.log(bad ? `${bad} bad` : 'clean'); process.exit(bad ? 1 : 0);
