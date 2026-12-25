/**
 * The title: the game itself goes by behind it (`titleCamera.ts`), with the name, the place you are about to drive in
 * and one yellow button. Everything else is a step quieter.
 */
import './tokens.css';
import './menu.css';
import './title.css';
import { installSteps, installWay, offlineText, watchOffline, type InstallWay } from '../../../src/offline';
import { installOffer } from '../install';
import { placeList, type CurbsideMapId } from '../places/index';
import { MenuNav, menuButton, onTap, textSetter, type NavItem, type Panel } from '../../../src/index';
import { FRONT_DOOR_ICONS, type FrontDoorIconName } from './icons';
import { NOOP_FRONT_DOOR_AUDIO, type FrontDoorAudio, type InputDevice } from './types';

export interface TitleMode {
  id: string;
  label: string;
  sub?: string;
  icon?: FrontDoorIconName;
  onSelect(): void;
  /** Optional visibility predicate checked by `refresh()` (e.g. CHAOS RUN gated by `titleOffer().sideModes`). */
  shown?: () => boolean;
}

/** 1:1 with original Curbside `src/ui/scoreHud.ts` `fmt()`. */
export function formatBestScore(n: number): string {
  return Math.floor(Math.max(0, n)).toLocaleString('en-US');
}

export interface InstallTipEnv {
  userAgent: string;
  maxTouchPoints: number;
  standalone: boolean;
  dismissed: boolean;
}

export const HUB_URL = 'https://deeek.org/';

/** Show the steps for the Home Screen without being asked: `env` for a visitor described, else this one. */
export function shouldOfferInstallTip(env?: InstallTipEnv): boolean {
  if (!env) return installOffer?.suggest ?? false;
  const way = installWay({ userAgent: env.userAgent, touchPoints: env.maxTouchPoints, installed: env.standalone, prompt: false });
  return (way === 'share' || way === 'safari') && !env.dismissed;
}

/** Pure helper for `pairModes()`: returns the index into `visibleFlags` that gets `.title-wide`, or `-1`. */
export function computeTitleWideIndex(visibleFlags: readonly boolean[]): number {
  let last = -1;
  let count = 0;
  for (let i = 0; i < visibleFlags.length; i++) {
    if (!visibleFlags[i]) continue;
    last = i;
    count++;
  }
  return count % 2 === 1 ? last : -1;
}

export interface TitleScreenOptions {
  onPlay(): void;
  onMode?(mode: TitleMode): void;
  onSettings(): void;
  onHowTo(): void;
  onCharacter(): void;
  /** The place on the plate, and what opens when it is pressed. Without it there is no plate. */
  onWorldMap?(): void;
  onVersions?(): void;
  onInstall?(): void;
  onHub?(): void;
  version?: string;
  /** Override iOS install tip detection (useful for preview/tests). */
  forceInstallTip?: boolean;
  /** Optional listener registration to refresh gated entries on settings changes. */
  onSettingsChange?(fn: () => void): () => void;
}

export class TitleScreen implements Panel {
  readonly root: HTMLElement;
  readonly nav: MenuNav;
  private readonly modes: HTMLElement;
  private readonly bestEl: HTMLElement;
  private readonly bestNumEl: HTMLElement;
  private readonly setBestText: (v: string) => void;
  private readonly setCapWhat: (v: string) => void;
  private readonly setCapWhere: (v: string) => void;
  private readonly hubLink: HTMLAnchorElement;
  private readonly hints: HTMLElement;
  private readonly tip: HTMLElement;
  private readonly placeBtn: HTMLButtonElement;
  private readonly setPlaceName: (v: string) => void;
  private readonly setPlaceNow: (v: string) => void;
  private readonly fadeEl: HTMLElement;
  private readonly captionEl: HTMLElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly installBtn: HTMLButtonElement;
  private readonly extras: HTMLElement[];
  private readonly modeItems = new Map<string, { el: HTMLElement; item: NavItem }>();
  private readonly gates: Array<{ el: HTMLElement; shown: () => boolean }> = [];
  private hintDevice: InputDevice | null = null;
  private fadeShown = 0;
  private readonly cleanups: Array<() => void> = [];

