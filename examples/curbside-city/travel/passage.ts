/**
 * The way to another place from the menu: a road at dusk and the name of where it leads, over the place being left,
 * until the next one is ready behind it. The page's own (it stays up from the one session to the other).
 */
import './passage.css';
import { CURBSIDE_MAPS, type CurbsideMapId } from '../livingCity';

/** The least it is up, ms: long enough to read. */
const LEAST_MS = 1100;
/** Its way out, ms (`#passage.off`). */
const OUT_MS = 780;

/** A ridge line that joins up with itself, as a CSS image. */
function hills(fill: string, peaks: readonly number[]): string {
  const w = 1200 / peaks.length;
  const pts = [...peaks, peaks[0]].map((y, i) => `${(i * w).toFixed(0)},${(100 - y).toFixed(0)}`).join(' ');
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1200 100' preserveAspectRatio='none'><polygon fill='${fill}' points='0,100 ${pts} 1200,100'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export class Passage {
  private el: HTMLElement | null = null;
  private since = 0;
  private timer = 0;
  private far: (() => number) | null = null;

  /** It, while it is up. */
  get element(): HTMLElement | null {
    return this.el;
  }

  open(to: string): void {
    this.remove();
    const meta = CURBSIDE_MAPS[to as CurbsideMapId];
    const el = document.createElement('div');
    el.id = 'passage';
    el.setAttribute('role', 'status');
    el.innerHTML = '<div class="pg-hills"></div><div class="pg-hills near"></div><div class="pg-road"><i></i></div>' +
      '<div class="pg-name"><b></b><small></small></div><div class="pg-far"><i></i></div>';
    const [far, near] = el.querySelectorAll<HTMLElement>('.pg-hills');
    far.style.backgroundImage = hills('#39435c', [34, 62, 48, 86, 58, 74, 40, 55, 92, 66, 44, 70]);
    near.style.backgroundImage = hills('#1d2434', [48, 66, 40, 58, 82, 52, 36, 60]);
    el.querySelector('.pg-name b')!.textContent = meta?.name ?? to;
    el.querySelector('.pg-name small')!.textContent = 'On the road';
    document.body.append(el);
    this.el = el;
    this.since = performance.now();
    void el.offsetWidth;
    el.classList.add('on');
    this.timer = window.setInterval(() => el.style.setProperty('--far', String(this.far?.() ?? 0)), 200);
  }

  /** Its line fills with `far` (0..1). */
  follow(far: () => number): void {
    this.far = far;
  }

  /** The place is ready: up a moment longer if it has only just come. */
  async arrived(): Promise<void> {
    this.far = () => 1;
    this.el?.style.setProperty('--far', '1');
    await new Promise((r) => setTimeout(r, Math.max(250, LEAST_MS - (performance.now() - this.since))));
  }

  /** Lift, over the new place. */
  close(): void {
    const { el } = this;
    if (!el) return;
    el.classList.add('off');
    setTimeout(() => this.el === el && this.remove(), OUT_MS);
  }

  private remove(): void {
    clearInterval(this.timer);
    this.el?.remove();
    this.el = null;
    this.far = null;
  }
}
