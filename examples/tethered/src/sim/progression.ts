// Unified Pilot Identity, Weapon/Role/Vehicle Mastery, Non-P2W Certifications
// & Daily Front-Line Orders (Phase 6). Pure TypeScript (no DOM).

import { Rng } from './rng.ts';

export type IdentityMode = 'guest' | 'cloud';

export interface CertDef {
  id: string;
  name: string;
  slot: 'visor' | 'trim' | 'badge' | 'utility';
  cost: number; // Cert Points (earned at 1 CP per 250 XP)
  blurb: string;
}

export const CERTIFICATIONS: readonly CertDef[] = [
  { id: 'visor-amber', name: 'Solar Amber Visor', slot: 'visor', cost: 1, blurb: 'A warm amber glow around the edge of your view.' },
  { id: 'visor-ice', name: 'Cryo Teal Visor', slot: 'visor', cost: 1, blurb: 'A cool teal glow around the edge of your view.' },
  { id: 'trim-carbon', name: 'Carbon Slate Trim', slot: 'trim', cost: 2, blurb: 'Dark matte trim on your health and weapon readouts.' },
  { id: 'trim-hazard', name: 'Rig Hazard Stripe', slot: 'trim', cost: 2, blurb: 'Hazard chevrons on your health readout.' },
  { id: 'badge-wing', name: 'Kestrel Ace Patch', slot: 'badge', cost: 2, blurb: 'Pilot wings next to your name on the scoreboard.' },
  { id: 'util-radar', name: 'Bastion Radar Tag', slot: 'utility', cost: 3, blurb: 'Names your side\'s deployed Bastions on the small map.' },
];

export interface DailyOrder {
  id: string;
  kind: 'kills' | 'wins' | 'sorties' | 'repairs' | 'captures';
  label: string;
  target: number;
  rewardXp: number;
  rewardCp: number;
}

export interface OrderProgress {
  dateKey: string;
  counts: Record<string, number>;
  claimed: string[];
}

export function todayDateKey(now = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;
}

/** Deterministic daily front-line orders seeded by YYYY-MM-DD. */
export function dailyOrders(dateKey = todayDateKey()): DailyOrder[] {
  let seed = 0;
  for (let i = 0; i < dateKey.length; i++) seed = (seed * 31 + dateKey.charCodeAt(i)) | 0;
  const rng = new Rng(Math.abs(seed) || 17);
  const pools: DailyOrder[][] = [
    [
      { id: 'kills-10', kind: 'kills', label: 'Sever 10 enemy links', target: 10, rewardXp: 180, rewardCp: 1 },
      { id: 'kills-20', kind: 'kills', label: 'Sever 20 enemy links', target: 20, rewardXp: 300, rewardCp: 2 },
    ],
    [
      { id: 'win-1', kind: 'wins', label: 'Win 1 sector sortie', target: 1, rewardXp: 200, rewardCp: 1 },
      { id: 'sortie-2', kind: 'sorties', label: 'Complete 2 sorties', target: 2, rewardXp: 220, rewardCp: 1 },
    ],
    [
      { id: 'rep-1', kind: 'repairs', label: 'Complete 1 field repair or capture assist', target: 1, rewardXp: 160, rewardCp: 1 },
      { id: 'cap-1', kind: 'captures', label: 'Contest or capture a sector objective', target: 1, rewardXp: 190, rewardCp: 1 },
    ],
  ];
  return pools.map((pool) => pool[rng.int(pool.length)]);
}

export interface MasteryData {
  weapons: Record<string, number>;
  roles: Record<string, number>;
  vehicles: Record<string, number>;
  repairs: number;
  captures: number;
}

export const emptyMastery = (): MasteryData => ({
  weapons: Object.create(null),
  roles: Object.create(null),
  vehicles: Object.create(null),
  repairs: 0,
  captures: 0,
});

export function freshOrderProgress(dateKey = todayDateKey()): OrderProgress {
  return { dateKey, counts: Object.create(null), claimed: [] };
}

/** Points left: one per 250 XP, plus those from orders, less every one spent. */
export function certPointsFromXp(xp: number, spent: number, bonus = 0): number {
  return Math.max(0, Math.floor(Math.max(0, xp) / 250) + Math.max(0, bonus) - Math.max(0, spent));
}

export function topEntry(map: Record<string, number>): { key: string; count: number } | null {
  let best: { key: string; count: number } | null = null;
  for (const [key, count] of Object.entries(map)) {
    if (count > 0 && (!best || count > best.count)) best = { key, count };
  }
  return best;
}

export function masteryRank(count: number): { tier: string; next: number | null } {
  if (count >= 100) return { tier: 'Master', next: null };
  if (count >= 40) return { tier: 'Veteran', next: 100 };
  if (count >= 15) return { tier: 'Qualified', next: 40 };
  if (count >= 1) return { tier: 'Recruit', next: 15 };
  return { tier: 'Unranked', next: 1 };
}

/** Update order counts after a match. When `autoClaim` is true, newly met orders are claimed and return bonus rewards. */
export function advanceOrders(
  progress: OrderProgress,
  delta: { kills?: number; wins?: number; sorties?: number; repairs?: number; captures?: number },
  dateKey = todayDateKey(),
  autoClaim = true,
): { progress: OrderProgress; bonusXp: number; bonusCp: number; completed: string[] } {
  const next: OrderProgress =
    progress.dateKey === dateKey
      ? { dateKey, counts: { ...progress.counts }, claimed: [...progress.claimed] }
      : freshOrderProgress(dateKey);
  const orders = dailyOrders(dateKey);
  let bonusXp = 0;
  let bonusCp = 0;
  const completed: string[] = [];
  for (const ord of orders) {
    const add = delta[ord.kind] ?? 0;
    const prev = next.counts[ord.id] ?? 0;
    const val = prev + add;
    next.counts[ord.id] = val;
    if (val >= ord.target && !next.claimed.includes(ord.id)) {
      completed.push(ord.label);
      if (autoClaim) {
        next.claimed.push(ord.id);
        bonusXp += ord.rewardXp;
        bonusCp += ord.rewardCp;
      }
    }
  }
  return { progress: next, bonusXp, bonusCp, completed };
}

/** Claim a completed daily order reward once; returns awarded XP/CP or null if unavailable. */
export function claimDailyOrder(
  progress: OrderProgress,
  orderId: string,
  dateKey = todayDateKey(),
): { progress: OrderProgress; rewardXp: number; rewardCp: number } | null {
  if (progress.dateKey !== dateKey || progress.claimed.includes(orderId)) return null;
  const ord = dailyOrders(dateKey).find((o) => o.id === orderId);
  if (!ord || (progress.counts[orderId] ?? 0) < ord.target) return null;
  return {
    progress: { dateKey, counts: { ...progress.counts }, claimed: [...progress.claimed, orderId] },
    rewardXp: ord.rewardXp,
    rewardCp: ord.rewardCp,
  };
}
