import {
  hudLayout,
  hudRows,
  validateHud,
  type HudDocument,
  type HudWidget,
  type HudState,
} from '../../../src/ui/hudLayout';
import { element, type Example } from './panel';

const screens: Example = ({ select, view, say, watch, button }) => {
  const list: HudWidget = {
    id: 'stops',
    type: 'list',
    page: 'screen:Route',
    binding: 'stops',
    rows: ['Station', 'Harbour'],
    box: { horizontal: 'left', vertical: 'top', x: 16, y: 16, width: 240, height: 140 },
    text: { en: 'Route' },
    color: '#86ffee',
    animation: 'none',
    style: 'number',
    align: 'start',
  };
  const open: HudWidget = {
    ...list,
    id: 'show',
    type: 'button',
    page: 'hud',
    action: 'open',
    target: 'screen:Route',
    binding: undefined,
    rows: undefined,
  };
  const doc: HudDocument = { version: 1, screens: ['Route'], widgets: [open, list] };
  const mode = select('List source', ['Saved rows', 'Live rows', 'Empty live list']);
  const back = button('Add Back', () => {
    if (doc.widgets.length === 2) {
      doc.widgets.push({
        ...list,
        id: 'back',
        type: 'button',
        text: { en: 'Back' },
        action: 'back',
        box: { ...list.box, y: 180, width: 120, height: 48 },
        binding: undefined,
        rows: undefined,
      });
      back.textContent = 'Remove Back';
    } else {
      doc.widgets.pop();
      back.textContent = 'Add Back';
    }
    draw();
  });
  function draw() {
    validateHud(doc);
    const state: HudState =
      mode() === 'Saved rows' ? {} : { stops: mode() === 'Live rows' ? 'Market\nPier\nBeacon' : '' };
    const rows = hudRows(list, state);
    const panel = element('div');
    panel.append(element('strong', 'Route'));
    rows.forEach((r, i) => panel.append(element('div', i + 1 + ' · ' + r)));
    if (!rows.length) panel.append(element('div', 'No stops'));
    if (doc.widgets.length === 3) panel.append(element('div', '← Back'));
    view.replaceChildren(panel);
    const { issues } = hudLayout(doc, 'screen:Route', { width: 390, height: 844 });
    say(issues[0]?.message ?? 'Route has a way back · ' + rows.length + ' stops');
  }
  watch(draw);
};
export default screens;
