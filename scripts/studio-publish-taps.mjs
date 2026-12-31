// Exercise the actual offline bundles, without Vite's site-wide gesture handler.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { player } from './studio-player.mjs';
import { townPlayer } from './town-player.mjs';

import { build } from 'esbuild';
// A separate bundle exercises the case where a game and the shell have independent copies of the module.
const helpers = (
  await build({
    entryPoints: ['src/ui/tap.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'taps',
  })
).outputFiles[0].text;
const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const browser = await chromium.launch();
try {
  for (const [name, flags] of Object.entries({
    base: [],
    motion: [false, true],
    mission: [true],
    forest: [true, true, true],
    town: null,
  })) {
    const script = flags
      ? (await player(...flags)).script
      : JSON.parse(
          (await townPlayer().load.call({ addWatchFile() {} }, '\0virtual:studio-town')).slice(
            'export default '.length,
          ),
        );
    for (const touch of [true, false]) {
      const page = await browser.newPage({
        offline: true,
        isMobile: touch,
        hasTouch: touch,
        viewport: touch ? { width: 390, height: 844 } : { width: 1080, height: 680 },
      });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      // Leave out the game data deliberately. The guard must work even on the very first loading / retry screen.
      await page.setContent(
        '<meta name="viewport" content="width=device-width,initial-scale=1"><button id="target">Play</button><input><div id="group"><button id="via">Delegated</button></div><button id="single">Direct</button><section id="cover"><button id="start"></button><span id="tag"></span><span id="hint"></span></section><canvas></canvas><script type="application/json" id="data">{}</script>',
      );
      await page.addScriptTag({ content: script });
      await page.addScriptTag({ content: helpers });
      await page.evaluate(() => {
        window.result = { clicks: 0, direct: 0, delegated: 0, prevented: 0, edits: 0 };
        document.querySelector('#target').onclick = () => result.clicks++;
        taps.delegateTaps(document.querySelector('#group'));
        document.querySelector('#via').onclick = () => result.delegated++;
        taps.onTap(document.querySelector('#single'), () => result.direct++);
        document.addEventListener('touchend', (e) => {
          if (e.defaultPrevented && e.target.matches('#target,input'))
            result[e.target.tagName === 'INPUT' ? 'edits' : 'prevented']++;
        });
      });
      for (const selector of [
        '#target',
        '#target',
        '#target',
        'input',
        'input',
        '#via',
        '#via',
        '#via',
        '#single',
        '#single',
        '#single',
      ]) {
        const box = await page.locator(selector).boundingBox();
        await (touch ? page.touchscreen.tap(box.x + 8, box.y + 8) : page.mouse.click(box.x + 8, box.y + 8));
      }
      assert.deepEqual(errors, []);
      assert.deepEqual(
        await page.evaluate(() => window.result),
        { clicks: 3, direct: 3, delegated: 3, prevented: touch ? 2 : 0, edits: 0 },
        name,
      );
      if (shots && touch && name === 'base') {
        // Annotate the fixture only after the assertions, without changing the input targets under test.
        await page.addStyleTag({
          content: `
          body { background:#101b24;color:#edf4fc;font:16px system-ui;margin:28px }
          button,input { display:block;width:100%;font:inherit;box-sizing:border-box;
            margin:10px 0;border:1px solid #6690a0;border-radius:8px;padding:12px;background:#263d4a;color:inherit }
          #cover,canvas { display:none } h1 {font-size:24px} output {color:#70ead1;line-height:1.7}
        `,
        });
        await page.evaluate(() => {
          const title = document.createElement('h1');
          title.textContent = 'Published player · tap test';
          document.body.prepend(title);
          document.querySelector('input').placeholder = 'Text field';
          for (const [key, label] of Object.entries({
            clicks: 'Play',
            delegated: 'Delegated',
            direct: 'Direct',
            prevented: 'Repeated touches guarded',
            edits: 'Text touches blocked',
          })) {
            const line = document.createElement('output');
            line.textContent = label + ' · ' + window.result[key];
            document.body.append(line, document.createElement('br'));
          }
        });
        await page.screenshot({ path: join(shots, 'phone-published-taps.png') });
      }
      await page.close();
    }
    console.log(name, script.length, 'bytes, touch + mouse passed');
  }
} finally {
  await browser.close();
}
