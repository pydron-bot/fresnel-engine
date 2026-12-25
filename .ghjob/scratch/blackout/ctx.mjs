import { serve } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/visual/run.mjs';
import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
import { held, holdStill, reseed } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/visual/still.mjs';
const srv = await serve('/home/runner/work/fresnel-engine/fresnel-engine/dist-demo');
const browser = await launchGpuBrowser();
const backend = process.argv[2] ?? 'webgpu';
try {
  const page = await (await browser.newContext({ viewport: { width: 480, height: 270 }, serviceWorkers: 'block' })).newPage();
  page.setDefaultTimeout(900000);
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message.slice(0, 400)));
  await holdStill(page, { ready: () => window.__fresnel?.stats?.().frames >= 1 });
  await page.goto(`${srv.url}curbside-city/index.html?map=city&tier=${process.argv[3] ?? 'high'}&play=1${backend === 'webgl' ? '&backend=webgl&webgl' : ''}`);
  await held(page); await reseed(page);
  const step = (n) => page.evaluate((k) => window.__still.step(k, 50), n);
  const nodes = () => page.evaluate(() => window.curbsideDemo.pipeline.perf.compileLog.filter((c) => c.kind === 'node').map((c) => c.seq + ' ' + c.label));
  const report = async (name) => { const n = await nodes(), fresh = n.filter((x) => +x.split(' ')[0] > last); last = Math.max(last, ...n.map((x) => +x.split(' ')[0])); console.log(name, 'built', fresh.length, fresh.slice(0, 40).join(' | ')); };
  let last = 0;
  await report('loaded'); await step(10); await report('10 frames');
  await page.evaluate(() => {
    const r = window.curbsideDemo.pipeline.renderer, seen = window.__seen = new Map(), own = r._renderContexts, get = own.get;
    own.get = function (rt, mrt, d) { const c = get.call(this, rt, mrt, d); const s = window.curbsideDemo.pipeline.scene ?? window.curbsideDemo.scene; if (/^Shadow Map/.test(s.name)) { const t = rt; seen.set([s.name, t && [t.textures.length, t.texture.format, t.texture.type, t.samples, t.depthBuffer, t.stencilBuffer].join(':'), mrt && mrt.id, d, 'ctx' + c.id, 'mat' + s.overrideMaterial?.id, 'cn' + r.contextNode.id].join(' '), 1); } return c; };
  });
  await page.evaluate(() => window.curbsideDemo.setTime(22)); await step(10); await report('night 10'); await step(10); await step(10); await report('night 30');
  console.log(await page.evaluate(() => [...window.__seen.keys()].join('\n')));
} catch (e) { console.log(String(e.stack ?? e)); process.exitCode = 1; } finally { await browser.close(); srv.close?.(); }
process.exit();
