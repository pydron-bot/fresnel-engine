import { assert, loseGpu, runChecks } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/reliability-lib.mjs';
const drawn = (page) => page.waitForFunction(() => { const t = window.__tether; return !t.recovery.active && !t.renderer.busy && !t.renderer.pipeline.failed && t.renderer.pipeline.renderer.info.frame > 2; });
await runChecks({ dist: 'dist-tether', size: { width: 393, height: 700 },
  async open({ page, base, backend, turn }) { page.setDefaultTimeout(60000); await turn(393, 700); await page.goto(`${base}index.html?seed=1&tier=phone&backend=${backend}`); await page.waitForFunction(() => window.__tether); },
  checks: { async 'simple graphics'(phone) {
    const { page, expected } = phone; expected.push(/lost|destroy/i);
    await page.tap('#deploy'); await drawn(page);
    await page.evaluate(() => { window.__old = true; sessionStorage.setItem('tether.gpuRecovered', String(Date.now())); });
    await page.evaluate(`(${loseGpu})(window.__tether.renderer.pipeline.renderer)`);
    await page.waitForSelector('#renderer-lost'); await phone.turn(700, 393); await phone.shot('x-gave-up-landscape');
    await page.tap('#renderer-lost button:last-of-type');
    await page.waitForFunction(() => !window.__old && window.__tether);
    console.log('  ', page.url()); await phone.shot('x-simple-menu');
    assert.match(page.url(), /tier=phone/); assert.match(page.url(), /backend=webgl/);
    try { await page.tap('#deploy'); await page.waitForFunction(() => document.body.dataset.screen === 'playing'); await drawn(page); }
    catch (e) { console.log('  ', JSON.stringify(await page.evaluate(() => { const t = window.__tether; return [document.body.dataset.screen, t.recovery.active, t.renderer.busy, t.renderer.pipeline.failed, t.renderer.pipeline.renderer.info.frame]; }))); throw e; }
    assert(await phone.contrast('#view canvas') > 40); await phone.shot('x-simple');
  } } });
