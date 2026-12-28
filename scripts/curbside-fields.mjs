import assert from 'node:assert/strict';
import { preview } from 'vite';
import { chromium } from 'playwright';

const site = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  let jobs = 0,
    steps = 0,
    fields = 0;
  for (const map of ['city', 'lowkey', 'palmera', 'northridge', 'northpass', 'sterling']) {
    await page.goto(site.resolvedUrls.local[0] + 'studio/curbside.html?map=' + map);
    await page.waitForSelector('#catalog button');
    await page.tap('#jobs');
    await page.getByText('Field help', { exact: true }).tap();
    const result = await page.evaluate(() => {
      const root = document.querySelector('#activities');
      const field = (label) => root.querySelector('[aria-label="' + label + '"]');
      const select = (label, i) => {
        const s = field(label);
        s.selectedIndex = i;
        s.dispatchEvent(new Event('change'));
      };
      let fields = 0,
        steps = 0,
        jobs = field('Activity')?.length ?? 0;
      const errors = new Set();
      const check = () => {
        for (const input of root.querySelectorAll('input,select,textarea')) {
          fields++;
          const label = input.getAttribute('aria-label');
          const hint = document.getElementById(input.getAttribute('aria-describedby'));
          if (!hint?.textContent?.endsWith('.')) errors.add('No help for ' + label);
          if (input.tagName === 'SELECT' && input.selectedIndex < 0) errors.add('No selection for ' + label);
        }
      };
      for (let i = 0; i < jobs; i++) {
        select('Activity', i);
        for (let j = 0; j < field('Step').length; j++) {
          select('Step', j);
          steps++;
          check();
        }
      }
      for (let i = 1; i < 5; i++) {
        select('Category', i);
        check();
      }
      return { steps, jobs, fields, errors: [...errors], overflow: root.scrollWidth - root.clientWidth };
    });
    console.log(map, result);
    assert.deepEqual(result.errors, []);
    assert.equal(result.overflow, 0);
    jobs += result.jobs;
    steps += result.steps;
    fields += result.fields;
  }
  console.log({ jobs, steps, fields });
  assert.deepEqual(errors, []);
  assert(jobs >= 39 && steps >= 91);
} finally {
  await browser.close();
  site.httpServer.close();
}
