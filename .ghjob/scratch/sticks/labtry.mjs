import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
const req = createRequire(process.cwd() + '/package.json');
const { chromium } = await import(req.resolve('playwright').replace(/index\.js$/, 'index.mjs'));
const b = await chromium.launch();
const pages = (await (await fetch('http://localhost:4555/pages')).text()).split(',');
const js = async (c) => (await fetch('http://localhost:4555/eval', { method: 'POST', body: c })).text();
for (const v of pages) {
  const [name, ...u] = v.split('=');
  const p = await b.newPage({ viewport: { width: 393, height: 660 }, hasTouch: true, isMobile: true });
  p.on('console', (m) => console.log(name, 'console', m.text().slice(0, 300)));
  p.on('pageerror', (e) => console.log(name, 'pageerror', e.message));
  p.on('requestfailed', (r) => console.log(name, 'failed', r.url(), r.failure()?.errorText));
  p.on('response', (r) => r.status() >= 400 && console.log(name, r.status(), r.url()));
  await fetch('http://localhost:4555/use?p=' + new URL(u.join('=')).port);
  const t = Date.now();
  await p.goto(u.join('='), { waitUntil: 'load' });
  const ok = await p.waitForFunction(() => window.lab, null, { timeout: 90000 }).then(() => true, () => false);
  console.log(name, 'lab', ok, Date.now() - t, 'ms', await p.evaluate(() => JSON.stringify({ ready: document.documentElement.dataset.ready, rotate: document.getElementById('rotate')?.hidden, scene: document.body.dataset.scene })));
  if (ok) {
    console.log(name, 'start', await js("lab.start('hud-foot')"));
    console.log(name, 'what', await js(`JSON.stringify({at:document.elementFromPoint(200,500)?.className+'/'+document.elementFromPoint(200,500)?.id,rot:getComputedStyle(document.getElementById('rotate')).display+document.getElementById('rotate').hidden,layer:getComputedStyle(document.querySelector('.touch-layer')).display+getComputedStyle(document.querySelector('.touch-layer')).visibility,html:document.documentElement.className,body:JSON.stringify(document.body.dataset)})`));
    await p.touchscreen.tap(200, 500);
    console.log(name, 'lastDown', await js('lab.lastDown'), 'state', await js("lab.state('x')"));
    for (const q of ['.hud-pause', '#talk-btn', '.btn-fire', '.tbtn']) console.log(name, q, await js(`JSON.stringify(lab.at('${q}'))`));
    console.log(name, 'talk', await js("lab.start('talk')"), await js("JSON.stringify(lab.at('.talk-choices button'))"));
  }
  await p.close();
}
await b.close();
