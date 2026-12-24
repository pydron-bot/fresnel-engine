/**
 * `examples/curbside-city/ui/talkPanel.ts` — 1:1 port of Original Curbside's `src/ui/talkPanel.ts`:
 * compact bottom-middle NPC conversation panel with 1–7 number keys, gamepad D-pad/stick nav,
 * and pointerdown isolation so clicking choices never triggers weapon fire.
 */
import { onTap } from '../../../src/ui/tap';
import './talk.css';
import type { NavCommand } from '../../../src/ui/menuNav';
import { CURBSIDE_TALK_CHOICES, type TalkChoiceId } from '../citizensAndGangs';

export interface TalkPanelPerson {
  readonly name: string;
  readonly role: string;
}

export interface TalkPanelTurn {
  readonly text: string;
  readonly said?: string;
}

export class CurbsideTalkPanel {
  private readonly el: HTMLElement;
  private readonly nameEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly lineEl: HTMLElement;
  private readonly saidEl: HTMLElement;
  private readonly words = new Map<TalkChoiceId, Text>();
  private readonly buttons = new Map<TalkChoiceId, HTMLButtonElement>();
  onChoose: (choice: TalkChoiceId) => void = () => {};
  shown = false;
  private focus = -1;
  private readonly onKeyDown: (e: KeyboardEvent) => void;

  constructor(parent: HTMLElement) {
    const el = document.createElement('div');
    el.id = 'talk';
    el.hidden = true;
    el.innerHTML =
      '<div class="talk-who"><b></b><span></span></div><p class="talk-said"></p><p class="talk-line"></p><div class="talk-choices"></div>';
    this.nameEl = el.querySelector('.talk-who b')!;
    this.titleEl = el.querySelector('.talk-who span')!;
    this.lineEl = el.querySelector('.talk-line')!;
    this.saidEl = el.querySelector('.talk-said')!;
    const list = el.querySelector('.talk-choices')!;

    CURBSIDE_TALK_CHOICES.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `<kbd>${i + 1}</kbd>`;
      const words = document.createTextNode(c.label);
      b.append(words);
      this.words.set(c.id, words);
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      onTap(b, (e) => {
        e.stopPropagation();
        if (!b.disabled) this.onChoose(c.id);
      });
      list.append(b);
      this.buttons.set(c.id, b);
    });

    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    parent.append(el);
    this.el = el;

    this.onKeyDown = (e: KeyboardEvent) => {
      if (!this.shown || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const n = Number(e.key);
      if (n >= 1 && n <= CURBSIDE_TALK_CHOICES.length) {
        e.preventDefault();
        const id = CURBSIDE_TALK_CHOICES[n - 1].id;
        if (!this.buttons.get(id)!.disabled) this.onChoose(id);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (!this.buttons.get('bye')!.disabled) this.onChoose('bye');
      }
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  nav(cmd: NavCommand): void {
    if (!this.shown) return;
    if (cmd === 'back') {
      if (!this.buttons.get('bye')!.disabled) this.onChoose('bye');
      return;
    }
    const n = CURBSIDE_TALK_CHOICES.length;
    if (cmd === 'confirm') {
      if (this.focus < 0) return this.setFocus(this.firstEnabled(0, 1));
      const id = CURBSIDE_TALK_CHOICES[this.focus].id;
      if (!this.buttons.get(id)!.disabled) this.onChoose(id);
      return;
    }
    if (this.focus < 0) return this.setFocus(this.firstEnabled(0, 1));
    // Two across, four on a phone (talk.css).
    const columns = getComputedStyle(this.buttons.get('bye')!.parentElement!).gridTemplateColumns.split(' ').length;
    const step = cmd === 'up' ? -columns : cmd === 'down' ? columns : cmd === 'left' ? -1 : 1;
    let i = this.focus;
    for (let k = 0; k < n; k++) {
      i = (i + step + n) % n;
      if (!this.buttons.get(CURBSIDE_TALK_CHOICES[i].id)!.disabled) break;
    }
    this.setFocus(i);
  }

  show(
    who: TalkPanelPerson,
    turn: TalkPanelTurn,
    canTip: boolean,
    ended: boolean,
    visiting = false,
    labels?: Partial<Record<TalkChoiceId, string>>,
  ): void {
    this.nameEl.textContent = who.name;
    this.titleEl.textContent = visiting ? `${who.role} · in hospital` : who.role;
    this.lineEl.textContent = turn.text;
    this.saidEl.textContent = turn.said ? `“${turn.said}”` : '';
    if (labels) {
      for (const [id, t] of this.words) {
        const next = labels[id];
        if (next !== undefined && t.data !== next) t.data = next;
      }
    }
    for (const [id, b] of this.buttons) {
      b.disabled = ended || (id === 'tip' && !canTip) || (id === 'threaten' && visiting);
    }
    this.el.classList.toggle('ended', ended);
    if (!this.shown) {
      this.shown = true;
      this.el.hidden = false;
      document.body.dataset.talking = '1';
    }
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    if (this.focus >= 0) this.buttons.get(CURBSIDE_TALK_CHOICES[this.focus].id)!.classList.remove('pad-focus');
    this.focus = -1;
    this.el.hidden = true;
    delete document.body.dataset.talking;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.el.remove();
  }

  private firstEnabled(from: number, step: number): number {
    const n = CURBSIDE_TALK_CHOICES.length;
    for (let k = 0, i = from; k < n; k++, i = (i + step + n) % n) {
      if (!this.buttons.get(CURBSIDE_TALK_CHOICES[i].id)!.disabled) return i;
    }
    return from;
  }

  private setFocus(i: number): void {
    if (this.focus >= 0) this.buttons.get(CURBSIDE_TALK_CHOICES[this.focus].id)!.classList.remove('pad-focus');
    this.focus = i;
    this.buttons.get(CURBSIDE_TALK_CHOICES[i].id)!.classList.add('pad-focus');
  }
}
