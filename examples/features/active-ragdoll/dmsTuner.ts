/**
 * DMS Tuner (`examples/features/active-ragdoll/dmsTuner.ts`): a bottom drawer for fine-tuning the DMS character
 * while it runs.
 *  - Tune: every `DmsSupervisor.tunables` setting as a slider (range, unit, description), grouped by behavior,
 *    with search, "changed only", per-setting / group / all reset, JSON export / import and a "copy batch
 *    command" that turns the current changes into an `npm run dms:batch` line for testing them at scale.
 *    Changes apply on the next step; the controller keeps running.
 *  - Graphs: a scrolling timeline from a `DmsRecorder`: which behaviors were active (with event ticks), the
 *    balance state, two selectable plots, and a per-joint heatmap of target error or torque-cap load. Hover for
 *    values and the events at that moment; Freeze to stop scrolling.
 *  - Events: the supervisor's event log (what started / ended and why), filterable.
 */
import {
  ARTICULATED_JOINT,
  DMS_SERIES,
  DmsRecorder,
  formatDmsEvent,
  type DmsEvent,
  type DmsSeries,
  type DmsSupervisor,
} from '../../../src/kits/characters/index';
import { claimBottomSheet, isCompactLab, onBottomSheetClaimed } from '../shell';

export interface DmsTunerOptions {
  readonly dms: DmsSupervisor;
  /** The lab's top bar (the toggle pill goes before its stats). */
  readonly labBar?: HTMLElement | null;
  /** Recorder history (s). Default 60. */
  readonly historySeconds?: number;
}

type Tab = 'tune' | 'graphs' | 'events';

const JOINT_NAMES: string[] = Object.entries(ARTICULATED_JOINT)
  .filter(([k, v]) => typeof v === 'number' && k !== 'COUNT')
  .sort((a, b) => (a[1] as number) - (b[1] as number))
  .map(([k]) => k.toLowerCase());

const STATE_COLORS = ['#22c55e', '#facc15', '#fb923c', '#ef4444'];
const STATE_NAMES = ['standing', 'stepping', 'stumbling', 'fallen'];

interface PlotDef {
  readonly label: string;
  /** For the narrow (phone) gutter. */
  readonly short?: string;
  readonly min: number;
  readonly max: number;
  readonly unit: string;
  /** Reference line (tunable key or fixed value) drawn dashed. */
  readonly ref?: { key?: string; value?: number; label: string };
}

const PLOTS: Readonly<Record<DmsSeries, PlotDef>> = {
  time: { label: 'Time', min: 0, max: 1, unit: 's' },
  balanceState: { label: 'Balance state', min: 0, max: 3, unit: '' },
  icpOffset: { label: 'Capture point offset', short: 'ICP offset', min: 0, max: 0.6, unit: 'm', ref: { key: 'balance.stepTriggerDist', label: 'step trigger' } },
  pelvisHeight: { label: 'Pelvis height', short: 'Pelvis h.', min: 0, max: 1.2, unit: 'm', ref: { key: 'balance.fallPelvisHeight', label: 'fall height' } },
  comSpeed: { label: 'COM speed', min: 0, max: 4, unit: 'm/s' },
  upright: { label: 'Torso upright', short: 'Upright', min: -1, max: 1, unit: '', ref: { key: 'balance.fallUprightDot', label: 'fall upright' } },
  blendingJoints: { label: 'Joints blending', short: 'Blending', min: 0, max: ARTICULATED_JOINT.COUNT, unit: '' },
  pinForceL: { label: 'Grab force L', min: 0, max: 1000, unit: 'N' },
  pinForceR: { label: 'Grab force R', min: 0, max: 1000, unit: 'N' },
};

