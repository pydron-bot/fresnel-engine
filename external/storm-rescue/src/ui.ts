/** Everything drawn over the sea: the title, the instruments, the radio, the choice, the pause menu and the morning. */
import { eventTime, type NavCommand } from 'fresnel-engine';
import { InstallOffer, installSteps, offlineText, type OfflineStatus } from 'fresnel-engine/offline';
import { Chart } from './chart';
import type { Spot } from './layout';
import { PEOPLE, person, type PersonId } from './people';
import { portrait } from './portraits';
import type { Best, Settings } from './save';
import { ENDINGS, SPEAKERS, type Ending, type Line, type Speaker } from './script';
import { HOLD_SPEED, type Hold } from './story';

export type Panel = 'loading' | 'title' | 'choice' | 'pause' | 'settings' | 'results' | 'stopped' | null;

export interface UiActions {
  start(): void;
  resume(): void;
  choose(route: Ending): void;
  pause(on: boolean): void;
  retry(): void;
  quit(): void;
  /** The radio was tapped. */
  skip(): void;
  again(): void;
  set(s: Partial<Settings>): void;
  reload(): void;
  tick(kind: 'tick' | 'back'): void;
}
export interface HudFrame {
  boat: Spot & { yaw: number; speed: number };
  /** Which way the camera looks: the compass turns with it. */
  view: number;
  hull: number;
  sprint: number;
  holds: readonly Hold[];
  target: Hold | null;
  active: Hold | null;
  aboard: readonly PersonId[];
  saved: number;
  repair: number;
  warn: string;
  beam: number | null;
  /** Screen position of the target, or null when it is behind. */
  marker: { x: number; y: number; onScreen: boolean } | null;
  /** Screen position for the boarding/drop/repair ring beside the person/edge. */
  holdAt?: { x: number; y: number } | null;
}

const KNOTS = 1.944;
const el = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** Degrees of compass shown across the strip. */
const STRIP = 150;

export class Ui {
  panel: Panel = 'loading';
  private readonly chart = new Chart(el<HTMLCanvasElement>('chart'));
  private readonly strip = el('strip');
  private readonly needles: HTMLElement[] = [];
  private readonly text = new Map<string, string>();
  private before: Panel = null;
  private lineLeft = 0;
  private lineFull = '';
  private lineShown = 0;
  private lineRate = 40;
  private noteLeft = 0;
  private chartWait = 0;
  private boxes: readonly DOMRect[] = [];
  private boxWait = 0;
  private touch = false;
  private version = '';
  private newer = false;
  private readonly install = new InstallOffer('storm-rescue.install');
  private bootQuality: Settings['quality'] | null = null;

