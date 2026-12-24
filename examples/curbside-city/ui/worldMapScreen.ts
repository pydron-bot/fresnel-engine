/**
 * The world map: every place, the roads between them, and what there is to do in each. Opened from the title, the
 * pause menu and the town map. The land is one still drawing; the shields on it are real buttons, so the arrow keys
 * and a pad walk from town to town the way they lie.
 */
import './tokens.css';
import './menu.css';
import './atlas.css';
import { MenuNav, menuButton, type MenuStack, type Panel } from '../../../src/index';
import { ATLAS_PLACES, ATLAS_ROADS, ATLAS_SIZE, atlasPlace, formatHour, roadRoute, type AtlasPlace, type PlaceProgress } from './atlas';
import { FRONT_DOOR_ICONS } from './icons';
import { NOOP_FRONT_DOOR_AUDIO, type FrontDoorAudio } from './types';

/** What the game knows about a place right now. */
export interface PlaceStatus {
  /** This build has its map. */
  open: boolean;
  hour: number;
  weather: 'clear' | 'rain' | 'snow';
  progress: PlaceProgress;
  visited: boolean;
}

export interface WorldMapScreenOptions {
  here: string;
  status(id: string): PlaceStatus;
  /** Go to another place, or start playing in this one. */
  onGo(id: string): void;
  onClose(): void;
}

const WEATHER_WORDS = { clear: 'Clear', rain: 'Rain', snow: 'Snow' } as const;

/** A highway shield with the place's number, in its paint. */
export const shieldSvg = (place: AtlasPlace): string =>
  `<svg viewBox="0 0 40 42" aria-hidden="true"><path d="M20 1.5c5 3 10.5 3.6 15 2 2.5 5 3.6 9 3.6 14.500C38.6 29 31 36.5 20 40.5 9 36.5 1.4 29 1.4 18 1.4 12.5 2.5 8.5 5 3.500c4.5 1.6 10 1 15-2Z" fill="#14110a"/><path d="M20 4.800c5 2.5 9.3 3.1 13.3 2.2 1.5 3.7 2.1 7 2.1 11C35.4 27 29.5 33.3 20 37.1 10.5 33.3 4.6 27 4.6 18c0-4 .6-7.3 2.1-11 4 .9 8.3.3 13.3-2.200Z" fill="${place.colour}"/><text x="20" y="28.5" text-anchor="middle" fill="#14110a">${place.route}</text></svg>`;

const LANDS = [
  'M-4000 -3000 330 -3000 330 -200C352 20 292 78 322 148 348 206 398 246 372 316 352 366 306 392 330 446 356 486 440 516 432 588 424 650 366 664 352 940L352 4000-4000 4000Z',
  'M500 4000L500 940C524 724 556 664 622 622 672 572 748 566 806 606 878 652 962 604 1300 640L5000 640 5000 4000Z',
  'M520 -3000L520 -200C538 36 586 108 616 178 646 250 732 274 802 248 880 224 950 262 1300 236L5000 236 5000 -3000Z',
  'M486 372C490 336 536 322 580 328 626 332 654 356 646 390 640 420 596 424 556 420 516 418 484 406 486 372Z',
];

const peak = (x: number, y: number, s: number): string =>
  `<path d="M${x - 30 * s} ${y}L${x} ${y - 46 * s}L${x + 30 * s} ${y}Z" class="hill"/><path d="M${x - 10 * s} ${y - 30.7 * s}L${x} ${y - 46 * s}L${x + 10 * s} ${y - 30.7 * s}L${x + 3 * s} ${y - 25 * s}L${x - 3 * s} ${y - 30 * s}Z" class="snow"/>`;
const pine = (x: number, y: number, s: number, c: string): string => `<path d="M${x} ${y - 20 * s}l${7 * s} ${10 * s}h${-3.5 * s}l${5 * s} ${8 * s}h${-17 * s}l${5 * s} ${-8 * s}h${-3.5 * s}Z" fill="${c}"/>`;
const palm = (x: number, y: number, s: number): string =>
  `<g transform="translate(${x} ${y}) scale(${s})" class="palm"><path d="M0 0C-1 -9 1 -17 4 -24" /><path d="M4 -24C-3 -30 -11 -28 -14 -21M4 -24C-1 -34 6 -38 13 -36M4 -24C11 -29 18 -25 19 -17M4 -24C-2 -22 -6 -17 -6 -11M4 -24C8 -22 11 -17 10 -11"/></g>`;
const block = (x: number, y: number, w: number, h: number): string => `<path d="M${x} ${y}h${w}v${-h}h${-w}Z" class="tower"/>`;

