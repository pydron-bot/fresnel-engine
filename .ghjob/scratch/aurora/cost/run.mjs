import { readFileSync } from 'node:fs'; import { createServer } from 'node:http'; import { pathToFileURL } from 'node:url';
const { launchGpuBrowser } = await import(pathToFileURL(process.cwd() + '/scripts/headless-gpu.mjs'));
const js = readFileSync(new URL('./page.js', import.meta.url));
const srv = createServer((q, s) => q.url.endsWith('.js') ? (s.setHeader('content-type', 'text/javascript'), s.end(js)) : (s.setHeader('content-type', 'text/html'), s.end('<script type=module src=/page.js></script>')));
await new Promise((k) => srv.listen(0, '127.0.0.1', k));
let bad = 0;
for (const webgl of [true, false]) for (const region of ['northridge', 'city']) {
  const b = await launchGpuBrowser(webgl ? 'swiftshader' : 'vulkan'); const p = await b.newPage(); p.setDefaultTimeout(300000);
  p.on('console', (m) => { if (m.type() !== 'log') console.log(m.text().slice(0, 400)); }); p.on('pageerror', (e) => { bad = 1; console.log('ERR', e.message); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/`); await p.waitForFunction(() => window.run);
  console.log(JSON.stringify(await p.evaluate(([w, r]) => window.run(w, r), [webgl, region]))); await b.close();
}
srv.close(); process.exit(bad);
