import {
  hudLayout,
  hudRows,
  hudPages,
  hudText,
  validateHud,
  type HudDocument,
  type HudFrame,
  type HudPage,
  type HudState,
  type HudWidget,
} from './hudLayout';
import { selectNearestNavIndex, type NavCommand } from './menuNav';
import { onTap } from './tap';

export interface HudOptions {
  state?: HudState;
  page?: HudPage;
  locale?: string;
  /** In a game, omit to follow the host element and CSS safe-area insets. */
  frame?: HudFrame;
  longest?: boolean;
  gamepad?: boolean;
  onPick?: (widget: HudWidget, index: number, label: string) => void;
  onPage?: (page: HudPage) => void;
  onAction?: (widget: HudWidget, state: Readonly<HudState>) => void;
  /** Render selectable widgets instead of running their actions. */
  design?: (widget: HudWidget, element: HTMLElement) => void;
}

const font = '600 15px/1.2 system-ui,sans-serif';

/** Mount in a positioned game overlay. Only buttons capture input on the HUD. */
export function mountHud(host: HTMLElement, doc: HudDocument, options: HudOptions = {}) {
  validateHud(doc);
  const root = document.createElement('div');
  root.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none';
  host.append(root);
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:absolute;inset:0;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  root.append(probe);
  const context = options.longest ? document.createElement('canvas').getContext('2d') : null;
  if (context) context.font = font;
  const measure = context ? (s: string) => context.measureText(s).width : undefined;
  const motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let page = options.page ?? 'hud',
    locale = options.locale ?? navigator.language;
  const state: HudState = Object.assign(Object.create(null), options.state);
  const controls: HTMLElement[] = [];
  const history: { page: HudPage; opener: string }[] = [];
  const pages = new Set(hudPages(doc).map(([id]) => id));
  const styleFont = {
    body: font,
    title: '750 22px/1.15 system-ui,sans-serif',
    caption: '500 13px/1.25 system-ui,sans-serif',
    number: '700 18px/1.15 ui-monospace,monospace',
  };
  function highlight(el: HTMLElement) {
    el.onfocus = () => {
      el.style.outline = '3px solid white';
      el.style.outlineOffset = '-4px';
      const parent = el.parentElement;
      if (parent?.dataset.list) {
        const top = el.offsetTop - parent.scrollTop;
        if (top < 0) parent.scrollTop = el.offsetTop;
        else if (top + el.offsetHeight > parent.clientHeight)
          parent.scrollTop += top + el.offsetHeight - parent.clientHeight;
      }
    };
    el.onblur = () => {
      el.style.outline = '';
      el.style.outlineOffset = '';
    };
  }
  const listValues = new WeakMap<HTMLElement, HudState[string] | undefined>();
  // Preserve focus and scroll when a live counter changes alongside a list.
  function refreshList(w: HudWidget, el: HTMLElement) {
    const value = w.binding ? state[w.binding] : undefined;
    if (listValues.has(el) && listValues.get(el) === value) return;
    listValues.set(el, value);
    const rows = hudRows(w, state);
    const prior = el.querySelectorAll<HTMLElement>('[data-row]');
    if (prior.length === rows.length && rows.every((r, i) => prior[i].textContent === r)) return;
    const focused = Array.from(prior).findIndex((b) => b === document.activeElement);
    const top = el.scrollTop;
    for (const b of prior) b.remove();
    function mark(b: HTMLElement, on: boolean) {
      b.setAttribute('aria-pressed', String(on));
      b.style.background = on ? '#205052' : '#142d41';
      b.style.borderColor = on ? w.color : '#45617a';
    }
    rows.forEach((text, index) => {
      const b = document.createElement(options.design ? 'div' : 'button');
      b.dataset.row = String(index);
      b.dir = 'auto';
      b.style.cssText =
        'box-sizing:border-box;display:block;flex:none;width:100%;min-height:44px;border-radius:7px;background:#142d41;border:1px solid #45617a;padding:8px 12px;font:inherit;text-align:inherit;color:inherit;overflow-wrap:anywhere;cursor:pointer;touch-action:pan-y';
      b.textContent = text;
      if (!options.design) {
        (b as HTMLButtonElement).type = 'button';
        highlight(b);
        mark(b, state[w.id + '.index'] === index && state[w.id + '.label'] === text);
        b.onclick = () => {
          const previous = el.querySelector<HTMLElement>('[aria-pressed=true]');
          if (previous) mark(previous, false);
          mark(b, true);
          state[w.id + '.index'] = index;
          state[w.id + '.label'] = text;
          refresh();
          options.onPick?.(w, index, text);
          options.onAction?.(w, state);
        };
      } else b.style.pointerEvents = 'none';
      el.append(b);
    });
    el.scrollTop = top;
    if (!options.design) {
      controls.splice(0, controls.length, ...root.querySelectorAll('button'));
      if (focused >= 0)
        (el.querySelectorAll('button')[Math.min(focused, rows.length - 1)] ?? controls[0])?.focus({
          preventScroll: true,
        });
    }
  }
  const cleanup: Array<() => void> = [];
  const bindings = new Map<
    string,
    { widget: HudWidget; el: HTMLElement; caption: HTMLElement; bar?: HTMLElement }
  >();
  function refresh() {
    for (const { widget: w, el, caption, bar } of bindings.values()) {
      if (context) context.font = styleFont[w.style ?? 'body'];
      if (w.type === 'list') refreshList(w, el);
      const { label, lang } = hudText(w, locale, state, measure);
      if (caption.textContent !== label) {
        caption.textContent = label;
        el.setAttribute('aria-label', label);
      }
      if (el.lang !== lang) el.lang = lang;
      const value = w.binding ? state[w.binding] : undefined;
      if (bar) {
        const max = w.max ?? 100;
        const n = Math.max(0, Math.min(max, Number(value) || 0));
        if (el.getAttribute('aria-valuenow') !== String(n)) {
          el.setAttribute('aria-valuenow', String(n));
          bar.style.transform = 'scaleX(' + n / max + ')';
        }
      }
      if (w.action === 'toggle' && w.type === 'button') {
        const pressed = !!value;
        if (el.getAttribute('aria-pressed') !== String(pressed)) {
          el.setAttribute('aria-pressed', String(pressed));

          (el.lastElementChild as HTMLElement).style.background = pressed ? w.color : 'transparent';
          el.style.background = pressed ? '#194b46' : '#122538';
          el.style.borderColor = pressed ? w.color : '#557085';
        }
      }
    }
  }
  function activate(w: HudWidget) {
    if (w.action === 'toggle' && w.binding) {
      state[w.binding] = !state[w.binding];
      refresh();
    }
    if (w.action === 'open') {
      const next = w.target ?? 'menu';
      if (next !== page) {
        const existing = history.findIndex((entry) => entry.page === next);
        if (existing >= 0) history.splice(existing);
        else history.push({ page, opener: w.id });
        render(next, true);
      }
    }
    if (w.action === 'back') back();
    options.onAction?.(w, state);
  }
  function frame(): HudFrame {
    if (options.frame) return options.frame;
    const s = getComputedStyle(probe);
    return {
      width: root.clientWidth,
      height: root.clientHeight,
      safe: {
        top: parseFloat(s.paddingTop),
        bottom: parseFloat(s.paddingBottom),
        left: parseFloat(s.paddingLeft),
        right: parseFloat(s.paddingRight),
      },
    };
  }
  function place() {
    for (const a of hudLayout(doc, page, frame(), !options.design).items) {
      const el = bindings.get(a.widget.id)!.el;
      Object.assign(el.style, {
        left: a.left + 'px',
        top: a.top + 'px',
        width: a.width + 'px',
        height: a.height + 'px',
      });
    }
  }
  function clear() {
    for (const release of cleanup.splice(0)) release();
    for (const { el } of bindings.values()) el.remove();
    bindings.clear();
    controls.length = 0;
  }
  function show(next: HudPage, focus = false) {
    history.length = 0;
    render(next, focus);
  }
  function back() {
    const prior = history.pop();
    render(prior?.page ?? 'hud', true, prior?.opener);
  }
  function render(next: HudPage, focus = false, opener?: string) {
    if (!pages.has(next)) throw Error('Unknown HUD screen ' + next);
    clear();
    page = next;
    root.dataset.page = page;
    root.style.background = page !== 'hud' ? '#081422bd' : 'transparent';
    root.style.pointerEvents = page !== 'hud' ? 'auto' : 'none';
    for (const w of doc.widgets) {
      if (w.page !== page) continue;
      const action = w.type === 'button';
      const el = document.createElement(action ? 'button' : 'div');
      el.dataset.widget = w.id;
      el.style.cssText =
        'position:absolute;box-sizing:border-box;display:flex;flex-direction:column;gap:6px;overflow:hidden;justify-content:center;align-items:center;text-align:center;padding:4px 10px;min-width:0;min-height:0;border-radius:10px;color:#f5f9ff;box-shadow:0 3px 8px #02091033;font:' +
        font +
        ';background:#0b1a2cec;border:1px solid #56728780;';
      el.style.font = styleFont[w.style ?? 'body'];
      el.style.textAlign = w.align ?? 'center';
      el.style.alignItems = w.align === 'start' ? 'flex-start' : w.align === 'end' ? 'flex-end' : 'center';
      const caption = document.createElement('span');
      caption.style.cssText =
        'overflow-wrap:anywhere;max-width:100%;min-height:0;overflow:hidden;pointer-events:none';
      caption.dir = 'auto';
      el.append(caption);
      if (action && w.action === 'toggle') {
        const mark = document.createElement('span');
        mark.ariaHidden = 'true';
        mark.style.cssText =
          'position:absolute;left:12px;width:10px;height:10px;border-radius:50%;border:1px solid #aac6d8;pointer-events:none';
        el.style.paddingInline = '28px';
        el.append(mark);
      }
      root.append(el);
      let bar: HTMLElement | undefined;
      if (action) {
        (el as HTMLButtonElement).type = 'button';
        Object.assign(el.style, {
          pointerEvents: 'auto',
          cursor: 'pointer',
          touchAction: page === 'hud' ? 'none' : 'manipulation',
          // What it answers beside itself lies outside its box; the caption is clipped instead.
          overflow: 'visible',
          borderColor: w.color,
          background: '#122538',
        });
        highlight(el);
        if (!options.design) {
          controls.push(el);
          cleanup.push(onTap(el, () => activate(w), { hud: page === 'hud' }));
        }
      } else if (w.type === 'list') {
        el.dataset.list = w.id;
        el.setAttribute('role', 'group');
        Object.assign(el.style, {
          padding: '0',
          border: 'none',
          color: w.color,
          pointerEvents: 'auto',
          justifyContent: 'flex-start',
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          touchAction: 'pan-y',
        });
        caption.hidden = true;
      } else if (w.type === 'meter') {
        el.setAttribute('role', 'progressbar');
        el.setAttribute('aria-valuemin', '0');
        el.setAttribute('aria-valuemax', String(w.max ?? 100));
        const rail = document.createElement('div');
        rail.style.cssText =
          'width:100%;background:#42546a;height:6px;flex:none;border-radius:4px;overflow:hidden';
        bar = document.createElement('div');
        bar.style.cssText = 'height:100%;transform-origin:left;background:' + w.color;
        if (motion && w.animation !== 'none') bar.style.transition = 'transform 180ms ease-out';
        rail.append(bar);
        el.append(rail);
      } else el.style.color = w.color;
      bindings.set(w.id, { widget: w, el, caption, bar });
      options.design?.(w, el);
      if (motion && !options.design && w.animation !== 'none')
        el.animate(
          [
            { opacity: 0, transform: w.animation === 'slide' ? 'translateY(12px)' : 'none' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 220, easing: 'ease-out' },
        );
    }
    if (
      page !== 'hud' &&
      !options.design &&
      !doc.widgets.some((w) => w.page === page && w.type === 'button' && w.action === 'back')
    ) {
      const back = document.createElement('button');
      back.type = 'button';
      back.textContent = 'Back';
      back.style.cssText =
        'position:absolute;z-index:1;top:calc(env(safe-area-inset-top) + 8px);right:calc(env(safe-area-inset-right) + 8px);min-width:64px;min-height:44px;color:white;background:#102236;border:1px solid #89a4c1;border-radius:10px;font:' +
        font;
      root.append(back);
      controls.push(back);
      cleanup.push(
        onTap(back, () => navigate('back')),
        () => back.remove(),
      );
    }
    place();
    refresh();
    options.onPage?.(page);
    if (focus)
      (controls.find((el) => opener && el.dataset.widget === opener) ?? controls[0])?.focus({
        preventScroll: true,
      });
  }
  function navigate(cmd: NavCommand) {
    if (options.design) return;
    if (cmd === 'back') {
      if (page !== 'hud') {
        const exit = doc.widgets.find((w) => w.page === page && w.type === 'button' && w.action === 'back');
        if (exit) activate(exit);
        else back();
      }
      return;
    }
    const i = controls.findIndex((el) => el === document.activeElement);
    if (i < 0) {
      controls[0]?.focus({ preventScroll: true });
      return;
    }
    if (cmd === 'confirm') controls[i].click();
    else
      controls[
        selectNearestNavIndex(
          i,
          controls.map((b) => b.getBoundingClientRect()),
          cmd,
        )
      ]?.focus({ preventScroll: true });
  }
  root.onkeydown = (e) => {
    const commands: Record<string, NavCommand> = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowLeft: 'left',
      ArrowRight: 'right',
      Escape: 'back',
    } as const;
    const cmd = commands[e.key];
    if (options.design || !cmd || (cmd === 'back' && page === 'hud')) return;
    e.preventDefault();
    e.stopPropagation();
    navigate(cmd);
  };
  let request = 0,
    previous = '';
  function poll() {
    let pad: Gamepad | null | undefined;
    try {
      pad = Array.from(navigator.getGamepads()).find((p) => p?.connected);
    } catch {
      return;
    } // Embedded games can have gamepad access disabled.
    request = requestAnimationFrame(poll);
    const pressed = (n: number) => pad?.buttons[n]?.pressed;
    const x = pad?.axes[0] ?? 0,
      y = pad?.axes[1] ?? 0;
    const cmd = pressed(1)
      ? 'back'
      : pressed(0)
        ? 'confirm'
        : pressed(12) || y < -0.6
          ? 'up'
          : pressed(13) || y > 0.6
            ? 'down'
            : pressed(14) || x < -0.6
              ? 'left'
              : pressed(15) || x > 0.6
                ? 'right'
                : '';
    if (cmd && cmd !== previous) navigate(cmd);
    previous = cmd;
  }
  show(page);
  if (!options.design && options.gamepad !== false && typeof navigator.getGamepads === 'function')
    request = requestAnimationFrame(poll);
  const observer = new ResizeObserver(place);
  if (!options.frame) observer.observe(probe, { box: 'content-box' });
  return {
    show,
    navigate,
    focus: () => controls[0]?.focus({ preventScroll: true }),
    update(values: HudState, language = locale) {
      Object.assign(state, values);
      locale = language;
      refresh();
    },
    dispose() {
      cancelAnimationFrame(request);
      observer.disconnect();
      clear();
      root.remove();
    },
  };
}
