import { keepOriginal } from '../../../../src/core/storage.ts';
import type { World } from '../sim/world.ts';
import { ROLES } from '../sim/roles.ts';
import {
  advanceOrders,
  CERTIFICATIONS,
  certPointsFromXp,
  claimDailyOrder,
  dailyOrders,
  emptyMastery,
  freshOrderProgress,
  masteryRank,
  todayDateKey,
  topEntry,
  type IdentityMode,
  type MasteryData,
  type OrderProgress,
} from '../sim/progression.ts';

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
  identity: IdentityMode;
  cloudCallsign?: string;
  cpSpent: number;
  bonusCp: number;
  certs: string[];
  equipped: Record<string, string>;
  mastery: MasteryData;
  orders: OrderProgress;
};

const empty = (): RecordBook => ({
  xp: 0,
  sorties: 0,
  wins: 0,
  kills: 0,
  sectors: Object.create(null),
  recent: [],
  identity: 'guest',
  cpSpent: 0,
  bonusCp: 0,
  certs: [],
  equipped: Object.create(null),
  mastery: emptyMastery(),
  orders: freshOrderProgress(),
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
    for (const [id, score] of Object.entries(b.sectors ?? {}))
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
    const identity: IdentityMode = b.identity === 'cloud' ? 'cloud' : 'guest';
    const certs = Array.isArray(b.certs) ? b.certs.filter((c: unknown) => typeof c === 'string') : [];
    const equipped: Record<string, string> = Object.create(null);
    if (b.equipped && typeof b.equipped === 'object') {
      for (const [slot, val] of Object.entries(b.equipped)) if (typeof val === 'string') equipped[slot] = val;
    }
    const mastery = emptyMastery();
    if (b.mastery && typeof b.mastery === 'object') {
      for (const k of ['weapons', 'roles', 'vehicles'] as const) {
        if (b.mastery[k] && typeof b.mastery[k] === 'object') {
          for (const [n, v] of Object.entries(b.mastery[k])) if (count(v)) mastery[k][n] = v as number;
        }
      }
      if (count(b.mastery.repairs)) mastery.repairs = b.mastery.repairs;
      if (count(b.mastery.captures)) mastery.captures = b.mastery.captures;
    }
    const orders =
      b.orders && typeof b.orders === 'object' && typeof b.orders.dateKey === 'string'
        ? {
            dateKey: b.orders.dateKey,
            counts: { ...(b.orders.counts ?? {}) },
            claimed: Array.isArray(b.orders.claimed) ? [...b.orders.claimed] : [],
          }
        : freshOrderProgress();
    return {
      ...(b && typeof b === 'object' ? b : {}),
      xp: b.xp,
      sorties: b.sorties,
      wins: b.wins,
      kills: b.kills,
      sectors,
      recent,
      identity,
      cloudCallsign: typeof b.cloudCallsign === 'string' ? b.cloudCallsign : undefined,
      cpSpent: count(b.cpSpent) ? b.cpSpent : 0,
      bonusCp: count(b.bonusCp) ? b.bonusCp : 0,
      certs,
      equipped,
      mastery,
      orders,
    };
  } catch {
    return null;
  }
}

export class Career {
  /** Called when the certificates in use change (main.ts shows them). */
  onEquip?: () => void;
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

  private persist(): void {
    try {
      if (this.storage && this.unread !== null) keepOriginal(this.storage, key, this.unread);
      this.unread = null;
      this.storage?.setItem(key, JSON.stringify(this.book));
      this.saved = !!this.storage;
    } catch {
      this.saved = false;
    }
  }

  get certPoints(): number {
    return certPointsFromXp(this.book.xp, this.book.cpSpent, this.book.bonusCp);
  }

  setIdentity(mode: IdentityMode, callsign?: string): void {
    this.book.identity = mode;
    this.book.cloudCallsign = mode === 'cloud' ? callsign : undefined;
    this.persist();
  }

  awardXp(amount: number): void {
    if (amount <= 0) return;
    this.book.xp += Math.round(amount);
    this.persist();
  }

  unlockCert(id: string): boolean {
    const def = CERTIFICATIONS.find((c) => c.id === id);
    if (!def || this.book.certs.includes(id) || this.certPoints < def.cost) return false;
    this.book.cpSpent += def.cost;
    this.book.certs.push(id);
    this.book.equipped[def.slot] = id;
    this.persist();
    this.onEquip?.();
    return true;
  }

  equipCert(id: string): boolean {
    const def = CERTIFICATIONS.find((c) => c.id === id);
    if (!def || !this.book.certs.includes(id)) return false;
    this.book.equipped[def.slot] = id;
    this.persist();
    this.onEquip?.();
    return true;
  }

