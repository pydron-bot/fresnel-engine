// Headless mobile Chromium. Exercise the real input adapter without needing a GPU.
import { chromium } from 'playwright';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
const bundle = await build({
  bundle: true,
  write: false,
  outdir: 'out',
  stdin: {
    resolveDir: process.cwd(),
    contents: `
    import './examples/tethered/src/style.css';
    import { InputState } from './examples/tethered/src/client/input.ts';
    const canvas=document.querySelector('#view');
    window.pauses=0;
    const input=window.input=new InputState(canvas);
    input.touchEnabled=true;
    input.enabled=true;
    input.onTouchPause=()=>window.pauses++;
    window.refresh=(overrides={},pad=false)=>{
      const p={alive:true,vehicle:-1,seat:0,role:0,nade:0,nades:2,weapon:3,abilityCd:0,nextRole:1,...overrides};
      input.touchFrame(true,p,true,pad);
    };
    refresh();
  `,
  },
});
const text = (suffix) => bundle.outputFiles.find((file) => file.path.endsWith(suffix)).text;
const html =
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/><style>' +
  text('.css') +
  '</style><canvas id="view"></canvas><script>' +
  text('.js') +
  '</script>';
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 852, height: 393 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setContent(html);
  const cdp = await page.context().newCDPSession(page);
  const send = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const control = (name) => page.locator('#touch-controls [data-action="' + name + '"]');
  const point = async (name, id) => {
    const { x, y, width, height } = await control(name).boundingBox();
    return { x: x + width / 2, y: y + height / 2, id };
  };
  const sample = () => page.evaluate(() => input.sample());
  const wait = () =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))),
    );
  for (const [width, height] of [
    [852, 393],
    [667, 320],
    [568, 280],
    [320, 568],
    [390, 844],
    [768, 1024],
    [1024, 768],
  ]) {
    await page.setViewportSize({ width, height });
    for (const left of [false, true]) {
      await page.evaluate((left) => {
        input.leftHanded = left;
        refresh();
      }, left);
      await wait();
      const boxes = await page
        .locator('#touch-controls button:visible')
        .evaluateAll((nodes) =>
          nodes.map((n) => ({ name: n.dataset.action, ...n.getBoundingClientRect().toJSON() })),
        );
      assert(boxes.length >= 13);
      for (const a of boxes) {
        assert(
          a.width >= 44 && a.height >= 44 && a.left >= 0 && a.right <= width && a.top >= 0 && a.bottom <= height,
          a.name + ' out of bounds',
        );
        for (const b of boxes) {
          if (a.name === b.name) continue;
          assert(
            a.left >= b.right || a.right <= b.left || a.bottom <= b.top || a.top >= b.bottom,
            `${width} ${a.name} overlaps ${b.name}`,
          );
        }
      }
      assert.equal(boxes.find((b) => b.name === 'stick').x > width / 2, left);
      if (process.env.TOUCH_PROOF && width === 852 && !left)
        await page.screenshot({ path: process.env.TOUCH_PROOF });
    }
  }
  await page.setViewportSize({ width: 852, height: 393 });
  await page.evaluate(() => {
    input.leftHanded = false;
    refresh();
  });
  await wait();
  await control('ads').tap();
  const stick = await point('stick', 1),
    fire = await point('fire', 2);
  await send('touchStart', stick, fire);
  await send('touchMove', { ...stick, y: stick.y - 60 }, { ...fire, x: fire.x + 60 });
  await wait();
  await page.evaluate(() => input.padFrame({ present: false }, 1 / 60, true));
  const s = await sample();
  assert(s.fire && s.ads && s.mz > 0.9 && s.yaw < 0, JSON.stringify(s));
  await send('touchCancel');
  const idle = await sample();
  assert(!idle.fire && idle.mz === 0);
  await send('touchStart', { x: 450, y: 198, id: 3 });
  await send('touchMove', { x: 551, y: 153, id: 3 });
  await send('touchEnd');
  const look = await sample();
  assert(look.yaw < s.yaw - 0.2 && look.pitch > 0.08);
  await control('jump').tap();
  assert((await sample()).jump);
  assert(!(await sample()).jump);
  await control('swap').tap();
  assert.equal((await sample()).weapon, 1);
  await page.evaluate(() => {
    input.canUse = true;
    refresh();
  });
  await control('use').tap();
  assert((await sample()).use);
  await page.evaluate(() => refresh({ vehicle: 0, seat: 1 }));
  assert(!(await control('stick').isVisible()));
  assert(await control('fire').isVisible());
  await page.evaluate(() => refresh({ alive: false }));
  await control('role2').tap();
  assert.equal((await sample()).weapon, 2);
  await page.evaluate(() => refresh({}, true));
  assert(!(await control('fire').isVisible()));
  await page.touchscreen.tap(441, 182);
  assert(await control('fire').isVisible());
  await control('pause').tap();
  assert.equal(await page.evaluate(() => pauses), 1);
  assert(!(await control('pause').isVisible()));
  assert.deepEqual(errors, []);
  console.log('TETHER touch passed · 7 viewports × both hands · multitouch sticks · swipe · context · pause');
} finally {
  await browser.close();
}
