/**
 * `src/ui/hudScreens.ts` — Engine-generic UI Kit Phase 2:
 *  - `WantedHudModel` & `WantedHudWidget` (1-5★, evading blink, pop banners, arrest/respray meters)
 *  - `ScoreHudWidget` (score, BEST, combo multiplier & timer bar, event feed)
 *  - `RadioToastWidget` ("Now playing" station/track card)
 *  - `AreaCardWidget` (district entry card + turf tone)
 *  - `CharacterPickerScreen` (MALE / FEMALE selection with `MenuNav`)
 *  - `HowToPlaySheet` (controls + `RADAR_LEGEND` with `MenuNav`)
 *  - `EndRunOverlay` (shared red WASTED / blue BUSTED screen)
 *  - `JobCompleteCard`, `PerkPickerOverlay`, `StampBanner`
 *  - `FullMapOverlay` (pannable/zoomable 2D city map backed by `mapProjection.ts`)
 *  - `MomentCardWidget` (best-moment snapshot card)
 */
import { MenuNav, menuButton, overlay, type Panel } from './menuNav';
import { classSetter, hiddenSetter, styleSetter, textSetter } from './domWrite';
import {
  RADAR_LEGEND,
  mapOpenView,
  mapPanView,
  mapToScreen,
  mapZoomStep,
  mapZoomView,
  type MapBounds2D,
  type MapView2D,
} from './mapProjection';

// ---- 1. Wanted HUD Model & Widget (1:1 timing & pop copy)
export const WANTED_LEVEL_NAMES: readonly string[] = ['', 'WANTED', 'HOT PURSUIT', 'ROADBLOCKS', 'SWAT', 'CHOPPER'];
export const WANTED_POP_SECONDS = 2.2;

export interface WantedFrameState {
  level: number;
  searching: boolean;
  arrest: number;
  spray: number;
}

export type WantedEventKind =
  | { type: 'wanted'; level: number; prev: number; reason?: 'evaded' | 'respray' | 'other' }
  | { type: 'respray'; cleared: boolean }
  | { type: 'clear' };

/** Pure state machine for WantedHud popups, linger timer, and visibility (unit-testable headlessly). */
export class WantedHudModel {
  level = 0;
  searching = false;
  popText = '';
  popTone: 'up' | 'down' | 'clear' = 'up';
  popLeft = 0;
  linger = 0;
  arrestPct = 0;
  sprayPct = 0;

  onEvent(e: WantedEventKind): void {
    if (e.type === 'clear') {
      this.linger = 0;
      this.popLeft = 0;
      this.popText = '';
      return;
    }
    if (e.type === 'respray') {
      if (!e.cleared && this.level > 0) this.flash('THEY SAW YOU GO IN', 'down');
      return;
    }
    if (e.level > e.prev) this.flash(WANTED_LEVEL_NAMES[e.level] ?? 'WANTED', 'up');
    else if (e.level === 0 && e.reason === 'evaded') this.flash('EVADED', 'clear');
    else if (e.level === 0 && e.reason === 'respray') this.flash('LOST THEM', 'clear');
    else if (e.level > 0 && e.level < e.prev) this.flash('LOSING THEM', 'down');
  }

  private flash(text: string, tone: 'up' | 'down' | 'clear'): void {
    this.popText = text;
    this.popTone = tone;
    this.popLeft = WANTED_POP_SECONDS;
    if (tone === 'clear') this.linger = WANTED_POP_SECONDS;
  }

  step(dt: number, frame: WantedFrameState): void {
    this.level = Math.max(0, Math.min(5, Math.floor(frame.level)));
    this.searching = frame.searching && this.level > 0;
    this.arrestPct = Math.round(Math.max(0, Math.min(1, frame.arrest)) * 100);
    this.sprayPct = Math.round(Math.max(0, Math.min(1, frame.spray)) * 100);
    if (this.popLeft > 0) this.popLeft = Math.max(0, this.popLeft - dt);
    if (this.linger > 0) this.linger = Math.max(0, this.linger - dt);
  }

  get visible(): boolean {
    return this.level > 0 || this.linger > 0 || this.arrestPct > 0 || this.sprayPct > 0;
  }
}

