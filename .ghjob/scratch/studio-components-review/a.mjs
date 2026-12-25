const fleet = async ({ editor, fleetWorkshop }) => { let ids; await editor.edit('Fleet', async (e) => void (ids = await fleetWorkshop(e, 'Street'))); return { ...ids, doc: ids.street }; };
export async function desk_drag({ make, hands, note }) {
  const p = await make(fleet), me = await hands(p.url), { page } = me; await me.row('Patrol car');
  const box = await page.locator('#canvas').boundingBox(); await page.waitForTimeout(800); await me.shot('drag-0');
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2 + 10];
  await page.mouse.move(x, y); await page.mouse.down(); for (let i = 1; i < 12; i++) await page.mouse.move(x + i * 12, y + i * 4); await me.shot('drag-1'); await page.mouse.up(); await me.ready();
  note('after drag', await me.val('Position X'), await me.val('Position Z'), await me.val('Position Y')); await me.shot('drag-2');
  await page.mouse.click(x - 200, y); await page.waitForTimeout(200); note('picked', await page.locator('#rows [aria-pressed=true]').allInnerTexts());
  await page.focus('#canvas'); await page.keyboard.press('Control+d'); await page.waitForTimeout(300); await me.shot('ctrl-d'); await page.keyboard.press('Escape'); await me.ready();
  // Turn and drive
  await me.row('Patrol car'); await me.set('Heading', '45'); await me.shot('turned'); await me.press('▶ Play'); await page.waitForTimeout(600); await page.keyboard.down('w'); await page.waitForTimeout(1500); await page.keyboard.up('w'); await me.shot('drive45'); await page.keyboard.press('Escape'); await me.ready(); note(await me.log());
}
export async function desk_noCar({ make, hands, note }) {
  const p = await make(async ({ editor }) => { let doc; await editor.edit('x', async (e) => { const s = await e.create('Empty', 'Scenes'); doc = s.id; }); return { doc }; });
  const me = await hands(p.url), { page } = me; await me.shot('empty'); await me.press('▶ Play'); await page.waitForTimeout(800); await me.shot('empty-play'); await page.keyboard.press('Escape'); await me.ready();
  await me.press('Add entity'); await me.shot('add-sheet').catch(() => {}); await me.choose('Block'); await me.press('Add'); await me.ready(); await me.press('▶ Play'); await page.waitForTimeout(800); await me.shot('block-play'); await page.keyboard.press('Escape'); await me.ready(); note(await me.log(), await me.notice());
  // A car under a block: nothing to drive at the top.
  await me.row('Block'); await me.press('Add child'); await me.choose('Vehicle'); await me.press('Add'); await me.ready(); await me.press('▶ Play'); await page.waitForTimeout(800); await me.shot('nested-car-play'); await page.keyboard.press('Escape'); await me.ready(); note(await me.log());
  await me.set('Position X', '60000').catch((e) => note(e.message)); await me.press('▶ Play'); await page.waitForTimeout(500); note(await me.log(), await me.notice());
}
export async function desk_deep({ make, hands, note }) {
  const p = await make(async ({ editor }) => { let prev, doc; await editor.edit('x', async (e) => { for (let i = 0; i < 12; i++) { const d = await e.create('Level ' + i, i === 11 ? 'Scenes' : 'Prefabs'); const r = d.add('Root ' + i, { components: { block: { size: [1, 0.2, 1] }, transform: {} } }); if (prev) { const k = d.place(prev, { parent: r }); d.set(k, 'transform.position', [0.1, 0.25, 0]); } prev = d.id; } doc = prev; }); return { doc }; });
  const me = await hands(p.url), { page } = me; await me.row('Root 0'); await me.shot('deep'); await me.set('Size X', '2'); note('deep edit', await me.val('Size X')); await me.press('Apply Size to prefab'); await me.shot('deep-apply'); await me.press('Apply change'); await me.ready(); note(await me.log(), await me.notice());
  await me.press('▶ Play'); await page.waitForTimeout(700); await me.shot('deep-play'); await page.keyboard.press('Escape'); await me.ready(); note(await me.log());
}
export async function desk_gone({ make, hands, note, base }) {
  const p = await make(fleet), me = await hands(p.url), other = await hands(p.url.replace(/doc=.*/, 'doc=' + p.base)), { page } = me;
  // The base goes while another tab has it open and is typing.
  await other.page.getByLabel('Grip', { exact: true }).fill('1.2');
  const files = await me.page.context().newPage(); await files.goto(`${base}studio/project.html?id=${p.id}`); await files.getByRole('button', { name: 'More for Shared vehicle', exact: true }).click(); await files.locator('.sheet button', { hasText: 'Remove from the project' }).click(); await files.getByText('Something is missing').waitFor(); await files.screenshot({ path: process.env.OUT + '/files.png' });
  await other.page.waitForTimeout(800); note('other sees', await other.page.title(), await other.page.locator('#docs option:checked').innerText(), '|', await other.log(), '|', await other.notice()); await other.shot('gone-open');
  await me.row('Road car').catch(async () => note('rows', await me.rows())); await me.shot('gone-street'); note(await me.rows(), await me.log());
  await me.row('Shared vehicle').catch(async () => note('rows', await me.rows())); await me.press('Bring it back'); await me.ready(); note(await me.rows(), await me.log());
}
export async function phone_look({ make, hands, note }) {
  const p = await make(async ({ editor, fleetWorkshop }) => { let ids; await editor.edit('Fleet', async (e) => { ids = await fleetWorkshop(e, 'A street with a rather long name for a phone'); for (let i = 0; i < 14; i++) { const d = await e.create('Prop number ' + i + ' with quite a long name'); d.add('Prop ' + i, { components: { block: {}, transform: {} } }); } }); return { ...ids, doc: ids.street }; });
  const me = await hands(p.url), { page } = me; await me.shot('phone-0'); await me.panel('tree'); await me.shot('phone-tree'); await me.row('Patrol car'); await me.shot('phone-inspect'); await page.locator('#inspector').evaluate((e) => e.scrollTo(0, 420)); await me.shot('phone-inspect-2'); await page.locator('#inspector').evaluate((e) => e.scrollTo(0, 99999)); await me.shot('phone-inspect-3');
  await me.press('Place prefab'); await page.waitForTimeout(200); await me.shot('phone-place'); const n = await page.locator('.sheet').evaluate((e) => [e.scrollHeight, e.clientHeight, e.getBoundingClientRect().top]); note('sheet', n); await page.locator('.sheet button', { hasText: 'Prop number 13' }).tap(); await me.ready(); note(await me.log());
  const box = await page.locator('#canvas').boundingBox(); await page.waitForTimeout(500); await me.shot('phone-placed'); await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2); await page.waitForTimeout(300); note('tap picked', await page.locator('#rows [aria-pressed=true]').allInnerTexts());
  await page.setViewportSize({ width: 760, height: 393 }); await page.waitForTimeout(400); await me.panel('inspector'); await me.shot('land-inspect'); const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); note('overflow', over);
  await page.setViewportSize({ width: 320, height: 568 }); await page.waitForTimeout(400); await me.shot('small-inspect'); note('overflow', await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'small targets', await page.evaluate(() => [...document.querySelectorAll('#fields button,#fields input,#fields select,#fields summary')].filter((b) => b.offsetParent).map((b) => [b.getAttribute('aria-label') ?? b.textContent, b.getBoundingClientRect()]).filter(([, r]) => r.height < 40 || r.width < 36).map(([n, r]) => n + ' ' + r.width.toFixed() + 'x' + r.height.toFixed())));
}
export async function desk_big({ make, hands, note }) {
  const p = await make(async ({ editor }) => { let doc; await editor.edit('x', async (e) => { const c = await e.create('Car'); const r = c.add('Car', { components: { vehicle: {}, paint: {}, equipment: {}, transform: {} } }); const s = await e.create('Lot', 'Scenes'); doc = s.id; for (let i = 0; i < 100; i++) { const k = s.place(c.id); s.set(k, 'transform.position', [(i % 10) * 3, 0, Math.floor(i / 10) * 6]); } }); return { doc }; });
  let t = Date.now(); const me = await hands(p.url); note('open 100 cars', Date.now() - t); await me.row('Car', 5); t = Date.now(); await me.set('Grip', '1.1'); note('edit', Date.now() - t); await me.shot('big'); t = Date.now(); await me.press('Open prefab'); await me.ready(); note('open prefab', Date.now() - t); note(await me.log());
}
