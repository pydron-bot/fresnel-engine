import type { GamePipeline } from '../../src/webgpu/game/gamePipeline';
import type { SceneRuntime } from '../../src/experimental/runtime';

export function studioLayout(pipeline: GamePipeline, active: () => SceneRuntime | undefined) {
  const body = document.body;
  const main = document.querySelector('main')!;
  const compact = matchMedia('(max-width: 900px)');
  function show(panel = '') {
    body.dataset.panel = panel;
    for (const id of ['scene', 'inspect']) {
      document.getElementById(id + 'Tab')!.setAttribute('aria-pressed', String(panel === id));
    }
  }
  for (const id of ['scene', 'inspect']) {
    document.getElementById(id + 'Tab')!.onclick = () => show(body.dataset.panel === id ? '' : id);
  }
  compact.addEventListener('change', () => show());
  main.addEventListener('pointerdown', () => show());
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') show();
  });
  for (const side of ['left', 'right']) {
    const grip = document.getElementById(side + 'Grip')!;
    const left = side === 'left';
    const resize = (width: number) => {
      width = Math.max(188, Math.min(Math.round(innerWidth * 0.33), 420, width));
      body.style.setProperty('--' + side, width + 'px');
      grip.setAttribute('aria-valuenow', String(width));
    };
    grip.onpointerdown = (e) => grip.setPointerCapture(e.pointerId);
    grip.onpointermove = (e) => {
      if (grip.hasPointerCapture(e.pointerId)) resize(left ? e.clientX : innerWidth - e.clientX);
    };
    grip.onkeydown = (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const width = document.getElementById(left ? 'library' : 'props')!.clientWidth;
      resize(width + ((e.key === 'ArrowRight') === left ? 12 : -12));
    };
    grip.ondblclick = () => resize(left ? 220 : 248);
  }
  const quality = document.querySelector<HTMLSelectElement>('#quality')!;
  quality.value = pipeline.tier;
  quality.onchange = () => {
    pipeline.setQuality(quality.value as typeof pipeline.tier);
    pipeline.resize(main.clientWidth, main.clientHeight);
    const url = new URL(location.href);
    url.searchParams.set('tier', pipeline.tier);
    history.replaceState(null, '', url);
  };
  for (const button of document.querySelectorAll<HTMLButtonElement>('#pad button')) {
    const code = button.dataset.key!;
    button.onpointerdown = (e) => {
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      active()?.keys.add(code);
    };
    button.onlostpointercapture = () => active()?.keys.delete(code);
  }
  return (playing: boolean) => {
    show();
    body.classList.toggle('playing', playing);
  };
}
