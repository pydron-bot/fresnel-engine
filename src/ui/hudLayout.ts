/** Serializable, in CSS pixels. Offsets are measured from matching points of the safe frame and widget. */
export type HudProfile = 'portrait' | 'landscape' | 'tablet';
export type HudPage = 'hud' | 'menu' | `screen:${string}`;
export type HudState = Record<string, number | boolean | string>;
export interface HudFrame {
  width: number;
  height: number;
  safe?: Partial<Record<'top' | 'right' | 'bottom' | 'left', number>>;
}
export interface HudBox {
  horizontal: 'left' | 'center' | 'right';
  vertical: 'top' | 'center' | 'bottom';
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface HudWidget {
  id: string;
  page: HudPage;
  type: 'text' | 'meter' | 'button' | 'list';
  /** With open, defaults to the built-in Menu. */
  target?: Exclude<HudPage, 'hud'>;
  /** Initial list labels. A newline-delimited game value can replace these. */
  rows?: string[];
  style?: 'body' | 'title' | 'caption' | 'number';
  align?: 'start' | 'center' | 'end';
  box: HudBox;
  overrides?: Partial<Record<HudProfile, HudBox>>;
  /** Text by locale, with optional {value} substitution. First translation is the fallback. */
  text: Record<string, string>;
  binding?: string;
  max?: number;
  action?: 'open' | 'back' | 'toggle' | 'emit';
  animation: 'none' | 'fade' | 'slide';
  color: string;
}
export interface HudDocument {
  version: 1;
  widgets: HudWidget[];
  screens?: string[];
}
export interface HudIssue {
  ids: string[];
  message: string;
}
export const hudProfiles: HudProfile[] = ['portrait', 'landscape', 'tablet'];
function validBox(b: HudBox) {
  return (
    b &&
    ['left', 'center', 'right'].includes(b.horizontal) &&
    ['top', 'center', 'bottom'].includes(b.vertical) &&
    [b.x, b.y, b.width, b.height].every((v) => Number.isFinite(v) && Math.abs(v) <= 100000) &&
    b.width > 0 &&
    b.height > 0
  );
}
export function hudPages(doc: HudDocument): [HudPage, string][] {
  return [
    ['hud', 'HUD'],
    ['menu', 'Menu'],
    ...(doc.screens ?? []).map((name): [HudPage, string] => [('screen:' + name) as HudPage, name]),
  ];
}
export function hudRows(w: HudWidget, state: HudState): string[] {
  const live = w.binding && Object.hasOwn(state, w.binding) ? state[w.binding] : undefined;
  return typeof live === 'string'
    ? live
        .split(/\r?\n/, 128)
        .map((s) => s.trim())
        .filter(Boolean)
    : (w.rows ?? []);
}
/** Allow old projects to open, but give small controls a full hit area in play. */
export function playableBox(box: HudBox, widget: HudWidget, width: number, height: number) {
  if (widget.type !== 'button' && widget.type !== 'list') return box;
  return {
    ...box,
    width: Math.max(44, Math.min(width, box.width)),
    height: Math.max(44, Math.min(height, box.height)),
  };
}
export function validateHud(input: unknown): asserts input is HudDocument {
  const d = input as HudDocument;
  if (d?.version !== 1 || !Array.isArray(d.widgets) || d.widgets.length > 512)
    throw Error('Expected a version 1 interface with up to 512 widgets.');
  if (
    d.screens !== undefined &&
    (!Array.isArray(d.screens) ||
      d.screens.length > 32 ||
      d.screens.some((v) => typeof v !== 'string' || v.trim() !== v || !v || v.length > 48) ||
      new Set(['hud', 'menu', ...d.screens.map((s) => s.toLowerCase())]).size !== d.screens.length + 2)
  )
    throw Error('Give each screen a distinct name of up to 48 characters.');
  const pages = new Set(hudPages(d).map(([id]) => id));
  const ids = new Set<string>();
  for (const w of d.widgets) {
    if (typeof w?.id !== 'string' || !w.id.trim() || ids.has(w.id))
      throw Error('Give each widget a unique ID.');
    ids.add(w.id);
    if (
      !['text', 'button', 'meter', 'list'].includes(w.type) ||
      !pages.has(w.page) ||
      (w.style !== undefined && !['body', 'title', 'caption', 'number'].includes(w.style)) ||
      (w.align !== undefined && !['start', 'center', 'end'].includes(w.align)) ||
      (w.target !== undefined &&
        (w.action !== 'open' || w.type !== 'button' || !pages.has(w.target) || String(w.target) === 'hud')) ||
      (w.type === 'list' &&
        (!Array.isArray(w.rows) ||
          !w.rows.length ||
          w.rows.length > 128 ||
          w.rows.some((r) => typeof r !== 'string' || !r.trim() || r.length > 256))) ||
      !['none', 'fade', 'slide'].includes(w.animation) ||
      typeof w.color !== 'string' ||
      !/^#[0-9a-f]{6}$/i.test(w.color)
    )
      throw Error('Check the type, screen, animation and colour of ' + w.id);
    if (
      !validBox(w.box) ||
      (w.overrides !== undefined &&
        (!w.overrides ||
          typeof w.overrides !== 'object' ||
          Array.isArray(w.overrides) ||
          Object.entries(w.overrides).some(
            ([k, b]) => !hudProfiles.includes(k as HudProfile) || !validBox(b),
          )))
    )
      throw Error('Check the layout of ' + w.id);
    if (
      !w.text ||
      typeof w.text !== 'object' ||
      Array.isArray(w.text) ||
      !Object.keys(w.text).length ||
      Object.entries(w.text).some(
        ([k, v]) =>
          !/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(k) ||
          typeof v !== 'string' ||
          !v.trim() ||
          !v.replaceAll('{value}', '').trim(),
      )
    )
      throw Error('Give ' + w.id + ' a label in each language. Include words alongside {value}.');
    if (
      (w.binding !== undefined && (typeof w.binding !== 'string' || !w.binding.trim())) ||
      (w.max !== undefined && (!Number.isFinite(w.max) || w.max <= 0)) ||
      (w.type === 'button' &&
        (!w.action ||
          !['open', 'back', 'toggle', 'emit'].includes(w.action) ||
          (w.action === 'toggle' && !w.binding)))
    )
      throw Error('Check the binding and action of ' + w.id);
  }
}

export function hudProfile({ width, height }: HudFrame): HudProfile {
  return Math.min(width, height) >= 600 ? 'tablet' : width > height ? 'landscape' : 'portrait';
}
export function hudLayout(d: HudDocument, page: HudPage, frame: HudFrame, playing = false) {
  const { left = 0, right = 0, top = 0, bottom = 0 } = frame.safe ?? {};
  const width = frame.width - left - right,
    height = frame.height - top - bottom;
  const profile = hudProfile(frame);
  const items = d.widgets
    .filter((w) => w.page === page)
    .map((widget) => {
      const raw = widget.overrides?.[profile] ?? widget.box;
      const box = playing ? playableBox(raw, widget, width, height) : raw;
      const x = left + box.x + { left: 0, center: 0.5, right: 1 }[box.horizontal] * (width - box.width);
      const y = top + box.y + { top: 0, center: 0.5, bottom: 1 }[box.vertical] * (height - box.height);
      const clamp = playing && (widget.type === 'button' || widget.type === 'list');
      return {
        widget,
        box,
        left: clamp ? Math.max(left, Math.min(x, left + width - box.width)) : x,
        top: clamp ? Math.max(top, Math.min(y, top + height - box.height)) : y,
        width: box.width,
        height: box.height,
      };
    });
  const issues: HudIssue[] = [];
  for (const [id, label] of hudPages(d).slice(1)) {
    const openers = d.widgets.filter(
      (w) => w.type === 'button' && w.action === 'open' && (w.target ?? 'menu') === id,
    );
    if (
      openers.length &&
      !d.widgets.some((w) => w.page === id && w.type === 'button' && w.action === 'back')
    ) {
      const target = page === id ? items[0]?.widget : openers.find((w) => w.page === page);
      if (page === id || target)
        issues.push({ ids: target ? [target.id] : [], message: 'Add a Back button to ' + label });
    }
  }
  for (const [i, a] of items.entries()) {
    const ids = [a.widget.id];
    if (a.left < left || a.top < top || a.left + a.width > width + left || a.top + a.height > height + top)
      issues.push({ ids, message: 'Outside the safe area' });
    if (a.widget.type !== 'button' && a.widget.type !== 'list') continue;
    if (a.width < 44 || a.height < 44) issues.push({ ids, message: 'Touch target below 44 × 44 px' });
    for (let j = 0; j < i; j++) {
      const b = items[j];
      if (
        (b.widget.type === 'button' || b.widget.type === 'list') &&
        a.left < b.left + b.width &&
        b.left < a.left + a.width &&
        a.top < b.top + b.height &&
        b.top < a.top + a.height
      )
        issues.push({ ids: [a.widget.id, b.widget.id], message: 'Overlapping touch targets' });
    }
  }
  return { profile, items, issues };
}

/** A measuring function lets the preview compare actual glyph widths in the game font. */
export function hudText(w: HudWidget, locale: string, state: HudState, measure?: (s: string) => number) {
  const v = w.binding && Object.hasOwn(state, w.binding) ? state[w.binding] : '—';
  const fill = (text: string) => text.replaceAll('{value}', () => String(v));
  const choices = Object.entries(w.text);
  if (measure) {
    return choices
      .map(([lang, s]) => ({ lang, label: fill(s) }))
      .reduce((a, b) => (measure(b.label) > measure(a.label) ? b : a));
  }
  const language = locale.toLowerCase();
  const [lang, s] =
    choices.find(([k]) => k.toLowerCase() === language) ??
    choices.find(([k]) => k.toLowerCase() === language.split('-')[0]) ??
    choices[0];
  return { lang, label: fill(s) };
}
