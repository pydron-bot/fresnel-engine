import { preview } from 'vite';
import { launchGpuBrowser } from './scripts/headless-gpu.mjs';
const backend = process.argv[2] ?? 'webgpu', extra = 'tier=phone' + (backend === 'webgl' ? '&backend=webgl' : '');
const server = await preview({ configFile: false, build: { outDir: 'dist-demo' }, preview: { host: '127.0.0.1', port: 0 } });
const base = `http://127.0.0.1:${server.httpServer.address().port}/`;
const browser = await launchGpuBrowser(backend === 'webgl' ? 'swiftshader' : 'vulkan');
let bad = 0;
const page = await browser.newPage({ viewport: { width: 390, height: 640 } });
page.on('pageerror', (e) => { bad++; console.log('  ERROR', e.message.slice(0, 300)); });
page.on('console', (m) => m.type() === 'error' && console.log('  console', m.text().slice(0, 200)));
const stats = () => page.evaluate(() => globalThis.__fresnel.stats());
const ready = async (path) => { await page.goto(base + path); await page.waitForFunction(() => globalThis.__fresnel?.stats().frames > 2, null, { timeout: 120_000 }); };
const say = (ok, ...text) => { if (!ok) bad++; console.log(ok ? 'ok ' : 'BAD', ...text); };

console.log('frame-lab', backend);
await ready('frame-lab/index.html?' + extra);
for (const [set, value] of [['steps', '20'], ['steps', '5'], ['steps', '60'], ['pictures', '30'], ['pictures', '10'], ['pictures', '0'], ['time', '0.25'], ['time', '0'], ['time', '1']]) {
  const button = page.locator(`fieldset[data-set=${set}] button[value="${value}"]`);
  await button.click(); await page.waitForTimeout(2600);
  say((await button.getAttribute('aria-pressed')) === 'true', set, value, '|', await page.locator('#counts').textContent());
}
console.log('courtyard', backend);
await ready('courtyard/index.html?' + extra);
const text = () => page.locator('#say').textContent();
const until = async (what, test, ms = 60_000) => { const end = Date.now() + ms; let s; do { s = await stats(); s.text = await text(); if (test(s)) { say(true, what, JSON.stringify(s.you), s.text); return s; } await page.waitForTimeout(150); } while (Date.now() < end); say(false, what, JSON.stringify(s?.you), s?.text); return s; };
const from = (await stats()).you; console.log('  starts at', JSON.stringify(from), await text());
for (const [key, axis, sign] of [['KeyW', 'z', -1], ['KeyS', 'z', 1], ['KeyA', 'x', -1], ['KeyD', 'x', 1], ['ArrowUp', 'z', -1], ['ArrowRight', 'x', 1]]) {
  const a = (await stats()).you; await page.keyboard.down(key); await page.waitForTimeout(1500); await page.keyboard.up(key); await page.waitForTimeout(400); const b = (await stats()).you;
  say((b[axis] - a[axis]) * sign > 0, key, JSON.stringify(a), '->', JSON.stringify(b));
}
/** Taps the ground at x, z, by the camera of main.ts. */
const tap = async (x, z) => {
  const p = await page.evaluate(([x, z]) => {
    const wide = innerWidth / innerHeight, far = Math.max(22, 24 / wide), cam = [0, far * 0.78, far * 0.66], look = [0, 0, wide < 1 ? 1.5 : 1.2];
    const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), unit = (a) => a.map((v) => v / Math.hypot(...a));
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const f = unit(sub(look, cam)), r = unit(cross(f, [0, 1, 0])), u = cross(r, f), d = sub([x, 0, z], cam);
    return { x: dot(d, r) / dot(d, f), y: dot(d, u) / dot(d, f), wide };
  }, [x, z]);
  const fov = Number(process.env.FOV) * Math.PI / 180, k = 1 / Math.tan(fov / 2);
  await page.mouse.click(195 * (1 + (p.x * k) / p.wide), 320 * (1 - p.y * k));
};
await tap(5.5, 4); await until('tap on the plate: you stand on it', (s) => s.onPlate);
await until('the door says it is open', (s) => /door is open|light has found/i.test(s.text));
await tap(5.0, -2); await until('through the door', (s) => s.you.z < -1.2, 25_000);
await tap(3.5, 1.2); await page.waitForTimeout(500); await tap(-3, -4.6); await until('the light finds you', (s) => s.seen, 90_000);

console.log('from-three', backend);
for (const step of [1, 2, 3, 4]) {
  await page.goto(`${base}from-three/index.html?${extra}`); await page.waitForFunction(() => globalThis.__fresnel?.stats().frames > 2, null, { timeout: 120_000 });
  await page.locator('nav a').nth(step - 1).click(); await page.waitForFunction((n) => globalThis.__fresnel?.stats().step == n && globalThis.__fresnel.stats().frames > 2, step, { timeout: 120_000 });
  say(true, 'step', step, await page.locator('#drawn').textContent(), 'marked:', await page.locator('nav a[aria-current]').textContent());
}
await browser.close(); await server.close();
process.exit(bad ? 1 : 0);
