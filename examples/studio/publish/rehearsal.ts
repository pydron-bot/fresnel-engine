import { button, make } from '../project/sheet';

// Only used for a page produced by buildSite. Never open an uploaded file here.
// The opaque origin keeps game saves away from the editor. Permit embedded assets
// and local behavior workers, but no requests to a host or a service worker.
const localOnly = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; connect-src data: blob:; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; base-uri 'none'; form-action 'none'">`;

/** Rehearse the exported player without replacing the download sheet underneath it. */
export function rehearse(page: () => Promise<Blob>) {
  const dialog = make('dialog', '', 'rehearsal');
  dialog.setAttribute('aria-label', 'Phone preview');
  const bar = make('div', '', 'rehearsal-bar');
  const size = make('output', 'Preparing…');
  const stage = make('div', '', 'rehearsal-stage');
  stage.append(make('p', 'Preparing the player…'));
  const orientation = matchMedia('(orientation: landscape)');
  let wide = orientation.matches;
  const rotate = button('Rotate', () => resize(!wide));
  const restart = button('Restart', () => load());
  const back = button('Back', () => dialog.close(), 'Back to download', 'primary');
  restart.disabled = true;
  bar.append(size, rotate, restart, back);
  dialog.append(bar, stage);
  document.body.append(dialog);
  dialog.showModal();

  let frame: HTMLIFrameElement | undefined;
  let html = '';
  function resize(landscape: boolean) {
    wide = landscape;
    const [width, height] = wide ? [844, 390] : [390, 844];
    const scale = Math.min(1, stage.clientWidth / width, stage.clientHeight / height);
    size.textContent = width + ' × ' + height;
    if (!frame) return;
    frame.width = String(width);
    frame.height = String(height);
    frame.style.transform = 'translate(-50%, -50%) scale(' + scale + ')';
  }
  function load() {
    frame = make('iframe');
    frame.title = 'Published game';
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.srcdoc = html;
    resize(wide);
    stage.replaceChildren(frame);
    restart.disabled = false;
  }
  const observer = new ResizeObserver(() => resize(wide));
  observer.observe(stage);
  const follow = () => resize(orientation.matches);
  orientation.addEventListener('change', follow);
  dialog.onclose = () => {
    observer.disconnect();
    orientation.removeEventListener('change', follow);
    dialog.remove();
  };
  page()
    .then((blob) => blob.text())
    .then((text) => {
      if (!dialog.open) return;
      const charset = '<meta charset="utf-8">';
      if (!text.includes(charset)) throw Error('Missing page header.');
      html = text.replace(charset, charset + localOnly);
      load();
    })
    .catch(() => {
      if (dialog.open)
        stage.replaceChildren(make('p', 'Could not prepare the preview. Go back to download the game.'));
    });
}
