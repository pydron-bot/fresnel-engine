/**
 * `examples/curbside-city/story/curbsideProgression.ts` — 1:1 port of Curbside's CRED, perks,
 * hospital bill ($200), bust fine ($1,500 cap), and BustMeter arrest timing.
 */

export type PerkId = 'tough' | 'vest' | 'bodywork' | 'nitro' | 'slippery' | 'ghost' | 'hustler' | 'banker';

export interface PerkDef {
  id: PerkId;
  group: 'SURVIVE' | 'WHEELS' | 'HEAT' | 'MONEY';
  name: string;
  says(rank: number): string;
}

export const PERK_RANKS = 4;
export const MAXED_LEVEL_CASH = 500;
export const HOSPITAL_BILL = 200;
export const BUST_FINE_CAP = 1500;
export const BUST_FINE_SHARE = 0.25;

export const PER_RANK = {
  tough: 15,
  vest: 25,
  bodywork: 0.1,
  nitro: 0.15,
  slippery: 0.15,
  ghost: 0.08,
  hustler: 0.2,
  banker: 0.1,
} as const satisfies Record<PerkId, number>;

const pct = (share: number) => `${Math.round(share * 100)}%`;

export const PERKS: readonly PerkDef[] = [
  { id: 'tough', group: 'SURVIVE', name: 'TOUGH', says: (r) => `+${PER_RANK.tough * r} MAX HEALTH` },
  { id: 'vest', group: 'SURVIVE', name: 'KEVLAR', says: (r) => `START EVERY LIFE WITH ${PER_RANK.vest * r} ARMOUR` },
  { id: 'bodywork', group: 'WHEELS', name: 'BODYWORK', says: (r) => `YOUR CAR TAKES ${pct(PER_RANK.bodywork * r)} LESS DAMAGE` },
  { id: 'nitro', group: 'WHEELS', name: 'NITRO JUNKIE', says: (r) => `NITRO FILLS ${pct(PER_RANK.nitro * r)} FASTER` },
  { id: 'slippery', group: 'HEAT', name: 'SLIPPERY', says: (r) => `COPS TAKE ${pct(PER_RANK.slippery * r)} LONGER TO CUFF YOU` },
  { id: 'ghost', group: 'HEAT', name: 'GHOST', says: (r) => `STARS FADE ${pct(PER_RANK.ghost * r)} SOONER` },
  { id: 'hustler', group: 'MONEY', name: 'HUSTLER', says: (r) => `HOSPITAL BILLS AND FINES ${pct(PER_RANK.hustler * r)} LESS` },
  { id: 'banker', group: 'MONEY', name: 'BANKER', says: (r) => `BANKED CHAINS PAY ${pct(PER_RANK.banker * r)} MORE` },
];

export const PERK_IDS: readonly PerkId[] = PERKS.map((p) => p.id);

export interface LifeSummary {
  points: number;
  seconds: number;
  peakStars: number;
  cash: number;
}

export interface CredSave {
  total: number;
  picked: number;
  perks: Partial<Record<PerkId, number>>;
}

export function defaultCred(): CredSave {
  return { total: 0, picked: 0, perks: {} };
}

export function credForLife(l: LifeSummary): number {
  const s = Math.max(0, Math.min(5, Math.floor(l.peakStars)));
  const raw = Math.max(0, l.points) / 400 + Math.max(0, l.seconds) / 6 + Math.max(0, l.cash) / 50 + (5 * s * (s + 1)) / 2;
  return Number.isFinite(raw) ? Math.round(raw) : 0;
}

export function levelCost(n: number): number {
  return 100 + 50 * (Math.max(1, Math.floor(n)) - 1);
}

export function levelFor(total: number): { level: number; into: number; need: number } {
  let level = 0;
  let left = Math.max(0, Math.floor(total));
  while (left >= levelCost(level + 1)) {
    left -= levelCost(level + 1);
    level++;
  }
  return { level, into: left, need: levelCost(level + 1) };
}

export function rankOf(c: CredSave, id: PerkId): number {
  return Math.max(0, Math.min(PERK_RANKS, Math.floor(c.perks[id] ?? 0)));
}

export function pendingLevels(c: CredSave): number {
  return Math.max(0, levelFor(c.total).level - c.picked);
}

