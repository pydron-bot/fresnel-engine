import { element, panel, type Example } from './panel';

const jobs: Record<string, () => Promise<{ default: Example }>> = {
  logic: () => import('./logic'),
  motion: () => import('./motion'),
  screens: () => import('./screens'),
  languages: () => import('./languages'),
  faces: () => import('./faces'),
  game: () => import('./game'),
  layers: () => import('./layers'),
  ages: () => import('./ages'),
  recording: () => import('./recording'),
};

export function attach(container: HTMLElement) {
  const load = jobs[container.dataset.exercise!];
  if (!load) return;
  const toggle = container.querySelector('button')!;
  const reset = element('button', 'Reset'),
    body = element('div');
  reset.type = 'button';
  reset.hidden = true;
  container.append(reset, body);
  container.hidden = false;
  toggle.onclick = async () => {
    if (toggle.getAttribute('aria-expanded') === 'true') {
      reset.onclick = null;
      reset.hidden = true;
      toggle.textContent = 'Run on this page';
      toggle.setAttribute('aria-expanded', 'false');
      body.replaceChildren();
      return;
    }
    toggle.disabled = true;
    toggle.textContent = 'Opening…';
    try {
      const { default: run } = await load();
      const start = () => {
        body.replaceChildren();
        run(panel(body));
      };
      start();
      reset.onclick = start;
      reset.hidden = false;
      toggle.setAttribute('aria-expanded', 'true');
      toggle.textContent = 'Close example';
    } catch (e) {
      console.error(e);
      body.replaceChildren(element('p', 'Could not open the example. Check your connection and try again.'));
      toggle.textContent = 'Run on this page';
    } finally {
      toggle.disabled = false;
    }
  };
}
