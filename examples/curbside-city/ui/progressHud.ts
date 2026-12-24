/**
 * `examples/curbside-city/ui/progressHud.ts` — 1:1 port of Original Curbside's `src/ui/progressHud.ts`:
 *  - rolling `$` cash counter under `.score-best` / `.ui-score-meta`, with `+$` / `−$` chip & register chime;
 *  - the objective, `#activity` (label, big `clock()` / tenths timer with `.urgent` pulse, `+5 s` bonus pop, goal);
 *  - centre slam-in `#act-banner` (`3-2-1-GO`, `MISSION PASSED/FAILED`) with `holdBanners` / `releaseBanner()` across WASTED/BUSTED;
 *  - bottom-centre marker prompt pill `#act-prompt`.
 */
import './tokens.css';
import './progress.css';
import { hiddenSetter, textSetter } from '../../../src/ui/domWrite';

export type BannerTone = 'count' | 'go' | 'final' | 'pass' | 'fail' | 'info' | 'gold';

/** How long a banner stays up, s (1:1 with original `BANNER_SECONDS = 2.2`). */
export const BANNER_SECONDS = 2.2;
/** Exponential cash roll rate, 1/s (1:1 with original `ROLL_RATE = 5`). */
export const ROLL_RATE = 5;

export interface ProgressHudAudio {
  cash?(): void;
}

