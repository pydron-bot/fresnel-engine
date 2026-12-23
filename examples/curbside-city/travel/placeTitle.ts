/**
 * Where the player has come to, in small type at the edge of the picture for a few seconds, as a film does it: the
 * place's name, and the time of day there. Nothing waits for it.
 */
import './placeTitle.css';

const SHOWN_MS = 6400;

/** The hour as the title says it. */
export function timeOfDay(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  if (h < 4.5 || h >= 22) return 'Night';
  if (h < 7) return 'Dawn';
  if (h < 11.5) return 'Morning';
  if (h < 13.5) return 'Midday';
  if (h < 17.5) return 'Afternoon';
  return h < 20 ? 'Sunset' : 'Evening';
}

export class PlaceTitle {
  private readonly el: HTMLElement;
  private timer = 0;

  constructor(parent: HTMLElement) {
    const el = document.createElement('div');
    el.id = 'place-title';
    el.hidden = true;
    el.setAttribute('role', 'status');
    el.append(document.createElement('b'), document.createElement('small'));
    parent.append(el);
    this.el = el;
  }

  show(name: string, hour: number): void {
    const [b, small] = this.el.children;
    b.textContent = name;
    small.textContent = timeOfDay(hour);
    this.el.classList.remove('on');
    this.el.hidden = false;
    // (Restarts the animation should it still be running.)
    void this.el.offsetWidth;
    this.el.classList.add('on');
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => (this.el.hidden = true), SHOWN_MS);
  }
}
