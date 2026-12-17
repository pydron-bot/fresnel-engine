/**
 * The shared frame for every feature page: a top bar (back link, backend, tier pills, stats) and a side panel with
 * a Controls tab (built from a small schema) and an About tab (what it does, its cost, a code sample).
 *
 * - Every control's value is mirrored into the URL (`?id=value`), so any setup can be shared; a value equal to its
 *   default is removed again.
 * - `reload: true` marks an option the page reads once at start (a pool size, a material variant): changing it
 *   reloads the page with the new value instead of calling a handler.
 * - Call `lab.apply()` after the scene has been built and prewarmed: it applies the URL's values and calls every
 *   handler once. Doing it after prewarm means nothing starts hidden and then compiles when switched on.
 * - Because values live in the URL, a refresh keeps them. The panel's "Reset settings to defaults" button
 *   (`lab.resetDefaults()`) puts every control back to its default and clears them from the URL.
 */
import './shell.css';
import { ENGINE_VERSION } from '../../src/version';
import type { QualityTier } from '../../src/core/quality';
import { featureBySlug, type FeatureInfo } from './catalog';

export type ControlSpec =
  | { kind: 'section'; label: string }
  | { kind: 'slider'; id: string; label: string; min: number; max: number; step: number; value: number; unit?: string; onInput: (v: number) => void }
  | { kind: 'toggle'; id: string; label: string; value: boolean; reload?: boolean; hotkey?: string; onChange?: (v: boolean) => void }
  | { kind: 'select'; id: string; label: string; value: string; options: { value: string; label: string }[]; reload?: boolean; onChange?: (v: string) => void }
  | { kind: 'buttons'; label?: string; buttons: { id: string; label: string; hotkey?: string; onClick: () => void }[] };

export interface LabOptions {
  /** Shown as pills that reload the page with `?tier=`. Leave out when the page ignores the tier. */
  tier?: QualityTier;
}

export interface Lab {
  readonly info: FeatureInfo;
  setBackend(name: string): void;
  setStats(text: string): void;
  /** Apply the URL's values and call every handler once. */
  apply(): void;
  get(id: string): number | boolean | string;
  set(id: string, value: number | boolean | string): void;
  /** Mark the button with this id as the active one (for mode-style buttons). */
  setActiveButton(id: string | null): void;
  /**
   * Put every control back to its default value, calling its handler, and drop them from the URL. If a
   * `reload: true` control is off its default, the page reloads with a clean URL instead.
   */
  resetDefaults(): void;
}

const TIERS: QualityTier[] = ['phone', 'low', 'medium', 'high', 'ultra'];
const TAB_KEY = 'tab';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

function fmt(v: number, step: number): string {
  const d = step >= 1 ? 0 : Math.min(3, Math.ceil(-Math.log10(step)));
  return v.toFixed(d);
}

