/** A row of choices at the bottom of a feature page, a short hint above it, and a dark veil to change scenes behind. */
import './moments.css';

export interface Moment {
  id: string;
  label: string;
}

export interface Moments {
  /** Mark one choice as the one shown. */
  mark(id: string): void;
  /** Fade the hint away (it goes by itself after a while). */
  hush(): void;
  /** Darken the picture, do the work, show it again. */
  behindVeil(work: () => void | Promise<void>): Promise<void>;
}

export function moments(list: readonly Moment[], hint: string, pick: (id: string) => void): Moments {
  const row = document.createElement('div'),
    say = document.createElement('div'),
    veil = document.createElement('div');
  row.className = 'moments';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'What to show');
  say.className = 'moments-hint';
  say.textContent = hint;
  veil.className = 'moments-veil';
  const buttons = new Map<string, HTMLButtonElement>();
  for (const { id, label } of list) {
    const b = document.createElement('button');
    b.textContent = label;
    b.setAttribute('aria-pressed', 'false');
    b.onclick = () => pick(id);
    buttons.set(id, b);
    row.append(b);
  }
  document.body.append(veil, say, row);
  const hush = () => say.classList.add('gone');
  setTimeout(hush, 9000);
  let turn = 0;
  return {
    mark(id) {
      for (const [key, b] of buttons) b.setAttribute('aria-pressed', String(key === id));
    },
    hush,
    async behindVeil(work) {
      const mine = ++turn;
      veil.classList.add('on');
      await new Promise((r) => setTimeout(r, 300));
      if (mine !== turn) return;
      await work();
      await new Promise((r) => setTimeout(r, 120));
      if (mine === turn) veil.classList.remove('on');
    },
  };
}

/** A lost GPU: start again with the same address. If that happened a moment ago already, ask first instead of looping. */
export function startAgain(slug: string): void {
  const key = `${slug}-again`, before = Number(sessionStorage.getItem(key) ?? 0), now = Date.now();
  if (now - before > 20_000) {
    sessionStorage.setItem(key, String(now));
    location.reload();
    return;
  }
  if (document.querySelector('.moments-again')) return;
  const button = document.createElement('button');
  button.className = 'moments-again';
  button.textContent = 'The graphics card stopped. Start again';
  button.onclick = () => location.reload();
  document.body.append(button);
}
