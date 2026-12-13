// Headless Chrome (Vulkan/NVIDIA) CDP verification for a Fresnel demo page.
// usage: npx vite preview --port 4199 &  then
//        node --experimental-websocket tools/gpuverify.mjs "http://127.0.0.1:4199/curbside-city/index.html?tier=phone&debug=1&demo=auto" /tmp/out 60 15
// Needs --no-sandbox on hive1 (AppArmor userns). Known: ~2 s in the GPU process resets once, logging a few
// MeshDepthMaterial VALIDATE_STATUS errors + context lost/restored on every shadowed demo (also v4.9.0): environmental.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const [url, outPrefix, secondsArg, shotArg] = process.argv.slice(2);
const seconds = Number(secondsArg ?? 40);
const shotEvery = Number(shotArg ?? 0);
const CHROME = '/home/dmw/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome';
const port = 9300 + Math.floor(Math.random() * 400);
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', `--remote-debugging-port=${port}`, '--no-first-run', '--no-default-browser-check',
  '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE',
  '--disable-vulkan-surface', '--window-size=430,860', `--user-data-dir=/tmp/fe-chrome-${port}`, 'about:blank',
], { env: { ...process.env, VK_DRIVER_FILES: '/usr/share/vulkan/icd.d/nvidia_icd.json' }, stdio: ['ignore', 'ignore', 'pipe'] });
let chromeErr = '';
chrome.stderr.on('data', (d) => { chromeErr += d; });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const page = list.find((t) => t.type === 'page');
    if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); break; }
  } catch {}
  await sleep(200);
}
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
const errors = [];
const logs = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') errors.push('EXC ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
  if (m.method === 'Runtime.consoleAPICalled') {
    const text = m.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
    if (m.params.type === 'error') errors.push('console.error ' + text);
    else if (m.params.type === 'warning' || m.params.type === 'warn') logs.push('warn ' + text);
  }
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push('log ' + m.params.entry.text + ' ' + (m.params.entry.url ?? ''));
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 430, height: 860, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url });
const t0 = Date.now();
let shotN = 0;
const samples = [];
const gl = await (async () => { await sleep(4000); return evalJs(`(() => { const c = document.createElement('canvas'); const g = c.getContext('webgl2'); const e = g && g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; })()`); })();
while ((Date.now() - t0) / 1000 < seconds) {
  await sleep(2000);
  const panel = await evalJs(`(document.querySelector('.fe-dbg-panel')?.innerText ?? '').replace(/\\s+/g, ' ')`);
  const m = /(\d+)d · (\d+)k tris/.exec(panel ?? '');
  const fps = /(\d+(?:\.\d+)?)\s*fps/i.exec(panel ?? '');
  if (m) samples.push({ t: Math.round((Date.now() - t0) / 1000), draws: +m[1], ktris: +m[2], fps: fps ? +fps[1] : null });
  if (shotEvery > 0 && (Date.now() - t0) / 1000 > 10 && shotN * shotEvery < (Date.now() - t0) / 1000 - 10) {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(`${outPrefix}-${shotN++}.png`, Buffer.from(shot.result.data, 'base64'));
  }
}
const finalShot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(`${outPrefix}-final.png`, Buffer.from(finalShot.result.data, 'base64'));
const panel = await evalJs(`(document.querySelector('.fe-dbg-panel')?.innerText ?? '')`);
console.log(JSON.stringify({ url, gl, errors, warnings: logs.slice(0, 8), samples, maxDraws: Math.max(0, ...samples.map((s) => s.draws)), maxKTris: Math.max(0, ...samples.map((s) => s.ktris)) }, null, 1));
console.log('--- panel ---\n' + panel.slice(0, 1500));
ws.close();
chrome.kill('SIGKILL');
process.exit(0);
