/**
 * `examples/curbside-city/ui/titleScreen.ts` — 1:1 port of Curbside's `src/ui/titleScreen.ts`
 * and `world/mapChoice.ts` `titleWorlds()`, built on Fresnel Engine's `src/ui/` kit
 * (`MenuNav`, `menuButton`, `onTap`, `setText`).
 */
import './tokens.css';
import './menu.css';
import './title.css';
import { installOnTitle, offerInstall } from '../install';
import { MenuNav, menuButton, onTap, textSetter, type NavItem, type Panel } from '../../../src/index';
import { FRONT_DOOR_ICONS, type FrontDoorIconName } from './icons';
import { NOOP_FRONT_DOOR_AUDIO, type FrontDoorAudio, type InputDevice } from './types';

export interface TitleMode {
  id: string;
  label: string;
  sub?: string;
  onSelect(): void;
  /** Optional visibility predicate checked by `refresh()` (e.g. CHAOS RUN gated by `titleOffer().sideModes`). */
  shown?: () => boolean;
}

export interface TitleWorldOffer {
  id: string;
  name: string;
  sub: string;
  icon: 'sun' | 'peak' | 'map';
}

export interface ShippedWorldEntry {
  id: string;
  name: string;
  hidden?: boolean;
  place: string;
}

/** 1:1 with original Curbside `src/world/mapChoice.ts` `WORLDS`. */
export const SHIPPED_WORLDS: readonly ShippedWorldEntry[] = [
  { id: 'city', name: 'THE CITY', place: 'the city' },
  { id: 'lowkey', name: 'LOW KEY', place: 'the island' },
  { id: 'testlake', name: 'TEST LAKE', hidden: true, place: 'the lake' },
  { id: 'sterling', name: 'PORT STERLING', place: 'the docks' },
  { id: 'northridge', name: 'NORTHRIDGE', place: 'the valley' },
];

