/**
 * Ported 1:1 from the original's `ui/crossingMist.ts`. The sea mist at the end of a bridge to the other map
 * (`crossingRuntime.ts`):
 * a screen-wide bank that thickens as the player nears the crossing, goes
 * solid with a card ("LEAVING LOW KEY" / "THE CITY") while the other world
 * boots, and thins again as they drive out of it there. Since 6.18.0 that's
 * in the same page: `main.ts` keeps this element up (class `cover`, over
 * everything) while the far map loads, and the far map's mist takes it on.
 * Under the HUD and the touch controls, over the 3D view. A DOM layer, no
 * draw calls; hidden (display: none) whenever it's clear.
 *
 * index.html puts the same element up before the game loads, when a
 * crossing is waiting (its inline script reads the hand-off): this takes
 * it over, so the reload never shows the loader or a bare page.
 */
import './crossingMist.css';

const ID = 'crossing-mist';
/** Day and night mist (sRGB), mixed by the night level: the sea's, and a mountain fog's (greener, Northridge's side). */
const FOG = {
  sea: { day: [214, 224, 230], night: [44, 54, 70] },
  mountain: { day: [206, 216, 210], night: [40, 52, 54] },
} as const;
/** {@link CrossingMist.patch}. */
const PATCH_MS = 1300;
export type MistKind = keyof typeof FOG;

export class CrossingMist {
  private readonly el: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly name: HTMLElement;
  private level = -1;
  private tint = -1;
  private styled = false;

  constructor(
    parent: HTMLElement,
    private readonly kind: MistKind = 'sea',
  ) {
    let el = document.getElementById(ID);
    if (!el) {
      el = document.createElement('div');
      el.id = ID;
      el.hidden = true;
      el.innerHTML = '<div class="cm-card"><small class="cm-sub"></small><b class="cm-name"></b></div>';
      parent.append(el);
    }
    el.setAttribute('aria-hidden', 'true');
    // The banks drift with the page's clock: the next place's fog goes on where this one's was.
    el.style.setProperty('--drift', `${(-(performance.now() / 1000) % 234).toFixed(2)}s`);
    this.el = el;
    this.sub = el.querySelector('.cm-sub') as HTMLElement;
    this.name = el.querySelector('.cm-name') as HTMLElement;
  }

  /** Is it up now (index.html's cover, or the bank)? */
  get up(): boolean {
    return !this.el.hidden;
  }

  /** How thick, 0 (gone) to 1 (nothing seen through it). Cheap to call every frame: writes only on a change. */
  set(level: number): void {
    this.takeOver();
    const l = Math.max(0, Math.min(1, level));
    if (Math.abs(l - this.level) < 0.01 && (l > 0) === (this.level > 0)) return;
    this.level = l;
    this.el.hidden = l <= 0;
    this.el.style.setProperty('--mist', l.toFixed(3));
  }

  /** Day (0) to night (1): the mist's colour. */
  setNight(night: number): void {
    this.takeOver();
    const n = Math.round(Math.max(0, Math.min(1, night)) * 20) / 20;
    if (n === this.tint) return;
    this.tint = n;
    // (On the stretch between two places it is the same fog, whichever side it is seen from.)
    const { day, night: dark } = FOG[this.isOpen ? 'sea' : this.kind];
    const c = day.map((d, i) => Math.round(d + (dark[i] - d) * n));
    this.rgb = c as [number, number, number];
    this.el.style.setProperty('--mist-rgb', c.join(' '));
    this.el.classList.toggle('night', n > 0.5);
  }

  /**
   * The stretch between two places (`travel/stretch.ts`): the fog stands round the player and never closes over them.
   * `false`: a bank to drive into, solid at its thickest.
   */
  open(on: boolean, chase = false): void {
    if (on !== this.isOpen) {
      this.isOpen = on;
      this.tint = -1;
      this.el.classList.toggle('open', on);
    }
    if (chase === this.isChase) return;
    this.isChase = chase;
    this.el.classList.toggle('chase', chase);
  }
  private isOpen = false;
  private isChase = false;

  /** A denser patch drifts by, over in {@link PATCH_MS} from its thickest now: whatever changes behind it isn't seen changing. */
  patch(): void {
    const veil = document.createElement('i');
    veil.className = 'cm-veil';
    this.el.append(veil);
    veil.animate?.([{ opacity: 0.9 }, { opacity: 0.55, offset: 0.35 }, { opacity: 0 }], { duration: PATCH_MS, easing: 'ease-out' });
    setTimeout(() => veil.remove(), PATCH_MS);
  }

  /** Its colour now (sRGB, 0..255). */
  get colour(): readonly [number, number, number] {
    return this.rgb;
  }
  private rgb: [number, number, number] = [214, 224, 230];

  /** The card in the middle of a solid mist: a small line over a name; null hides it. */
  card(sub: string | null, name = ''): void {
    this.takeOver();
    this.el.classList.toggle('card', sub !== null);
    if (sub === null) return;
    this.sub.textContent = sub;
    this.name.textContent = name;
  }

  /**
   * index.html styled it inline to cover the load (over the loading screen); the stylesheet's from the first frame
   * the game drives it (the port builds this while still loading, under its loader: the original's index.html cover
   * stays up until then).
   */
  private takeOver(): void {
    if (this.styled) return;
    this.styled = true;
    const drift = this.el.style.getPropertyValue('--drift');
    this.el.removeAttribute('style');
    this.el.style.setProperty('--drift', drift);
    for (const n of this.el.querySelectorAll('[style]')) n.removeAttribute('style');
  }
}
