/**
 * `examples/curbside-city/ui/progressScreens.ts` — 1:1 port of Original Curbside's
 * `ResultsCard`, `ShopSheet` (`SAFEHOUSE`), and `StatsSheet` (`PROGRESS`) from
 * `src/ui/progressScreens.ts`, built on Fresnel Engine's `MenuNav` / `Panel`.
 */
import './tokens.css';
import './progress.css';
import { MenuNav, menuButton, overlay, type NavCommand, type Panel } from '../../../src/ui/menuNav';
import { FRONT_DOOR_ICONS } from './icons';
import { fmtCash } from './progressHud';

export type Medal = 'bronze' | 'silver' | 'gold';

export interface ResultsData {
  title: string;
  score: number;
  best: number;
  newBest: boolean;
  medal: Medal | null;
  why: string;
  note: string;
  rows: ReadonlyArray<{ label: string; count: number; points: number }>;
}

export interface ResultsActions {
  retry(): void;
  freeRoam(): void;
  title(): void;
}

export interface ProgressScreenAudio {
  back?(): void;
  fail?(): void;
  confirm?(): void;
}

export type ShopItemState = 'ok' | 'owned' | 'broke' | 'locked';

export interface ShopEntry {
  id: string;
  name: string;
  blurb: string;
  price: number;
  /** Optional story mission ID required before the item appears on the shelf (e.g. `'s5-ribbon'`). */
  unlockMission?: string;
  /** True for permanent one-time upgrades vs. repeatable consumables. */
  upgrade?: boolean;
}

export interface ShopHooks {
  state(id: string): ShopItemState;
  buy(id: string): boolean;
  cash(): number;
}

/**
 * Pure 1:1 shop item state evaluator (matching original `shopState` + `s5-ribbon` gating).
 */