/** 1:1 with original Curbside `src/world/mapChoice.ts` `titleWorlds(here)`. */
export function titleWorlds(here: string): TitleWorldOffer[] {
  const SUB: Record<string, string> = {
    city: here === 'lowkey' ? 'To the mainland' : 'Back to the city',
    lowkey: 'To the island',
    sterling: 'To the docks',
    northridge: 'To the mountains',
  };
  const ICON: Record<string, 'sun' | 'peak' | 'map'> = {
    city: 'map',
    lowkey: 'sun',
    northridge: 'peak',
  };
  return SHIPPED_WORLDS
    .filter((w) => !w.hidden && w.id !== here)
    .map((w) => ({
      id: w.id,
      name: w.name,
      sub: SUB[w.id] ?? 'Another map',
      icon: ICON[w.id] ?? 'map',
    }));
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

export const A2HS_TIP_KEY = 'curbside.a2hsTip';
export const HUB_URL = 'https://deeek.org/';

/** Pure 1:1 predicate matching `shouldOfferInstallTip()` in original `src/ui/titleScreen.ts:325-340`. */
export function shouldOfferInstallTip(env?: InstallTipEnv): boolean {
  if (env) {
    const ios = /iPhone|iPad|iPod/.test(env.userAgent) || (/Macintosh/.test(env.userAgent) && env.maxTouchPoints > 1);
    return ios && !env.standalone && !env.dismissed;
  }
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (!ios) return false;
  const standalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    (window.matchMedia?.('(display-mode: standalone)').matches ?? false) ||
    (window.matchMedia?.('(display-mode: fullscreen)').matches ?? false);
  if (standalone) return false;
  try {
    return localStorage.getItem(A2HS_TIP_KEY) !== 'dismissed';
  } catch {
    return true;
  }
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
  private readonly main: HTMLElement;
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
  menuRight = 0;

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
        <h1 class="wordmark" aria-label="Curbside"><span class="wm" data-text="CURBSIDE">CURBSIDE</span><i class="wm-drip"></i></h1>
        <div class="tagline">STEAL <i></i> DRIFT <i></i> CAUSE CHAOS</div>
        <div class="title-modes"></div>
        <div class="title-row"></div>
        <div class="title-best" hidden>BEST <b></b></div>
        <a class="title-hub" href="${HUB_URL}" tabindex="-1">MORE AT DEEEK.ORG</a>
      </div>
      <div class="title-hints"></div>
      <div class="title-version">v${version}</div>
      <div class="title-caption" aria-hidden="true"><b></b><span></span></div>
      <div class="a2hs" hidden>
        <span class="a2hs-icon">${FRONT_DOOR_ICONS.share}</span>
        <span class="a2hs-text"><b>Play full screen</b>Tap <span class="inline-icon">${FRONT_DOOR_ICONS.share}</span> then <em>Add to Home Screen</em></span>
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
    this.main = root.querySelector('.title-main')!;
    this.fadeEl = root.querySelector('.title-fade')!;
    this.captionEl = root.querySelector('.title-caption')!;
    this.setCapWhat = textSetter(this.captionEl.querySelector('b')!);
    this.setCapWhere = textSetter(this.captionEl.querySelector('span')!);

    const measure = () => (this.menuRight = this.root.hidden ? 0 : this.main.getBoundingClientRect().right);
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(root);
      ro.observe(this.main);
      this.cleanups.push(() => ro.disconnect());
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', measure);
      this.cleanups.push(() => window.removeEventListener('resize', measure));
    }

    this.playBtn = menuButton('PLAY', {
      iconSvg: FRONT_DOOR_ICONS.play,
      primary: true,
      sub: 'Free roam — cause chaos',
      className: 'title-play',
    });
    this.modes.append(this.playBtn);
    this.nav.add({ el: this.playBtn, activate: () => this.select(opts.onPlay) });

    const row = root.querySelector('.title-row')!;
    const character = menuButton('CHARACTER', { iconSvg: FRONT_DOOR_ICONS.person, className: 'small' });
    const settings = menuButton('SETTINGS', { iconSvg: FRONT_DOOR_ICONS.gear, className: 'small' });
    const howTo = menuButton('HOW TO PLAY', { iconSvg: FRONT_DOOR_ICONS.help, className: 'small' });
    row.append(character, settings, howTo);
    this.extras = [character, howTo];

    this.nav.add({
      el: character,
      activate: () => {
        audio.ui('click');
        opts.onCharacter();
      },
    });
    this.nav.add({
      el: settings,
      activate: () => {
        audio.ui('click');
        opts.onSettings();
      },
    });
    this.nav.add({
      el: howTo,
      activate: () => {
        audio.ui('click');
        opts.onHowTo();
      },
    });

    this.installBtn = menuButton('INSTALL', { iconSvg: FRONT_DOOR_ICONS.plusSquare, className: 'small title-install' });
    this.cleanups.push(installOnTitle(this.installBtn));
    row.append(this.installBtn);
    this.nav.add({
      el: this.installBtn,
      activate: () => {
        audio.ui('click');
        (opts.onInstall ?? offerInstall)();
      },
    });

    this.nav.add({
      el: this.hubLink,
      activate: () => {
        audio.ui('click');
        if (opts.onHub) opts.onHub();
        else if (typeof location !== 'undefined') location.assign(HUB_URL);
      },
    });

    root.addEventListener('pointerdown', () => audio.unlock(), { capture: true });
    this.cleanups.push(onTap(root.querySelector<HTMLElement>('.a2hs-close')!, () => this.dismissTip()));
    this.tip.hidden = !(opts.forceInstallTip ?? shouldOfferInstallTip());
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
    this.tip.hidden = !visible;
  }

  setInstallAvailable(available: boolean): void {
    this.installBtn.hidden = !available;
  }

  addMode(mode: TitleMode): void {
    this.removeMode(mode.id);
    const el = menuButton(mode.label, { sub: mode.sub ?? '', className: 'title-mode' });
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

  /** Populate the shipped world entries (LOW KEY, NORTHRIDGE, etc.) and MY MAPS in original order. */
  addStandardEntries(opts: {
    currentWorld: string;
    onSwitchWorld(worldId: string): void;
    onMyMaps(): void;
    onObserve?: { sub: string; activate(): void; shown(): boolean };
  }): void {
    for (const w of titleWorlds(opts.currentWorld)) {
      this.addEntry(w.name, w.sub, w.icon, 'title-world', () => opts.onSwitchWorld(w.id));
    }
    this.addEntry('MY MAPS', 'Play & share', 'map', 'title-my-maps', () => opts.onMyMaps());
    if (opts.onObserve) {
      this.addEntry('OBSERVE', opts.onObserve.sub, 'eye', 'title-observe', opts.onObserve.activate, opts.onObserve.shown);
    }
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

  addInfo(el: HTMLElement): void {
    this.hubLink.before(el);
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
        ? '<kbd class="pad">A</kbd> SELECT <kbd class="pad b">B</kbd> BACK'
        : device === 'keyboard'
          ? '<kbd>↑</kbd><kbd>↓</kbd> CHOOSE <kbd>ENTER</kbd> SELECT'
          : '';
  }

  back(): void {
    if (!this.tip.hidden) this.dismissTip();
  }

  /** Ordered labels of currently visible buttons (modes + row + hub). */
  visibleButtonLabels(): string[] {
    const out: string[] = [];
    for (const el of this.root.querySelectorAll<HTMLElement>('.title-modes .mbtn, .title-row .mbtn, .title-hub')) {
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
    try {
      localStorage.setItem(A2HS_TIP_KEY, 'dismissed');
    } catch {
      // Blocked storage.
    }
  }

  dispose(): void {
    for (const fn of this.cleanups) fn();
    this.cleanups.length = 0;
    this.nav.clear();
    this.root.remove();
  }
}
