import { createLab, claimBottomSheet, onBottomSheetClaimed } from '../shell';
import { tierFromUrlOrDevice } from '../../../src/webgpu/game/gamePipeline';
import { clocks, type History } from '../../../src/experimental/buildings/history';
import { ui, query } from './page';

/** Preserve authored dates while comparing against the same unaged geometry and seed. */
export function ageLab(backend: string, refresh: () => void) {
  let live = false;
  const lab = createLab(
    'buildings',
    [
      {
        kind: 'toggle',
        id: 'after',
        label: 'Age, maintenance and repairs',
        value: true,
        hotkey: 'KeyT',
        onChange: () => {
          if (live) refresh();
        },
      },
    ],
    { tier: tierFromUrlOrDevice() },
  );
  document.body.classList.add('time-lab');
  lab.setStats(ui('place').textContent ?? '');
  lab.setBackend(backend);
  const bar = document.querySelector<HTMLElement>('.lab-bar')!;
  const fit = () => document.body.style.setProperty('--below-lab', bar.getBoundingClientRect().bottom + 6 + 'px');
  new ResizeObserver(fit).observe(bar);
  fit();
  if (!query.has('tab')) lab.panel.classList.add('collapsed');
  ui('edit').addEventListener('click', () => claimBottomSheet('building'));
  onBottomSheetClaimed('building', () => {
    if (!ui('panel').hidden) ui('close').click();
  });
  lab.apply();
  live = true;
  return {
    forView<R extends { history?: History }>(recipe: R): R {
      const view = { ...recipe };
      if (lab.get('after')) view.history ??= clocks;
      else delete view.history;
      return view;
    },
    current(history?: History) {
      return lab.get('after') ? (history ?? clocks) : undefined;
    },
    enable() {
      if (!lab.get('after')) lab.set('after', true);
    },
  };
}