  constructor(private readonly act: UiActions) {
    this.buildStrip();
    const on = (id: string, fn: () => void, sound: 'tick' | 'back' = 'tick'): void =>
      el(id).addEventListener('click', () => {
        act.tick(sound);
        fn();
      });
    on('start', () => act.start());
    on('continue', () => act.resume());
    on('title-settings', () => this.openSettings());
    on('install', () => (this.install.way === 'prompt' ? void this.install.install() : this.installCard(el('install-card').hidden)));
    on('install-close', () => {
      this.install.dismiss();
      el('install').focus({ preventScroll: true });
    }, 'back');
    const offer = (): void => {
      el('install').hidden = !this.install.way;
      this.installCard(this.install.suggest);
    };
    this.install.onChange(offer);
    offer();
    on('pause-open', () => act.pause(true));
    on('unpause', () => act.pause(false));
    on('pause-settings', () => this.openSettings());
    on('retry', () => act.retry());
    on('quit', () => act.quit(), 'back');
    on('settings-done', () => this.closeSettings(), 'back');
    on('choose-light', () => act.choose('light'));
    on('choose-lanterns', () => act.choose('lanterns'));
    on('again', () => act.again());
    on('home', () => act.quit(), 'back');
    this.tapRadio();
    on('reload', () => act.reload());
    on('apply', () => act.reload());
    for (const id of ['music', 'effects'] as const) el<HTMLInputElement>(`set-${id}`).addEventListener('input', (e) => act.set({ [id]: Number((e.target as HTMLInputElement).value) / 100 }));
    for (const id of ['haptics', 'shake', 'leftHanded'] as const) el<HTMLInputElement>(`set-${id}`).addEventListener('change', (e) => act.set({ [id]: (e.target as HTMLInputElement).checked }));
    el<HTMLSelectElement>('set-quality').addEventListener('change', (e) => {
      const quality = (e.target as HTMLSelectElement).value as Settings['quality'];
      act.set({ quality });
      el('apply').hidden = this.bootQuality !== null && quality === this.bootQuality;
    });
    el<HTMLSelectElement>('set-hdr').addEventListener('change', (e) => {
      const v = (e.target as HTMLSelectElement).value;
      act.set({ hdr: v === 'full' ? 'full' : v === 'soft' ? 'soft' : 'off' });
    });
    // ActionInput ignores keys on range/select/checkbox inputs, so handle Esc here for both title and pause settings.
    addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.panel === 'settings') {
        e.preventDefault();
        e.stopPropagation();
        act.tick('back');
        this.closeSettings();
      }
    }, { capture: true });
  }

  /** A quick tap on the radio. It lies over the thumbs' area, so it takes nothing away from the stick or the camera. */
  private tapRadio(): void {
    const radio = el('radio');
    let down: { id: number; x: number; y: number; t: number } | null = null;
    addEventListener('pointerdown', (e) => {
      const r = radio.getBoundingClientRect();
      if (this.speaking && e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom) down = { id: e.pointerId, x: e.clientX, y: e.clientY, t: eventTime(e) };
    }, { capture: true, passive: true });
    addEventListener('pointerup', (e) => {
      if (down?.id !== e.pointerId) return;
      if (eventTime(e) - down.t < 300 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 12) this.act.skip();
      down = null;
    }, { capture: true, passive: true });
  }

  // ---------------------------------------------------------------- panels
  loading(fraction: number, text: string): void {
    el('load-bar').style.transform = `scaleX(${fraction.toFixed(3)})`;
    this.set('load-text', text);
  }
  show(panel: Panel): void {
    this.panel = panel;
    document.body.dataset.panel = panel ?? 'play';
    for (const p of document.querySelectorAll<HTMLElement>('.panel')) {
      const open = p.dataset.panel === panel;
      p.inert = !open;
      p.classList.toggle('open', open);
    }
    const first = panel && document.querySelector<HTMLElement>(`.panel[data-panel="${panel}"] [data-first]:not([hidden]), .panel[data-panel="${panel}"] button:not([hidden])`);
    if (first) first.focus({ preventScroll: true });
    else (document.activeElement as HTMLElement | null)?.blur?.();
  }
  /** A scene to watch: the instruments go, the voices stay. */
  scene(on: boolean): void {
    document.body.classList.toggle('scene', on);
  }
  title(o: { canContinue: boolean; endings: readonly Ending[]; version: string }): void {
    el('continue').hidden = !o.canContinue;
    el('continue').toggleAttribute('data-first', o.canContinue);
    el('start').textContent = o.canContinue ? 'Start over' : 'Cast off';
    el('start').classList.toggle('primary', !o.canContinue);
    this.set('title-endings', o.endings.length ? `Endings seen: ${o.endings.length} of 2` : '');
    this.version = `v${o.version}`;
    this.updateReady(this.newer);
    this.show('title');
  }
  /** What to do on this phone or computer to install the game. */
  private installCard(on: boolean): void {
    const { way } = this.install;
    if (way) el('install-how').innerHTML = installSteps(way);
    el('install-card').hidden = !on || !way;
  }
  /** How much of the game is stored, and whether a newer release is: that one opens the next time the game does. */
  offline(status: OfflineStatus): void {
    this.set('offline', offlineText(status));
    this.updateReady(status.updateReady);
  }
  private updateReady(on: boolean): void {
    this.newer = on;
    this.set('version', on ? `${this.version} · a new version opens next time` : this.version);
  }
  settings(s: Settings): void {
    if (this.bootQuality === null) this.bootQuality = s.quality;
    el<HTMLInputElement>('set-music').value = String(Math.round(s.music * 100));
    el<HTMLInputElement>('set-effects').value = String(Math.round(s.effects * 100));
    el<HTMLSelectElement>('set-quality').value = s.quality;
    el<HTMLSelectElement>('set-hdr').value = s.hdr ?? 'off';
    for (const id of ['haptics', 'shake', 'leftHanded'] as const) el<HTMLInputElement>(`set-${id}`).checked = s[id];
  }
  hdrPossible(on: boolean): void {
    el('row-hdr').hidden = !on;
  }
  private openSettings(): void {
    this.before = this.panel;
    this.show('settings');
  }
  private closeSettings(): void {
    this.show(this.before);
  }
  stopped(message: string): void {
    this.set('stopped-text', message);
    this.show('stopped');
  }

  /** Move around the open panel with a pad or the arrow keys. */
  nav(cmd: NavCommand): void {
    const open = document.querySelector('.panel.open');
    if (!open) return;
    if (cmd === 'back') {
      if (this.panel === 'settings') this.closeSettings();
      else if (this.panel === 'pause') this.act.pause(false);
      return;
    }
    const all = [...open.querySelectorAll<HTMLElement>('button, input, select')].filter((e) => e.offsetWidth > 0);
    const at = all.indexOf(document.activeElement as HTMLElement);
    const now = all[at];
    if (cmd === 'confirm') return now?.click();
    if ((cmd === 'left' || cmd === 'right') && now instanceof HTMLInputElement && now.type === 'range') {
      now.value = String(Number(now.value) + (cmd === 'right' ? 10 : -10));
      now.dispatchEvent(new Event('input'));
      return;
    }
    // A browser opens a list for a finger or the keyboard only, so a pad steps through it.
    if ((cmd === 'left' || cmd === 'right') && now instanceof HTMLSelectElement) {
      now.selectedIndex = (now.selectedIndex + (cmd === 'right' ? 1 : -1) + now.options.length) % now.options.length;
      now.dispatchEvent(new Event('change'));
      return;
    }
    const step = cmd === 'up' || cmd === 'left' ? -1 : 1;
    const cur = at < 0 ? (step > 0 ? -1 : 0) : at;
    all[(cur + step + all.length) % all.length]?.focus();
    this.act.tick('tick');
  }

  // ---------------------------------------------------------------- radio
  say(line: Line, seconds: number): void {
    const s = SPEAKERS[line.who];
    el('radio-face').innerHTML = portrait(line.who);
    this.set('radio-name', s.name);
    this.set('radio-role', line.near ? 'Aboard' : line.who === 'you' ? '' : s.role);
    el('radio').dataset.near = String(!!line.near || line.who === 'you');
    el('radio').classList.add('on');
    // The whole line is there for a screen reader; the eye gets it as it is spoken.
    el('radio-text').setAttribute('aria-label', line.text);
    this.lineFull = line.text;
    this.lineShown = 0;
    this.lineRate = line.text.length / Math.max(0.6, seconds * 0.6);
    this.lineLeft = seconds;
  }
  hush(): void {
    this.lineLeft = 0;
    el('radio').classList.remove('on');
  }
  get speaking(): boolean {
    return this.lineLeft > 0;
  }
  /** Show the whole line now; false when it already was. */
  finishLine(): boolean {
    if (this.lineLeft <= 0 || this.lineShown >= this.lineFull.length) return false;
    this.lineShown = this.lineFull.length;
    this.set('radio-text', this.lineFull);
    return true;
  }
  /** A short notice across the top: who is aboard, a checkpoint, a warning. */
  notice(text: string, kind: 'good' | 'plain' | 'bad' = 'plain'): void {
    this.set('notice', text);
    el('notice').dataset.kind = kind;
    el('notice').classList.remove('on');
    void el('notice').offsetWidth;
    el('notice').classList.add('on');
    this.noteLeft = 3.4;
  }
  objective(text: string): void {
    this.set('objective-text', text);
    const o = el('objective');
    o.classList.toggle('on', !!text);
    o.classList.remove('fresh');
    void o.offsetWidth;
    if (text) o.classList.add('fresh');
  }
  fade(black: boolean): void {
    el('fade').classList.toggle('on', black);
  }

  // ---------------------------------------------------------------- instruments
  private buildStrip(): void {
    const names: Record<number, string> = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    let html = '';
    for (let d = 0; d < 360; d += 15) html += `<i class="${d % 45 ? 'tick' : 'tick mark'}" data-d="${d}">${names[d] ?? ''}</i>`;
    this.strip.innerHTML = html;
  }

  /** The line being spoken and the last notice, each for its time: also when the instruments are away. */
  radio(dt: number): void {
    if (this.lineLeft > 0) {
      this.lineLeft -= dt;
      this.lineShown = Math.min(this.lineFull.length, this.lineShown + this.lineRate * dt);
      this.set('radio-text', this.lineFull.slice(0, Math.ceil(this.lineShown)));
      if (this.lineLeft <= 0) el('radio').classList.remove('on');
    }
    if (this.noteLeft > 0 && (this.noteLeft -= dt) <= 0) el('notice').classList.remove('on');
  }

  hud(dt: number, f: HudFrame): void {
    // Compass: 0 is north (−z), and turning right counts up.
    const heading = 180 - (f.view * 180) / Math.PI;
    for (const t of this.strip.children as HTMLCollectionOf<HTMLElement>) this.pin(t, Number(t.dataset.d) - heading);
    const known = f.holds.filter((h) => h.known);
    while (this.needles.length < known.length) {
      const n = document.createElement('b');
      n.className = 'needle';
      el('compass').append(n);
      this.needles.push(n);
    }
    this.needles.forEach((n, i) => {
      const h = known[i];
      n.hidden = !h;
      if (!h) return;
      const to = 180 - (Math.atan2(h.x - f.boat.x, h.z - f.boat.z) * 180) / Math.PI;
      this.pin(n, to - heading, true);
      n.dataset.far = `${Math.round(Math.hypot(h.x - f.boat.x, h.z - f.boat.z) / 10) * 10} m`;
      n.classList.toggle('urgent', h.cold !== undefined);
    });

    this.set('knots', String(Math.round(Math.abs(f.boat.speed) * KNOTS)));
    el('astern').hidden = f.boat.speed > -0.4;
    el('sprint').style.transform = `scaleX(${f.sprint.toFixed(3)})`;
    el('hull').style.transform = `scaleX(${Math.max(0, f.hull).toFixed(3)})`;
    el('hull-row').dataset.state = f.hull < 0.3 ? 'bad' : f.hull < 0.6 ? 'worn' : 'good';
    const crew = `${f.aboard.join()}|${f.saved}`;
    if (this.text.get('crew') !== crew) {
      this.text.set('crew', crew);
      el('aboard').innerHTML = f.aboard.map((id) => `<span title="${person(id).name}">${portrait(id as Speaker)}</span>`).join('');
      el('aboard').hidden = !f.aboard.length;
    }
    this.cold(f);
    this.holdRing(f);
    this.marker(f);
    this.set('warn', f.warn);
    el('warn').classList.toggle('on', !!f.warn);
    this.chartWait -= dt;
    if (this.chartWait <= 0) {
      this.chartWait = 0.1;
      this.chart.draw(0.1, f.boat, known.map((h) => ({ x: h.x, z: h.z, urgent: h.cold !== undefined })), f.beam);
    }
  }

  private pin(node: HTMLElement, degrees: number, clamp = false): void {
    let d = ((degrees % 360) + 540) % 360 - 180;
    const half = STRIP / 2;
    const out = Math.abs(d) > half;
    if (clamp) d = Math.max(-half + 3, Math.min(half - 3, d));
    node.style.left = `${50 + (d / STRIP) * 100}%`;
    node.style.opacity = out && !clamp ? '0' : String(1 - Math.max(0, Math.abs(d) / half - 0.72) * (clamp ? 0 : 3.4));
    if (clamp) node.dataset.side = !out ? '' : d > 0 ? 'right' : 'left';
  }

  /** People in the water, and how long each can last. */
  private cold(f: HudFrame): void {
    const cold = f.holds.filter((h) => h.cold !== undefined);
    const box = el('cold');
    box.hidden = !cold.length;
    if (!cold.length) return;
    const key = cold.map((h) => h.label + h.known).join();
    if (this.text.get('cold') !== key) {
      this.text.set('cold', key);
      box.innerHTML = cold.map((h) => `<div><span>${h.known ? h.label : 'Not seen yet'}</span><em><i></i></em></div>`).join('');
    }
    cold.forEach((h, i) => {
      const row = box.children[i] as HTMLElement;
      const k = Math.max(0, h.cold! / h.coldMax!);
      (row.querySelector('i') as HTMLElement).style.transform = `scaleX(${k.toFixed(3)})`;
      row.dataset.state = k < 0.25 ? 'bad' : k < 0.5 ? 'worn' : 'good';
    });
  }

  private holdRing(f: HudFrame): void {
    const h = f.active;
    const node = el('hold');
    node.classList.toggle('on', !!h);
    if (!h) return;
    const slow = Math.abs(f.boat.speed) < HOLD_SPEED;
    el('hold-arc').style.strokeDashoffset = String(1 - Math.min(1, h.progress));
    node.dataset.slow = String(slow);
    this.set('hold-text', !slow ? 'Slow down' : h.kind === 'drop' ? 'Setting them down' : h.kind === 'repair' ? 'Hold steady for Edda' : `Taking ${person(h.people[0]).name.split(' ')[0]} aboard`);
    let x = f.holdAt ? f.holdAt.x : innerWidth * 0.5;
    let y = f.holdAt ? f.holdAt.y : innerHeight * 0.42;
    for (const b of this.boxes) {
      if (x + 68 < b.left || x - 68 > b.right || y + 58 < b.top || y - 50 > b.bottom) continue;
      if (b.left < innerWidth * 0.22) x = b.right + 76;
      else if (b.right > innerWidth * 0.78) x = b.left - 76;
      else y = b.bottom + 62;
    }
    x = Math.max(82, Math.min(innerWidth - 82, x));
    y = Math.max(96, Math.min(innerHeight - 110, y));
    node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
  }

  private marker(f: HudFrame): void {
    const m = el('marker');
    const t = f.target;
    m.classList.toggle('on', !!t && !!f.marker && !f.active);
    if (!t || !f.marker) return;
    let { x, y } = f.marker;
    // Never on top of the instruments or a thumb's button: beside those at the edge, under those along the top.
    if ((this.boxWait -= 1) <= 0) {
      this.boxWait = 20;
      this.boxes = [...document.querySelectorAll('#instruments, #chart, #cold, #objective, #notice, .pedal:not(.pedal-chord)')].map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0);
    }
    for (const b of this.boxes) {
      if (x + 50 < b.left || x - 50 > b.right || y < b.top || y - 62 > b.bottom) continue;
      if (b.left < innerWidth * 0.2) x = b.right + 56;
      else if (b.right > innerWidth * 0.8) x = b.left - 56;
      else y = b.bottom + 68;
    }
    m.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    m.dataset.edge = String(!f.marker.onScreen);
    m.dataset.urgent = String(t.cold !== undefined);
    this.set('marker-name', t.label);
    this.set('marker-far', `${Math.round(Math.hypot(t.x - f.boat.x, t.z - f.boat.z) / 10) * 10} m`);
  }

  // ---------------------------------------------------------------- results
  results(o: { ending: Ending; saved: number; picked: readonly PersonId[]; seconds: number; hull: number; best: Best | undefined; better: boolean; both: boolean }): void {
    const e = ENDINGS[o.ending];
    this.set('end-title', e.title);
    this.set('end-text', e.text);
    this.set('end-people', `${o.saved} of ${PEOPLE.length}`);
    this.set('end-time', clock(o.seconds));
    this.set('end-hull', `${Math.round(o.hull * 100)}%`);
    this.set('end-best', o.better ? 'Your best yet' : o.best ? `Best ${o.best.people} in ${clock(o.best.seconds)}` : '');
    this.set('end-other', o.both ? 'Both endings seen. Skarv thanks you, Rescue Seven.' : e.other);
    el('end-crew').innerHTML = PEOPLE.map((p, i) => `<li style="--i:${i}"${o.picked.includes(p.id) ? ' class="picked"' : ''}>${portrait(p.id as Speaker)}<div><b>${p.name}</b><span>${o.picked.includes(p.id) ? 'pulled out by the Nordlys' : p.note}</span></div></li>`).join('');
    this.show('results');
  }

  /** Follow the controls in use: on a touch screen the corners belong to the thumbs. */
  device(device: 'keyboard' | 'touch' | 'gamepad', leftHanded: boolean): void {
    const touch = device === 'touch';
    if (touch !== this.touch || document.body.dataset.device !== device) document.body.dataset.device = device;
    this.touch = touch;
    document.body.dataset.hand = leftHanded ? 'left' : 'right';
  }

  private set(id: string, text: string): void {
    if (this.text.get(id) === text) return;
    this.text.set(id, text);
    el(id).textContent = text;
  }
}

