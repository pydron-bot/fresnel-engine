/**
 * `src/ui/screens.ts` — Engine-generic screen & HUD shells:
 *  - `TitleScreenShell` (wordmark, gated primary/secondary menu buttons, footer metadata)
 *  - `PauseOverlayShell` (PAUSED card with 2-tap armed destructive buttons)
 *  - `ToastBanner` (slide-in notification / radio / stamp toast queue)
 *  - `SpeechBubbleOverlay` (world-projected floating NPC speech bubbles)
 */
import * as THREE from 'three';
import { MenuNav, menuButton, overlay, type Panel } from './menuNav';
import { ConfirmArm } from './menuStack';

export interface TitleButtonSpec {
  id: string;
  label: string;
  sub?: string;
  primary?: boolean;
  iconSvg?: string;
  visible?: boolean;
  onActivate(): void;
}

export interface TitleScreenShellOptions {
  id?: string;
  wordmark: string;
  tagline?: string;
  footer?: string;
  buttons: readonly TitleButtonSpec[];
}

export class TitleScreenShell implements Panel {
  readonly root: HTMLElement;
  readonly card: HTMLElement;
  readonly nav: MenuNav;
  private readonly buttonMap = new Map<string, HTMLButtonElement>();
  private readonly footerEl: HTMLElement;

  constructor(container: HTMLElement, opts: TitleScreenShellOptions) {
    const { root, card } = overlay(opts.id ?? 'ui-title', 'ui-title-screen');
    this.root = root;
    this.card = card;
    this.nav = new MenuNav(root);
    container.append(root);

    const head = document.createElement('div');
    head.className = 'ui-title-head';
    head.innerHTML = `<div class="ui-wordmark">${opts.wordmark}</div>${opts.tagline ? `<div class="ui-tagline">${opts.tagline}</div>` : ''}`;
    card.append(head);

    const list = document.createElement('div');
    list.className = 'ui-title-actions';
    for (const spec of opts.buttons) {
      const btn = menuButton(spec.label, {
        primary: spec.primary,
        sub: spec.sub,
        iconSvg: spec.iconSvg,
      });
      btn.dataset.action = spec.id;
      btn.hidden = spec.visible === false;
      list.append(btn);
      this.buttonMap.set(spec.id, btn);
      this.nav.add({ el: btn, activate: spec.onActivate });
    }
    card.append(list);

    this.footerEl = document.createElement('div');
    this.footerEl.className = 'ui-title-footer';
    this.footerEl.textContent = opts.footer ?? '';
    card.append(this.footerEl);
  }

  setButtonVisible(id: string, visible: boolean): void {
    const btn = this.buttonMap.get(id);
    if (btn) btn.hidden = !visible;
  }

  setFooter(text: string): void {
    this.footerEl.textContent = text;
  }

  open(): void {
    this.root.hidden = false;
    this.nav.focus();
  }

  hide(): void {
    this.root.hidden = true;
  }

  back(): void {
    // Title screen is the root of the stack; Back is a no-op.
  }
}

export interface PauseButtonSpec {
  id: string;
  label: string;
  primary?: boolean;
  /** If set, requires a second tap within 3 s displaying `confirmLabel` (e.g. RESTART / QUIT). */
  confirmLabel?: string;
  visible?: boolean;
  onActivate(): void;
}

export interface PauseOverlayShellOptions {
  id?: string;
  title?: string;
  subtitle?: string;
  buttons: readonly PauseButtonSpec[];
  onResume(): void;
}

export class PauseOverlayShell implements Panel {
  readonly root: HTMLElement;
  readonly card: HTMLElement;
  readonly nav: MenuNav;
  private readonly arm = new ConfirmArm(3000);
  private readonly resets: Array<() => void> = [];
  private readonly onResumeCb: () => void;