function mulberry32(seed: number): () => number {
  let s = seed | 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function offerFor(c: CredSave, count = 3): PerkId[] {
  const open = PERK_IDS.filter((id) => rankOf(c, id) < PERK_RANKS);
  const rand = mulberry32(Math.imul(c.picked + 1, 0x9e3779b1));
  for (let i = open.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [open[i], open[j]] = [open[j], open[i]];
  }
  return open.slice(0, count);
}

export function pickPerk(c: CredSave, id: PerkId): boolean {
  if (pendingLevels(c) <= 0 || rankOf(c, id) >= PERK_RANKS || !PERK_IDS.includes(id)) return false;
  c.perks[id] = rankOf(c, id) + 1;
  c.picked++;
  return true;
}

export function cashInMaxed(c: CredSave): number {
  if (pendingLevels(c) <= 0 || offerFor(c).length > 0) return 0;
  c.picked++;
  return MAXED_LEVEL_CASH;
}

export interface PerkEffects {
  maxHealth: number;
  armour: number;
  carDamage: number;
  nitroFill: number;
  grabTime: number;
  evadeTime: number;
  bills: number;
  bank: number;
}

export const NEUTRAL_PERKS: Readonly<PerkEffects> = Object.freeze({
  maxHealth: 0,
  armour: 0,
  carDamage: 1,
  nitroFill: 1,
  grabTime: 1,
  evadeTime: 1,
  bills: 1,
  bank: 1,
});

export function perkEffects(c: CredSave, out: PerkEffects = { ...NEUTRAL_PERKS }): PerkEffects {
  const r = (id: PerkId) => rankOf(c, id);
  out.maxHealth = PER_RANK.tough * r('tough');
  out.armour = PER_RANK.vest * r('vest');
  out.carDamage = 1 - PER_RANK.bodywork * r('bodywork');
  out.nitroFill = 1 + PER_RANK.nitro * r('nitro');
  out.grabTime = 1 + PER_RANK.slippery * r('slippery');
  out.evadeTime = 1 - PER_RANK.ghost * r('ghost');
  out.bills = 1 - PER_RANK.hustler * r('hustler');
  out.bank = 1 + PER_RANK.banker * r('banker');
  return out;
}

export function sanitiseCred(v: unknown): CredSave {
  const c = defaultCred();
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return c;
  const o = v as Record<string, unknown>;
  const whole = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);
  // What a newer version added comes along, so playing this one doesn't lose it.
  for (const [k, x] of Object.entries(o)) if (!(k in c)) (c as unknown as Record<string, unknown>)[k] = x;
  c.total = whole(o.total);
  const perks = o.perks;
  let ranks = 0;
  if (typeof perks === 'object' && perks !== null && !Array.isArray(perks)) {
    for (const id of PERK_IDS) {
      const r = Math.min(PERK_RANKS, whole((perks as Record<string, unknown>)[id]));
      if (r > 0) c.perks[id] = r;
      ranks += r;
    }
    for (const [id, r] of Object.entries(perks))
      if (!(PERK_IDS as readonly string[]).includes(id) && whole(r) > 0) (c.perks as Record<string, number>)[id] = whole(r);
  }
  c.picked = Math.min(levelFor(c.total).level, Math.max(ranks, whole(o.picked)));
  return c;
}

/** 1:1 hospital bill ($200 cap, or whatever cash you hold). */
export function hospitalBill(cash: number): number {
  return Math.min(Math.max(0, cash), HOSPITAL_BILL);
}

/** 1:1 arrest fine (25% of cash, capped at $1,500). */
export function bustFine(cash: number): number {
  return Math.min(BUST_FINE_CAP, Math.round(Math.max(0, cash) * BUST_FINE_SHARE));
}

/** Apply HUSTLER perk discount to hospital bill or bust fine. */
export function computeLifeLostBill(cash: number, busted: boolean, billsMultiplier = 1): number {
  const base = busted ? bustFine(cash) : hospitalBill(cash);
  return Math.min(Math.max(0, cash), Math.round(base * billsMultiplier));
}

// ---- 1:1 Arrest / BustMeter (`systems/arrest.ts`)
export const GRAB_RANGE = 1.3;
export const GRAB_SECONDS = 1;
export const STUNNED_GRAB_SECONDS = 0.5;
export const SLOW_ON_FOOT = 2.8;
export const BOXED_SPEED = 1;
export const BOXED_SECONDS = 2;
export const DOOR_RANGE = 1.6;
const ESCAPE_RATE = 1.2;

export interface ArrestSituation {
  stars: number;
  onFoot: boolean;
  speed: number;
  stunned: boolean;
  copDistance: number;
  copCarTouching: boolean;
  copAtDoor: boolean;
}

export class StoryBustMeter {
  progress = 0;
  slow = 1;

  step(dt: number, s: ArrestSituation): boolean {
    const seconds = this.grabSeconds(s);
    if (seconds <= 0) {
      this.progress = Math.max(0, this.progress - ESCAPE_RATE * dt);
      return false;
    }
    this.progress += dt / (seconds * this.slow);
    if (this.progress < 1) return false;
    this.progress = 0;
    return true;
  }

  reset(): void {
    this.progress = 0;
  }

  private grabSeconds(s: ArrestSituation): number {
    if (s.stars <= 0) return 0;
    if (s.onFoot) {
      if (s.copDistance > GRAB_RANGE) return 0;
      if (s.stunned) return STUNNED_GRAB_SECONDS;
      return s.speed < SLOW_ON_FOOT ? GRAB_SECONDS : 0;
    }
    if (s.speed >= BOXED_SPEED) return 0;
    return s.copCarTouching || s.copAtDoor ? BOXED_SECONDS : 0;
  }
}