/** The still part of the map. */
function drawing(open: (id: string) => boolean): string {
  const { width, height } = ATLAS_SIZE;
  const shores = [64, 44, 26, 10]
    .map((w, i) => `<g fill="none" stroke-width="${w}" class="shore s${i}">${LANDS.map((d) => `<path d="${d}"/>`).join('')}</g>`)
    .join('');
  const roads = ATLAS_ROADS.map((r) => {
    const shut = !(open(r.a) && open(r.b));
    return `<g class="road${shut ? ' shut' : ''}" data-road="${r.a}-${r.b}"><path d="${r.path}" class="bed"/><path d="${r.path}" class="top"/><path d="${r.path}" class="line"/></g>`;
  }).join('');
  return `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    ${shores}
    <g class="land">${LANDS.map((d) => `<path d="${d}"/>`).join('')}</g>
    <g class="detail">
      <path class="streets" d="M96 200H330M88 236H346M84 330H352M96 366H330M120 170V400M160 160V410M270 160V404M306 176V384"/>
      ${block(128, 236, 14, 34)}${block(145, 236, 11, 52)}${block(236, 236, 13, 40)}${block(252, 236, 16, 62)}${block(276, 236, 12, 46)}${block(292, 236, 10, 28)}
      <path class="crane" d="M352 520v-34M342 520h24M352 486h-22M352 486h34M386 486v14M376 556v-30M366 556h24M376 526h-20M376 526h30M406 526v12"/>
      <path class="boxes" d="M300 604h26v9h-26zM329 604h26v9h-26zM314 592h26v9h-26z"/>
      ${palm(742, 672, 1)}${palm(766, 690, 0.8)}${palm(640, 690, 0.9)}${palm(606, 408, 0.75)}${palm(516, 402, 0.7)}
      <path class="sunset" d="M806 690a34 34 0 0 1 68 0ZM812 697h56M820 704h40"/>
      ${peak(628, 128, 1)}${peak(666, 112, 1.3)}${peak(740, 122, 0.9)}${peak(600, 68, 0.8)}${peak(930, 60, 1.1)}${peak(980, 78, 1.4)}
      ${pine(796, 92, 1, '#c8703a')}${pine(816, 78, 1.2, '#e8894a')}${pine(838, 60, 1, '#b85c33')}${pine(942, 142, 1.2, '#e8a94a')}${pine(966, 156, 1, '#c8703a')}${pine(986, 134, 1.1, '#e8894a')}${pine(766, 214, 0.9, '#4d6a5c')}${pine(784, 222, 1, '#3f5a4e')}${pine(724, 226, 0.9, '#4d6a5c')}
      <path class="lake" d="M52 590C58 570 96 566 122 580 142 592 140 626 116 636 92 646 62 640 52 622 48 612 48 600 52 590Z"/>
    </g>
    <rect class="inset" x="24" y="548" width="136" height="150" rx="6"/>
    <g class="roads">${roads}</g>
    <g class="route"></g>
  </svg>`;
}

const share = (done: number, of: number | undefined): string => (of === undefined ? String(done) : `${Math.min(done, of)} of ${of}`);

export class WorldMapScreen implements Panel {
  readonly root: HTMLElement;
  readonly nav: MenuNav;
  readonly sheet = true;
  private readonly route: SVGGElement;
  private readonly card: HTMLElement;
  private readonly go: HTMLButtonElement;
  private readonly pins = new Map<string, HTMLButtonElement>();
  private chosen: string;

  constructor(
    parent: HTMLElement,
    private readonly opts: WorldMapScreenOptions,
    private readonly audio: FrontDoorAudio = NOOP_FRONT_DOOR_AUDIO,
  ) {
    this.chosen = opts.here;
    const root = document.createElement('div');
    root.id = 'world-map';
    root.className = 'ui-overlay';
    root.hidden = true;
    root.innerHTML = `
      <div class="wm-map">${drawing((id) => opts.status(id).open)}<div class="wm-pins"></div></div>
      <div class="wm-card"><div class="wm-place"></div></div>`;
    parent.append(root);
    this.root = root;
    this.nav = new MenuNav(root);
    this.route = root.querySelector('.route')!;
    this.card = root.querySelector('.wm-place')!;

    const pins = root.querySelector('.wm-pins')!;
    for (const p of ATLAS_PLACES) {
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.tabIndex = -1;
      pin.className = `wm-pin label-${p.label}${opts.status(p.id).open ? '' : ' shut'}${p.id === opts.here ? ' here' : ''}`;
      pin.dataset.place = p.id;
      pin.style.setProperty('--x', String(p.x / ATLAS_SIZE.width));
      pin.style.setProperty('--y', String(p.y / ATLAS_SIZE.height));
      pin.innerHTML = `${shieldSvg(p)}<b></b>`;
      pin.querySelector('b')!.textContent = p.name;
      pins.append(pin);
      this.pins.set(p.id, pin);
      // The second press on a place goes there.
      this.nav.add({ el: pin, activate: () => (this.chosen === p.id && this.shownOnce ? this.travel() : this.choose(p.id)) });
      pin.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && this.choose(p.id));
    }

