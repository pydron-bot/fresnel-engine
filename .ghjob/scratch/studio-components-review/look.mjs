import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
const root = process.cwd(), out = process.env.OUT; mkdirSync(out, { recursive: true });
const { createServer } = await import(pathToFileURL(join(root, 'node_modules/vite/dist/node/index.js')));
const { launchGpuBrowser } = await import(pathToFileURL(join(root, 'scripts/headless-gpu.mjs')));
const server = await createServer({ configFile: 'vite.config.ts', cacheDir: 'node_modules/.vite-review', logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } });
await server.listen(); const base = server.resolvedUrls.local[0];
const browser = await launchGpuBrowser();
const engine = join(root, 'src/experimental/index.ts');
const only = process.env.ONLY ?? '';
const note = (...a) => console.log(...a);
async function make(context, fn, arg) {
  const page = await context.newPage(); await page.goto(base + 'studio/home.html');
  const r = await page.evaluate(async ([engine, src, arg]) => {
    const [e, k, c] = await Promise.all([import('/@fs' + engine), import('/studio/project/kinds.ts'), import('/studio/project/components.ts')]);
    const store = k.workspaceStore(new e.IndexedProjectBackend()), project = await store.create('Yard'), editor = new e.EntityEditor(project, c.studioTypes);
    return { id: project.id, ...(await new Function('return ' + src)()({ project, editor, ...c, ...e }, arg)) };
  }, [engine, fn.toString(), arg]);
  await page.close(); return { ...r, url: `${base}studio/shell.html?id=${r.id}&doc=${r.doc ?? ''}` };
}
async function hands(context, url, phone) {
  const page = await context.newPage(); page.setDefaultTimeout(15000); const errors = [];
  page.on('pageerror', (e) => errors.push('PAGE ' + e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const btn = (n) => page.getByRole('button', { name: n, exact: true });
  const me = { page, errors, btn,
    async ready() { await page.waitForFunction(() => !document.querySelector('dialog.sheet') && !document.body.hasAttribute('aria-busy') && ['✓ Saved', 'Check console'].includes(document.getElementById('saved').textContent)); },
    async panel(id) { if (!(await page.locator('#' + id).isVisible())) await page.locator(`[data-for=${id}]`).click(); },
    async row(n, i = 0) { await me.panel('tree'); await page.locator('#rows button', { hasText: n }).nth(i).click(); await me.panel('inspector'); },
    val: (n) => page.getByLabel(n, { exact: true }).inputValue(),
    async set(n, v) { const i = page.getByLabel(n, { exact: true }); await i.fill(v); await i.press('Enter'); await me.ready(); },
    async choose(t) { await page.locator('.sheet button', { hasText: t }).first().click(); },
    async press(n) { await btn(n).click(); },
    shot: (n) => page.screenshot({ path: join(out, n + '.png') }),
    log: async () => (await page.locator('#logs').innerText()).replace(/\n+/g, ' | ').slice(0, 700), notice: () => page.locator('#notice').innerText(),
    rows: () => page.locator('#rows button').allInnerTexts() };
  await page.goto(url + (phone ? '&backend=webgl' : '')); await me.ready(); return me;
}
const cases = await import(pathToFileURL(process.env.CASES));
for (const [name, c] of Object.entries(cases)) {
  if (!name.includes(only)) continue;
  const phone = name.startsWith('phone');
  const context = await browser.newContext(phone ? { viewport: { width: 393, height: 760 }, hasTouch: true, isMobile: true } : { viewport: { width: 1400, height: 920 } });
  const t = Date.now(); let tabs = [];
  try { note('== ' + name); await c({ context, base, make: (f, a) => make(context, f, a), hands: async (u) => { const h = await hands(context, u, phone); tabs.push(h); return h; }, note }); }
  catch (e) { note('FAIL', name, e.stack.slice(0, 900)); for (const [i, h] of tabs.entries()) await h.shot(name + '-fail' + i).catch(() => {}); }
  for (const h of tabs) if (h.errors.length) note('errors', h.errors);
  note(`   ${((Date.now() - t) / 1000).toFixed(1)} s`); await context.close();
}
await browser.close(); await server.close();
