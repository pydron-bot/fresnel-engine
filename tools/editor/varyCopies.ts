import { copyVariation, type VariationSettings } from '../../src/experimental/copyVariation';
import type { SceneNode } from '../../src/experimental/scene';
import type { WorldDocument } from '../../src/experimental/worldTiles';
import type { WorldView } from './worldView';

export function varyCopies(doc: WorldDocument, ids: string[], settings?: VariationSettings) {
  return doc.transact(() => {
    for (const id of new Set(ids)) {
      const n = doc.node(id);
      if (!n || !(n.prop || n.model)) throw Error('Select rocks, pines or imported models.');
      // Record each tile's previous contents before changing any fields.
      doc.move(id, ...n.position);
      if (settings) n.variation = copyVariation(id, settings);
      else delete n.variation;
    }
  });
}

export function copySummary(view: WorldView) {
  const { copies, before, draws } = view.copyStats;
  return copies
    ? `${copies} ${copies === 1 ? 'copy' : 'copies'} · ${before} → ${draws} ${draws === 1 ? 'draw' : 'draws'}`
    : 'No grouped copies in view';
}

const palettes = [
  ['#fff1da', '#ffc088', '#96cdd3', '#b5e5aa'],
  ['#ede2c9', '#bc8959', '#d0ad92', '#8d866f'],
  ['#ffe687', '#f57966', '#64bfd9', '#75e1bb'],
  ['#ffffff'],
];

export function variationPanel(
  doc: WorldDocument,
  view: WorldView,
  selection: () => string[],
  refresh: (keys: ReturnType<typeof varyCopies>) => void,
  notify: (s: string) => void,
) {
  const el = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as T;
  const panel = el<HTMLDialogElement>('variations');
  const seed = el('copySeed'),
    amount = el('copyAmount'),
    wear = el('copyWear'),
    palette = el<HTMLSelectElement>('copyPalette');
  const colors = [0, 1, 2, 3].map((i) => el('tint' + i));
  const supported = (n?: SceneNode) => !!n && (n.model || n.prop);
  const selected = () =>
    selection()
      .map((id) => doc.node(id))
      .filter((n): n is SceneNode => !!supported(n));
  const match = el('allCopies');
  function targets() {
    const first = selected();
    if (!match.checked) return first;
    const kinds = new Set(first.map((n) => JSON.stringify([n.model, n.prop])));
    return view
      .surfaceItems()
      .flatMap(({ node: n }) => (n.parent === null && kinds.has(JSON.stringify([n.model, n.prop])) ? [n] : []));
  }
  function report() {
    const count = targets().length;
    el('applyTints').disabled = el('clearTints').disabled = !count;
    el('copyCount').textContent = count + ' selected · ' + copySummary(view) + ' in view';
  }
  match.onchange = report;
  const load = () =>
    colors.forEach(
      (c, i) => (c.value = palettes[palette.selectedIndex][i % palettes[palette.selectedIndex].length]),
    );
  palette.onchange = () => {
    if (palette.value !== 'Custom') load();
  };
  for (const color of colors)
    color.oninput = () => {
      palette.value = 'Custom';
    };
  load();
  for (const control of [amount, wear]) {
    const update = () => (el(control.id + 'Value').textContent = control.value + '%');
    control.oninput = update;
    update();
  }
  el('diceCopies').onclick = () => (seed.value = String(crypto.getRandomValues(new Uint32Array(1))[0]));
  el('vary').onclick = () => {
    match.checked = false;
    report();
    panel.showModal();
  };
  el('cancelTints').onclick = () => panel.close();
  function apply(clear: boolean) {
    if (!clear && !seed.reportValidity()) return;
    try {
      const ids = targets().map((n) => n.id);
      const keys = varyCopies(
        doc,
        ids,
        clear
          ? undefined
          : {
              seed: seed.valueAsNumber,
              amount: amount.valueAsNumber / 100,
              wear: wear.valueAsNumber / 100,
              palette: colors.map((c) => c.value),
            },
      );
      refresh(keys);
      panel.close();
      notify((clear ? 'Reset ' : 'Varied ') + ids.length + ' · ' + copySummary(view) + ' in view');
    } catch (e) {
      el('copyCount').textContent = (e as Error).message;
    }
  }
  el('clearTints').onclick = () => apply(true);
  el('applyTints').onclick = () => apply(false);
  return () => {
    el('vary').hidden = !selected().length;
  };
}
