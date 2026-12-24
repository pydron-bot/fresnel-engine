/**
 * `examples/curbside-city/ui/pauseOverlay.ts` — 1:1 port of Curbside's `src/ui/pauseOverlay.ts`,
 * built on Fresnel Engine's `src/ui/` kit (`MenuNav`, `menuButton`, `ConfirmArm`, `setText`).
 */
import './tokens.css';
import './core.css';
import './menu.css';
import { ConfirmArm, MenuNav, menuButton, textSetter, type Panel } from '../../../src/index';
import { FRONT_DOOR_ICONS, type FrontDoorIconName } from './icons';
import type { InputDevice } from './types';

export type PauseReason = 'paused' | 'contextLost' | 'rotate';

export interface PauseActions {
  resume(): void;
  settings(): void;
  howTo(): void;
  restart(): void;
  quit(): void;
  update(): void;
}

export interface PauseOverlayOptions {
  version?: string;
  buildId?: string;
  onSettingsChange?(fn: () => void): () => void;
}

/** 1:1 with original Curbside `CONFIRM_MS = 3000`. */
export const PAUSE_CONFIRM_MS = 3000;

export class PauseOverlay implements Panel {
  readonly nav: MenuNav;
  private readonly title: HTMLElement;
  private readonly setTitleText: (v: string) => void;
  private readonly setWhereText: (v: string) => void;
  private readonly hint: HTMLElement;
  private readonly setHintText: (v: string) => void;
  private readonly menu: HTMLElement;
  private readonly updateBtn: HTMLButtonElement;
  private readonly reloadBtn: HTMLButtonElement;
  private onReload: (() => void) | null = null;
  private readonly resumeBtn: HTMLButtonElement;
  private readonly grid: HTMLElement;
  private readonly corner: HTMLElement;
  private readonly mapBtn: HTMLButtonElement;
  private openMap: (() => void) | null = null;
  private reason: PauseReason = 'paused';
  private readonly confirmArm = new ConfirmArm(PAUSE_CONFIRM_MS);
  private armedBtn: HTMLButtonElement | null = null;
  private armTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly gates: Array<{ el: HTMLElement; shown: () => boolean }> = [];
  private subscribedSettings = false;

  constructor(
    readonly root: HTMLElement,
    private readonly actions: PauseActions,
    private readonly opts: PauseOverlayOptions = {},
  ) {
    const version = opts.version ?? '6.10.0';
    const buildId = opts.buildId ?? 'dev';

    root.textContent = '';
    root.id = root.id || 'paused';
    root.classList.add('ui-overlay');
    root.hidden = true;

    const card = document.createElement('div');
    card.className = 'pause-card ui-card';

    const head = document.createElement('div');
    head.className = 'pause-head';
    const where = document.createElement('div');
    where.className = 'pause-where';
    this.setWhereText = textSetter(where);
    this.corner = document.createElement('div');
    this.corner.className = 'pause-corner';
    this.title = document.createElement('div');
    this.title.className = 'pause-title';
    this.setTitleText = textSetter(this.title);
    head.append(this.title, where, this.corner);

    this.hint = document.createElement('div');
    this.hint.className = 'pause-hint';
    this.setHintText = textSetter(this.hint);
    this.menu = document.createElement('div');
    this.menu.className = 'pause-menu';
    this.nav = new MenuNav(root);

    this.resumeBtn = menuButton('Resume', { iconSvg: FRONT_DOOR_ICONS.play, primary: true, className: 'pause-resume' });
    const settings = menuButton('Settings', { iconSvg: FRONT_DOOR_ICONS.gear });
    const howTo = menuButton('How to play', { iconSvg: FRONT_DOOR_ICONS.help });
    this.mapBtn = menuButton('Map', { iconSvg: FRONT_DOOR_ICONS.map });
    this.mapBtn.hidden = true;
    const restart = menuButton('Restart', { iconSvg: FRONT_DOOR_ICONS.restart, className: 'risky' });
    const quit = menuButton('Quit to title', { iconSvg: FRONT_DOOR_ICONS.exit, className: 'risky' });

    const grid = document.createElement('div');
    grid.className = 'pause-grid';
    grid.append(this.mapBtn, settings, howTo);
    this.grid = grid;

    const risky = document.createElement('div');
    risky.className = 'pause-risky';
    risky.append(restart, quit);

    this.menu.append(this.resumeBtn, grid, risky);

    this.updateBtn = menuButton('Update ready. Restart now', { className: 'pause-update' });
    this.updateBtn.hidden = true;
    this.reloadBtn = menuButton('Reload the game', { iconSvg: FRONT_DOOR_ICONS.restart, className: 'pause-update' });
    this.reloadBtn.hidden = true;

    const build = document.createElement('div');
    build.className = 'build-id';
    build.textContent = `v${version} · Build ${buildId}`;

    card.append(head, this.hint, this.menu, this.updateBtn, this.reloadBtn, build);
    root.append(card);

    this.nav.add({ el: this.resumeBtn, activate: () => actions.resume() });
    this.nav.add({ el: settings, activate: () => actions.settings() });
    this.nav.add({ el: howTo, activate: () => actions.howTo() });
    this.nav.add({ el: this.mapBtn, activate: () => this.openMap?.() });
    this.nav.add({ el: restart, activate: () => this.confirm('restart', restart, 'Press again to restart', actions.restart) });
    this.nav.add({ el: quit, activate: () => this.confirm('quit', quit, 'Press again to quit', actions.quit) });
    this.nav.add({ el: this.updateBtn, activate: () => actions.update() });
    this.nav.add({ el: this.reloadBtn, activate: () => this.onReload?.() });
  }