export function createLab(slug: string, controls: ControlSpec[], opts: LabOptions = {}): Lab {
  const info = featureBySlug(slug);
  document.title = `${info.title} — Fresnel Engine`;
  const params = new URLSearchParams(location.search);

  // ---- top bar
  const bar = el('div', 'lab-bar');
  const back = el('a', 'pill', '← Features');
  back.href = '../index.html';
  const backendEl = el('span', 'pill', '…');
  const statsEl = el('span', 'pill lab-stats', `v${ENGINE_VERSION}`);
  const panelBtn = el('button', 'pill', '☰ Panel');
  bar.append(back, backendEl);
  if (opts.tier) {
    const tiers = el('span', 'lab-tiers');
    for (const t of TIERS) {
      const a = el('a', `pill${t === opts.tier ? ' on' : ''}`, t);
      const q = new URLSearchParams(location.search);
      q.set('tier', t);
      a.href = `?${q}`;
      tiers.append(a);
    }
    bar.append(tiers);
  }
  bar.append(panelBtn, statsEl);

  // ---- panel
  const panel = el('aside', 'lab-panel');
  const head = el('div', 'lab-head');
  head.append(el('h1', undefined, info.title));
  const badges = el('div', 'lab-badges');
  badges.append(el('span', 'badge layer', info.layer), el('span', 'badge', info.area));
  head.append(badges, el('p', 'lab-summary', info.summary));
  const tabs = el('div', 'lab-tabs');
  const tabControls = el('button', 'on', 'Controls');
  const tabAbout = el('button', undefined, 'About');
  tabs.append(tabControls, tabAbout);
  const bodyControls = el('div', 'lab-body');
  const bodyAbout = el('div', 'lab-body about');
  bodyAbout.hidden = true;
  panel.append(head, tabs, bodyControls, bodyAbout);
  const showTab = (name: 'controls' | 'about') => {
    bodyControls.hidden = name !== 'controls';
    bodyAbout.hidden = name !== 'about';
    tabControls.classList.toggle('on', name === 'controls');
    tabAbout.classList.toggle('on', name === 'about');
  };
  tabControls.onclick = () => showTab('controls');
  tabAbout.onclick = () => showTab('about');
  panelBtn.onclick = () => panel.classList.toggle('collapsed');
  if (innerWidth <= 720) panel.classList.add('collapsed');
  if (params.get(TAB_KEY) === 'about') showTab('about');

  // ---- about tab
  bodyAbout.append(el('h3', undefined, 'What it does'));
  for (const p of info.about) bodyAbout.append(el('p', undefined, p));
  bodyAbout.append(el('h3', undefined, 'Cost'));
  const table = el('table');
  for (const [k, v] of info.cost) table.append(el('tr', undefined, `<td>${k}</td><td>${v}</td>`));
  bodyAbout.append(table, el('h3', undefined, 'In code'));
  const pre = el('pre');
  pre.textContent = info.snippet;
  bodyAbout.append(pre);
  if (info.docs?.length) {
    bodyAbout.append(el('h3', undefined, 'Read more'));
    const ul = el('ul');
    for (const d of info.docs) {
      const li = el('li');
      const a = el('a', undefined, d.label);
      a.href = d.href;
      if (/^https?:/.test(d.href)) { a.target = '_blank'; a.rel = 'noopener'; }
      li.append(a);
      ul.append(li);
    }
    bodyAbout.append(ul);
  }

  // ---- controls
  type Entry = { spec: ControlSpec & { id: string }; read: () => number | boolean | string; write: (v: number | boolean | string, fire: boolean) => void };
  const entries = new Map<string, Entry>();
  const buttons = new Map<string, HTMLButtonElement>();
  const hotkeys = new Map<string, () => void>();

  const mirror = (id: string, value: number | boolean | string, def: number | boolean | string) => {
    const q = new URLSearchParams(location.search);
    const text = typeof value === 'boolean' ? (value ? '1' : '0') : String(value);
    const defText = typeof def === 'boolean' ? (def ? '1' : '0') : String(def);
    if (text === defText) q.delete(id); else q.set(id, text);
    history.replaceState(null, '', `${location.pathname}${q.toString() ? `?${q}` : ''}`);
  };
  const reloadWith = (id: string, text: string, def: string) => {
    const q = new URLSearchParams(location.search);
    if (text === def) q.delete(id); else q.set(id, text);
    location.search = q.toString();
  };

  for (const c of controls) {
    if (c.kind === 'section') {
      bodyControls.append(el('div', 'ctl-sec', c.label));
    } else if (c.kind === 'buttons') {
      const wrap = el('div', 'ctl');
      if (c.label) wrap.append(el('div', 'ctl-sec', c.label));
      const row = el('div', 'btns');
      for (const b of c.buttons) {
        const btn = el('button', undefined, b.label);
        if (b.hotkey) {
          const k = el('kbd', undefined, b.hotkey.replace(/^(Digit|Key)/, ''));
          btn.append(k);
          hotkeys.set(b.hotkey, b.onClick);
        }
        btn.onclick = b.onClick;
        buttons.set(b.id, btn);
        row.append(btn);
      }
      wrap.append(row);
      bodyControls.append(wrap);
    } else if (c.kind === 'slider') {
      const wrap = el('div', 'ctl');
      const lab = el('label');
      const name = el('span', undefined, c.label);
      const val = el('span', 'val');
      lab.append(name, val);
      const input = el('input');
      input.type = 'range';
      input.min = String(c.min); input.max = String(c.max); input.step = String(c.step);
      const urlV = params.get(c.id);
      let cur = urlV !== null && Number.isFinite(Number(urlV)) ? Math.min(c.max, Math.max(c.min, Number(urlV))) : c.value;
      const show = () => { val.textContent = `${fmt(cur, c.step)}${c.unit ?? ''}`; input.value = String(cur); };
      show();
      input.oninput = () => { cur = Number(input.value); show(); mirror(c.id, cur, c.value); c.onInput(cur); };
      wrap.append(lab, input);
      bodyControls.append(wrap);
      entries.set(c.id, {
        spec: c,
        read: () => cur,
        write: (v, fire) => { cur = Number(v); show(); mirror(c.id, cur, c.value); if (fire) c.onInput(cur); },
      });
    } else if (c.kind === 'toggle') {
      const wrap = el('div', 'ctl toggle');
      const lab = el('label', undefined, c.label);
      const input = el('input');
      input.type = 'checkbox';
      lab.htmlFor = input.id = `ctl-${c.id}`;
      const urlV = params.get(c.id);
      let cur = urlV === null ? c.value : urlV === '1';
      input.checked = cur;
      input.onchange = () => {
        cur = input.checked;
        if (c.reload) return reloadWith(c.id, cur ? '1' : '0', c.value ? '1' : '0');
        mirror(c.id, cur, c.value);
        c.onChange?.(cur);
      };
      wrap.append(lab, input);
      bodyControls.append(wrap);
      entries.set(c.id, {
        spec: c,
        read: () => cur,
        write: (v, fire) => { cur = !!v; input.checked = cur; mirror(c.id, cur, c.value); if (fire) c.onChange?.(cur); },
      });
      if (c.hotkey && !c.reload) hotkeys.set(c.hotkey, () => entries.get(c.id)!.write(!cur, true));
    } else if (c.kind === 'select') {
      const wrap = el('div', 'ctl');
      wrap.append(el('label', undefined, `<span>${c.label}</span>`));
      const sel = el('select');
      for (const o of c.options) {
        const opt = el('option', undefined, o.label);
        opt.value = o.value;
        sel.append(opt);
      }
      const urlV = params.get(c.id);
      let cur = urlV !== null && c.options.some((o) => o.value === urlV) ? urlV : c.value;
      sel.value = cur;
      sel.onchange = () => {
        cur = sel.value;
        if (c.reload) return reloadWith(c.id, cur, c.value);
        mirror(c.id, cur, c.value);
        c.onChange?.(cur);
      };
      wrap.append(sel);
      bodyControls.append(wrap);
      entries.set(c.id, {
        spec: c,
        read: () => cur,
        write: (v, fire) => { cur = String(v); sel.value = cur; mirror(c.id, cur, c.value); if (fire) c.onChange?.(cur); },
      });
    }
  }

  const resetDefaults = () => {
    const needsReload = [...entries.values()].some((e) => {
      const c = e.spec;
      return (c.kind === 'toggle' || c.kind === 'select') && c.reload && e.read() !== c.value;
    });
    if (needsReload) {
      // Keep only the quality tier and the open tab; every control goes back to its default.
      const q = new URLSearchParams();
      const keep = new URLSearchParams(location.search);
      for (const k of ['tier', TAB_KEY]) {
        const v = keep.get(k);
        if (v !== null) q.set(k, v);
      }
      location.search = q.toString();
      return;
    }
    for (const e of entries.values()) {
      const c = e.spec;
      if (c.kind === 'slider' || c.kind === 'toggle' || c.kind === 'select') e.write(c.value, true);
    }
  };
  if (entries.size > 0) {
    const wrap = el('div', 'ctl lab-reset');
    const row = el('div', 'btns');
    const btn = el('button', undefined, 'Reset settings to defaults');
    btn.title = 'Settings are kept in the page URL, so they survive a refresh. This puts them all back.';
    btn.onclick = resetDefaults;
    row.append(btn);
    wrap.append(row);
    bodyControls.prepend(wrap);
  }

  addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement | null;
    if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) && (t as HTMLInputElement).type !== 'checkbox') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    hotkeys.get(e.code)?.();
  });

  document.body.append(bar, panel);

  return {
    info,
    setBackend: (name) => { backendEl.textContent = name; },
    setStats: (text) => { statsEl.textContent = `v${ENGINE_VERSION} · ${text}`; },
    apply() {
      for (const e of entries.values()) {
        const c = e.spec;
        if (c.kind === 'slider') c.onInput(e.read() as number);
        else if (c.kind === 'toggle') c.onChange?.(e.read() as boolean);
        else if (c.kind === 'select') c.onChange?.(e.read() as string);
      }
    },
    get: (id) => {
      const e = entries.get(id);
      if (!e) throw new Error(`No control "${id}"`);
      return e.read();
    },
    set: (id, value) => {
      const e = entries.get(id);
      if (!e) throw new Error(`No control "${id}"`);
      e.write(value, true);
    },
    setActiveButton: (id) => {
      for (const [k, b] of buttons) b.classList.toggle('on', k === id);
    },
    resetDefaults,
  };
}
