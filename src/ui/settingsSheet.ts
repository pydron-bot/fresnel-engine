/**
 * `src/ui/settingsSheet.ts` — Generic sanitized settings store (`SettingsStore<T>`) and
 * declarative 2-column Options / Settings sheet builder (`SettingsSheet`) with sliders,
 * toggles, segmented choices, confirm-armed actions, and pluggable sections (e.g. Handling).
 */
import { MenuNav, overlay, type Panel } from './menuNav';
import { onTap } from './tap';
import { ConfirmArm } from './menuStack';

export interface SettingsStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SettingsStoreOptions<T extends object> {
  storageKey: string;
  defaults: Readonly<T>;
  sanitize: (raw: unknown, defaults: Readonly<T>) => T;
  /** Keys that are live for the current session only and stripped before persisting (e.g. `godMode`). */
  ephemeralKeys?: readonly (keyof T)[];
  storage?: SettingsStorageLike | null;
}

export class SettingsStore<T extends object> {
  private value: T;
  private listeners = new Set<(next: Readonly<T>, prev: Readonly<T>) => void>();
  private readonly storage: SettingsStorageLike | null;
  private readonly ephemeral: Set<keyof T>;

  constructor(private readonly opts: SettingsStoreOptions<T>) {
    this.storage =
      opts.storage !== undefined
        ? opts.storage
        : typeof localStorage !== 'undefined'
          ? localStorage
          : null;
    this.ephemeral = new Set(opts.ephemeralKeys ?? []);
    this.value = this.load();
  }

  get current(): Readonly<T> {
    return this.value;
  }

  private load(): T {
    if (!this.storage) return this.opts.sanitize(null, this.opts.defaults);
    try {
      const raw = this.storage.getItem(this.opts.storageKey);
      return raw ? this.opts.sanitize(JSON.parse(raw), this.opts.defaults) : this.opts.sanitize(null, this.opts.defaults);
    } catch {
      return this.opts.sanitize(null, this.opts.defaults);
    }
  }

  /** Read it again from storage, where another store of the same settings has written since. */
  reread(): Readonly<T> {
    if (!this.storage) return this.value;
    const prev = this.value;
    const next = this.load();
    for (const k of this.ephemeral) next[k] = prev[k];
    this.value = next;
    for (const fn of this.listeners) fn(next, prev);
    return next;
  }

  update(patch: Partial<T>): Readonly<T> {
    const prev = { ...this.value };
    const merged = { ...this.value, ...patch };
    // Preserve ephemeral values requested explicitly in `patch`, sanitize persisted fields.
    const next = this.opts.sanitize(merged, this.opts.defaults);
    for (const k of this.ephemeral) {
      if (k in patch && patch[k] !== undefined) next[k] = patch[k] as T[keyof T];
      else next[k] = prev[k];
    }
    this.value = next;
    this.save();
    for (const fn of this.listeners) fn(this.value, prev);
    return this.value;
  }

  reset(keys?: readonly (keyof T)[]): Readonly<T> {
    if (!keys) return this.update({ ...this.opts.defaults });
    const patch: Partial<T> = {};
    for (const k of keys) patch[k] = this.opts.defaults[k];
    return this.update(patch);
  }

