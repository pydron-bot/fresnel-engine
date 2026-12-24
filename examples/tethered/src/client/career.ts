import { keepOriginal } from '../../../../src/core/storage.ts';
import type { World } from '../sim/world.ts';
type Result = {
  name: string;
  team: number;
  kills: number;
  deaths: number;
  outcome: 'Victory' | 'Draw' | 'Defeat';
  xp: number;
};
type RecordBook = {
  xp: number;
  sorties: number;
  wins: number;
  kills: number;
  sectors: Record<string, number>;
  recent: Result[];
};
const empty = (): RecordBook => ({
  xp: 0,
  sorties: 0,
  wins: 0,
  kills: 0,
  sectors: Object.create(null),
  recent: [],
});
const key = 'tethered.flight.1';
const ranks = ['Recruit', 'Pilot', 'Specialist', 'Vanguard', 'Commander', 'Ace'];
export function rank(xp: number) {
  const grade = Math.min(ranks.length - 1, Math.floor(xp / 1000));
  return { name: ranks[grade], next: ranks[grade + 1], progress: xp % 1000 };
}
const count = (x: unknown) => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
export const readBook = (data: string | null): RecordBook => parseBook(data) ?? empty();
/** The stored record, or null when there is something this version can't read. */
function parseBook(data: string | null): RecordBook | null {
  if (!data) return empty();
  try {
    const b = JSON.parse(data);
    if (![b.xp, b.sorties, b.kills, b.wins].every(count) || b.wins > b.sorties || !Array.isArray(b.recent))
      return null;
    const sectors = empty().sectors;
    for (const [id, score] of Object.entries(b.sectors))
      if (typeof score === 'number' && Number.isInteger(score) && Math.abs(score) <= 3) sectors[id] = score;
    const recent = b.recent
      .slice(0, 6)
      .filter(
        (r: Result) =>
          r &&
          typeof r.name === 'string' &&
          [r.kills, r.deaths, r.xp].every(count) &&
          ['Victory', 'Defeat', 'Draw'].includes(r.outcome),
      );
    return { ...b, sectors, recent };
  } catch {
    return null;
  }
}
export class Career {
  private recorded = new WeakSet<World>();
  book = empty();
  private storage?: Pick<Storage, 'getItem' | 'setItem'>;
  saved = false;
  /** A stored record that can't be read: kept before the first result is written over it. */
  private unread: string | null = null;
  constructor(storage?: Pick<Storage, 'getItem' | 'setItem'>) {
    try {
      this.storage = storage ?? localStorage;
      const raw = this.storage.getItem(key);
      const book = parseBook(raw);
      if (!book) this.unread = raw;
      this.book = book ?? empty();
      this.saved = true;
    } catch {}
  }
  record(world: World, human: number) {
    const p = world.players[human];
    if (!world.over || this.recorded.has(world) || !p || world.map.practice || p.bot) return;
    this.recorded.add(world);
    const b = this.book;
    const win = world.winner === p.team,
      draw = world.winner < 0;
    const id = world.map.id;
    const before = b.sectors[id] ?? 0;
    const sign = world.winner === 0 ? 1 : -1;
    const after = draw ? before : Math.max(-3, Math.min(3, before + sign));
    const captured = win && before !== after && Math.abs(after) === 3;
    const xp = 60 + Math.min(40, p.kills) * 10 + (win ? 100 : draw ? 40 : 0) + (captured ? 150 : 0);
    b.xp += xp;
    b.sorties++;
    b.wins += Number(win);
    b.kills += p.kills;
    b.sectors[id] = after;
    const result: Result = {
      name: world.map.name,
      team: p.team,
      kills: p.kills,
      deaths: p.deaths,
      xp,
      outcome: win ? 'Victory' : draw ? 'Draw' : 'Defeat',
    };
    b.recent.unshift(result);
    b.recent.length = Math.min(b.recent.length, 6);
    try {
      if (this.storage && this.unread !== null) keepOriginal(this.storage, key, this.unread);
      this.unread = null;
      this.storage?.setItem(key, JSON.stringify(b));
      this.saved = !!this.storage;
    } catch {
      this.saved = false;
    }
    return result;
  }
  sector(id: string) {
    const n = this.book.sectors[id] ?? 0;
    return n === 0
      ? 'Contested'
      : (n > 0 ? 'Local 9' : 'Cassius Ore') + (Math.abs(n) === 3 ? ' controlled' : ' · ' + Math.abs(n) + '/3');
  }
  draw(root: HTMLElement, maps: Record<string, { name: string }>) {
    const b = this.book,
      level = rank(b.xp);
    root.replaceChildren();
    function row(a: string, c: string) {
      const line = document.createElement('div'),
        value = document.createElement('strong');
      line.className = 'career-row';
      value.textContent = c;
      line.append(a, value);
      root.append(line);
    }
    function text(t: string) {
      const line = document.createElement('p');
      line.textContent = t;
      root.append(line);
    }
    row(level.name, b.xp + ' XP');
    const gauge = document.createElement('progress');
    gauge.max = 1000;
    gauge.value = level.next ? level.progress : 1000;
    gauge.setAttribute('aria-label', 'Rank progress');
    root.append(gauge);
    text(
      (level.next ? 1000 - level.progress + ' XP to ' + level.next : 'Maximum rank') +
        ' · ' +
        (this.saved ? 'Saved on this device' : 'Session only'),
    );
    row(b.sorties + (b.sorties===1?' match · ':' matches · ') + b.wins + ' won', b.kills + ' eliminations');
    text(
      'Finish a match to earn 60 XP, plus 10 per elimination up to 40. A win earns 100 more, a draw earns 40. Win three steps of control to capture a sector for a 150 XP bonus.',
    );
    for (const [id, m] of Object.entries(maps)) row(m.name, this.sector(id));
    if (b.recent.length) text('Recent missions');
    for (const r of b.recent) row(r.name + ' · ' + r.outcome, r.kills + ' / ' + r.deaths + ' · +' + r.xp + ' XP');
  }
}
