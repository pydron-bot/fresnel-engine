const fleet = async ({ editor, fleetWorkshop }) => { let ids; await editor.edit('Fleet', async (e) => void (ids = await fleetWorkshop(e, 'Street'))); return { ...ids, doc: ids.street }; };
export async function desk_history({ make, hands, note }) {
  const p = await make(fleet), me = await hands(p.url), { page } = me; await me.row('Patrol car');
  await me.press('Unpack'); await me.press('Unpack instance'); await me.ready(); await me.shot('unpacked'); note(await me.rows());
  await me.press('Make prefab'); await me.press('Create'); await me.ready(); await me.press('Open prefab'); await me.ready(); await me.press('Remove Vehicle'); await me.press('Remove component'); await me.ready(); await me.shot('no-vehicle'); note(await me.log());
  await page.selectOption('#docs', { label: 'Shared vehicle' }); await me.ready(); await me.press('Remove Paint'); await me.press('Remove component'); await me.ready();
  await page.selectOption('#docs', { label: 'Street' }); await me.ready(); await me.shot('issues-0'); const s = page.locator('#fields details summary').first(); note('issues', await page.locator('#fields .issue').count()); await s.click(); await me.shot('issues-1'); await page.locator('#fields .issue').first().click(); await me.ready(); note('went to', await page.locator('#docs option:checked').innerText(), await page.locator('#rows [aria-pressed=true]').allInnerTexts());
  await page.focus('#canvas'); for (let i = 0; i < 8; i++) await page.keyboard.press('Control+z'); await me.ready(); note('undone', await me.log(), await page.locator('#docs option').allInnerTexts(), await me.rows());
  await page.focus('#canvas'); for (let i = 0; i < 8; i++) await page.keyboard.press('Control+Shift+z'); await me.ready(); note('redone', await page.locator('#docs option').allInnerTexts(), await me.rows(), await me.notice()); await me.shot('redone');
}
export async function desk_conflict({ make, hands, note }) {
  const p = await make(fleet), url = p.url.replace(/doc=.*/, 'doc=' + p.base), me = await hands(url), other = await hands(url);
  const change = (tab, n, v) => tab.page.evaluate(([n, v]) => { const i = document.querySelector(`[aria-label="${n}"]`); i.value = v; i.dispatchEvent(new Event('change')); }, [n, v]);
  await other.page.evaluate(() => { window.held = navigator.locks.request('fresnel-project:' + new URLSearchParams(location.search).get('id'), () => new Promise((go) => (window.letGo = go))); });
  await change(me, 'Grip', '1.2'); await change(other, 'Grip', '0.8'); await me.page.waitForTimeout(400); await other.page.evaluate(() => window.letGo()); await me.ready(); await other.ready(); await me.page.waitForTimeout(500);
  for (const t of [me, other]) { note(await t.page.locator('#docs option:checked').innerText(), await t.val('Grip'), await t.notice(), await t.page.locator('#docs option').allInnerTexts(), await t.log()); } await me.shot('conflict'); }
export async function desk_typing({ make, hands, note }) {
  const p = await make(fleet), me = await hands(p.url), { page } = me; await me.row('Road car');
  const hex = page.getByLabel('Body colour hex', { exact: true }); await hex.fill('red'); await hex.press('Enter'); await page.waitForTimeout(300); note('bad hex', await hex.inputValue()); await hex.fill('#0F0'); await me.btn('Rear wing').click(); await me.ready(); note('short hex', await me.val('Body colour hex'), await me.btn('Rear wing').getAttribute('aria-pressed'));
  await me.set('Grip', ''); note('empty grip', await me.val('Grip')); await me.set('Position X', '1e9'); note('far', await me.val('Position X'), await me.notice()); await me.shot('far'); await me.press('▶ Play'); await page.waitForTimeout(500); note(await me.log()); await page.keyboard.press('Escape'); await me.ready(); await me.press('Undo'); await me.ready();
  await me.set('Local name', '   '); note('blank name', await me.rows()); await me.set('Local name', 'x'.repeat(300)); note('long name', (await me.rows()).map((r) => r.length), await me.notice()); await me.set('Local name', '<b>hi</b> 🚓'); note(await me.rows()); await me.shot('names');
  // Text typed, then straight to another document
  await page.getByLabel('Grip', { exact: true }).fill('1.07'); await page.selectOption('#docs', { label: 'Police variant' }); await me.ready(); note(await me.log()); await page.selectOption('#docs', { label: 'Street' }); await me.ready(); await me.row('hi'); note('grip kept', await me.val('Grip'));
  await page.getByLabel('Grip', { exact: true }).fill('1.09'); await me.btn('Undo').click(); await me.ready(); note('typed then undo', await me.val('Grip')).valueOf;
}
export async function desk_memory({ make, hands, note }) {
  const p = await make(fleet), me = await hands(p.url + '&check=1'), { page } = me; await me.row('Road car'); const mem = () => page.evaluate(() => window.studioMemory());
  const names = ['Shared vehicle', 'Police variant', 'Street']; for (const n of names) { await page.selectOption('#docs', { label: n }); await me.ready(); await page.waitForTimeout(150); } note('mem', await mem());
  for (let i = 0; i < 15; i++) for (const n of names) { await page.selectOption('#docs', { label: n }); await me.ready(); } await me.row('Road car'); for (let i = 0; i < 15; i++) await me.set('Grip', String(0.8 + i / 100)); for (let i = 0; i < 4; i++) { await me.press('▶ Play'); await page.waitForTimeout(300); await page.keyboard.press('Escape'); await me.ready(); } for (const n of names) { await page.selectOption('#docs', { label: n }); await me.ready(); await page.waitForTimeout(150); } note('mem', await mem(), 'canvases', await page.locator('canvas').count());
}
export async function phone_touch({ make, hands, note }) {
  const p = await make(fleet), me = await hands(p.url), { page } = me; await me.row('Patrol car'); await page.locator('#inspector .drawerClose').tap(); await page.waitForTimeout(500);
  const cdp = await page.context().newCDPSession(page), b = await page.locator('#canvas').boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
  const t = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  await t('touchStart', [x, y]); for (let i = 1; i < 10; i++) await t('touchMove', [x + i * 8, y]); await me.shot('touch-drag'); await t('touchEnd'); await me.ready(); await me.panel('inspector'); note('touch drag', await me.val('Position X'), await me.val('Position Z'), await me.log());
  await page.locator('#inspector .drawerClose').tap(); await t('touchStart', [x, y]); await t('touchStart', [x, y], [x + 60, y + 60]); for (let i = 1; i < 6; i++) await t('touchMove', [x - i * 6, y], [x + 60 + i * 6, y + 60]); await t('touchEnd'); await page.waitForTimeout(200);
  // After two fingers nothing is stuck: an edit still lands.
  await me.panel('inspector'); await me.set('Grip', '1.02'); note('after pinch', await me.val('Grip')); await me.btn('Apply Grip to prefab').tap(); await page.waitForTimeout(300); await me.shot('phone-apply'); await me.press('Cancel'); await me.ready(); await me.press('Revert Grip'); await me.ready(); note('reverted', await me.val('Grip'));
}