export class WantedHudWidget {
  readonly root: HTMLElement;
  readonly model = new WantedHudModel();
  private readonly starsEl: HTMLElement;
  private readonly popEl: HTMLElement;
  private readonly arrestBar: HTMLElement;
  private readonly setPop: (v: string) => void;
  private readonly setHidden: (v: boolean) => void;
  private readonly setArrestW: (v: string) => void;
  private readonly setArrestIdle: (v: boolean) => void;
  private shownLevel = -1;
  private shownSearching = false;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'ui-wanted-hud';
    this.root.hidden = true;
    this.root.innerHTML = `<div class="ui-wanted-stars"></div><div class="ui-wanted-pop"></div><div class="ui-wanted-bar"><i></i></div>`;
    this.starsEl = this.root.querySelector('.ui-wanted-stars')!;
    this.popEl = this.root.querySelector('.ui-wanted-pop')!;
    this.arrestBar = this.root.querySelector('.ui-wanted-bar i')!;
    this.setPop = textSetter(this.popEl);
    this.setHidden = hiddenSetter(this.root);
    this.setArrestW = styleSetter(this.arrestBar, 'transform');
    this.setArrestIdle = classSetter(this.arrestBar.parentElement!, 'empty');
    container.append(this.root);
  }

  update(dt: number, frame: WantedFrameState): void {
    this.model.step(dt, frame);
    this.setHidden(!this.model.visible);
    if (this.model.level !== this.shownLevel) {
      this.shownLevel = this.model.level;
      this.starsEl.textContent = '★'.repeat(this.shownLevel) + '☆'.repeat(5 - this.shownLevel);
    }
    if (this.model.searching !== this.shownSearching) {
      this.shownSearching = this.model.searching;
      this.starsEl.classList.toggle('is-searching', this.shownSearching);
    }
    this.setPop(this.model.popLeft > 0 ? this.model.popText : '');
    this.setArrestW(`scaleX(${this.model.arrestPct / 100})`);
    this.setArrestIdle(this.model.arrestPct <= 0);
  }
}

// ---- 2. Score HUD Widget
export class ScoreHudWidget {
  readonly root: HTMLElement;
  private readonly setScore: (v: string) => void;
  private readonly setBest: (v: string) => void;
  private readonly setCombo: (v: string) => void;
  private readonly setFeed: (v: string) => void;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'ui-score-hud';
    this.root.innerHTML = `<div class="ui-score-main">0</div><div class="ui-score-meta"><span class="ui-score-best">Best 0</span><span class="ui-score-combo"></span></div><div class="ui-score-feed"></div>`;
    this.setScore = textSetter(this.root.querySelector('.ui-score-main')!);
    this.setBest = textSetter(this.root.querySelector('.ui-score-best')!);
    this.setCombo = textSetter(this.root.querySelector('.ui-score-combo')!);
    this.setFeed = textSetter(this.root.querySelector('.ui-score-feed')!);
    container.append(this.root);
  }

  update(score: number, best: number, combo: number, feedLine = ''): void {
    this.setScore(score.toLocaleString());
    this.setBest(`Best ${best.toLocaleString()}`);
    this.setCombo(combo > 1 ? `×${combo}` : '');
    this.setFeed(feedLine);
  }
}

// ---- 3. Radio Toast & Area Card & Moment Card
export class RadioToastWidget {
  readonly root: HTMLElement;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'ui-radio-toast';
    this.root.hidden = true;
    container.append(this.root);
  }

  show(station: string, track: string, durationMs = 3200): void {
    if (this.timer) clearTimeout(this.timer);
    this.root.innerHTML = `<small>Now playing · ${station}</small><b>${track}</b>`;
    this.root.hidden = false;
    this.timer = setTimeout(() => { this.root.hidden = true; this.timer = null; }, durationMs);
  }
}

export class AreaCardWidget {
  readonly root: HTMLElement;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'ui-area-card';
    this.root.hidden = true;
    container.append(this.root);
  }

  show(district: string, turf = '', durationMs = 2600): void {
    if (this.timer) clearTimeout(this.timer);
    this.root.innerHTML = `<b>${district}</b>${turf ? `<small>${turf}</small>` : ''}`;
    this.root.hidden = false;
    this.timer = setTimeout(() => { this.root.hidden = true; this.timer = null; }, durationMs);
  }
}

export class MomentCardWidget {
  readonly root: HTMLElement;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'ui-moment-card';
    this.root.hidden = true;
    container.append(this.root);
  }

  show(caption: string, scoreLabel: string, dataUrl?: string): void {
    this.root.innerHTML = `${dataUrl ? `<img src="${dataUrl}" alt="${caption}" />` : '<div class="ui-moment-placeholder">BEST MOMENT SNAPSHOT</div>'}<div class="ui-moment-cap"><b>${caption}</b><small>${scoreLabel}</small></div>`;
    this.root.hidden = false;
  }

  hide(): void {
    this.root.hidden = true;
  }
}

