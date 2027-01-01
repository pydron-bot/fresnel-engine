/** The bar of time at the foot of the page: drag along it, with a mark for each blow, and the buttons beside it. */
import type { Rewind } from 'fresnel-engine/experimental';
import type { Blow } from './crash';

export interface TimeBarActions { show(t: number): void; hold(): void; play(): void; pace(rate: number): void; again(): void; brake(on: boolean): void; picture(): void }

const CSS = `
.tb{position:fixed;left:50%;bottom:calc(14px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:20;width:min(760px,calc(100vw - 24px));padding:10px 12px 8px;border-radius:16px;background:rgba(14,17,24,.72);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);color:#eef1f6;font:600 13px system-ui,sans-serif;box-sizing:border-box;user-select:none;-webkit-user-select:none}
.tb-track{position:relative;height:34px;cursor:pointer;touch-action:none}
.tb-track:focus-visible{outline:2px solid #ffb35c;outline-offset:2px;border-radius:8px}
.tb-line{position:absolute;left:0;right:0;top:15px;height:4px;border-radius:2px;background:rgba(255,255,255,.2);overflow:hidden}
.tb-line i{position:absolute;inset:0;background:#ffb35c;transform-origin:0 0}
.tb-mark{position:absolute;top:9px;width:3px;height:16px;margin-left:-1px;border-radius:2px;background:#ff5a3c;pointer-events:none}
.tb-knob{position:absolute;top:8px;left:0;width:18px;height:18px;margin-left:-9px;border-radius:50%;background:#fff;box-shadow:0 1px 6px rgba(0,0,0,.5);pointer-events:none}
.tb-row{display:flex;gap:6px;align-items:center;justify-content:center}
.tb button{appearance:none;border:0;border-radius:10px;min-width:44px;height:40px;padding:0 11px;background:rgba(255,255,255,.1);color:inherit;font:inherit;cursor:pointer;touch-action:manipulation}
.tb button:hover{background:rgba(255,255,255,.18)}
.tb button[aria-pressed=true]{background:#ffb35c;color:#1a1207}
.tb .tb-brake{background:#8f1d14}.tb .tb-brake.on{background:#ff4a2e}
.tb-time{flex:1;min-width:52px;font-variant-numeric:tabular-nums;opacity:.85}
.tb-time.end{text-align:right}
@media (max-width:560px){.tb button{padding:0 8px;min-width:40px}.tb-time.end,.tb .tb-wide{display:none}}
@media (min-width:1000px) and (min-height:501px){.tb{left:calc(50% + 170px);width:min(760px,calc(100vw - 380px))}}
@media (max-height:500px){.tb{padding:4px 10px 6px;width:min(620px,calc(100vw - 24px))}.tb button{height:34px}.tb-track{height:28px}.tb-line{top:12px}.tb-mark{top:6px}.tb-knob{top:5px}}`;

export class TimeBar {
  readonly root = document.createElement('div');
  private readonly track: HTMLDivElement;
  private readonly fill: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly now: HTMLElement;
  private readonly end: HTMLElement;
  private readonly marks: HTMLElement[] = [];
  private readonly buttons: Record<'back' | 'hold' | 'slow', HTMLButtonElement>;
  private time: Rewind<Blow> | null = null;
  private dragging = false;

  constructor(private readonly act: TimeBarActions) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.root.className = 'tb';
    this.root.innerHTML = `<div class="tb-track" role="slider" tabindex="0" aria-label="Time" aria-valuemin="0"><div class="tb-line"><i></i></div><div class="tb-knob"></div></div><div class="tb-row"><span class="tb-time"></span></div>`;
    this.track = this.root.querySelector('.tb-track')!;
    this.fill = this.root.querySelector('.tb-line i')!;
    this.knob = this.root.querySelector('.tb-knob')!;
    this.now = this.root.querySelector('.tb-time')!;
    const row = this.root.querySelector('.tb-row')!, button = (text: string, label: string, click: () => void, cls = ''): HTMLButtonElement => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.title = label; b.setAttribute('aria-label', label); b.className = cls; b.addEventListener('click', () => { click(); b.blur(); }); row.appendChild(b); return b; };
    button('⟲', 'From the start', act.again, 'tb-wide');
    const back = button('◀◀', 'Run backward', () => { if (this.time?.held && this.time.rate < 0) act.hold(); else { act.hold(); act.pace(-1); } });
    const hold = button('❚❚', 'Hold time, or play on from here', () => { if (this.time?.held) act.play(); else act.hold(); });
    const slow = button('Slow', 'A tenth of the speed', () => act.pace(this.time && !this.time.held && this.time.rate < 0.5 ? 1 : 0.1));
    this.buttons = { back, hold, slow };
    const brake = button('Brake', 'The red car brakes while this is held', () => {}, 'tb-brake'), set = (on: boolean): void => { brake.classList.toggle('on', on); act.brake(on); };
    brake.addEventListener('pointerdown', (e) => { brake.setPointerCapture(e.pointerId); set(true); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) brake.addEventListener(type, () => { if (brake.classList.contains('on')) set(false); });
    button('Photo', 'Take a picture', act.picture);
    this.end = document.createElement('span');
    this.end.className = 'tb-time end';
    row.appendChild(this.end);
    const to = (e: PointerEvent): void => { const r = this.track.getBoundingClientRect(), t = this.time; if (t) act.show(t.first + (t.last - t.first) * Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))); };
    this.track.addEventListener('pointerdown', (e) => { this.dragging = true; this.track.setPointerCapture(e.pointerId); to(e); });
    this.track.addEventListener('pointermove', (e) => { if (this.dragging) to(e); });
    for (const type of ['pointerup', 'pointercancel'] as const) this.track.addEventListener(type, () => { this.dragging = false; });
    document.body.appendChild(this.root);
  }

  /** The buttons say what is so. */
  changed(): void {
    const { time, buttons } = this;
    if (!time) return;
    const back = time.held && time.rate < 0, slow = !time.held && time.rate < 0.5;
    buttons.back.setAttribute('aria-pressed', String(back));
    buttons.slow.setAttribute('aria-pressed', String(slow));
    buttons.hold.setAttribute('aria-pressed', String(time.held && !back));
    buttons.hold.textContent = time.held ? '▶' : '❚❚';
  }

  draw(time: Rewind<Blow>): void {
    const first = !this.time;
    this.time = time;
    if (first) this.changed();
    const { first: a, last: b } = time, long = Math.max(1e-3, b - a), f = Math.min(1, Math.max(0, (time.time - a) / long)), wide = this.track.clientWidth;
    this.fill.style.transform = `scaleX(${f})`;
    this.knob.style.transform = `translateX(${f * wide}px)`;
    this.now.textContent = `${time.time.toFixed(2)} s`;
    this.end.textContent = `${b.toFixed(1)} s`;
    this.track.setAttribute('aria-valuemax', b.toFixed(2));
    this.track.setAttribute('aria-valuenow', time.time.toFixed(2));
    let n = 0;
    for (const m of time.marks) {
      if (m.time < a) continue;
      let el = this.marks[n];
      if (!el) { el = document.createElement('div'); el.className = 'tb-mark'; this.track.insertBefore(el, this.knob); this.marks.push(el); }
      el.hidden = false;
      el.style.left = `${((m.time - a) / long) * 100}%`;
      el.style.opacity = String(0.35 + 0.65 * m.what.power);
      n++;
    }
    for (let i = n; i < this.marks.length; i++) this.marks[i].hidden = true;
  }
}