function injectStyles(): void {
  if (document.getElementById('dms-tuner-css')) return;
  const st = document.createElement('style');
  st.id = 'dms-tuner-css';
  st.textContent = `
    .dt-toggle.on { background: #2674d8; border-color: #79beff; }
    .dt-toggle.floating { position: fixed; z-index: 22; top: max(10px, env(safe-area-inset-top, 10px)); right: 110px; }
    .dt-panel {
      position: fixed; z-index: 20; left: 10px; right: 10px; bottom: 12px; height: min(46vh, 420px);
      display: none; flex-direction: column;
      background: rgba(10, 15, 26, 0.92); backdrop-filter: blur(14px);
      border: 1px solid rgba(127, 216, 255, 0.22); border-radius: 14px; overflow: hidden;
      color: #e8eef8; font: 12px/1.45 system-ui, -apple-system, sans-serif;
    }
    .dt-panel.open { display: flex; }
    body.fm-open .dt-panel { right: 346px; }
    .dt-head { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-bottom: 1px solid rgba(255,255,255,0.1); }
    .dt-head h2 { margin: 0 6px 0 2px; font-size: 13px; color: #7fd8ff; white-space: nowrap; }
    .dt-tabs { display: flex; gap: 0; }
    .dt-tabs button { background: #14202f; color: #cfe0f4; border: 1px solid rgba(255,255,255,0.18); padding: 4px 12px;
      font: 600 11.5px system-ui, sans-serif; cursor: pointer; }
    .dt-tabs button:first-child { border-radius: 7px 0 0 7px; }
    .dt-tabs button:last-child { border-radius: 0 7px 7px 0; }
    .dt-tabs button.on { background: #2674d8; border-color: #79beff; color: #fff; }
    .dt-live { flex: 1; min-width: 0; font: 11px ui-monospace, monospace; color: #a5c4e4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .dt-x { background: none; border: none; color: #93a6bd; font-size: 16px; cursor: pointer; padding: 2px 6px; }
    .dt-body { flex: 1; min-height: 0; display: flex; }
    .dt-pane { flex: 1; min-height: 0; display: none; }
    .dt-pane.on { display: flex; }
    .dt-groups { width: 168px; overflow-y: auto; border-right: 1px solid rgba(255,255,255,0.08); padding: 6px; }
    .dt-groups button { display: flex; justify-content: space-between; width: 100%; text-align: left; background: none; border: none;
      color: #cfe0f4; padding: 3px 6px; border-radius: 6px; cursor: pointer; font: 12px system-ui, sans-serif; }
    .dt-groups button.on { background: rgba(38,116,216,0.35); color: #fff; }
    .dt-groups .n { color: #facc15; font-size: 10.5px; }
    .dt-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .dt-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 10px; border-bottom: 1px solid rgba(255,255,255,0.06); }
    .dt-tools input[type=search], .dt-tools select { background: #14202f; color: #eef4fc; border: 1px solid rgba(255,255,255,0.18);
      border-radius: 7px; padding: 4px 8px; font: inherit; }
    .dt-tools label { display: flex; align-items: center; gap: 4px; color: #cfe0f4; }
    .dt-tools button { background: #1b2a3e; color: #eef4fc; border: 1px solid rgba(255,255,255,0.18); border-radius: 7px;
      padding: 4px 9px; font: 600 11.5px system-ui, sans-serif; cursor: pointer; }
    .dt-tools button.on { background: #2674d8; border-color: #79beff; }
    .dt-tools .msg { color: #86efac; font-size: 11px; }
    .dt-rows { flex: 1; overflow-y: auto; padding: 4px 10px 10px; display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 2px 18px; align-content: start; }
    .dt-row label { display: flex; justify-content: space-between; gap: 8px; color: #d4e0ee; margin-top: 5px; cursor: help; }
    .dt-row label .k { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .dt-row.chg label .k::after { content: ' •'; color: #facc15; }
    .dt-row .v { color: #7fd8ff; font: 11px ui-monospace, monospace; white-space: nowrap; }
    .dt-row input { width: 100%; accent-color: #2674d8; margin: 0; }
    .dt-row .g { color: #6b829c; font-size: 10.5px; }
    .dt-graph { flex: 1; min-width: 0; position: relative; }
    .dt-graph canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
    .dt-tip { position: absolute; pointer-events: none; background: rgba(6,10,18,0.95); border: 1px solid rgba(127,216,255,0.3);
      border-radius: 7px; padding: 6px 8px; font: 11px/1.45 ui-monospace, monospace; color: #dbe7f5; white-space: pre; display: none; max-width: 520px; }
    .dt-events { flex: 1; overflow-y: auto; padding: 6px 10px; font: 11.5px/1.5 ui-monospace, monospace; }
    .dt-events div { white-space: pre-wrap; border-bottom: 1px solid rgba(255,255,255,0.04); padding: 1px 0; }
    .dt-events .start { color: #86efac; } .dt-events .end { color: #fca5a5; } .dt-events .message { color: #93c5fd; } .dt-events .balance { color: #fde68a; }
    @media (max-width: 720px) {
      .dt-panel { left: 6px; right: 6px !important; bottom: max(6px, env(safe-area-inset-bottom, 6px)); height: 44vh; border-radius: 12px; }
      .dt-head { padding: 4px 6px; gap: 6px; }
      .dt-head h2, .dt-live { display: none; }
      .dt-head .dt-tabs { flex: 1; }
      .dt-tabs button { flex: 1; padding: 6px 4px; }
      .dt-groups { width: 104px; padding: 4px; }
      .dt-groups button { font-size: 11.5px; padding: 3px 4px; }
      .dt-rows { grid-template-columns: 1fr; padding: 2px 8px 8px; }
      .dt-tools { padding: 4px 6px; gap: 4px; }
      .dt-tools select, .dt-tools input[type=search] { font-size: 11.5px; padding: 3px 6px; max-width: 46%; }
      .dt-tools button { padding: 3px 7px; font-size: 11px; }
      .dt-tools .dt-wide { display: none; }
      .dt-events { font-size: 10.5px; padding: 4px 6px; }
      .dt-tip { font-size: 10px; max-width: 280px; white-space: pre-wrap; }
    }
    /* Phones held sideways: a full-height drawer on the right (a bottom sheet would be ~200 px tall). */
    @media (max-height: 500px) and (min-width: 721px) {
      .dt-panel { left: auto; right: max(6px, env(safe-area-inset-right, 6px)) !important; top: 44px; bottom: 6px; height: auto;
        width: min(62vw, 660px); border-radius: 12px; }
      .dt-head { padding: 4px 6px; gap: 6px; }
      .dt-head h2 { display: none; }
      .dt-tabs button { padding: 4px 10px; }
      .dt-groups { width: 120px; padding: 4px; }
      .dt-rows { grid-template-columns: 1fr 1fr; padding: 2px 8px 8px; }
      .dt-tools { padding: 4px 6px; gap: 4px; }
      .dt-tools select, .dt-tools input[type=search] { font-size: 11.5px; padding: 3px 6px; }
      .dt-tools button { padding: 3px 7px; font-size: 11px; }
    }
  `;
  document.head.appendChild(st);
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** Stable colour per behavior name. */
function behaviorColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360} 70% 58%)`;
}

const fmt = (v: number, step?: number): string => {
  const d = step === undefined ? 3 : step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;
  return v.toFixed(d);
};

interface SliderRow {
  readonly key: string;
  readonly row: HTMLDivElement;
  readonly input: HTMLInputElement;
  readonly val: HTMLSpanElement;
}

export class DmsTuner {
  readonly recorder: DmsRecorder;
  private readonly dms: DmsSupervisor;
  private readonly toggleBtn: HTMLButtonElement;
  private readonly panel: HTMLDivElement;
  private readonly liveEl: HTMLDivElement;
  private readonly panes: Record<Tab, HTMLDivElement>;
  private readonly tabBtns: Record<Tab, HTMLButtonElement>;
  private tab: Tab = 'tune';
  private open = false;

  // Tune tab
  private readonly groupsEl: HTMLDivElement;
  private readonly rowsEl: HTMLDivElement;
  private readonly searchEl: HTMLInputElement;
  private readonly changedOnlyEl: HTMLInputElement;
  private readonly msgEl: HTMLSpanElement;
  private readonly fileInput: HTMLInputElement;
  private group = 'getUp';
  private rows: SliderRow[] = [];
  private dragging: HTMLInputElement | null = null;

  // Graphs tab
  private readonly canvas: HTMLCanvasElement;
  private readonly tip: HTMLDivElement;
  private readonly plotA: HTMLSelectElement;
  private readonly plotB: HTMLSelectElement;
  private readonly heatMode: HTMLSelectElement;
  private readonly windowSel: HTMLSelectElement;
  private readonly freezeBtn: HTMLButtonElement;
  private frozenAt: number | null = null;
  private hoverX: number | null = null;

  // Events tab
  private readonly eventsEl: HTMLDivElement;
  private readonly eventFilter: HTMLInputElement;
  private eventsDirty = true;

  private frame = 0;

  constructor(opts: DmsTunerOptions) {
    injectStyles();
    this.dms = opts.dms;
    this.recorder = new DmsRecorder(Math.round((opts.historySeconds ?? 60) * 60)).attach(this.dms);
    this.dms.events.onEvent(() => (this.eventsDirty = true));

    this.toggleBtn = el('button', 'pill dt-toggle', 'Tuner');
    this.toggleBtn.title = 'DMS Tuner: live settings, graphs and event log (T)';
    this.toggleBtn.addEventListener('click', () => this.setOpen(!this.open));
    const bar = opts.labBar;
    if (bar) bar.insertBefore(this.toggleBtn, bar.querySelector('.lab-stats'));
    else {
      this.toggleBtn.classList.add('floating');
      document.body.appendChild(this.toggleBtn);
    }

    this.panel = el('div', 'dt-panel');
    const head = el('div', 'dt-head');
    head.append(el('h2', '', 'DMS Tuner'));
    const tabs = el('div', 'dt-tabs');
    this.tabBtns = {} as Record<Tab, HTMLButtonElement>;
    for (const [t, label] of [['tune', 'Tune'], ['graphs', 'Graphs'], ['events', 'Events']] as const) {
      const b = el('button', '', label);
      b.addEventListener('click', () => this.setTab(t));
      this.tabBtns[t] = b;
      tabs.append(b);
    }
    this.liveEl = el('div', 'dt-live');
    const close = el('button', 'dt-x', '✕');
    close.setAttribute('aria-label', 'Close tuner');
    close.addEventListener('click', () => this.setOpen(false));
    head.append(tabs, this.liveEl, close);

    const body = el('div', 'dt-body');
    this.panes = { tune: el('div', 'dt-pane'), graphs: el('div', 'dt-pane'), events: el('div', 'dt-pane') };
    body.append(this.panes.tune, this.panes.graphs, this.panes.events);
    this.panel.append(head, body);

    // ---- Tune
    this.groupsEl = el('div', 'dt-groups');
    const main = el('div', 'dt-main');
    const tools = el('div', 'dt-tools');
    this.searchEl = el('input');
    this.searchEl.type = 'search';
    this.searchEl.placeholder = 'Search all settings…';
    this.searchEl.addEventListener('input', () => this.buildRows());
    const chg = el('label');
    this.changedOnlyEl = el('input');
    this.changedOnlyEl.type = 'checkbox';
    this.changedOnlyEl.addEventListener('change', () => this.buildRows());
    chg.append(this.changedOnlyEl, 'Changed only');
    const btn = (label: string, title: string, fn: () => void) => {
      const b = el('button', '', label);
      b.title = title;
      b.addEventListener('click', fn);
      return b;
    };
    this.msgEl = el('span', 'msg');
    this.fileInput = el('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = 'application/json,.json';
    this.fileInput.style.display = 'none';
    this.fileInput.addEventListener('change', () => void this.importFile());
    tools.append(
      this.searchEl,
      chg,
      btn('Reset group', 'Restore this group to its defaults', () => {
        if (this.group === 'blend') {
          for (const g of this.dms.tunables.groups()) {
            if (g.startsWith('blend.')) this.dms.tunables.reset(g);
          }
        } else {
          this.dms.tunables.reset(this.group);
        }
        this.afterChange('Group reset');
      }),
      btn('Reset all', 'Restore every setting to its default', () => {
        this.dms.tunables.reset();
        this.afterChange('All settings reset');
      }),
      btn('Export', 'Download the changed settings as JSON (loads in the batch runner with --tune)', () => this.exportFile()),
      btn('Import', 'Merge settings from JSON into the current overrides', () => this.fileInput.click()),
      btn('Copy batch command', 'Copy an npm run dms:batch command that tests the current changes at scale', () => void this.copyBatchCommand()),
      btn('Copy realism cmd', 'Copy an npm run dms:batch --realism command for the current changes', () => void this.copyBatchCommand(true)),
      this.msgEl,
      this.fileInput,
    );
    this.rowsEl = el('div', 'dt-rows');
    main.append(tools, this.rowsEl);
    this.panes.tune.append(this.groupsEl, main);
    this.rowsEl.addEventListener('pointerup', () => (this.dragging = null));

    // ---- Graphs
    const gmain = el('div', 'dt-main');
    const gtools = el('div', 'dt-tools');
    const mkSel = (options: [string, string][], value: string) => {
      const s = el('select');
      for (const [v, l] of options) {
        const o = el('option', '', l);
        o.value = v;
        s.append(o);
      }
      s.value = value;
      return s;
    };
    const plotOptions = DMS_SERIES.filter((s) => s !== 'time' && s !== 'balanceState').map((s) => [s, PLOTS[s].label] as [string, string]);
    this.plotA = mkSel(plotOptions, 'icpOffset');
    this.plotB = mkSel(plotOptions, 'pelvisHeight');
    this.heatMode = mkSel([['error', 'Joints: target error'], ['load', 'Joints: torque load']], 'error');
    this.windowSel = mkSel([['5', '5 s'], ['10', '10 s'], ['20', '20 s'], ['60', '60 s']], '10');
    this.freezeBtn = btn('Freeze', 'Stop scrolling (recording continues)', () => {
      this.frozenAt = this.frozenAt === null ? this.dms.simTime : null;
      this.freezeBtn.classList.toggle('on', this.frozenAt !== null);
    });
    gtools.append(
      'Plot',
      this.plotA,
      this.plotB,
      this.heatMode,
      this.windowSel,
      this.freezeBtn,
      Object.assign(btn('Export CSV', 'Download the recorded history as CSV', () => this.download('dms-history.csv', this.recorder.toCSV(JOINT_NAMES), 'text/csv')), { className: 'dt-wide' }),
    );
    const gwrap = el('div', 'dt-graph');
    this.canvas = el('canvas');
    this.tip = el('div', 'dt-tip');
    gwrap.append(this.canvas, this.tip);
    gwrap.addEventListener('pointermove', (e) => {
      const r = this.canvas.getBoundingClientRect();
      this.hoverX = e.clientX - r.left;
    });
    gwrap.addEventListener('pointerleave', () => {
      this.hoverX = null;
      this.tip.style.display = 'none';
    });
    gmain.append(gtools, gwrap);
    this.panes.graphs.append(gmain);

    // ---- Events
    const emain = el('div', 'dt-main');
    const etools = el('div', 'dt-tools');
    this.eventFilter = el('input');
    this.eventFilter.type = 'search';
    this.eventFilter.placeholder = 'Filter events (e.g. getUp, timed out, balance)…';
    this.eventFilter.addEventListener('input', () => (this.eventsDirty = true));
    etools.append(
      this.eventFilter,
      btn('Copy', 'Copy the shown events', () => void navigator.clipboard?.writeText(this.filteredEvents().map(formatDmsEvent).join('\n'))),
      btn('Clear', 'Clear the event log', () => {
        this.dms.events.clear();
        this.eventsDirty = true;
      }),
    );
    this.eventsEl = el('div', 'dt-events');
    emain.append(etools, this.eventsEl);
    this.panes.events.append(emain);

    document.body.appendChild(this.panel);
    this.buildGroups();
    this.buildRows();
    this.setTab('tune');

    onBottomSheetClaimed('tuner', () => {
      if (this.open && isCompactLab()) this.setOpen(false);
    });

    window.addEventListener('keydown', (e) => {
      if (e.code !== 'KeyT' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (document.body.classList.contains('ar-simple')) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      this.setOpen(!this.open);
    });
  }

  get isOpen(): boolean {
    return this.open;
  }

  /** The tuner drawer (for the lab's screen insets). */
  get element(): HTMLElement {
    return this.panel;
  }

  setOpen(open: boolean): void {
    this.open = open;
    this.panel.classList.toggle('open', open);
    this.toggleBtn.classList.toggle('on', open);
    if (open) {
      claimBottomSheet('tuner');
      this.refreshValues(true);
    }
  }

  setTab(t: Tab): void {
    this.tab = t;
    for (const k of Object.keys(this.panes) as Tab[]) {
      this.panes[k].classList.toggle('on', k === t);
      this.tabBtns[k].classList.toggle('on', k === t);
    }
    if (t === 'events') this.eventsDirty = true;
  }

  /** Call once per rendered frame. */
  update(): void {
    if (!this.open) return;
    this.frame++;
    if (this.frame % 6 === 0) this.updateLive();
    if (this.tab === 'tune' && this.frame % 15 === 0) this.refreshValues(false);
    else if (this.tab === 'graphs' && this.frame % 2 === 0) this.drawGraphs();
    else if (this.tab === 'events' && this.eventsDirty) this.renderEvents();
  }

  /** Settings + recent events, for the lab's debug export. */
  snapshot(): { tunables: Record<string, number>; events: string[] } {
    return { tunables: this.dms.tunables.toJSON(), events: this.dms.events.last(80).map(formatDmsEvent) };
  }

  // ---------------------------------------------------------------------------------------------- tune

  private buildGroups(): void {
    const t = this.dms.tunables;
    this.groupsEl.replaceChildren();
    // The per-behavior blend groups (`blend.shot`, `blend.getUp`, …) show as one "blend" group.
    const groups = [...new Set(t.groups().map((g) => (g.startsWith('blend.') ? 'blend' : g)))];
    for (const g of groups) {
      const b = el('button');
      b.append(el('span', '', g === 'blend' ? 'blend (hand-over)' : g));
      const n = t.changed().filter((k) => this.groupOf(k) === g).length;
      if (n) b.append(el('span', 'n', `${n} changed`));
      if (g === this.group && !this.searchEl.value) b.classList.add('on');
      b.addEventListener('click', () => {
        this.group = g;
        this.searchEl.value = '';
        this.buildGroups();
        this.buildRows();
      });
      this.groupsEl.append(b);
    }
  }

  private buildRows(): void {
    const t = this.dms.tunables;
    const q = this.searchEl.value.trim().toLowerCase();
    const changed = new Set(t.changed());
    const keys = q
      ? t.keys().filter((k) => k.toLowerCase().includes(q) || t.spec(k).label.toLowerCase().includes(q) || t.spec(k).description.toLowerCase().includes(q))
      : t.keys().filter((k) => this.groupOf(k) === this.group);
    const shown = this.changedOnlyEl.checked ? (q ? keys : t.keys()).filter((k) => changed.has(k)) : keys;
    this.rows = [];
    this.rowsEl.replaceChildren();
    if (!shown.length) this.rowsEl.append(el('div', 'g', this.changedOnlyEl.checked ? 'Nothing changed yet.' : 'No settings match.'));
    for (const key of shown) {
      const sp = t.spec(key);
      const row = el('div', 'dt-row');
      const label = el('label');
      label.title = `${key}\n${sp.description}\nDefault ${fmt(t.defaultValue(key), sp.step)} ${sp.unit ?? ''} — double-click to reset`;
      const grp = key.slice(0, key.lastIndexOf('.'));
      const name = el(
        'span',
        'k',
        grp.startsWith('blend.') ? `${grp.slice(6)} ${sp.label.toLowerCase()}` : q || this.changedOnlyEl.checked ? `${grp} › ${sp.label}` : sp.label,
      );
      const val = el('span', 'v');
      label.append(name, val);
      const input = el('input');
      input.type = 'range';
      input.min = String(sp.min);
      input.max = String(sp.max);
      input.step = String(sp.step ?? (sp.max - sp.min) / 100);
      input.addEventListener('pointerdown', () => (this.dragging = input));
      input.addEventListener('input', () => {
        t.set(key, Number(input.value));
        this.syncRow(r);
        this.msgEl.textContent = '';
      });
      input.addEventListener('change', () => {
        this.dragging = null;
        this.buildGroups();
      });
      label.addEventListener('dblclick', () => {
        t.reset(key);
        this.syncRow(r);
        this.buildGroups();
      });
      row.append(label, input);
      const r: SliderRow = { key, row, input, val };
      this.syncRow(r);
      this.rows.push(r);
      this.rowsEl.append(row);
    }
  }

  /** Group shown in the list for a key (`blend.<behavior>.*` → `blend`). */
  private groupOf(key: string): string {
    const g = key.slice(0, key.lastIndexOf('.'));
    return g.startsWith('blend.') ? 'blend' : g;
  }

  private syncRow(r: SliderRow): void {
    const t = this.dms.tunables;
    const sp = t.spec(r.key);
    const v = t.get(r.key);
    if (this.dragging !== r.input) r.input.value = String(v);
    r.val.textContent = `${fmt(v, sp.step)}${sp.unit ? ` ${sp.unit}` : ''}`;
    r.row.classList.toggle('chg', v !== t.defaultValue(r.key));
  }

  /** Values can also change behind the panel (messages reconfigure bullets etc.): keep the sliders honest. */
  private refreshValues(force: boolean): void {
    if (force) {
      this.buildGroups();
      this.buildRows();
      return;
    }
    for (const r of this.rows) this.syncRow(r);
  }

  private afterChange(msg: string): void {
    this.buildGroups();
    this.buildRows();
    this.msgEl.textContent = msg;
  }

  private exportFile(): void {
    const json = { kind: 'fresnel-dms-tune', version: 1, tunables: this.dms.tunables.toJSON() };
    this.download('dms-tune.json', JSON.stringify(json, null, 2), 'application/json');
    this.msgEl.textContent = `Exported ${Object.keys(json.tunables).length} changed setting(s)`;
  }

  private async importFile(): Promise<void> {
    const f = this.fileInput.files?.[0];
    this.fileInput.value = '';
    if (!f) return;
    try {
      const raw = JSON.parse(await f.text()) as Record<string, unknown>;
      const map = (raw.tunables && typeof raw.tunables === 'object' ? raw.tunables : raw) as Record<string, unknown>;
      const r = this.dms.tunables.load(map, false);
      this.afterChange(`Merged ${r.applied} setting(s)${r.unknown.length ? `, ignored ${r.unknown.length} unknown` : ''}`);
    } catch (err) {
      this.msgEl.textContent = `Import failed: ${(err as Error).message}`;
    }
  }

  private async copyBatchCommand(realism = false): Promise<void> {
    const sets = Object.entries(this.dms.tunables.toJSON()).map(([k, v]) => `--set ${k}=${+v.toFixed(5)}`);
    const base = realism
      ? 'npm run dms:batch -- --realism --runs 24 --baseline docs/dms-realism-baseline.json'
      : 'npm run dms:batch -- --all --runs 24 --baseline docs/dms-baseline.json';
    const cmd = `${base} ${sets.join(' ')}`.trim();
    try {
      await navigator.clipboard.writeText(cmd);
      this.msgEl.textContent = sets.length
        ? `${realism ? 'Realism' : 'Batch'} command copied`
        : 'Copied (no changes yet: runs the defaults)';
    } catch {
      this.msgEl.textContent = cmd;
    }
  }

  private download(name: string, text: string, type: string): void {
    const a = el('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------------------------------------------------------------------------------------------- live line

  private updateLive(): void {
    const d = this.dms;
    const active = d.behaviorNames.filter((_, i) => (d.activeMask & (1 << i)) !== 0);
    const icp = d.balance.icpOffset;
    this.liveEl.textContent = `${d.simTime.toFixed(1)}s  ${active.join(' + ')}  ·  balance ${d.balance.state}  ·  ICP ${icp.toFixed(2)} m  ·  blending ${d.blendingJoints}`;
  }

  // ---------------------------------------------------------------------------------------------- events

  private filteredEvents(): DmsEvent[] {
    const q = this.eventFilter.value.trim().toLowerCase();
    const all = this.dms.events.all();
    return q ? all.filter((e) => formatDmsEvent(e).toLowerCase().includes(q)) : all;
  }

  private renderEvents(): void {
    this.eventsDirty = false;
    const list = this.filteredEvents().slice(-300).reverse();
    this.eventsEl.replaceChildren();
    if (!list.length) this.eventsEl.append(el('div', '', 'No events yet. Trigger a preset.'));
    for (const e of list) this.eventsEl.append(el('div', e.kind, formatDmsEvent(e)));
  }

  // ---------------------------------------------------------------------------------------------- graphs

  private drawGraphs(): void {
    const c = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = c.clientWidth;
    const H = c.clientHeight;
    if (W < 50 || H < 50) return;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    g.font = '10.5px system-ui, sans-serif';
    g.textBaseline = 'middle';

    const rec = this.recorder;
    const n = rec.length;
    const span = Number(this.windowSel.value);
    const tEnd = this.frozenAt ?? this.dms.simTime;
    const tStart = tEnd - span;
    // Samples in the window (recorder time is monotonic).
    let k0 = n;
    let k1 = n;
    for (let k = n - 1; k >= 0; k--) {
      const t = rec.value('time', k);
      if (t > tEnd + 1e-6) k1 = k;
      else if (t < tStart) break;
      k0 = k;
    }
    const gutter = W < 520 ? 76 : 112;
    const plotW = W - gutter - 8;
    const xOf = (t: number) => gutter + ((t - tStart) / span) * plotW;
    const tOf = (x: number) => tStart + ((x - gutter) / plotW) * span;

    // Lanes
    const names = rec.behaviorNames;
    const shownB: number[] = [];
    for (let b = 0; b < names.length; b++) {
      for (let k = k0; k < k1; k++) {
        if (rec.mask(k) & (1 << b)) {
          shownB.push(b);
          break;
        }
      }
    }
    const rowH = 12;
    let y = 6;
    const label = (text: string, yy: number, color = '#93a6bd') => {
      g.fillStyle = color;
      g.fillText(text, 6, yy);
    };

    // Behaviors timeline
    const stepDt = this.dms.config.fixedStep > 0 ? this.dms.config.fixedStep : 1 / 60;
    const ganttTop = y;
    for (const b of shownB) {
      label(names[b], y + rowH / 2, behaviorColor(names[b]));
      g.fillStyle = behaviorColor(names[b]);
      let start = -1;
      for (let k = k0; k <= k1; k++) {
        const on = k < k1 && (rec.mask(k) & (1 << b)) !== 0;
        if (on && start < 0) start = k;
        if (!on && start >= 0) {
          const x0 = xOf(rec.value('time', start) - stepDt);
          const x1 = xOf(rec.value('time', k - 1));
          g.fillRect(x0, y + 2, Math.max(1, x1 - x0), rowH - 4);
          start = -1;
        }
      }
      y += rowH;
    }
    if (!shownB.length) {
      label('(no DMS steps in this window: trigger a DMS preset)', y + rowH / 2);
      y += rowH;
    }
    const ganttBottom = y;

    // Event ticks over the timeline
    const events = this.dms.events.all().filter((e) => e.time >= tStart && e.time <= tEnd && (e.kind === 'start' || e.kind === 'end' || e.kind === 'message'));
    for (const e of events) {
      const x = xOf(e.time);
      g.strokeStyle = e.kind === 'start' ? 'rgba(134,239,172,0.5)' : e.kind === 'end' ? 'rgba(252,165,165,0.5)' : 'rgba(147,197,253,0.6)';
      g.beginPath();
      g.moveTo(x, ganttTop);
      g.lineTo(x, ganttBottom);
      g.stroke();
    }

    // Balance state band
    y += 4;
    label('balance', y + 5);
    for (let k = k0; k < k1; k++) {
      const x0 = xOf(rec.value('time', k) - stepDt);
      const x1 = xOf(rec.value('time', k));
      g.fillStyle = STATE_COLORS[rec.value('balanceState', k)] ?? '#666';
      g.fillRect(x0, y, Math.max(1, x1 - x0 + 0.5), 10);
    }
    y += 16;

    // Two plots and the joint heatmap share what is left.
    const heatRows = JOINT_NAMES.length;
    const remaining = H - y - 6;
    const heatRowH = Math.max(6, Math.min(10, Math.floor((remaining * 0.45) / heatRows)));
    const plotH = Math.max(28, Math.floor((remaining - heatRows * heatRowH - 12) / 2));
    const plots: [DmsSeries, number][] = [];
    for (const s of [this.plotA.value, this.plotB.value] as DmsSeries[]) {
      const p = PLOTS[s];
      const top = y;
      g.strokeStyle = 'rgba(255,255,255,0.08)';
      g.strokeRect(gutter, top, plotW, plotH);
      // Title with its range, wrapped into the gutter: separate min / max labels collided on narrow screens.
      label(gutter < 100 ? (p.short ?? p.label) : p.label, top + 7, '#cfe0f4');
      label(`${p.min}–${p.max}${p.unit ? ` ${p.unit}` : ''}`, top + 20);
      const yOf = (v: number) => top + plotH - ((Math.min(p.max, Math.max(p.min, v)) - p.min) / (p.max - p.min)) * plotH;
      if (p.ref) {
        const rv = p.ref.key && this.dms.tunables.has(p.ref.key) ? this.dms.tunables.get(p.ref.key) : p.ref.value;
        if (rv !== undefined) {
          g.setLineDash([4, 4]);
          g.strokeStyle = 'rgba(250,204,21,0.6)';
          g.beginPath();
          g.moveTo(gutter, yOf(rv));
          g.lineTo(gutter + plotW, yOf(rv));
          g.stroke();
          g.setLineDash([]);
          g.fillStyle = 'rgba(250,204,21,0.8)';
          g.fillText(p.ref.label, gutter + plotW - 70, yOf(rv) - 6);
        }
      }
      g.strokeStyle = '#7fd8ff';
      g.lineWidth = 1.25;
      g.beginPath();
      for (let k = k0; k < k1; k++) {
        const x = xOf(rec.value('time', k));
        const v = yOf(rec.value(s, k));
        if (k === k0) g.moveTo(x, v);
        else g.lineTo(x, v);
      }
      g.stroke();
      g.lineWidth = 1;
      plots.push([s, top]);
      y += plotH + 6;
    }

    // Joint heatmap
    const heatTop = y;
    const mode = this.heatMode.value;
    g.font = `${Math.min(10, heatRowH + 1)}px system-ui, sans-serif`;
    for (let j = 0; j < heatRows; j++) {
      // Label every row when there's room, else every other.
      if (heatRowH >= 9 || j % 2 === 0) label(JOINT_NAMES[j], y + heatRowH / 2, '#7f93ab');
      for (let k = k0; k < k1; k++) {
        const x0 = xOf(rec.value('time', k) - stepDt);
        const x1 = xOf(rec.value('time', k));
        let color: string;
        if (mode === 'load') {
          const v = rec.jointLoad(k, j);
          color = v >= 1 ? '#ef4444' : `rgba(250,204,21,${Math.min(1, v) * 0.85})`;
        } else {
          const v = Math.min(1, rec.jointError(k, j) / 0.6);
          color = `rgba(56,189,248,${v})`;
        }
        g.fillStyle = color;
        g.fillRect(x0, y, Math.max(1, x1 - x0 + 0.5), heatRowH - 1);
      }
      y += heatRowH;
    }
    g.font = '10.5px system-ui, sans-serif';
    // Heatmap legend at the right end of the time axis (the gutter is full of joint names).
    g.textAlign = 'right';
    g.fillStyle = '#5d7189';
    g.fillText(mode === 'load' ? 'joints: red = saturated' : 'joints: error 0 → 0.6 rad', W - 8, heatTop - 4);
    g.textAlign = 'left';

    // Time axis ticks
    g.fillStyle = '#5d7189';
    const step = span <= 10 ? 1 : span <= 20 ? 2 : 10;
    for (let t = Math.ceil(tStart / step) * step; t <= tEnd; t += step) {
      const x = xOf(t);
      g.fillRect(x, H - 4, 1, 4);
    }

    // Hover readout
    if (this.hoverX !== null && this.hoverX > gutter && k1 > k0) {
      const t = tOf(this.hoverX);
      let k = k0;
      while (k < k1 - 1 && rec.value('time', k) < t) k++;
      const x = xOf(rec.value('time', k));
      g.strokeStyle = 'rgba(255,255,255,0.5)';
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, H);
      g.stroke();
      const active = names.filter((_, b) => (rec.mask(k) & (1 << b)) !== 0);
      const lines = [
        `${rec.value('time', k).toFixed(2)} s   ${active.join(' + ')}`,
        `balance ${STATE_NAMES[rec.value('balanceState', k)]}`,
        ...plots.map(([s]) => `${PLOTS[s].label}: ${rec.value(s, k).toFixed(3)} ${PLOTS[s].unit}`),
      ];
      const worst = Array.from({ length: rec.joints }, (_, j) => j)
        .sort((a, b) => (mode === 'load' ? rec.jointLoad(k, b) - rec.jointLoad(k, a) : rec.jointError(k, b) - rec.jointError(k, a)))
        .slice(0, 3)
        .map((j) => `${JOINT_NAMES[j]} ${mode === 'load' ? `${Math.round(rec.jointLoad(k, j) * 100)}%` : `${rec.jointError(k, j).toFixed(2)} rad`}`);
      lines.push(`${mode === 'load' ? 'most loaded' : 'largest error'}: ${worst.join(', ')}`);
      const near = this.dms.events.all().filter((e) => Math.abs(e.time - rec.value('time', k)) < Math.max(0.15, span / 80));
      for (const e of near.slice(0, 5)) lines.push(formatDmsEvent(e));
      this.tip.textContent = lines.join('\n');
      this.tip.style.display = 'block';
      const tipW = this.tip.offsetWidth;
      this.tip.style.left = `${Math.max(6, Math.min(W - tipW - 6, x + 12))}px`;
      this.tip.style.top = '8px';
    }
  }
}