// ---- 4. Character Picker Screen
export class CharacterPickerScreen implements Panel {
  readonly root: HTMLElement;
  readonly card: HTMLElement;
  readonly nav: MenuNav;
  readonly sheet = true;
  private selected: 'male' | 'female' = 'male';
  private readonly btns: Record<'male' | 'female', HTMLButtonElement>;

  constructor(container: HTMLElement, onPick: (c: 'male' | 'female') => void, private readonly onClose: () => void) {
    const { root, card } = overlay('ui-character-picker', 'ui-char-picker');
    this.root = root;
    this.card = card;
    this.nav = new MenuNav(root);
    container.append(root);

    card.innerHTML = `<div class="ui-sheet-header"><h2 class="ui-sheet-title">CHARACTER</h2></div>`;
    const grid = document.createElement('div');
    grid.className = 'ui-char-grid';
    const maleBtn = menuButton('MALE', { sub: 'STREET RUNNER' });
    const femaleBtn = menuButton('FEMALE', { sub: 'STREET RUNNER' });
    this.btns = { male: maleBtn, female: femaleBtn };
    grid.append(maleBtn, femaleBtn);
    const doneBtn = menuButton('DONE', { primary: true });
    card.append(grid, doneBtn);

    const pick = (c: 'male' | 'female') => {
      this.selected = c;
      this.sync();
      onPick(c);
    };
    this.nav.add({ el: maleBtn, activate: () => pick('male') });
    this.nav.add({ el: femaleBtn, activate: () => pick('female') });
    this.nav.add({ el: doneBtn, activate: () => this.back() });
  }

  private sync(): void {
    this.btns.male.classList.toggle('primary', this.selected === 'male');
    this.btns.female.classList.toggle('primary', this.selected === 'female');
  }

  open(current: 'male' | 'female'): void {
    this.selected = current;
    this.sync();
    this.root.hidden = false;
    this.nav.focus();
  }

  hide(): void { this.root.hidden = true; }
  back(): void { this.hide(); this.onClose(); }
}

// ---- 5. How To Play Sheet (+ RADAR_LEGEND)
export class HowToPlaySheet implements Panel {
  readonly root: HTMLElement;
  readonly card: HTMLElement;
  readonly nav: MenuNav;
  readonly sheet = true;

  constructor(container: HTMLElement, private readonly onClose: () => void) {
    const { root, card } = overlay('ui-howto', 'ui-howto-sheet');
    this.root = root;
    this.card = card;
    this.nav = new MenuNav(root);
    container.append(root);

    const legendRows = RADAR_LEGEND.map(
      (r) => `<div class="ui-legend-row"><span style="color:${r.color};font-weight:900;width:18px;display:inline-block">${r.glyph}</span><span>${r.label}</span></div>`,
    ).join('');
    card.innerHTML = `
      <div class="ui-sheet-header"><h2 class="ui-sheet-title">HOW TO PLAY</h2></div>
      <div class="ui-settings-grid">
        <div class="ui-settings-section">
          <h3>CONTROLS</h3>
          <div class="ui-setting-row"><span>Move / Drive</span><b>WASD / Stick</b></div>
          <div class="ui-setting-row"><span>Enter / Exit Car</span><b>E / F</b></div>
          <div class="ui-setting-row"><span>Sprint / Nitro</span><b>Shift</b></div>
          <div class="ui-setting-row"><span>Handbrake / Fire</span><b>Space / Click</b></div>
          <div class="ui-setting-row"><span>Pause / Map</span><b>Esc / M</b></div>
        </div>
        <div class="ui-settings-section">
          <h3>RADAR LEGEND</h3>
          ${legendRows}
        </div>
      </div>`;
    const closeBtn = menuButton('GOT IT', { primary: true });
    card.append(closeBtn);
    this.nav.add({ el: closeBtn, activate: () => this.back() });
  }

  open(): void { this.root.hidden = false; this.nav.focus(); }
  hide(): void { this.root.hidden = true; }
  back(): void { this.hide(); this.onClose(); }
}

// ---- 6. WASTED / BUSTED End-Run Overlay
export interface EndRunSummary {
  kind: 'wasted' | 'busted';
  score: number;
  best: number;
  isNewBest: boolean;
  timeAliveSeconds: number;
  knockouts: number;
  carsWrecked: number;
  billLabel: 'HOSPITAL' | 'CASH FINE';
  billAmount: number;
  credEarned: number;
  level: number;
  leveledUp: boolean;
}

