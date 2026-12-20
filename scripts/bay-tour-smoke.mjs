// Browser verification of the 8.x showcase. Run after build:demo.
import { chromium } from 'playwright';
import { preview } from 'vite';
import assert from 'node:assert/strict';

const webgl = process.argv.includes('--webgl'),
  phone = process.argv.includes('--phone');
const server = process.env.BAY_BASE
  ? null
  : await preview({
      build: { outDir: process.env.BAY_DIST ?? '../dist-demo' },
      preview: { host: '127.0.0.1', port: 0 },
    });
const base = process.env.BAY_BASE || server.resolvedUrls.local[0];
const browser = await chromium.launch({
  headless: false,
  args: [
    '--use-angle=vulkan',
    '--enable-features=Vulkan,VulkanFromANGLE',
    '--disable-features=Vaapi,VaapiVideoDecoder',
  ],
});
try {
  const page = await browser.newPage({
    viewport: phone ? { width: 852, height: 320 } : { width: 1152, height: 640 },
    hasTouch: true,
  });
  const errors = [],
    textures = new Set();
  page.setDefaultTimeout(75000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 500));
  });
  page.on('response', (r) => {
    if (/\/(granite|asphalt|cedar)[-\w]*\.webp/.test(r.url())) textures.add(r.url());
    if (r.status() >= 400) errors.push(r.url());
  });
  const shot = async (id) => {
    if (process.env.ROADMAP_SHOTS) await page.screenshot({ path: process.env.ROADMAP_SHOTS + '/' + id + '.png' });
  };
  const state = () => page.evaluate(() => window.__fresnel.stats());
  const advance = async (n = 15) =>
    page.waitForFunction((f) => window.__fresnel.stats().frames >= f, (await state()).frames + n);
  const launch = async (id) => {
    await page.tap('#menu');
    await page.tap('#' + id);
    await advance();
  };
  const query = 'tier=' + (phone ? 'phone' : 'high') + (webgl ? '&backend=webgl' : '');
  await page.goto(base + 'bay/index.html?' + query);
  await page.waitForFunction(() => window.__fresnel?.stats?.().frames > 32);
  const first = await state();
  assert.equal(first.backend, webgl ? 'WebGL 2' : 'WebGPU');
  assert.equal(textures.size, phone ? 0 : 3);
  console.log(first.version, first.backend, first.resolution, textures.size, 'image maps');
  assert.equal(first.governor.enabled, phone);
  await shot('tour');
  await page.tap('#menu');
  const counter = page.locator('#frameMeter');
  assert.ok(await counter.isHidden());
  await page.locator('#fps').check();
  await page.waitForFunction(() => window.__fresnel.stats().frameMeter?.fps > 0);
  assert.match(await counter.textContent(), /FPS · CPU [0-9.]+ ms · GPU ([0-9.]+ ms|N\/A)/);
  await page.locator('#fps').uncheck();
  assert.ok(await counter.isHidden());
  assert.equal((await state()).frameMeter, null);
  await page.locator('#adaptive').setChecked(!phone);
  await advance();
  assert.equal((await state()).governor.enabled, !phone);
  await page.locator('#adaptive').setChecked(phone);
  await page.keyboard.press('Escape');
  await launch('reflections');
  assert.equal((await state()).wetGround, true);
  await shot('wet-film');
  await page.tap('#compare');
  await advance();
  assert.equal((await state()).wetGround, false);
  await shot('original');
  await launch('promenade');
  assert.ok(await page.locator('#compare').isHidden());
  assert.equal((await state()).mode, 'walk');
  await shot('evening');
  await page.tap('#menu');
  await page.locator('#hour').fill('14');
  await page.locator('#rain').fill('0');
  await page.keyboard.press('Escape');
  await advance();
  await shot('stone');
  await launch('summit');
  await advance(80);
  const summit = await state();
  assert.equal(summit.mode, 'fly');
  assert.ok(summit.landscape > 0 && summit.z > 600 && summit.altitude > 120);
  console.log('Highlands', summit.landscape, summit.draws, summit.triangles);
  await shot('summit');
  await page.keyboard.down('w');
  await advance(40);
  await page.keyboard.up('w');
  assert.ok((await state()).z < summit.z - 1);
  for (const [id, outcome] of [
    ['stock', 'fell'],
    ['damped', 'unstable'],
    ['planted', 'held'],
  ]) {
    await launch(id);
    await page.waitForFunction(() => window.__fresnel.stats().trial?.elapsed === 3);
    const r = (await state()).trial;
    console.log(r.label);
    assert.equal(r.assistJ, 0);
    assert.equal(r.status, outcome);
    if (id === 'planted') {
      assert.ok(r.leanDegrees < 5);
      assert.equal(r.balanceState, 'standing');
      assert.equal(r.stability.bothFeet, 30);
      assert.ok(r.rollReversals <= 4);
      await page.waitForFunction(() => window.__fresnel.stats().trialSeconds > 3.5);
      assert.deepEqual((await state()).trial, r);
    }
    await shot(id);
  }
  await page.tap('#menu');
  await page.selectOption('#impulse', '16');
  await page.selectOption('#pushDirection', '0');
  await page.tap('#planted');
  await page.waitForFunction(() => window.__fresnel.stats().trialSeconds >= 3);
  const forward = (await state()).trial;
  assert.equal(forward.impulseNs, 16);
  assert.equal(forward.pushAngle, 0);
  assert.equal(forward.status, 'held');
  await page.tap('#menu');
  await page.selectOption('#impulse', '25');
  await page.tap('#step');
  await page.waitForFunction(() => window.__fresnel.stats().trialSeconds >= 3.1);
  const step = (await state()).trial;
  assert.equal(step.status, 'held');
  assert.ok(step.stepLanded && step.stepDistance > 0.15 && step.assistJ === 0);
  await shot('step');
  await page.tap('#menu');
  await page.selectOption('#impulse', '32');
  await page.selectOption('#pushDirection', '90');
  await page.tap('#recover');
  await page.waitForFunction(() => window.__fresnel.stats().trialSeconds >= 3.1);
  const lateral = (await state()).trial;
  assert.equal(lateral.status, 'held');
  assert.ok(lateral.stepLanded && Math.abs(lateral.stepLateral) > 0.05 && lateral.assistJ === 0);
  await shot('recover');
  await page.tap('#slow');
  assert.equal((await state()).playbackRate, 0.5);
  await page.tap('#slow');
  await launch('crowd');
  assert.equal((await state()).crowd.agents, phone ? 4 : 6);
  await page.tap('#shortcut');
  await page.waitForFunction(() => !window.__fresnel.stats().crowd.pending);
  assert.ok((await state()).crowd.closed);
  await shot('crowd');
  await page.tap('#shortcut');
  assert.equal((await state()).crowd.closed, false);
  await launch('reach');
  assert.equal((await state()).crowd, undefined);
  await page.tap('#highCall');
  await page.waitForFunction(() => {
    const r = window.__fresnel.stats().reach;
    return r?.target === 2 && r.pressed;
  });
  const contact = (await state()).reach;
  assert.ok(contact.target === 2 && contact.error < 0.01);
  await shot('reach');
  await launch('fall');
  assert.equal((await state()).reach, undefined);
  await page.waitForFunction(() => window.__fresnel.stats().fall?.down);
  await shot('down');
  await page.waitForFunction(() => window.__fresnel.stats().fall?.recovered);
  assert.ok((await state()).fall.assistJ > 0);
  await shot('rise');
  await launch('portrait');
  assert.equal((await state()).dof, phone ? 'off' : 'cinematic bokeh');
  await shot('portrait');
  await launch('trail');
  assert.equal((await state()).dof, 'off');
  for (const phase of ['Stairs', 'Turn', 'Ramp', 'Flagstones', 'Standing']) {
    await page.waitForFunction((phase) => window.__fresnel.stats().trail?.phase === phase, phase);
    await shot(phase);
  }
  assert.ok((await state()).trail.done);
  await launch('movement');
  assert.equal((await state()).trail, null);
  await page.waitForFunction(() => window.__fresnel.stats().movement?.phase === 'Jog');
  await shot('jog');
  await page.waitForFunction(() => window.__fresnel.stats().movement?.done);
  assert.equal((await state()).movement.distance, 15.2);
  await page.tap('#replay');
  assert.ok((await state()).movement.elapsed < 2);
  await page.tap('#walk');
  assert.equal((await state()).movement, null);
  await page.tap('#break');
  await page.waitForFunction(() => window.__fresnel.stats().fragments === 30);
  await advance(8);
  await shot('fragments');
  await page.waitForFunction(() => window.__fresnel.stats().fragments === 0);
  await page.tap('#kick');
  await page.waitForFunction(() => window.__fresnel.stats().awake > 0);
  assert.equal((await state()).fragments, 30);
  assert.deepEqual(errors, []);
  assert.equal((await state()).probe, 0);
  await launch('coupe');
  for (const id of ['coupe', 'market', 'marina', 'beacon', 'facades', 'sundown', 'cove', 'moon']) {
    assert.equal((await state()).waterfront, id);
    assert.equal((await state()).probe, phone ? 64 : 128);
    await shot(id);
    await page.tap('#nextView');
    await advance();
  }
  assert.equal((await state()).waterfront, 'coupe');
  await page.tap('#drive');
  await advance();
  assert.equal((await state()).mode, 'drive');
  assert.ok(await page.locator('#views').isHidden());
  assert.deepEqual(errors, []);
  await page.tap('#camera');
  await advance();
  assert.ok((await state()).cockpit);
  await shot('cockpit');
  await page.tap('#camera');
  assert.equal((await state()).cockpit, false);
  await launch('handling');
  assert.ok((await state()).dynamics?.loads.fl > 0);
  await launch('repair');
  assert.equal((await state()).dynamics.damage, 0);
  await launch('gloss');
  assert.equal((await state()).dynamics, null);
  const previous = (await state()).captures;
  await page.waitForFunction((n) => window.__fresnel.stats().captures > n, previous);
  await page.tap('#menu');
  await page.locator('#live').uncheck();
  await page.keyboard.press('Escape');
  const frozen = (await state()).captures;
  await advance(35);
  assert.equal((await state()).captures, frozen);
  await launch('grove');
  await advance(45);
  assert.ok((await state()).grove && (await state()).landscape > 0);
  await shot('grove');
  assert.deepEqual(errors, []);
  console.log('Tour passed');
} finally {
  await browser.close();
  await server?.close();
}