export function fmtCash(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

/** 75 → "1:15" (1:1 with original `clock()`). */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Pure 1:1 cash roll step matching original `ProgressHud.update(dt)`:
 * exponential approach at `ROLL_RATE = 5`, minimum $1/frame crawl floor, snaps within $0.5.
 */
export function rollCashStep(shownCash: number, targetCash: number, dt: number): number {
  if (shownCash === targetCash) return targetCash;
  const d = targetCash - shownCash;
  const step = d * (1 - Math.exp(-ROLL_RATE * dt));
  let next = shownCash + (Math.abs(step) < 1 ? Math.sign(d) * Math.min(1, Math.abs(d)) : step);
  if (Math.abs(targetCash - next) < 0.5) next = targetCash;
  return next;
}

/**
 * Pure 1:1 activity timer formatter matching original `ProgressHud.timer()`.
 * Returns `{ key, text }` so callers only write DOM when `key` changes.
 */
export function formatActivityTimer(seconds: number | null, tenthsBelow = 10): { key: number; text: string } {
  if (seconds === null) return { key: -1, text: '' };
  const s = Math.max(0, seconds);
  const tenths = s < tenthsBelow;
  const key = tenths ? Math.floor(s * 10) * 2 + 1 : Math.ceil(s) * 2;
  const t = Math.floor(s * 10);
  const text = tenths ? `${s >= 60 ? clock(s) : Math.floor(s)}.${t % 10}` : clock(Math.ceil(s));
  return { key, text };
}

export class CurbsideProgressHud {
  private readonly cashEl: HTMLElement;
  private readonly cashNum: HTMLElement;
  private readonly chip: HTMLElement;
  private readonly setLabel: (s: string) => void;
  private readonly setTimerText: (s: string) => void;
  private readonly setGoalText: (s: string) => void;
  private readonly setCardHidden: (h: boolean) => void;
  private readonly timerEl: HTMLElement;
  private readonly bannerEl: HTMLElement;
  private readonly bannerText: HTMLElement;
  private readonly bannerSub: HTMLElement;
  private readonly setPromptText: (s: string) => void;
  private readonly setPromptHidden: (h: boolean) => void;
  private cash = 0;
  private shownCash = 0;
  private shownCashText = -1;
  private bannerLeft = 0;
  private shownTimer = -2;
  private timerUrgent = false;
  private cardOn = false;
  private readonly bonusEl: HTMLElement;

  /**
   * While true (e.g. WASTED / BUSTED card is up), banners are held until `releaseBanner()`.
   */
  holdBanners: () => boolean = () => false;
  private heldBanner: { text: string; tone: BannerTone; sub: string; seconds: number } | null = null;

  constructor(
    parent: HTMLElement,
    scoreBox: HTMLElement,
    private readonly audio: ProgressHudAudio = {},
    /** Where the objective and the "press this" line go, if not straight on `parent` with the banner. */
    slots: { objective: HTMLElement; prompt: HTMLElement } = { objective: parent, prompt: parent },
  ) {
    const cash = document.createElement('div');
    cash.className = 'cash';
    cash.innerHTML = '<i class="cash-chip"></i><b class="cash-num">$0</b>';
    const best = scoreBox.querySelector('.score-best, .ui-score-meta');
    if (best) best.after(cash);
    else scoreBox.append(cash);
    this.cashEl = cash;
    this.cashNum = cash.querySelector('.cash-num')!;
    this.chip = cash.querySelector('.cash-chip')!;

    const card = document.createElement('div');
    card.id = 'activity';
    card.hidden = true;
    card.innerHTML = `
      <div class="act-top"><span class="act-label"></span><b class="act-timer"></b><i class="act-bonus"></i></div>
      <div class="act-goal"></div>`;
    slots.objective.prepend(card);
    this.setLabel = textSetter(card.querySelector('.act-label')!);
    this.timerEl = card.querySelector('.act-timer')!;
    this.setTimerText = textSetter(this.timerEl);
    this.setGoalText = textSetter(card.querySelector('.act-goal')!);
    this.setCardHidden = hiddenSetter(card);
    this.bonusEl = card.querySelector('.act-bonus')!;

    const banner = document.createElement('div');
    banner.id = 'act-banner';
    banner.hidden = true;
    banner.innerHTML = '<b></b><small></small>';
    parent.append(banner);
    this.bannerEl = banner;
    this.bannerText = banner.querySelector('b')!;
    this.bannerSub = banner.querySelector('small')!;

    const prompt = document.createElement('div');
    prompt.id = 'act-prompt';
    prompt.hidden = true;
    slots.prompt.append(prompt);
    this.setPromptText = textSetter(prompt);
    this.setPromptHidden = hiddenSetter(prompt);
  }

  /** Set the cash shown; non-zero `change` rolls the counter and pops the `+$` / `−$` chip. */
  setCash(total: number, change = 0): void {
    this.cash = total;
    if (change === 0) {
      this.shownCash = total;
      this.writeCash();
      return;
    }
    this.chip.textContent = `${change > 0 ? '+' : '−'}$${fmtCash(Math.abs(change))}`;
    this.chip.className = `cash-chip ${change > 0 ? 'up' : 'down'}`;
    void this.chip.offsetWidth;
    this.chip.classList.add('show');
    this.cashEl.classList.remove('up', 'down');
    void this.cashEl.offsetWidth;
    this.cashEl.classList.add(change > 0 ? 'up' : 'down');
    if (change > 0) this.audio.cash?.();
  }

  /** Show the activity card with `label` (or hide it with `null`). */
  activity(label: string | null): void {
    const on = label !== null;
    if (on) this.setLabel(label);
    if (on !== this.cardOn) {
      this.cardOn = on;
      this.setCardHidden(!on);
      if (on) document.body.dataset.activity = '1';
      else delete document.body.dataset.activity;
      if (!on) {
        this.shownTimer = -2;
        this.setUrgent(false);
      }
    }
  }

  /** Card timer in seconds (`m:ss`, tenths below `tenthsBelow`), or `null` to hide. */
  timer(seconds: number | null, urgent = false, tenthsBelow = 10): void {
    const { key, text } = formatActivityTimer(seconds, tenthsBelow);
    if (key !== this.shownTimer) {
      this.shownTimer = key;
      this.setTimerText(text);
    }
    this.setUrgent(seconds !== null && urgent);
  }

  /** Goal / counter line under the timer. */
  goal(text: string): void {
    this.setGoalText(text);
  }

  /** `"+5 s"` popping beside the timer. */
  bonus(text: string): void {
    this.bonusEl.textContent = text;
    this.bonusEl.classList.remove('show');
    void this.bonusEl.offsetWidth;
    this.bonusEl.classList.add('show');
  }

  /** Slam-in centre banner (`3-2-1`, `MISSION PASSED`, `FAILED`, etc.). */
  banner(text: string, tone: BannerTone, sub = '', seconds = BANNER_SECONDS): void {
    if (this.holdBanners()) {
      this.heldBanner = { text, tone, sub, seconds };
      return;
    }
    this.bannerText.textContent = text;
    this.bannerSub.textContent = sub;
    this.bannerSub.hidden = !sub;
    this.bannerEl.dataset.tone = tone;
    this.bannerEl.classList.toggle('long', text.length > 11);
    this.bannerEl.hidden = true;
    void this.bannerEl.offsetWidth;
    this.bannerEl.hidden = false;
    this.bannerLeft = seconds;
  }

  clearBanner(): void {
    this.bannerLeft = 0;
    this.bannerEl.hidden = true;
    this.heldBanner = null;
  }

  /** Show any banner held back by `holdBanners`. */
  releaseBanner(): void {
    const b = this.heldBanner;
    this.heldBanner = null;
    if (b) this.banner(b.text, b.tone, b.sub, b.seconds);
  }

  /** Marker prompt pill (`"STOP HERE TO RACE"`), or `null` to hide. */
  prompt(text: string | null): void {
    this.setPromptHidden(text === null);
    if (text !== null) this.setPromptText(text);
  }

  /** Per-frame real-time update. */
  update(dt: number): void {
    if (this.shownCash !== this.cash) {
      this.shownCash = rollCashStep(this.shownCash, this.cash, dt);
      this.writeCash();
    }
    if (this.bannerLeft > 0 && (this.bannerLeft -= dt) <= 0) {
      this.bannerEl.hidden = true;
    }
  }

  /** Current displayed cash (rounded), exposed for tests. */
  get displayedCash(): number {
    return Math.round(this.shownCash);
  }

  /** Whether a banner is currently held for release after WASTED/BUSTED. */
  get hasHeldBanner(): boolean {
    return this.heldBanner !== null;
  }

  /** Whether the banner is currently visible. */
  get bannerVisible(): boolean {
    return !this.bannerEl.hidden;
  }

  private writeCash(): void {
    const n = Math.round(this.shownCash);
    if (n === this.shownCashText) return;
    this.shownCashText = n;
    this.cashNum.textContent = `$${fmtCash(n)}`;
  }

  private setUrgent(on: boolean): void {
    if (on === this.timerUrgent) return;
    this.timerUrgent = on;
    this.timerEl.classList.toggle('urgent', on);
  }
}