export class EndRunOverlay {
  readonly root: HTMLElement;
  readonly card: HTMLElement;

  constructor(container: HTMLElement) {
    const { root, card } = overlay('ui-endrun', 'ui-endrun-screen');
    this.root = root;
    this.card = card;
    container.append(root);
  }

  show(s: EndRunSummary): void {
    const color = s.kind === 'busted' ? '#38bdf8' : '#ef4444';
    this.card.innerHTML = `
      <h1 style="margin:0 0 6px;letter-spacing:0.16em;color:${color};font-size:38px">${s.kind.toUpperCase()}</h1>
      ${s.isNewBest ? '<div style="color:#facc15;font-weight:800;font-size:12px;margin-bottom:8px">NEW BEST!</div>' : ''}
      <div class="ui-setting-row"><span>SCORE</span><b>${s.score.toLocaleString()}</b></div>
      <div class="ui-setting-row"><span>BEST</span><b>${s.best.toLocaleString()}</b></div>
      <div class="ui-setting-row"><span>TIME ALIVE</span><b>${Math.floor(s.timeAliveSeconds)}s</b></div>
      <div class="ui-setting-row"><span>KOs / WRECKS</span><b>${s.knockouts} / ${s.carsWrecked}</b></div>
      <div class="ui-setting-row"><span>${s.billLabel}</span><b style="color:#f87171">-$${s.billAmount.toLocaleString()}</b></div>
      <div class="ui-setting-row"><span>+CRED (LVL ${s.level})</span><b style="color:#4ade80">+${s.credEarned}${s.leveledUp ? ' · LEVEL UP!' : ''}</b></div>`;
    this.root.hidden = false;
  }

  hide(): void { this.root.hidden = true; }
}

// ---- 7. Progress Screens: Job Complete Card, Perk Picker Overlay, Stamp Banner
export class JobCompleteCard {
  readonly root: HTMLElement;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'ui-job-banner';
    this.root.hidden = true;
    container.append(this.root);
  }

  show(title: string, reward: number, passed = true, durationMs = 3200): void {
    if (this.timer) clearTimeout(this.timer);
    this.root.innerHTML = `<div style="font-size:11px;letter-spacing:0.16em;color:${passed ? '#4ade80' : '#f87171'}">${passed ? 'MISSION PASSED' : 'MISSION FAILED'}</div><div style="font-size:20px;font-weight:900">${title}</div>${passed ? `<div style="color:#facc15;font-weight:700">+$${reward.toLocaleString()}</div>` : ''}`;
    this.root.hidden = false;
    this.timer = setTimeout(() => { this.root.hidden = true; this.timer = null; }, durationMs);
  }
}

export interface PerkCardOption {
  id: string;
  group: string;
  name: string;
  description: string;
  nextRank: number;
}

export class PerkPickerOverlay implements Panel {
  readonly root: HTMLElement;
  readonly card: HTMLElement;
  readonly nav: MenuNav;
  readonly sheet = true;
  private readonly listEl: HTMLElement;

  constructor(container: HTMLElement, private readonly onPick: (id: string) => void, private readonly onClose: () => void) {
    const { root, card } = overlay('ui-perks', 'ui-perk-picker');
    this.root = root;
    this.card = card;
    this.nav = new MenuNav(root);
    container.append(root);
    card.innerHTML = `<div class="ui-sheet-header"><h2 class="ui-sheet-title">LEVEL UP — PICK A PERK</h2></div>`;
    this.listEl = document.createElement('div');
    this.listEl.className = 'ui-title-actions';
    card.append(this.listEl);
  }

  open(options: readonly PerkCardOption[]): void {
    this.nav.clear();
    this.listEl.innerHTML = '';
    for (const opt of options) {
      const btn = menuButton(`${opt.name} (RANK ${opt.nextRank})`, { sub: `${opt.group} · ${opt.description}` });
      this.listEl.append(btn);
      this.nav.add({
        el: btn,
        activate: () => {
          this.hide();
          this.onPick(opt.id);
        },
      });
    }
    this.root.hidden = false;
    this.nav.focus();
  }

  hide(): void { this.root.hidden = true; }
  back(): void { this.hide(); this.onClose(); }
}