  constructor(
    parent: HTMLElement,
    private readonly opts: TitleScreenOptions,
    private readonly audio: FrontDoorAudio = NOOP_FRONT_DOOR_AUDIO,
  ) {
    const version = opts.version ?? '6.10.0';
    const root = document.createElement('div');
    root.id = 'title';
    root.className = 'ui-overlay';
    root.hidden = true;
    root.innerHTML = `
      <div class="title-fade"></div>
      <div class="title-scrim"></div>
      <div class="title-main">
        <h1 class="wordmark">Curbside</h1>
        <div class="kerb title-kerb"></div>
        <button type="button" tabindex="-1" class="title-place" hidden>
          <span class="tp-shield"></span>
          <span class="tp-text"><b></b><small></small></span>
          <span class="tp-map">${FRONT_DOOR_ICONS.map}<span>World map</span></span>
        </button>
        <div class="title-modes"></div>
        <div class="title-best" hidden>Best run <b></b></div>
      </div>
      <div class="title-row"></div>
      <div class="title-foot"><span class="title-hints"></span><span class="title-offline" role="status"></span><a class="title-hub" href="${HUB_URL}" tabindex="-1">deeek.org</a><button type="button" tabindex="-1" class="title-version">v${version}</button></div>
      <div class="title-caption" aria-hidden="true"><b></b><span></span></div>
      <div class="a2hs" hidden>
        <span class="a2hs-icon">${FRONT_DOOR_ICONS.plusSquare}</span>
        <span class="a2hs-text"><b>Install Curbside</b><span></span></span>
        <button type="button" class="a2hs-close" aria-label="Dismiss">${FRONT_DOOR_ICONS.close}</button>
      </div>`;
    parent.append(root);
    this.root = root;
    this.nav = new MenuNav(root);
    this.modes = root.querySelector('.title-modes')!;
    this.bestEl = root.querySelector('.title-best')!;
    this.bestNumEl = this.bestEl.querySelector('b')!;
    this.setBestText = textSetter(this.bestNumEl);
    this.hubLink = root.querySelector('.title-hub')!;
    this.hints = root.querySelector('.title-hints')!;
    this.tip = root.querySelector('.a2hs')!;
    this.fadeEl = root.querySelector('.title-fade')!;
    this.captionEl = root.querySelector('.title-caption')!;
    this.setCapWhat = textSetter(this.captionEl.querySelector('b')!);
    this.setCapWhere = textSetter(this.captionEl.querySelector('span')!);

    this.playBtn = menuButton('Drive', {
      iconSvg: FRONT_DOOR_ICONS.play,
      primary: true,
      className: 'title-play',
    });
    this.modes.append(this.playBtn);
    this.nav.add({ el: this.playBtn, activate: () => this.select(opts.onPlay) });

    this.placeBtn = root.querySelector('.title-place')!;
    this.setPlaceName = textSetter(this.placeBtn.querySelector('.tp-text b')!);
    this.setPlaceNow = textSetter(this.placeBtn.querySelector('.tp-text small')!);
    if (opts.onWorldMap) {
      this.nav.add({ el: this.placeBtn, activate: () => opts.onWorldMap!() });
    }

    const row = root.querySelector('.title-row')!;
    const character = menuButton('Character', { iconSvg: FRONT_DOOR_ICONS.person, className: 'small' });
    const settings = menuButton('Settings', { iconSvg: FRONT_DOOR_ICONS.gear, className: 'small' });
    const howTo = menuButton('How to play', { iconSvg: FRONT_DOOR_ICONS.help, className: 'small' });
    row.append(character, settings, howTo);
    this.extras = [character, howTo];

    this.nav.add({
      el: character,
      activate: () => opts.onCharacter(),
    });
    this.nav.add({
      el: settings,
      activate: () => opts.onSettings(),
    });
    this.nav.add({
      el: howTo,
      activate: () => opts.onHowTo(),
    });

    this.installBtn = menuButton('Install', { iconSvg: FRONT_DOOR_ICONS.plusSquare, className: 'small title-install' });
    row.append(this.installBtn);
    this.nav.add({
      el: this.installBtn,
      activate: () => {
        if (opts.onInstall) opts.onInstall();
        else if (installOffer?.way === 'prompt') void installOffer.install();
        else if (installOffer?.way) this.showTip(installOffer.way);
      },
    });
    const syncInstall = () => (this.installBtn.hidden = !installOffer?.way);
    syncInstall();
    if (installOffer) this.cleanups.push(installOffer.onChange(syncInstall));
    const offline = textSetter(root.querySelector<HTMLElement>('.title-offline')!);
    // Only what a player about to leave the house needs to know: the version history has the rest.
    this.cleanups.push(watchOffline((status) => offline(status.state === 'installing' || status.why === 'full' ? offlineText(status) : '')));

    this.nav.add({
      el: this.hubLink,
      activate: () => {
        if (opts.onHub) opts.onHub();
        else if (typeof location !== 'undefined') location.assign(HUB_URL);
      },
    });

    const versionBtn = root.querySelector<HTMLElement>('.title-version')!;
    if (opts.onVersions) this.nav.add({ el: versionBtn, activate: () => opts.onVersions!() });

    root.addEventListener('pointerdown', () => audio.unlock(), { capture: true });
    this.cleanups.push(onTap(root.querySelector<HTMLElement>('.a2hs-close')!, () => this.dismissTip()));
    this.setInstallTipVisible(opts.forceInstallTip ?? shouldOfferInstallTip());
    if (opts.onSettingsChange) {
      this.cleanups.push(opts.onSettingsChange(() => this.isOpen && this.refresh()));
    }
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  get installTipVisible(): boolean {
    return !this.tip.hidden;
  }

  setInstallTipVisible(visible: boolean): void {
    if (visible) this.showTip(installOffer?.way ?? 'share');
    else this.tip.hidden = true;
  }

  private showTip(way: InstallWay): void {
    this.tip.querySelector('.a2hs-text span')!.innerHTML = installSteps(way);
    this.tip.hidden = false;
  }

  setInstallAvailable(available: boolean): void {
    this.installBtn.hidden = !available;
  }

  addMode(mode: TitleMode): void {
    this.removeMode(mode.id);
    const el = menuButton(mode.label, { sub: mode.sub ?? '', className: 'title-mode', iconSvg: mode.icon && FRONT_DOOR_ICONS[mode.icon] });
    el.dataset.mode = mode.id;
    this.modes.append(el);
    const item = this.nav.add({ el, activate: () => this.select(() => this.opts.onMode?.(mode)) });
    this.modeItems.set(mode.id, { el, item });
    if (mode.shown) {
      this.gates.push({ el, shown: mode.shown });
      el.hidden = !mode.shown();
    }
    this.pairModes();
  }

  addEntry(
    label: string,
    sub: string,
    icon: FrontDoorIconName,
    className: string,
    activate: () => void,
    shown?: () => boolean,
  ): HTMLButtonElement {
    const b = menuButton(label, { iconSvg: FRONT_DOOR_ICONS[icon], sub, className: `title-mode ${className}` });
    this.modes.append(b);
    this.nav.add({ el: b, activate: () => this.select(activate) });
    if (shown) {
      this.gates.push({ el: b, shown });
      b.hidden = !shown();
    }
    this.pairModes();
    return b;
  }

  /** The workshop and the sandbox: the same on every map. */
  addStandardEntries(opts: {
    onMyMaps(): void;
    onObserve?: { sub: string; activate(): void; shown(): boolean };
  }): void {
    if (opts.onObserve) {
      this.addEntry('Observe', opts.onObserve.sub, 'eye', 'title-observe', opts.onObserve.activate, opts.onObserve.shown);
    }
    this.addEntry('My maps', 'Build, play and share', 'wrench', 'title-my-maps', () => opts.onMyMaps());
  }

  /** The place on the plate over the button: its road number, its name, and how it is there. */
  setPlace(shield: string, name: string, now: string): void {
    this.placeBtn.hidden = !this.opts.onWorldMap;
    const el = this.placeBtn.querySelector('.tp-shield')!;
    if (el.innerHTML === '') el.innerHTML = shield;
    this.setPlaceName(name);
    this.setPlaceNow(now);
  }

  /** CHARACTER and HOW TO PLAY show only while `shown()` (hidden on a fresh save's title). */
  gateExtras(shown: () => boolean): void {
    for (const el of this.extras) this.gates.push({ el, shown });
    if (this.isOpen) this.refresh();
  }

  refresh(): void {
    for (const g of this.gates) g.el.hidden = !g.shown();
    this.pairModes();
  }

  private pairModes(): void {
    const entries: HTMLElement[] = [];
    for (const el of this.modes.children) {
      if (el === this.playBtn) continue;
      entries.push(el as HTMLElement);
    }
    const wideIdx = computeTitleWideIndex(entries.map((el) => !el.hidden));
    for (let i = 0; i < entries.length; i++) {
      entries[i].classList.toggle('title-wide', i === wideIdx);
    }
  }

  removeMode(id: string): void {
    const m = this.modeItems.get(id);
    if (!m) return;
    this.nav.remove(m.el);
    m.el.remove();
    this.modeItems.delete(id);
    this.pairModes();
  }

  open(best: number, device: InputDevice): void {
    this.bestEl.hidden = best <= 0;
    this.setBestText(formatBestScore(best));
    this.setDevice(device);
    this.refresh();
    this.root.hidden = false;
    this.nav.focusElement(this.playBtn);
    this.nav.showFocus(device !== 'touch');
  }

  close(): void {
    this.root.hidden = true;
  }

  hide(): void {
    this.close();
  }

  setFade(alpha: number): void {
    const a = Math.round(alpha * 100) / 100;
    if (a === this.fadeShown) return;
    this.fadeShown = a;
    this.fadeEl.style.opacity = String(a);
  }

  showCaption(text: string): void {
    const [what, where = ''] = text.split(' · ');
    this.setCapWhat(what);
    this.setCapWhere(where);
    this.captionEl.getAnimations?.().forEach((a) => a.cancel());
    this.captionEl.animate?.(
      [
        { opacity: 0, transform: 'translateX(12px)' },
        { opacity: 1, transform: 'none', offset: 0.1 },
        { opacity: 1, transform: 'none', offset: 0.82 },
        { opacity: 0, transform: 'none' },
      ],
      { duration: 4600, easing: 'ease-out', fill: 'both' },
    );
  }

  setDevice(device: InputDevice): void {
    if (device === this.hintDevice) return;
    this.hintDevice = device;
    this.hints.innerHTML =
      device === 'gamepad'
        ? '<kbd class="pad">A</kbd> Select <kbd class="pad">B</kbd> Back'
        : device === 'keyboard'
          ? '<kbd>↑</kbd> <kbd>↓</kbd> Choose <kbd>Enter</kbd> Select'
          : '';
  }

  back(): void {
    if (!this.tip.hidden) this.dismissTip();
  }

  /** Ordered labels of currently visible buttons (modes + row + hub). */
  visibleButtonLabels(): string[] {
    const out: string[] = [];
    for (const el of this.root.querySelectorAll<HTMLElement>('.title-place, .title-modes .mbtn, .title-row .mbtn, .title-hub')) {
      if (el.hidden) continue;
      const b = el.querySelector('b');
      out.push((b?.textContent ?? el.textContent ?? '').trim());
    }
    return out;
  }

  private select(run: () => void): void {
    this.audio.unlock();
    this.audio.ui('confirm');
    run();
  }

  private dismissTip(): void {
    this.tip.hidden = true;
    installOffer?.dismiss();
  }

  dispose(): void {
    for (const fn of this.cleanups) fn();
    this.cleanups.length = 0;
    this.nav.clear();
    this.root.remove();
  }
}