  subscribe(fn: (next: Readonly<T>, prev: Readonly<T>) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private save(): void {
    if (!this.storage) return;
    try {
      const payload = { ...this.value } as Record<string, unknown>;
      for (const k of this.ephemeral) delete payload[k as string];
      this.storage.setItem(this.opts.storageKey, JSON.stringify(payload));
    } catch {
      // Storage quota / private mode: ignore silently.
    }
  }
}

export type SettingsControlSpec = {
  /** One short line under the label: what it changes, where the label alone doesn't say. A function: of the choice made. */
  note?: string | (() => string);
} & (
  | {
      kind: 'slider';
      id: string;
      label: string;
      min: number;
      max: number;
      step: number;
      get(): number;
      set(v: number): void;
      format?: (v: number) => string;
    }
  | {
      kind: 'toggle';
      id: string;
      label: string;
      get(): boolean;
      set(v: boolean): void;
      onLabel?: string;
      offLabel?: string;
    }
  | {
      kind: 'choice';
      id: string;
      label: string;
      options: readonly { value: string; label: string }[];
      get(): string;
      set(v: string): void;
    }
  | {
      kind: 'action';
      id: string;
      label: string;
      buttonText: string;
      confirmText?: string;
      /**
       * It asks the phone for something only a `click` may have (the clipboard, the share sheet): called from that, and
       * nothing else.
       */
      needsClick?: boolean;
      /** What it returns, now or later, shows on the button for a moment ("Copied"). */
      onAction(): void | string | Promise<void | string>;
    }
);

/** How long a button shows what its action came to, ms. */
const SAID_MS = 2500;

export interface SettingsSectionSpec {
  id: string;
  title: string;
  column?: 0 | 1;
  controls: readonly SettingsControlSpec[];
}

export interface SettingsSheetOptions {
  id?: string;
  title?: string;
  subtitle?: string;
  sections: readonly SettingsSectionSpec[];
  onClose: () => void;
}

/**
 * Declarative 2-column Options / Settings overlay with full `MenuNav` keyboard/pad/touch support.
 */
export class SettingsSheet implements Panel {
  readonly root: HTMLElement;
  readonly card: HTMLElement;
  readonly nav: MenuNav;
  readonly sheet = true;

  private readonly arm = new ConfirmArm(3000);
  private readonly refreshers: Array<() => void> = [];
  private readonly onCloseCb: () => void;

  constructor(container: HTMLElement, opts: SettingsSheetOptions) {
    this.onCloseCb = opts.onClose;
    const { root, card } = overlay(opts.id ?? 'ui-settings', 'ui-settings-sheet');
    this.root = root;
    this.card = card;
    this.nav = new MenuNav(root);
    container.append(root);

    const header = document.createElement('div');
    header.className = 'ui-sheet-header';
    const titleWrap = document.createElement('div');
    titleWrap.innerHTML = `<h2 class="ui-sheet-title">${opts.title ?? 'SETTINGS'}</h2>${opts.subtitle ? `<div class="ui-sheet-sub">${opts.subtitle}</div>` : ''}`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'mbtn ui-sheet-close';
    closeBtn.textContent = 'Done';
    header.append(titleWrap, closeBtn);
    card.append(header);

    const cols = document.createElement('div');
    cols.className = 'ui-settings-grid';
    // Let one-finger swipes scroll the options when blockBrowserGestures is active.
    cols.dataset.scroll = '';
    const colEls = [document.createElement('div'), document.createElement('div')];
    colEls[0].className = 'ui-settings-col';
    colEls[1].className = 'ui-settings-col';
    cols.append(colEls[0], colEls[1]);
    card.append(cols);

    for (const sec of opts.sections) {
      const secEl = document.createElement('section');
      secEl.className = 'ui-settings-section';
      secEl.dataset.section = sec.id;
      const h3 = document.createElement('h3');
      h3.textContent = sec.title;
      secEl.append(h3);

      for (const ctrl of sec.controls) {
        secEl.append(this.buildControl(ctrl));
      }
      colEls[sec.column ?? 0].append(secEl);
    }

    this.nav.add({ el: closeBtn, activate: () => this.back() });
  }

