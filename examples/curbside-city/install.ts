// Capture early prompts before the first map and retain them across crossings.
import { CURBSIDE_STANDALONE } from './curbsideRelease';

interface InstallRequest extends Event {
  prompt(): Promise<void>;
}
let pending: InstallRequest | null = null;
const changed = new EventTarget();
function setPrompt(request: InstallRequest | null) {
  pending = request;
  changed.dispatchEvent(new Event('change'));
}
if (CURBSIDE_STANDALONE && typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    setPrompt(event as InstallRequest);
  });
  window.addEventListener('appinstalled', () => setPrompt(null));
}
export function installOnTitle(button: HTMLButtonElement) {
  const sync = () => {
    button.hidden = !pending;
  };
  sync();
  changed.addEventListener('change', sync);
  return () => changed.removeEventListener('change', sync);
}
export function offerInstall() {
  const request = pending;
  setPrompt(null);
  void request?.prompt().catch(() => {
    /* The browser may withdraw the offer. */
  });
}
