/**
 * `examples/curbside-city/ui/dialogueCard.ts` — 1:1 port of Curbside's `DialogueCard`
 * (`src/ui/progressScreens.ts`: incoming payphone call briefings & mission debriefs).
 */
import './dialogueCard.css';
import { MenuNav, menuButton, overlay, type Panel } from '../../../src/ui/menuNav';
import { properName } from './words';

export interface StoryDialogueLine {
  readonly who: string;
  readonly text: string;
}

export const SPEAKER_BADGES: ReadonlyArray<readonly [RegExp, string]> = [
  [/TUNA/, 'tuna'],
  [/PIKE/, 'pike'],
  [/CLAMP/, 'clamp'],
  [/DOREEN/, 'doreen'],
  [/LIONEL/, 'lionel'],
  [/LULL/, 'lull'],
  [/MANNY/, 'manny'],
  [/TODD/, 'todd'],
];

export function speakerBadgeFor(name: string): string {
  for (const [re, badge] of SPEAKER_BADGES) if (re.test(name)) return badge;
  return 'vex';
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class CurbsideDialogueCard implements Panel {
  readonly root: HTMLElement;
  readonly nav: MenuNav;
  private readonly card: HTMLElement;
  private readonly okBtn: HTMLButtonElement;
  private readonly laterBtn: HTMLButtonElement;
  private done: (() => void) | null = null;
  private later: (() => void) | null = null;

  constructor(
    parent: HTMLElement,
    private readonly onConfirmSound?: () => void,
  ) {
    const { root, card } = overlay('dialogue', 'prog-overlay');
    card.classList.add('prog-card', 'dlg-card');
    card.dataset.scroll = '';
    this.root = root;
    this.card = card;
    this.nav = new MenuNav(root);
    const body = document.createElement('div');
    body.className = 'dlg-body';
    this.okBtn = menuButton('Continue', { primary: true, className: 'dlg-ok' });
    const actions = document.createElement('div');
    actions.className = 'prog-actions';
    this.laterBtn = menuButton('Not now', { className: 'dlg-later' });
    actions.append(this.laterBtn, this.okBtn);
    card.append(body, actions);
    this.nav.add({ el: this.okBtn, activate: () => this.close(this.done) });
    this.nav.add({ el: this.laterBtn, activate: () => this.back() });
    parent.append(root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** `later`: the call can be turned down, with Not now, Escape or the pad's back button. */
  show(
    kicker: string,
    title: string,
    lines: readonly StoryDialogueLine[],
    reward: string,
    button: string,
    showFocus: boolean,
    done: () => void,
    later: (() => void) | null = null,
  ): void {
    this.done = done;
    this.later = later;
    this.laterBtn.hidden = !later;
    const lineHtml = lines
      .map(
        (l) =>
          `<div class="dlg-line" data-who="${speakerBadgeFor(l.who)}"><span class="dlg-who">${escapeHtml(l.who.replace(/[^A-Z]/g, '').slice(0, 1) || '?')}</span><span class="dlg-text"><b>${escapeHtml(properName(l.who))}</b>${escapeHtml(l.text)}</span></div>`,
      )
      .join('');
    this.card.querySelector('.dlg-body')!.innerHTML = `
      <div class="prog-head"><div class="prog-title">${escapeHtml(title)}</div><div class="prog-sub">${escapeHtml(kicker)}</div></div>
      <div class="dlg-lines">${lineHtml}</div>
      <div class="dlg-reward">${escapeHtml(reward)}</div>`;
    const labelEl = this.okBtn.querySelector('.mbtn-label') ?? this.okBtn.querySelector('b') ?? this.okBtn;
    labelEl.textContent = button;
    this.root.hidden = false;
    this.nav.focusElement(this.okBtn);
    this.nav.showFocus(showFocus);
  }

  hide(): void {
    this.root.hidden = true;
  }

  back(): void {
    this.close(this.later ?? this.done);
  }

  private close(then: (() => void) | null): void {
    if (this.root.hidden) return;
    this.onConfirmSound?.();
    this.root.hidden = true;
    this.done = this.later = null;
    then?.();
  }
}
