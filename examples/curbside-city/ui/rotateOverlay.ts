/**
 * `examples/curbside-city/ui/rotateOverlay.ts` — 1:1 port of Curbside's `src/ui/rotateOverlay.ts`.
 */
import './tokens.css';
import './menu.css';
import { FRONT_DOOR_ICONS } from './icons';

/** Pure 1:1 predicate matching `RotateOverlay.check()`. */
export function shouldShowRotateOverlay(coarsePointer: boolean, isPortrait: boolean): boolean {
  return coarsePointer && isPortrait;
}

export class RotateOverlay {
  readonly root: HTMLElement;
  private readonly portrait: MediaQueryList | null;
  private readonly coarse: MediaQueryList | null;
  private shown = false;
  private readonly cleanup: () => void;

  constructor(
    parent: HTMLElement,
    private readonly onPortrait: () => void,
    private readonly onLandscape: () => void,
  ) {
    const el = document.createElement('div');
    el.id = 'rotate';
    el.hidden = true;
    el.innerHTML = `
      <div class="rotate-phone">${FRONT_DOOR_ICONS.phone}</div>
      <b>ROTATE YOUR PHONE</b>
      <span>Curbside plays in landscape</span>`;
    parent.append(el);
    this.root = el;
    this.portrait = typeof window !== 'undefined' ? (window.matchMedia?.('(orientation: portrait)') ?? null) : null;
    this.coarse = typeof window !== 'undefined' ? (window.matchMedia?.('(pointer: coarse)') ?? null) : null;
    const onCheck = () => this.check();
    this.portrait?.addEventListener?.('change', onCheck);
    if (typeof window !== 'undefined') window.addEventListener('resize', onCheck);
    this.cleanup = () => {
      this.portrait?.removeEventListener?.('change', onCheck);
      if (typeof window !== 'undefined') window.removeEventListener('resize', onCheck);
    };
  }

  get active(): boolean {
    return this.shown;
  }

  /** Re-evaluate orientation (or pass explicit flags for preview / unit tests). */
  check(override?: { coarse: boolean; portrait: boolean }): void {
    const want = override
      ? shouldShowRotateOverlay(override.coarse, override.portrait)
      : shouldShowRotateOverlay(this.coarse?.matches ?? false, this.portrait?.matches ?? false);
    if (want === this.shown) return;
    this.shown = want;
    this.root.hidden = !want;
    if (want) this.onPortrait();
    else this.onLandscape();
  }

  dispose(): void {
    this.cleanup();
    this.root.remove();
  }
}