  get menuOpen(): boolean {
    return !this.root.hidden && this.reason === 'paused';
  }

  get currentReason(): PauseReason {
    return this.reason;
  }

  get armedAction(): string | null {
    return this.confirmArm.armed;
  }

  show(reason: PauseReason, device: InputDevice): void {
    this.reason = reason;
    this.disarm();
    this.root.classList.toggle('busy', reason === 'contextLost');
    this.root.classList.toggle('rotate', reason === 'rotate');
    if (reason === 'contextLost') {
      this.setTitleText('Reloading graphics…');
      this.setHintText('The game will carry on in a moment');
      this.hint.hidden = false;
      this.menu.hidden = true;
      this.corner.hidden = true;
    } else {
      this.setTitleText('Paused');
      this.hint.hidden = true;
      this.menu.hidden = false;
      this.corner.hidden = false;
    }
    this.setWhereText(this.where?.() ?? '');
    this.refresh();
    if (this.root.hidden) this.nav.focusElement(this.resumeBtn);
    this.root.hidden = false;
    this.nav.showFocus(device !== 'touch');
  }

  hide(): void {
    this.root.hidden = true;
    this.disarm();
  }

  back(): void {
    if (this.reason === 'paused') this.actions.resume();
  }

  /** Beside the title: the street, the hour, the money. Read as the menu opens. */
  where: (() => string) | null = null;

  setMap(open: () => void): void {
    this.openMap = open;
    this.mapBtn.hidden = false;
  }

  addButton(label: string, icon: FrontDoorIconName, activate: () => void, shown?: () => boolean): HTMLButtonElement {
    const b = menuButton(label, { iconSvg: FRONT_DOOR_ICONS[icon] });
    // Where to go comes before how it is set up.
    this.grid.insertBefore(b, this.grid.lastElementChild!.previousElementSibling);
    this.nav.add({ el: b, activate });
    if (shown) {
      if (!this.subscribedSettings && this.opts.onSettingsChange) {
        this.subscribedSettings = true;
        this.opts.onSettingsChange(() => this.refresh());
      }
      this.gates.push({ el: b, shown });
    }
    return b;
  }

  private refresh(): void {
    for (const g of this.gates) g.el.hidden = !g.shown();
  }

  addCorner(label: string, icon: FrontDoorIconName, activate: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.tabIndex = -1;
    b.className = 'pause-chip';
    b.innerHTML = `${FRONT_DOOR_ICONS[icon]}<b></b>`;
    b.querySelector('b')!.textContent = label;
    this.corner.append(b);
    this.nav.add({ el: b, activate });
    return b;
  }

  addCornerButton(label: string, icon: FrontDoorIconName, activate: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.tabIndex = -1;
    b.className = 'pause-corner-btn';
    b.setAttribute('aria-label', label);
    b.title = label;
    b.innerHTML = FRONT_DOOR_ICONS[icon];
    this.corner.append(b);
    this.nav.add({ el: b, activate });
    return b;
  }

  offerReload(onReload: (() => void) | null): void {
    this.onReload = onReload;
    this.reloadBtn.hidden = onReload === null;
    if (onReload) {
      this.setHintText('Still waiting for the graphics. Your progress is saved');
      this.nav.focusElement(this.reloadBtn);
    } else if (this.reloadBtn.classList.contains('nav-focus')) {
      this.nav.focusElement(this.resumeBtn);
    }
  }

  setUpdateReady(ready: boolean): void {
    this.updateBtn.hidden = !ready;
  }

  /** Ordered labels of currently visible buttons inside the pause menu. */
  visibleButtonLabels(): string[] {
    const out: string[] = [];
    for (const el of this.root.querySelectorAll<HTMLElement>('.pause-menu .mbtn, .pause-update')) {
      if (el.hidden || this.menu.hidden && el.closest('.pause-menu')) continue;
      const b = el.querySelector('b');
      out.push((b?.textContent ?? el.textContent ?? '').trim());
    }
    return out;
  }

  private confirm(key: string, btn: HTMLButtonElement, prompt: string, run: () => void): void {
    const now = Date.now();
    if (this.confirmArm.press(key, now)) {
      this.disarm();
      run();
      return;
    }
    this.disarmVisual();
    this.armedBtn = btn;
    btn.classList.add('armed');
    const label = btn.querySelector('b')!;
    btn.dataset.label = label.textContent ?? '';
    label.textContent = prompt;
    this.armTimer = setTimeout(() => this.disarm(), PAUSE_CONFIRM_MS);
  }

  private disarmVisual(): void {
    if (this.armTimer !== null) {
      clearTimeout(this.armTimer);
      this.armTimer = null;
    }
    const btn = this.armedBtn;
    if (!btn) return;
    this.armedBtn = null;
    btn.classList.remove('armed');
    btn.querySelector('b')!.textContent = btn.dataset.label ?? '';
  }

  disarm(): void {
    this.confirmArm.reset();
    this.disarmVisual();
  }
}
