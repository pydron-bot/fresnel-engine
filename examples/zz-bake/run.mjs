// run.mjs <webgpu|webgl> <port> <json job> : open the page, run the job, print.
import { launchGpuBrowser } from '../../scripts/headless-gpu.mjs';
const [be, port, job] = process.argv.slice(2);
const b = await launchGpuBrowser(be === 'webgl' ? 'swiftshader' : 'vulkan'); const p = await b.newPage({ viewport: { width: 160, height: 160 } });
const t0 = Date.now(); p.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || m.type()==='warning' || t.startsWith('@@')) console.log(((Date.now() - t0) / 1000).toFixed(1), t.slice(0, 900)); }); p.on('pageerror', (e) => console.log('PAGE', e.message));
await p.goto(`http://127.0.0.1:${port}/zz-bake/index.html?backend=${be}`); await p.waitForFunction('window.ready||window.failed', null, { timeout: 300000 });
const o = await p.evaluate((j) => window.run(j), JSON.parse(job)); console.log('done', Array.isArray(o) ? o.length : o.out.length, 'gpu errors', o.errs); await b.close();