  claimOrder(id: string): boolean {
    const res = claimDailyOrder(this.book.orders, id, todayDateKey());
    if (!res) return false;
    this.book.orders = res.progress;
    this.book.xp += res.rewardXp;
    this.book.bonusCp += res.rewardCp;
    this.persist();
    return true;
  }

  record(world: World, human: number, extra: { repairs?: number; captures?: number } = {}) {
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
    const baseXp = 60 + Math.min(40, p.kills) * 10 + (win ? 100 : draw ? 40 : 0) + (captured ? 150 : 0);

    // Update role/weapon/vehicle mastery & daily orders. A repair is 100 health given back.
    const did = world.stats?.of(human);
    const repairs = extra.repairs ?? Math.floor((did?.repaired ?? 0) / 100);
    const captures = extra.captures ?? Math.max(did?.captures ?? 0, Number(did?.contested ?? false), Number(captured));
    const roleKey = ROLES[p.role]?.name ?? 'Assault';
    b.mastery.roles[roleKey] = (b.mastery.roles[roleKey] ?? 0) + 1;
    b.mastery.repairs += repairs;
    b.mastery.captures += captures;
    const weapKey = p.weapon >= 0 ? String(p.weapon) : 'primary';
    b.mastery.weapons[weapKey] = (b.mastery.weapons[weapKey] ?? 0) + p.kills;

    const ord = advanceOrders(
      b.orders,
      {
        kills: p.kills,
        wins: win ? 1 : 0,
        sorties: 1,
        // "…or capture assist": either will do.
        repairs: repairs + captures,
        captures,
      },
      todayDateKey(),
      false,
    );
    b.orders = ord.progress;
    const xp = baseXp;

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
    this.persist();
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
    const idLabel = b.identity === 'cloud' && b.cloudCallsign ? `Cloud Pilot · ${b.cloudCallsign}` : 'Guest Pilot (Local)';
    row(`${level.name} · ${idLabel}`, `${b.xp} XP · ${this.certPoints} CP`);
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
    row(b.sorties + (b.sorties === 1 ? ' match · ' : ' matches · ') + b.wins + ' won', b.kills + ' eliminations');

    // Mastery summary.
    const topRole = topEntry(b.mastery.roles);
    const topWeap = topEntry(b.mastery.weapons);
    if (topRole || topWeap) {
      const rRank = topRole ? masteryRank(topRole.count).tier : 'Unranked';
      row(`Top role: ${topRole ? topRole.key : '—'} (${rRank})`, `Repairs ${b.mastery.repairs} · Caps ${b.mastery.captures}`);
    }

    // Daily front-line orders.
    const date = todayDateKey();
    const orders = dailyOrders(date);
    text(`Daily front-line orders (${date})`);
    for (const ord of orders) {
      const val = b.orders.dateKey === date ? (b.orders.counts[ord.id] ?? 0) : 0;
      const claimed = b.orders.dateKey === date && b.orders.claimed.includes(ord.id);
      const ready = !claimed && val >= ord.target;
      if (ready) {
        const line = document.createElement('div');
        line.className = 'career-row';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cert-btn on';
        btn.textContent = `Claim +${ord.rewardXp} XP, ${ord.rewardCp} CP`;
        btn.onclick = () => {
          this.claimOrder(ord.id);
          this.draw(root, maps);
        };
        line.append(`★ ${ord.label}`, btn);
        root.append(line);
      } else {
        row(`${claimed ? '✓ ' : ''}${ord.label}`, `${Math.min(val, ord.target)}/${ord.target} (+${ord.rewardXp} XP, ${ord.rewardCp} CP)`);
      }
    }

    // Non-P2W certifications / cosmetics.
    text(`Certifications & cosmetics (${this.certPoints} CP available)`);
    const certWrap = document.createElement('div');
    certWrap.className = 'cert-list';
    for (const c of CERTIFICATIONS) {
      const owned = b.certs.includes(c.id);
      const eq = b.equipped[c.slot] === c.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cert-btn${eq ? ' on' : ''}`;
      btn.textContent = eq ? `✓ ${c.name}` : owned ? `Equip ${c.name}` : `${c.name} (${c.cost} CP)`;
      btn.title = c.blurb;
      btn.disabled = !owned && this.certPoints < c.cost;
      btn.onclick = () => {
        if (owned) this.equipCert(c.id);
        else this.unlockCert(c.id);
        this.draw(root, maps);
      };
      certWrap.append(btn);
    }
    root.append(certWrap);

    text('Sector control');
    for (const [id, m] of Object.entries(maps)) row(m.name, this.sector(id));
    if (b.recent.length) text('Recent missions');
    for (const r of b.recent) row(r.name + ' · ' + r.outcome, r.kills + ' / ' + r.deaths + ' · +' + r.xp + ' XP');
  }
}
