import { it, expect } from 'vitest';
import {
  hudLayout,
  hudPages,
  hudRows,
  validateHud,
  type HudDocument,
  type HudWidget,
} from '../src/ui/hudLayout';
const open: HudWidget = {
  id: 'levels',
  type: 'button',
  page: 'hud',
  action: 'open',
  target: 'screen:Chapters',
  box: { horizontal: 'right', vertical: 'bottom', x: 8, y: 0, width: 33, height: 22 },
  text: { en: 'Choose' },
  color: '#86ffee',
  animation: 'none',
};
const list: HudWidget = {
  ...open,
  id: 'places',
  page: 'screen:Chapters',
  type: 'list',
  style: 'number',
  align: 'start',
  binding: 'places',
  action: undefined,
  target: undefined,
  rows: ['Harbour', 'Lighthouse'],
};
const game: HudDocument = { version: 1, screens: ['Chapters'], widgets: [open, list] };
it('starts with the old two screens and adds explicitly named destinations', () => {
  validateHud(game);
  expect(hudPages(game).map((x) => x[0])).toEqual(['hud', 'menu', 'screen:Chapters']);
  expect(hudLayout(game, 'screen:Chapters', { width: 390, height: 844 }).issues[0].message).toContain('Back');
});
it('preserves the design diagnostics and clamps actual targets in asymmetric safe areas', () => {
  const phone = { width: 390, height: 740, safe: { right: 18, bottom: 38 } };
  expect(hudLayout(game, 'hud', phone).issues.some((i) => i.message.includes('44'))).toBe(true);
  for (const page of ['hud', 'screen:Chapters'] as const)
    expect(hudLayout(game, page, phone, true).items[0]).toMatchObject({
      width: 44,
      height: 44,
      left: 328,
      top: 658,
    });
  expect(open.box.width).toBe(33);
});
it('shows authored rows until supplied with a live list, including the empty case', () => {
  expect(hudRows(list, {})).toEqual(list.rows);
  expect(hudRows(list, { places: 'Một\r\n\nHai' })).toEqual(['Một', 'Hai']);
  expect(hudRows(list, { places: '' })).toEqual([]);
});
it.each([
  { screens: ['Chapters', 'chapters'] },
  { screens: [] },
  { screens: ['HUD'] },
  { widgets: [{ ...open, target: 'hud' }] },
  { widgets: [{ ...list, rows: [''] }] },
  { widgets: [{ ...list, style: 'url()' }] },
])('rejects broken screen links and styles %j', (patch) => {
  expect(() => validateHud({ ...game, ...patch })).toThrow();
});