    this.go = menuButton('Go', { primary: true, className: 'wm-go' });
    const close = menuButton('Back', { className: 'wm-back', iconSvg: FRONT_DOOR_ICONS.close });
    const buttons = document.createElement('div');
    buttons.className = 'wm-buttons';
    buttons.append(this.go, close);
    root.querySelector('.wm-card')!.append(buttons);
    this.nav.add({ el: this.go, activate: () => this.travel() });
    this.nav.add({ el: close, activate: () => this.back() });
  }

  private shownOnce = false;

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(showFocus = false): void {
    this.shownOnce = false;
    this.choose(this.opts.here);
    this.root.hidden = false;
    this.nav.focusElement(this.pins.get(this.opts.here) ?? this.go);
    this.nav.showFocus(showFocus);
  }

  /** Open it on a stack of menus, taking it off again when it closes. */
  openOn(stack: MenuStack, showFocus = false): void {
    this.open(showFocus);
    stack.push(this);
  }

  hide(): void {
    this.root.hidden = true;
  }

  back(): void {
    this.audio.ui('back');
    this.hide();
    this.opts.onClose();
  }

  /** Show a place's card and light the road there. */
  choose(id: string): void {
    const place = atlasPlace(id);
    if (!place) return;
    this.shownOnce = this.isOpen;
    this.pins.get(this.chosen)?.classList.remove('chosen');
    this.chosen = id;
    this.pins.get(id)?.classList.add('chosen');
    const status = this.opts.status(id);
    const here = id === this.opts.here;
    const way = here ? null : roadRoute(this.opts.here, id, (p) => p === id || this.opts.status(p).open);

    const text = (tag: string, className: string, value: string): HTMLElement => {
      const el = document.createElement(tag);
      el.className = className;
      el.textContent = value;
      return el;
    };
    const head = document.createElement('div');
    head.className = 'wm-head';
    head.innerHTML = shieldSvg(place);
    const names = document.createElement('div');
    names.append(text('h2', '', place.name), text('p', '', place.about));
    head.append(names);
    const parts: HTMLElement[] = [head];

    const facts = document.createElement('dl');
    const fact = (name: string, value: string, done = 0, of = 0): void => {
      const row = document.createElement('div');
      row.append(text('dt', '', name), text('dd', '', value));
      if (of > 0) {
        const bar = document.createElement('i');
        bar.className = 'wm-bar';
        bar.style.setProperty('--done', String(Math.min(1, done / of)));
        row.append(bar);
      }
      facts.append(row);
    };
    if (here) fact('You are here', `${formatHour(status.hour)} · ${WEATHER_WORDS[status.weather]}`);
    else if (status.open) fact('There now', `${formatHour(status.hour)} · ${WEATHER_WORDS[status.weather]}`);
    if (way && way.length > 1) {
      const via = way.slice(1, -1).map((p) => atlasPlace(p)!.name);
      fact('By road', via.length ? `Through ${via.join(' and ')}` : `Next along the ${this.roadBetween(this.opts.here, id)}`);
    } else if (!here && place.sandbox) fact('By road', 'None. You go straight there');
    if (!place.sandbox && status.open) {
      const p = status.progress;
      fact('Jobs done', share(p.jobs, place.jobs), p.jobs, place.jobs);
      fact('Packages found', share(p.packages, place.packages), p.packages, place.packages);
      fact('Races won', share(p.races, place.races), p.races, place.races);
    }
    parts.push(facts);
    if (!status.open) parts.push(text('p', 'wm-shut', 'The road there isn’t open yet.'));
    this.card.replaceChildren(...parts);

    this.go.querySelector('b')!.textContent = here ? 'Drive here' : status.open ? `Go to ${place.name}` : 'Road closed';
    this.go.toggleAttribute('disabled', !status.open);

    const lit = new Set<string>();
    if (way && status.open) for (let i = 1; i < way.length; i++) lit.add(`${way[i - 1]}-${way[i]}`).add(`${way[i]}-${way[i - 1]}`);
    this.route.innerHTML = ATLAS_ROADS.filter((r) => lit.has(`${r.a}-${r.b}`)).map((r) => `<path d="${r.path}"/>`).join('');
  }

  private roadBetween(a: string, b: string): string {
    return ATLAS_ROADS.find((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a))?.kind ?? 'road';
  }

  private travel(): void {
    if (!this.opts.status(this.chosen).open) {
      this.audio.ui('deny');
      return;
    }
    this.audio.ui('confirm');
    this.opts.onGo(this.chosen);
  }
}
