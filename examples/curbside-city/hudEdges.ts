/**
 * 6.7.2: the original Curbside's screen-edge overlays (DOM / CSS only: no draw calls, no shaders), 1:1:
 *
 *  - `WantedEdge` (original ui/wantedHud.ts `.w-edge`): red and blue light flashing in turn at the screen's edges
 *    while wanted, faster and stronger with every star (`data-level` 1–5), half as strong while searching (the
 *    police lost sight of the player inside the search circle: original `Wanted.searching`, level > 0 and unseen for
 *    `SEARCH_AFTER` 1.5 s; the port's `WantedDirector.state === 'searching'` is the same timer). Hidden on WASTED /
 *    BUSTED (the end screen says it all) and outside play (CSS).
 *  - `HurtVignette` (original ui/hud.ts `#hurt`): a red vignette that flashes with each hit, thicker and longer for a
 *    bigger one (`flashHurt`), and a slow heartbeat below {@link CRITICAL_HEALTH} health.
 *  - `FxOverlay` (original ui/fxOverlay.ts): an edge flash for big moments (combo ×5 / ×10, a big stunt).
 */
import './hudEdges.css';

/** Health below this (and above 0) pulses the vignette (original `CRITICAL_HEALTH`). */
export const CRITICAL_HEALTH = 30;

/** What the siren edge shows: the star level (0 hides it) and whether it's at half strength (searching). */
export function wantedEdgeState(stars: number, state: string, live: boolean): { level: number; searching: boolean } {
  const level = live ? Math.max(0, Math.min(5, Math.floor(stars))) : 0;
  return { level, searching: level > 0 && state === 'searching' };
}

/** One hit's flash strength 0.35..1 (original `flashHurt`: `amount / 28`). */
export function hurtStrength(amount: number): number {
  return Math.max(0.35, Math.min(1, amount / 28));
}

/** The low-health heartbeat (original `updateHealth`). */
export function hurtCritical(health: number): boolean {
  const hp = Math.max(0, Math.ceil(health));
  return hp > 0 && hp < CRITICAL_HEALTH;
}

export class WantedEdge {
  readonly el: HTMLElement;
  private shownLevel = -1;
  private shownSearching = false;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'w-edge';
    this.el.setAttribute('aria-hidden', 'true');
    this.el.dataset.level = '0';
    parent.append(this.el);
  }

  /** Per frame; writes only on change. */
  update(level: number, searching: boolean): void {
    if (level !== this.shownLevel) {
      this.shownLevel = level;
      this.el.dataset.level = String(level);
    }
    if (searching !== this.shownSearching) {
      this.shownSearching = searching;
      this.el.classList.toggle('searching', searching);
    }
  }
}

export class HurtVignette {
  readonly el: HTMLElement;
  private shownCritical = false;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.id = 'hurt';
    parent.append(this.el);
  }

  /** A hit of `amount` landed (original `bus.on('playerHurt')`). */
  flash(amount: number): void {
    const strength = hurtStrength(amount);
    // Bigger hits frame the screen thicker (the vignette's size is in vmin, hudEdges.css).
    this.el.style.setProperty('--hurt', strength.toFixed(2));
    this.el.animate?.([{ opacity: strength }, { opacity: 0 }], { duration: 300 + strength * 400, easing: 'ease-out' });
  }

  /** Per frame: the heartbeat at low health. */
  setHealth(health: number): void {
    const critical = hurtCritical(health);
    if (critical === this.shownCritical) return;
    this.shownCritical = critical;
    this.el.classList.toggle('critical', critical);
  }
}

/**
 * Screen-edge flashes over the game view for big moments (combo milestones): one absolutely positioned layer,
 * animated with the Web Animations API so a flash costs no layout and nothing runs between flashes. Silently does
 * nothing where element.animate is missing.
 */
export class FxOverlay {
  private readonly edge: HTMLElement;
  private anim: Animation | null = null;
  /** "Reduce motion": flashes are softer (read per flash, so a change applies at once). */
  private readonly reduced: MediaQueryList | null;

  constructor(parent: HTMLElement) {
    this.edge = document.createElement('div');
    this.edge.className = 'fx-edge';
    this.edge.setAttribute('aria-hidden', 'true');
    parent.append(this.edge);
    this.reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  }

  /** Flash the screen edges in `colour` (CSS); `strength` 0..1 sets thickness and how long it lingers. */
  edgeFlash(colour: string, strength = 1): void {
    const el = this.edge;
    if (typeof el.animate !== 'function') return;
    el.style.setProperty('--fx-c', colour);
    el.style.setProperty('--fx-k', String(strength));
    this.anim?.cancel();
    const peak = this.reduced?.matches ? 0.45 : 1;
    this.anim = el.animate(
      [
        { opacity: 0 },
        { opacity: peak, offset: 0.12 },
        { opacity: 0.55 * peak, offset: 0.45 },
        { opacity: 0 },
      ],
      { duration: 420 + 380 * strength, easing: 'ease-out' },
    );
  }
}

/** Original fxDirector: the combo multiplier just reached ×5 (gold) or ×10 (hot pink); null otherwise. */
export function comboFlash(prev: number, now: number): { colour: string; strength: number } | null {
  if (prev < 10 && now >= 10) return { colour: 'rgb(255 70 170 / 0.8)', strength: 1 };
  if (prev < 5 && now >= 5) return { colour: 'rgb(255 196 64 / 0.75)', strength: 0.6 };
  return null;
}

/** Original fxDirector `onStunt`: a really big stunt (3,500+ points) flashes cyan. */
export const BIG_STUNT_POINTS = 3500;
export const BIG_STUNT_FLASH = 'rgb(46 230 255 / 0.75)';
