/**
 * `examples/curbside-city/ui/countdown.ts` — 1:1 port of Curbside's `src/ui/countdown.ts`.
 */
import './tokens.css';
import './menu.css';
import { textSetter } from '../../../src/index';
import { NOOP_FRONT_DOOR_AUDIO, type FrontDoorAudio } from './types';

/** 1:1 with original Curbside `STEP_MS = 650`. */
export const COUNTDOWN_STEP_MS = 650;

export class Countdown {
  readonly root: HTMLElement;
  private readonly num: HTMLElement;
  private readonly setNumText: (v: string) => void;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;

  constructor(
    parent: HTMLElement,
    private readonly audio: FrontDoorAudio = NOOP_FRONT_DOOR_AUDIO,
    private readonly stepMs: number = COUNTDOWN_STEP_MS,
  ) {
    const el = document.createElement('div');
    el.id = 'countdown';
    el.hidden = true;
    el.innerHTML = '<b></b>';
    parent.append(el);
    this.root = el;
    this.num = el.querySelector('b')!;
    this.setNumText = textSetter(this.num);
  }

  get isRunning(): boolean {
    return this.running;
  }

  get currentText(): string {
    return this.num.textContent ?? '';
  }

  start(done: () => void): void {
    this.cancel();
    this.running = true;
    this.root.hidden = false;
    let n = 3;
    const tick = () => {
      if (n > 0) {
        this.show(String(n), false);
        this.audio.ui('countdown');
        n--;
        this.timer = setTimeout(tick, this.stepMs);
      } else {
        this.show('GO!', true);
        this.audio.ui('go');
        this.running = false;
        done();
        this.timer = setTimeout(() => {
          this.root.hidden = true;
        }, this.stepMs);
      }
    };
    tick();
  }

  /** Static display helper for preview screenshots (e.g. "3", "2", "1", "GO!"). */
  preview(text: string, go = text === 'GO!'): void {
    this.cancel();
    this.root.hidden = false;
    this.show(text, go);
  }

  cancel(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.running = false;
    this.root.hidden = true;
  }

  private show(text: string, go: boolean): void {
    this.setNumText(text);
    this.num.classList.toggle('go', go);
    this.num.style.animation = 'none';
    void this.num.offsetWidth;
    this.num.style.animation = '';
  }
}
