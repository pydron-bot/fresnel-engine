// Snapshot real driving and on-foot DOM, then exercise all HUD messages without the simulation
// replacing them. CSS safe-area environment values are injected for each test device.
import { chromium } from 'playwright';
import { preview } from 'vite';
const browser = await chromium.launch({
  headless: false,
  args: ['--use-angle=vulkan', '--enable-features=Vulkan,VulkanFromANGLE', '--enable-unsafe-webgpu'],
});
let server;
let cases = 0;
try {
  const page = await browser.newPage({
    viewport: { width: 844, height: 335 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  });
  page.setDefaultTimeout(150000);
  if (!process.env.GAME_BASE)
    server = await preview({
      ...(process.env.DIST ? { build: { outDir: process.env.DIST } } : {}),
      preview: { host: '127.0.0.1', port: 0 },
    });
  await page.goto(
    (process.env.GAME_BASE || server.resolvedUrls.local[0]) +
      'curbside-city/index.html?detail=1&sport=1&map=city&tier=phone&seed=17&hour=16',
  );
  await page.waitForFunction(() => window.__fresnel?.stats?.().frames >= 10);
  const p = await browser.newPage({ isMobile: true, hasTouch: true });
  for (const mode of ['car', 'foot']) {
    if (mode === 'foot') {
      await page.evaluate(() => window.curbsideDemo.toggleOnFoot());
      await page.waitForFunction(() => window.curbsideDemo.onFoot);
    }
    const snapshot = await page.evaluate(() => {
      const html = document.documentElement.cloneNode(true);
      html.querySelectorAll('script,link,style,img,audio,video,source').forEach((el) => el.remove());
      const style = document.createElement('style');
      for (const sheet of document.styleSheets)
        for (const r of sheet.cssRules) style.textContent += r.cssText + '\n';
      html.querySelector('head').append(style);
      return '<!doctype html>' + html.outerHTML;
    });
    await p.setContent(
      snapshot
        .replaceAll(/env\(safe-area-inset-right[^)]*\)/g, 'var(--safe-r)')
        .replaceAll(/env\(safe-area-inset-left[^)]*\)/g, 'var(--safe-l)'),
    );
    for (const [w, h, s] of [
      [393, 648, 0],
      [844, 337, 59],
      [320, 568, 0],
      [375, 670, 0],
      [667, 315, 0],
      [852, 393, 59],
      [430, 850, 0],
      [390, 844, 0],
      [740, 330, 44],
      [568, 320, 0],
      [812, 375, 44],
      [896, 414, 44],
      [932, 430, 59],
      [852, 325, 59],
      [375, 595, 0],
      [375, 812, 0],
      [915, 412, 44],
      [430, 932, 0],
      [430, 720, 0],
      [926, 428, 47],
      [926, 438, 47],
    ])
      for (const hand of ['right', 'left']) {
        await p.setViewportSize({ width: w, height: h });
        const data = await p.evaluate(
          ({ s, hand }) => {
            const body = document.body;
            const $ = (k) => document.querySelector(k);
            const show = (k, t) => {
              const e = $(k);
              e.textContent = t;
              e.style.display = 'block';
              e.classList.add('show');
            };
            body.dataset.scene = 'play';
            body.dataset.hand = hand;
            body.dataset.device = 'touch';
            body.dataset.activity = '1';
            $('.touch-layer').dataset.hand = hand;
            const varPx = (name, value) => document.documentElement.style.setProperty('--' + name, value + 'px');
            for (const dir of ['r', 'l']) varPx('safe-' + dir, s);
            varPx('safe-b', s ? 20 : 0);
            for (const [k, v] of Object.entries({
              '.ui-wanted-stars': '★★★☆☆',
              '.ui-wanted-pop': 'WANTED',
              '.ui-score-main': '110,954',
              '.ui-score-best': 'BEST 120,100',
              '.ui-score-feed': 'COP WRECKED +2500 ×5',
              '.cash-num': '$3,374',
              '.cash-chip': '+$374',
              '.act-label': 'SHORE LEAVE',
              '.act-timer': '1:23',
              '.act-goal': 'FIND RICO’S 3 COOLERS · 1/3',
            }))
              $(k).textContent = v;
            $('.ui-wanted-hud').hidden = false;
            $('#activity').hidden = false;
            $('.cash-chip').className = 'cash-chip up';
            $('.cash-chip').style.opacity = 1;
            show('#toast', '+$374 · COMBO BANKED (6800 pts)');
            show('#scanner-bar', 'DISPATCH: WANTED (3★) — TEAL Sports GT in COBBLE ROW (Disturbance)');
            show('#combo-chip', '🔥 1000 pts ×2 (0.6s)');
            for (const [a, k] of [
              ['topbar', '#topbar'],
              ['speedo', '#speedo'],
              ['hud-right', '#weapon-hud'],
              ['hud-score', '.ui-score-hud'],
            ])
              varPx(a + '-bottom', Math.ceil($(k).getBoundingClientRect().bottom));
            const els = [
              '#topbar',
              '.hud-pause',
              '#speedo',
              '#weapon-hud',
              '#radar-wrap',
              '.ui-wanted-hud',
              '#activity',
              '#scanner-bar',
              '#toast',
              '#combo-chip',
              '.ui-score-hud',
              '.cash-chip',
              '.btn-door',
              '.btn-nitro',
              '.btn-carfire',
              '.btn-fire',
              '.btn-swap',
              '.pedal-gas',
              '.pedal-brake',
              '.pedal-hand',
            ];
            const recs = els.flatMap((key, i) => {
              const el = $(key);
              if (!el || getComputedStyle(el).visibility !== 'visible') return [];
              const r = el.getBoundingClientRect();
              return !r.width
                ? []
                : [
                    {
                      i,
                      key,
                      x: Math.round(r.left),
                      y: Math.round(r.top),
                      r: Math.round(r.right),
                      b: Math.round(r.bottom),
                    },
                  ];
            });
            const touches = [];
            for (const a of recs)
              for (const b of recs) {
                if (a.i >= b.i || a.i > 11 || (a.i === 10 && b.i === 11)) continue;
                if (a.r > b.x && a.x < b.r && a.b > b.y && a.y < b.b) touches.push([a.key, b.key].join('/'));
              }
            return { recs, touches };
          },
          { s, hand },
        );

        cases++;
        if (data.touches.length) {
          console.error(mode, w, h, hand, data.touches);
          process.exitCode = 1;
        }
      }
  }
  console.log('HUD layouts checked', cases);
} finally {
  await browser.close();
  await server?.close();
}
