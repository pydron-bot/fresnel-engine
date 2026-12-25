/**
 * The pictures in the browsers' install dialogs, taken from the games themselves: two wide ones for a computer and two
 * in a phone's shape for each game. Look at them before committing them.
 *
 *   npm run build:site && npm run build && npm run build:storm-rescue
 *   node scripts/install-screenshots.mjs --out=<dir> [--games=curbside,tether,storm-rescue]
 */
import { mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const out = resolve(args.out ?? 'install-screenshots');

/** Each game's two moments: how to get there from its address, in the page. */
const GAMES = {
  curbside: {
    query: 'tier=high&map=city&view=chase&play=1&seed=17',
    ready: () => window.__fresnel?.stats?.().frames >= 2 && window.curbsideDemo?.curbsideAssetsReady,
    async moments(page, shot) {
      await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
      await page.evaluate(() => window.curbsideDemo.setTime(17.6));
      await page.keyboard.down('KeyW');
      await page.waitForTimeout(12_000);
      await shot('day');
      await page.keyboard.up('KeyW');
      await page.evaluate(() => window.curbsideDemo.setTime(21));
      await page.waitForTimeout(8_000);
      await shot('night');
    },
  },
  tether: {
    query: 'tier=high&seed=17',
    ready: () => Boolean(window.__tether),
    async moments(page, shot) {
      await page.waitForTimeout(4_000);
      await shot('hangar');
      await page.locator('.team-btn[data-team="1"]').click();
      await page.locator('#deploy').click();
      await page.waitForFunction(() => window.__tether.match.human >= 0);
      await page.waitForFunction(() => !document.body.innerText.includes('Preparing the arena'));
      await page.keyboard.down('KeyW');
      await page.waitForTimeout(10_000);
      await page.keyboard.up('KeyW');
      await shot('match');
    },
  },
  'storm-rescue': {
    query: 'tier=high&governor=0',
    ready: () => document.documentElement.dataset.ready === 'true',
    async moments(page, shot) {
      // The game's own pilot sails. The camera only follows in frames that are drawn: `watched` seconds draw two each.
      const advance = (seconds, watched = false) =>
        page.evaluate(async ([seconds, watched]) => {
          const play = window.stormRescue;
          play.pilot(true);
          for (let s = 0; s < seconds; s++) {
            play.advance(1);
            for (let i = 0; watched && i < 2; i++) await new Promise(requestAnimationFrame);
          }
        }, [seconds, watched]);
      await page.click('#start');
      await page.waitForFunction(() => window.stormRescue.state.mode === 'play');
      await advance(26, true);
      await shot('alongside');
      const until = async (panel, stage) => {
        for (let i = 0; i < 90; i++) {
          if (await page.evaluate(([p, s]) => window.stormRescue.state.panel === p || window.stormRescue.state.stage === s, [panel, stage])) return;
          await advance(5);
        }
      };
      await until('choice');
      await page.click('#choose-lanterns');
      await until('', 'wreck');
      await advance(30, true);
      await shot('storm');
    },
  },
};

mkdirSync(out, { recursive: true });
const server = await preview({ configFile: false, base: '/fresnel-engine/', build: { outDir: 'dist-demo' }, preview: { port: 0, host: '127.0.0.1' }, logLevel: 'warn' });
const site = server.resolvedUrls.local[0];
const browser = await launchGpuBrowser();
try {
  for (const game of (args.games ?? Object.keys(GAMES).join()).split(',')) {
    const { query, ready, moments } = GAMES[game];
    for (const [shape, height] of [['', 720], ['phone-', 590]]) {
      // Drawn at twice a phone's size, so the words stay readable in a small dialog.
      const scale = shape ? 1.5 : 1;
      const context = await browser.newContext({ viewport: { width: Math.round(1280 / scale), height: Math.round(height / scale) }, deviceScaleFactor: scale, serviceWorkers: 'block' });
      const page = await context.newPage();
      page.setDefaultTimeout(400_000);
      await page.goto(`${site}${game}/?${query}`);
      await page.waitForFunction(ready);
      await moments(page, async (name) => {
        const path = join(out, `${game}-${shape}${name}.jpg`);
        await page.screenshot({ path, type: 'jpeg', quality: 72, clip: { x: 0, y: 0, width: 1280 / scale, height: height / scale } });
        console.log(path, statSync(path).size);
      });
      await context.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
