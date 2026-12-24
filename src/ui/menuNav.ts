/**
 * `src/ui/menuNav.ts` — Spatial keyboard / gamepad / pointer menu navigation, 1:1 with
 * Curbside's `ui/menu.ts`.
 */
import { onTap } from './tap';

export type NavCommand = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back';

export interface NavRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface NavItem {
  el: HTMLElement;
  activate?(): void;
  clickOnly?: boolean;
  adjust?(dir: -1 | 1): void;
}

/**
 * Pure spatial focus selector (1:1 with Curbside `ui/menu.ts` `nearest()`).
 * Returns the index of the next item from `curIndex` in direction `cmd`, or `-1` if none.
 * Vertical (`up` / `down`) wraps around to the furthest item the other way.
 */
export function selectNearestNavIndex(
  curIndex: number,
  rects: readonly NavRect[],
  cmd: 'up' | 'down' | 'left' | 'right',
): number {
  if (curIndex < 0 || curIndex >= rects.length) return -1;
  const a = rects[curIndex];
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  const vertical = cmd === 'up' || cmd === 'down';
  const sign = cmd === 'down' || cmd === 'right' ? 1 : -1;
  let best = -1;
  let bestScore = Infinity;
  let wrap = -1;
  let wrapScore = Infinity;
  for (let i = 0; i < rects.length; i++) {
    if (i === curIndex) continue;
    const b = rects[i];
    const dx = b.left + b.width / 2 - ax;
    const dy = b.top + b.height / 2 - ay;
    const along = vertical ? dy * sign : dx * sign;
    const across = Math.abs(vertical ? dx : dy);
    if (along > 4) {
      const score = along + across * 2.2;
      if (score < bestScore - 1) {
        bestScore = score;
        best = i;
      }
    } else if (vertical) {
      const score = along + across * 0.01;
      if (score < wrapScore) {
        wrapScore = score;
        wrap = i;
      }
    }
  }
  return best >= 0 ? best : wrap;
}

export class MenuNav {
  /**
   * Heard by every menu: `move` when a key or the pad steps the focus to another control, `activate` when a control is
   * pressed by any means. One interface sound source for the whole page.
   */
  static feedback: ((event: 'move' | 'activate') => void) | null = null;

  private items: NavItem[] = [];
  private current: NavItem | null = null;
  private cleanups = new Map<HTMLElement, () => void>();

  constructor(private readonly root: HTMLElement) {
    root.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') this.showFocus(false);
    });
  }

  get focusedItem(): NavItem | null {
    return this.current;
  }

  add(item: NavItem): NavItem {
    this.items.push(item);
    item.el.classList.add('nav-item');
    if (item.activate) {
      const off = onTap(
        item.el,
        () => {
          this.focus(item);
          MenuNav.feedback?.('activate');
          item.activate?.();
        },
        { clickOnly: item.clickOnly },
      );
      this.cleanups.set(item.el, off);
    }
    item.el.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse' && this.current !== item) this.focus(item);
    });
    return item;
  }

  remove(el: HTMLElement): void {
    this.cleanups.get(el)?.();
    this.cleanups.delete(el);
    this.items = this.items.filter((i) => i.el !== el);
    if (this.current?.el === el) this.current = null;
  }

  clear(): void {
    for (const off of this.cleanups.values()) off();
    this.cleanups.clear();
    this.current?.el.classList.remove('nav-focus');
    this.current = null;
    this.items = [];
  }

  focus(item?: NavItem | null): void {
    const target = item ?? this.visible()[0] ?? null;
    if (this.current === target) return;
    this.current?.el.classList.remove('nav-focus');
    this.current = target;
    target?.el.classList.add('nav-focus');
  }

  focusElement(el: HTMLElement): void {
    const item = this.items.find((i) => i.el === el);
    if (item) this.focus(item);
  }

  showFocus(show: boolean): void {
    this.root.classList.toggle('nav-visible', show);
  }

  handle(cmd: Exclude<NavCommand, 'back'>): void {
    this.showFocus(true);
    const items = this.visible();
    if (items.length === 0) return;
    if (!this.current || !items.includes(this.current)) {
      this.focus(items[0]);
      if (cmd !== 'confirm') return;
    }
    const cur = this.current!;
    if (cmd === 'confirm') {
      if (cur.activate) MenuNav.feedback?.('activate');
      cur.activate?.();
      return;
    }
    if ((cmd === 'left' || cmd === 'right') && cur.adjust) {
      MenuNav.feedback?.('move');
      cur.adjust(cmd === 'left' ? -1 : 1);
      return;
    }
    const rects = items.map((i) => i.el.getBoundingClientRect());
    const idx = selectNearestNavIndex(items.indexOf(cur), rects, cmd);
    if (idx < 0) return;
    const next = items[idx];
    this.focus(next);
    MenuNav.feedback?.('move');
    next.el.scrollIntoView?.({ block: 'nearest' });
  }

  private visible(): NavItem[] {
    return this.items.filter((i) => i.el.getClientRects().length > 0 && !i.el.hasAttribute('disabled'));
  }
}

export interface MenuButtonOptions {
  iconSvg?: string;
  primary?: boolean;
  sub?: string;
  className?: string;
}

export function menuButton(label: string, opts: MenuButtonOptions = {}): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.tabIndex = -1;
  b.className = `mbtn${opts.primary ? ' primary' : ''}${opts.className ? ` ${opts.className}` : ''}`;
  b.innerHTML = `${opts.iconSvg ? `<span class="mbtn-icon">${opts.iconSvg}</span>` : ''}<span class="mbtn-text"><b></b>${opts.sub !== undefined ? '<small></small>' : ''}</span>`;
  b.querySelector('b')!.textContent = label;
  if (opts.sub !== undefined) b.querySelector('small')!.textContent = opts.sub;
  return b;
}

export function overlay(id: string, className = ''): { root: HTMLElement; card: HTMLElement } {
  const root = document.createElement('div');
  root.id = id;
  root.className = `ui-overlay ${className}`.trim();
  root.hidden = true;
  const card = document.createElement('div');
  card.className = 'ui-card';
  root.append(card);
  return { root, card };
}

export interface Panel {
  readonly nav: MenuNav;
  back(): void;
  hide?(): void;
  readonly sheet?: boolean;
}

/** Map standard keyboard keys (WASD / Arrows / Enter / Space / Esc) to `NavCommand`. */
export function keyToNavCommand(code: string): NavCommand | null {
  switch (code) {
    case 'ArrowUp':
    case 'KeyW':
      return 'up';
    case 'ArrowDown':
    case 'KeyS':
      return 'down';
    case 'ArrowLeft':
    case 'KeyA':
      return 'left';
    case 'ArrowRight':
    case 'KeyD':
      return 'right';
    case 'Enter':
    case 'Space':
      return 'confirm';
    case 'Escape':
    case 'Backspace':
      return 'back';
    default:
      return null;
  }
}