  constructor(container: HTMLElement, opts: PauseOverlayShellOptions) {
    this.onResumeCb = opts.onResume;
    const { root, card } = overlay(opts.id ?? 'ui-pause', 'ui-pause-screen');
    this.root = root;
    this.card = card;
    this.nav = new MenuNav(root);
    container.append(root);

    const head = document.createElement('div');
    head.className = 'ui-pause-head';
    head.innerHTML = `<h2>${opts.title ?? 'PAUSED'}</h2>${opts.subtitle ? `<small>${opts.subtitle}</small>` : ''}`;
    card.append(head);

    const list = document.createElement('div');
    list.className = 'ui-pause-actions';
    for (const spec of opts.buttons) {
      const btn = menuButton(spec.label, { primary: spec.primary });
      btn.dataset.action = spec.id;
      btn.hidden = spec.visible === false;
      const labelEl = btn.querySelector('b')!;
      const resetLabel = () => {
        labelEl.textContent = spec.label;
        btn.classList.remove('is-armed');
      };
      this.resets.push(resetLabel);
      list.append(btn);
      this.nav.add({
        el: btn,
        activate: () => {
          if (spec.confirmLabel) {
            if (!this.arm.press(spec.id, performance.now())) {
              for (const r of this.resets) r();
              labelEl.textContent = spec.confirmLabel;
              btn.classList.add('is-armed');
              return;
            }
            resetLabel();
          }
          spec.onActivate();
        },
      });
    }
    card.append(list);
  }

  open(): void {
    this.arm.reset();
    for (const r of this.resets) r();
    this.root.hidden = false;
    this.nav.focus();
  }

  hide(): void {
    this.arm.reset();
    for (const r of this.resets) r();
    this.root.hidden = true;
  }

  back(): void {
    this.hide();
    this.onResumeCb();
  }
}

export interface ToastOptions {
  title?: string;
  tone?: 'info' | 'accent' | 'warn';
  durationMs?: number;
}

/** Lightweight toast banner widget (radio track, district entry, save confirmation, etc.). */
export class ToastBanner {
  readonly root: HTMLElement;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'ui-toast';
    this.root.hidden = true;
    container.append(this.root);
  }

  show(message: string, opts: ToastOptions = {}): void {
    if (this.hideTimer !== null) clearTimeout(this.hideTimer);
    this.root.dataset.tone = opts.tone ?? 'info';
    this.root.innerHTML = `${opts.title ? `<div class="ui-toast-title"></div>` : ''}<div class="ui-toast-body"></div>`;
    if (opts.title) this.root.querySelector('.ui-toast-title')!.textContent = opts.title;
    this.root.querySelector('.ui-toast-body')!.textContent = message;
    this.root.hidden = false;
    this.hideTimer = setTimeout(() => {
      this.root.hidden = true;
      this.hideTimer = null;
    }, opts.durationMs ?? 2800);
  }

  hide(): void {
    if (this.hideTimer !== null) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    this.root.hidden = true;
  }
}

export interface SpeechBubbleItem {
  id: string;
  speaker?: string;
  text: string;
  worldPos: THREE.Vector3;
}

/** World-projected floating speech bubble layer (engine-generic counterpart to Curbside's `speechOverlay.ts`). */
export class SpeechBubbleOverlay {
  readonly root: HTMLElement;
  private readonly pool = new Map<string, HTMLElement>();
  private readonly tmp = new THREE.Vector3();

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'ui-speech-layer';
    container.append(this.root);
  }

  update(items: readonly SpeechBubbleItem[], camera: THREE.Camera, width: number, height: number): void {
    const alive = new Set<string>();
    for (const item of items) {
      alive.add(item.id);
      let el = this.pool.get(item.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'ui-speech-bubble';
        this.root.append(el);
        this.pool.set(item.id, el);
      }
      this.tmp.copy(item.worldPos).project(camera);
      if (this.tmp.z > 1 || this.tmp.z < -1) {
        el.hidden = true;
        continue;
      }
      const sx = (this.tmp.x * 0.5 + 0.5) * width;
      const sy = (-this.tmp.y * 0.5 + 0.5) * height;
      el.hidden = false;
      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
      const label = item.speaker ? `${item.speaker}: ${item.text}` : item.text;
      if (el.textContent !== label) el.textContent = label;
    }
    for (const [id, el] of this.pool) {
      if (!alive.has(id)) {
        el.remove();
        this.pool.delete(id);
      }
    }
  }

  clear(): void {
    for (const el of this.pool.values()) el.remove();
    this.pool.clear();
  }
}