export class StampBanner {
  readonly root: HTMLElement;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'ui-stamp-banner';
    this.root.hidden = true;
    container.append(this.root);
  }

  show(name: string, bonus: number, durationMs = 2000): void {
    if (this.timer) clearTimeout(this.timer);
    this.root.innerHTML = `<b>${name}</b> <small>+${bonus}</small>`;
    this.root.hidden = false;
    this.timer = setTimeout(() => { this.root.hidden = true; this.timer = null; }, durationMs);
  }
}

// ---- 8. Full City Map Overlay (backed by mapProjection.ts)
export interface FullMapBlip {
  x: number;
  z: number;
  color: string;
  glyph?: string;
}

export class FullMapOverlay implements Panel {
  readonly root: HTMLElement;
  readonly card: HTMLElement;
  readonly nav: MenuNav;
  readonly sheet = true;
  private readonly canvas: HTMLCanvasElement;
  private view: MapView2D;
  private blips: readonly FullMapBlip[] = [];

  constructor(container: HTMLElement, private readonly bounds: MapBounds2D, private readonly onClose: () => void) {
    const { root, card } = overlay('ui-fullmap', 'ui-fullmap-screen');
    this.root = root;
    this.card = card;
    this.nav = new MenuNav(root);
    container.append(root);

    const head = document.createElement('div');
    head.className = 'ui-sheet-header';
    head.innerHTML = `<h2 class="ui-sheet-title">CITY MAP</h2>`;
    const zoomBtn = menuButton('ZOOM', { className: 'ui-sheet-close' });
    const closeBtn = menuButton('CLOSE', { className: 'ui-sheet-close' });
    head.append(zoomBtn, closeBtn);

    this.canvas = document.createElement('canvas');
    this.canvas.width = 640;
    this.canvas.height = 380;
    this.canvas.style.cssText = 'width:100%;height:340px;background:#0b1224;border-radius:10px;border:1px solid rgba(255,255,255,0.14);display:block;cursor:grab';
    card.append(head, this.canvas);

    this.view = mapOpenView(640, 380, bounds, 0, 0);

    let dragging = false;
    let lx = 0;
    let ly = 0;
    this.canvas.addEventListener('pointerdown', (e) => { dragging = true; lx = e.clientX; ly = e.clientY; });
    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      mapPanView(this.view, e.clientX - lx, e.clientY - ly, this.bounds);
      lx = e.clientX;
      ly = e.clientY;
      this.draw();
    });
    window.addEventListener('pointerup', () => { dragging = false; });
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = this.canvas.getBoundingClientRect();
      mapZoomView(this.view, e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.25 : 0.8, this.bounds);
      this.draw();
    }, { passive: false });

    this.nav.add({ el: zoomBtn, activate: () => { mapZoomStep(this.view, this.bounds); this.draw(); } });
    this.nav.add({ el: closeBtn, activate: () => this.back() });
  }

  open(playerX: number, playerZ: number, blips: readonly FullMapBlip[]): void {
    this.blips = blips;
    this.view = mapOpenView(this.canvas.width, this.canvas.height, this.bounds, playerX, playerZ);
    this.root.hidden = false;
    this.draw();
    this.nav.focus();
  }

  draw(): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    // Grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    for (let x = Math.floor(this.bounds.minX / 60) * 60; x <= this.bounds.maxX; x += 60) {
      const p1 = mapToScreen(this.view, x, this.bounds.minZ);
      const p2 = mapToScreen(this.view, x, this.bounds.maxZ);
      ctx.beginPath(); ctx.moveTo(p1.sx, p1.sy); ctx.lineTo(p2.sx, p2.sy); ctx.stroke();
    }
    for (let z = Math.floor(this.bounds.minZ / 60) * 60; z <= this.bounds.maxZ; z += 60) {
      const p1 = mapToScreen(this.view, this.bounds.minX, z);
      const p2 = mapToScreen(this.view, this.bounds.maxX, z);
      ctx.beginPath(); ctx.moveTo(p1.sx, p1.sy); ctx.lineTo(p2.sx, p2.sy); ctx.stroke();
    }
    // Blips
    for (const b of this.blips) {
      const p = mapToScreen(this.view, b.x, b.z);
      ctx.fillStyle = b.color;
      ctx.beginPath(); ctx.arc(p.sx, p.sy, 7, 0, Math.PI * 2); ctx.fill();
      if (b.glyph) {
        ctx.fillStyle = '#090d16';
        ctx.font = 'bold 10px system-ui';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(b.glyph, p.sx, p.sy);
      }
    }
  }

  hide(): void { this.root.hidden = true; }
  back(): void { this.hide(); this.onClose(); }
}