export function evaluateShopItemState(
  entry: Pick<ShopEntry, 'id' | 'price' | 'unlockMission' | 'upgrade'>,
  ctx: {
    cash: number;
    ownedUpgrades: ReadonlySet<string>;
    passedMissions: ReadonlySet<string>;
  },
): ShopItemState {
  if (entry.unlockMission && !ctx.passedMissions.has(entry.unlockMission)) return 'locked';
  if (entry.upgrade && ctx.ownedUpgrades.has(entry.id)) return 'owned';
  return ctx.cash >= entry.price ? 'ok' : 'broke';
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

class ScrollNav extends MenuNav {
  constructor(
    root: HTMLElement,
    private readonly page: () => HTMLElement,
  ) {
    super(root);
  }

  override handle(cmd: Exclude<NavCommand, 'back'>): void {
    if (cmd !== 'up' && cmd !== 'down') return super.handle(cmd);
    this.showFocus(true);
    const page = this.page();
    page.scrollBy({ top: (cmd === 'down' ? 0.6 : -0.6) * page.clientHeight, behavior: 'smooth' });
  }
}

function closeButton(nav: MenuNav, onClose: () => void): HTMLButtonElement {
  const close = document.createElement('button');
  close.type = 'button';
  close.tabIndex = -1;
  close.className = 'sheet-close';
  close.setAttribute('aria-label', 'Close');
  close.innerHTML = FRONT_DOOR_ICONS.close;
  nav.add({ el: close, activate: onClose });
  return close;
}

function restartClass(el: HTMLElement, cls: string): void {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

/** Chaos Run end-of-run results card (score, medal stamp, category breakdown, RETRY / FREE ROAM / TITLE). */
export class CurbsideResultsCard implements Panel {
  readonly root: HTMLElement;
  readonly nav: MenuNav;
  private readonly card: HTMLElement;
  private readonly retryBtn: HTMLButtonElement;
  private actions: ResultsActions | null = null;

  constructor(parent: HTMLElement) {
    const { root, card } = overlay('results', 'prog-overlay');
    card.classList.add('prog-card', 'results-card');
    card.dataset.scroll = '';
    this.root = root;
    this.card = card;
    this.nav = new MenuNav(root);
    const body = document.createElement('div');
    body.className = 'res-body';
    const actions = document.createElement('div');
    actions.className = 'prog-actions';
    this.retryBtn = menuButton('RETRY', { iconSvg: FRONT_DOOR_ICONS.restart, primary: true });
    const roam = menuButton('FREE ROAM', { iconSvg: FRONT_DOOR_ICONS.play });
    const title = menuButton('TITLE', { iconSvg: FRONT_DOOR_ICONS.exit });
    actions.append(this.retryBtn, roam, title);
    card.append(body, actions);
    this.nav.add({ el: this.retryBtn, activate: () => this.act('retry') });
    this.nav.add({ el: roam, activate: () => this.act('freeRoam') });
    this.nav.add({ el: title, activate: () => this.act('title') });
    parent.append(root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  show(d: ResultsData, actions: ResultsActions, showFocus: boolean): void {
    this.actions = actions;
    const medal = d.medal ?? 'none';
    const rows = d.rows
      .map(
        (r, i) =>
          `<div class="res-row${r.points ? '' : ' zero'}" style="animation-delay:${0.5 + i * 0.06}s"><span>${escapeHtml(r.label)}</span><i>×${r.count}</i><b>${fmtCash(r.points)}</b></div>`,
      )
      .join('');
    this.card.querySelector('.res-body')!.innerHTML = `
      <div class="prog-head"><div class="prog-title">${escapeHtml(d.title)}</div><div class="prog-sub">${d.why ? 'RUN OVER' : "TIME'S UP"}</div></div>
      <div class="res-why">${escapeHtml(d.why)}</div>
      <div class="res-main">
        <div class="medal" data-medal="${medal}">${medal === 'none' ? 'NO<br>MEDAL' : medal.toUpperCase()}</div>
        <div class="res-score">${fmtCash(d.score)}</div>
        <div class="res-side">
          <span>BEST <b>${fmtCash(d.best)}</b></span>
          <span class="res-new"${d.newBest ? '' : ' hidden'}>NEW BEST</span>
          <span>${escapeHtml(d.note)}</span>
        </div>
      </div>
      <div class="res-table">${rows}</div>`;
    this.root.hidden = false;
    this.nav.focusElement(this.retryBtn);
    this.nav.showFocus(showFocus);
  }

  hide(): void {
    this.root.hidden = true;
    this.actions = null;
  }

  back(): void {}

  private act(which: keyof ResultsActions): void {
    const a = this.actions;
    if (!a) return;
    this.hide();
    a[which]();
  }
}

/** Safehouse shop sheet (`SAFEHOUSE` upgrades & ammo, with cash in the corner). */
export class CurbsideShopSheet implements Panel {
  readonly sheet = true;
  readonly root: HTMLElement;
  readonly nav: MenuNav;
  private readonly list: HTMLElement;
  private readonly cashEl: HTMLElement;
  private readonly items = new Map<string, { el: HTMLButtonElement; price: number }>();
  private hooks: ShopHooks | null = null;
  private onClose: () => void = () => {};

  constructor(
    parent: HTMLElement,
    private readonly audio: ProgressScreenAudio,
    entries: readonly ShopEntry[],
  ) {
    const { root, card } = overlay('shop', 'ui-sheet');
    this.root = root;
    this.nav = new MenuNav(root);
    card.innerHTML = `
      <header class="sheet-head"><h2>SAFEHOUSE</h2><b class="sheet-cash"></b></header>
      <div class="sheet-body" data-scroll><div class="shop-list"></div></div>`;
    this.cashEl = card.querySelector('.sheet-cash')!;
    this.list = card.querySelector('.shop-list')!;
    for (const e of entries) {
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.className = 'shop-item';
      b.innerHTML = '<span><b></b><small></small></span><span class="shop-price"></span>';
      b.querySelector('b')!.textContent = e.name;
      b.querySelector('small')!.textContent = e.blurb;
      b.querySelector('.shop-price')!.textContent = `$${fmtCash(e.price)}`;
      this.list.append(b);
      this.items.set(e.id, { el: b, price: e.price });
      this.nav.add({ el: b, activate: () => this.buy(e.id) });
    }
    card.querySelector('.sheet-head')!.append(closeButton(this.nav, () => this.back()));
    parent.append(root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(hooks: ShopHooks, onClose: () => void, showFocus: boolean): void {
    this.hooks = hooks;
    this.onClose = onClose;
    this.refresh();
    this.root.hidden = false;
    this.nav.focus();
    this.nav.showFocus(showFocus);
  }

  hide(): void {
    this.root.hidden = true;
  }

  back(): void {
    if (this.root.hidden) return;
    this.root.hidden = true;
    this.audio.back?.();
    this.onClose();
  }

  private buy(id: string): void {
    const h = this.hooks;
    const item = this.items.get(id);
    if (!h || !item) return;
    if (h.buy(id)) {
      restartClass(item.el, 'bought');
    } else {
      this.audio.fail?.();
      restartClass(item.el, 'denied');
      restartClass(this.cashEl, 'denied');
    }
    this.refresh();
  }

  private refresh(): void {
    const h = this.hooks;
    if (!h) return;
    this.cashEl.textContent = `$${fmtCash(h.cash())}`;
    for (const [id, { el, price }] of this.items) {
      const state = h.state(id);
      el.dataset.state = state;
      el.style.display = state === 'locked' ? 'none' : '';
      el.querySelector('.shop-price')!.textContent = state === 'owned' ? 'OWNED' : `$${fmtCash(price)}`;
    }
  }
}

export interface StatsModel {
  completion: number | null;
  cash: number;
  sections: ReadonlyArray<{
    title: string;
    rows: ReadonlyArray<{ label: string; value: string; bar?: number; medal?: Medal | null }>;
    chips?: { label: string; items: ReadonlyArray<{ text: string; done: boolean }> };
  }>;
}

/** `PROGRESS` sheet: completion SVG ring, cash headline, medals, activities & lifetime stats. */
export class CurbsideStatsSheet implements Panel {
  readonly sheet = true;
  readonly root: HTMLElement;
  readonly nav: MenuNav;
  private readonly body: HTMLElement;
  private onClose: () => void = () => {};

  constructor(
    parent: HTMLElement,
    private readonly audio: ProgressScreenAudio,
  ) {
    const { root, card } = overlay('progress', 'ui-sheet');
    this.root = root;
    this.nav = new ScrollNav(root, () => this.body);
    card.innerHTML = `
      <header class="sheet-head"><h2>PROGRESS</h2></header>
      <div class="sheet-body" data-scroll></div>`;
    card.querySelector('.sheet-head')!.append(closeButton(this.nav, () => this.back()));
    this.body = card.querySelector('.sheet-body')!;
    parent.append(root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(m: StatsModel, onClose: () => void, showFocus: boolean): void {
    this.onClose = onClose;
    const pct = m.completion === null ? null : Math.round(m.completion * 100);
    const sections = m.sections
      .map((s) => {
        const rows = s.rows
          .map(
            (r) =>
              `<div class="stat"><span>${escapeHtml(r.label)}${r.medal ? `<i class="stat-medal" data-medal="${r.medal}"></i>` : ''}</span><b>${escapeHtml(r.value)}</b>${
                r.bar !== undefined ? `<div class="stat-bar"><i style="transform:scaleX(${Math.max(0, Math.min(1, r.bar)).toFixed(3)})"></i></div>` : ''
              }</div>`,
          )
          .join('');
        const chips = s.chips
          ? `<div class="export-list"><em>${escapeHtml(s.chips.label)}</em>${s.chips.items.map((c) => `<span${c.done ? ' class="done"' : ''}>${escapeHtml(c.text)}</span>`).join('')}</div>`
          : '';
        return `<h3>${escapeHtml(s.title)}</h3>${rows}${chips}`;
      })
      .join('');
    this.body.innerHTML = `
      <div class="stats-top">
        ${pct === null ? '' : `<div class="stats-done"><div class="stats-ring"><svg viewBox="0 0 80 80" aria-hidden="true"><defs><linearGradient id="stats-grad"><stop offset="0" stop-color="#2ee6ff"/><stop offset="1" stop-color="#ff2e88"/></linearGradient></defs><circle class="track" cx="40" cy="40" r="32" pathLength="100"/><circle class="fill" cx="40" cy="40" r="32" pathLength="100" style="stroke-dasharray:${pct} 200"/></svg><b>${pct}%</b></div><span>COMPLETION</span></div>`}
        <div class="stats-headline"><span>CASH</span><b>$${fmtCash(m.cash)}</b></div>
      </div>
      <div class="stats-grid">${sections}</div>`;
    this.body.scrollTop = 0;
    this.root.hidden = false;
    this.nav.focus();
    this.nav.showFocus(showFocus);
  }

  hide(): void {
    this.root.hidden = true;
  }

  back(): void {
    if (this.root.hidden) return;
    this.root.hidden = true;
    this.audio.back?.();
    this.onClose();
  }
}
