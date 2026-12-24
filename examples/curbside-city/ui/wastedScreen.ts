/**
 * `examples/curbside-city/ui/wastedScreen.ts` — 1:1 port of Curbside's `src/ui/wastedScreen.ts`
 * (red WASTED / police-blue BUSTED overlay with stats, cash bill, CRED level bar, and timer).
 */
import './wasted.css';

export interface WastedRunStats {
  timeAlive: number;
  knockouts: number;
  carsWrecked: number;
}

export interface WastedSummary {
  variant?: 'wasted' | 'busted';
  fine?: number;
  score: number;
  best: number;
  newBest: boolean;
  stats: WastedRunStats;
  respawnIn: number;
}

function fmt(n: number): string {
  return Math.round(n).toLocaleString();
}

export function formatRunDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export class CurbsideWastedScreen {
  readonly el: HTMLElement;
  private readonly rows: Record<'score' | 'best' | 'time' | 'kos' | 'wrecks' | 'fine' | 'bill', HTMLElement>;
  private readonly billLabel: HTMLElement;
  private readonly title: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly badge: HTMLElement;
  private readonly credBox: HTMLElement;
  private readonly credGain: HTMLElement;
  private readonly credLevel: HTMLElement;
  private readonly credBar: HTMLElement;
  private readonly levelUp: HTMLElement;

  constructor(root: HTMLElement) {
    const el = document.createElement('div');
    el.id = 'wasted';
    el.hidden = true;
    el.innerHTML = `
      <div class="wasted-slash"></div>
      <div class="wasted-title" data-text="Wasted">Wasted</div>
      <div class="wasted-stats">
        <div class="ws-row ws-score"><span>Score</span><b data-k="score"></b><em class="ws-badge">New best</em></div>
        <div class="ws-row"><span>Best</span><b data-k="best"></b></div>
        <div class="ws-row"><span>Time alive</span><b data-k="time"></b></div>
        <div class="ws-row"><span>Knockouts</span><b data-k="kos"></b></div>
        <div class="ws-row"><span>Cars wrecked</span><b data-k="wrecks"></b></div>
        <div class="ws-row ws-fine" hidden><span>Points lost</span><b data-k="fine"></b></div>
        <div class="ws-row ws-bill" hidden><span></span><b data-k="bill"></b></div>
        <div class="ws-cred" hidden>
          <div class="ws-row"><span>Cred</span><b data-k="cred"></b><em class="ws-badge ws-lvlup">Level up</em></div>
          <div class="ws-level"><small data-k="lvl"></small><span class="ws-bar"><i></i></span></div>
        </div>
      </div>
      <div class="wasted-timer"><i></i></div>`;
    root.append(el);
    this.el = el;
    const k = (key: string) => el.querySelector<HTMLElement>(`[data-k="${key}"]`)!;
    this.rows = { score: k('score'), best: k('best'), time: k('time'), kos: k('kos'), wrecks: k('wrecks'), fine: k('fine'), bill: k('bill') };
    this.billLabel = el.querySelector('.ws-bill > span')!;
    this.title = el.querySelector('.wasted-title')!;
    this.bar = el.querySelector('.wasted-timer > i')!;
    this.badge = el.querySelector('.ws-badge')!;
    this.credBox = el.querySelector('.ws-cred')!;
    this.credGain = k('cred');
    this.credLevel = k('lvl');
    this.credBar = el.querySelector('.ws-bar > i')!;
    this.levelUp = el.querySelector('.ws-lvlup')!;
  }

  get visible(): boolean {
    return !this.el.hidden;
  }

  show(s: WastedSummary): void {
    const busted = s.variant === 'busted';
    const title = busted ? 'Busted' : 'Wasted';
    this.title.textContent = title;
    this.title.dataset.text = title;
    this.el.classList.toggle('busted', busted);
    this.rows.fine.textContent = `−${fmt(s.fine ?? 0)}`;
    this.rows.fine.parentElement!.hidden = !busted || !s.fine;
    this.rows.score.textContent = fmt(s.score);
    this.rows.best.textContent = fmt(s.best);
    this.rows.time.textContent = formatRunDuration(s.stats.timeAlive);
    this.rows.kos.textContent = String(s.stats.knockouts);
    this.rows.wrecks.textContent = String(s.stats.carsWrecked);
    this.badge.hidden = !s.newBest;
    this.bar.style.animationDuration = `${s.respawnIn}s`;
    this.el.hidden = true;
    void this.el.offsetWidth;
    this.el.hidden = false;
  }

  bill(label: string, amount: number): void {
    this.billLabel.textContent = label;
    this.rows.bill.textContent = `−$${fmt(amount)}`;
    this.rows.bill.parentElement!.hidden = amount <= 0;
  }

  cred(gained: number, level: number, into: number, need: number, levelUp: boolean): void {
    this.credGain.textContent = `+${fmt(gained)}`;
    this.credLevel.textContent = `Level ${level}`;
    this.credBar.style.setProperty('--fill', String(Math.max(0, Math.min(1, into / Math.max(1, need)))));
    this.levelUp.hidden = !levelUp;
    this.credBox.hidden = false;
  }

  hide(): void {
    this.el.hidden = true;
    this.rows.bill.parentElement!.hidden = true;
    this.credBox.hidden = true;
  }
}