  private buildControl(ctrl: SettingsControlSpec): HTMLElement {
    const row = document.createElement('div');
    row.className = 'ui-setting-row';
    row.dataset.setting = ctrl.id;

    let renote = (): void => {};
    const label = document.createElement('span');
    label.className = 'ui-setting-label';
    label.textContent = ctrl.label;
    if (ctrl.note) {
      const note = document.createElement('small');
      note.className = 'ui-setting-note';
      const { note: text } = ctrl;
      if (typeof text === 'function') {
        note.setAttribute('aria-live', 'polite');
        renote = () => { note.textContent = text(); };
        this.refreshers.push(renote);
        renote();
      } else note.textContent = text;
      label.append(note);
    }
    row.append(label);
    // Too many to stand beside the label on a phone: a line of their own.
    if (ctrl.kind === 'choice' && ctrl.options.length > 3) row.classList.add('is-wide');

    if (ctrl.kind === 'slider') {
      const right = document.createElement('div');
      right.className = 'ui-setting-slider-wrap';
      const input = document.createElement('input');
      input.type = 'range';
      input.setAttribute('aria-label', ctrl.label);
      input.min = String(ctrl.min);
      input.max = String(ctrl.max);
      input.step = String(ctrl.step);
      input.tabIndex = -1;
      const valEl = document.createElement('span');
      valEl.className = 'ui-setting-val';

      const sync = () => {
        const v = ctrl.get();
        input.value = String(v);
        valEl.textContent = ctrl.format ? ctrl.format(v) : `${Math.round(v * 100)}%`;
        input.setAttribute('aria-valuetext', valEl.textContent);
        renote();
      };
      input.addEventListener('input', () => {
        ctrl.set(parseFloat(input.value));
        sync();
      });
      this.refreshers.push(sync);
      sync();

      right.append(input, valEl);
      row.append(right);
      this.nav.add({
        el: row,
        adjust: (dir) => {
          const next = Math.min(ctrl.max, Math.max(ctrl.min, ctrl.get() + dir * ctrl.step));
          ctrl.set(Math.round(next / ctrl.step) * ctrl.step);
          sync();
        },
      });
    } else if (ctrl.kind === 'toggle') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.tabIndex = -1;
      btn.className = 'ui-toggle-btn';
      btn.setAttribute('aria-label', ctrl.label);
      const sync = () => {
        const on = ctrl.get();
        btn.textContent = on ? (ctrl.onLabel ?? 'On') : (ctrl.offLabel ?? 'Off');
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-pressed', String(on));
        renote();
      };
      const flip = () => {
        ctrl.set(!ctrl.get());
        sync();
      };
      this.refreshers.push(sync);
      sync();
      row.append(btn);
      this.nav.add({ el: btn, activate: flip, adjust: () => flip() });
    } else if (ctrl.kind === 'choice') {
      const seg = document.createElement('div');
      seg.className = 'ui-choice-group';
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', ctrl.label);
      const buttons = ctrl.options.map((o) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.tabIndex = -1;
        b.className = 'ui-choice-btn';
        b.textContent = o.label;
        onTap(b, () => {
          ctrl.set(o.value);
          sync();
        });
        seg.append(b);
        return { value: o.value, el: b };
      });
      const sync = () => {
        const cur = ctrl.get();
        for (const b of buttons) {
          b.el.classList.toggle('is-selected', b.value === cur);
          b.el.setAttribute('aria-pressed', String(b.value === cur));
        }
        renote();
      };
      this.refreshers.push(sync);
      sync();
      row.append(seg);
      this.nav.add({
        el: row,
        adjust: (dir) => {
          const idx = Math.max(0, ctrl.options.findIndex((o) => o.value === ctrl.get()));
          const next = (idx + dir + ctrl.options.length) % ctrl.options.length;
          ctrl.set(ctrl.options[next].value);
          sync();
        },
      });
    } else {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.tabIndex = -1;
      btn.className = 'ui-action-btn';
      btn.textContent = ctrl.buttonText;
      /** Counts what the button has said, so that an old word never takes a new one off. */
      let said = 0;
      const fire = () => {
        if (ctrl.confirmText) {
          if (!this.arm.press(ctrl.id, performance.now())) {
            btn.textContent = ctrl.confirmText;
            btn.classList.add('is-armed');
            return;
          }
          btn.textContent = ctrl.buttonText;
          btn.classList.remove('is-armed');
        }
        const now = ++said;
        void Promise.resolve(ctrl.onAction()).then((text) => {
          if (!text || now !== said) return;
          btn.textContent = text;
          setTimeout(() => { if (now === said) btn.textContent = ctrl.buttonText; }, SAID_MS);
        });
      };
      this.refreshers.push(() => {
        said++;
        btn.textContent = ctrl.buttonText;
        btn.classList.remove('is-armed');
      });
      row.append(btn);
      this.nav.add({ el: btn, activate: fire, clickOnly: ctrl.needsClick });
    }

    return row;
  }

  refresh(): void {
    this.arm.reset();
    for (const fn of this.refreshers) fn();
  }

  open(): void {
    this.refresh();
    this.root.hidden = false;
    this.nav.focus();
  }

  hide(): void {
    this.arm.reset();
    this.root.hidden = true;
  }

  back(): void {
    this.hide();
    this.onCloseCb();
  }
}
