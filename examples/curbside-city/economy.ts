/**
 * Curbside Dual Economy, CRED Perks, Safehouse Shop, Hot-Car Exports, Mayhem Stamps & 100% Completion
 * (`examples/curbside-city/economy.ts`) — 1:1 pure-logic port for Fresnel Engine (`v3.9.0`).
 */

export type VehicleArchetype =
  | 'compact' | 'sedan' | 'van' | 'pickup' | 'taxi' | 'sports' | 'muscle' | 'limo'
  | 'police' | 'police_suv' | 'swat' | 'ambulance' | 'firetruck'
  | 'garbage_truck' | 'tow_truck' | 'ice_cream_van' | 'bus'
  | 'scooter' | 'cop_bike'
  | 'logging_truck' | 'wagon' | 'rv' | 'snowplough' | 'atv' | 'snowmobile';

export type PerkId = 'tough' | 'vest' | 'bodywork' | 'nitro' | 'slippery' | 'ghost' | 'hustler' | 'banker';

export interface PerkDef {
  id: PerkId;
  group: 'SURVIVE' | 'WHEELS' | 'HEAT' | 'MONEY';
  name: string;
  says: (rank: number) => string;
}

export const PERK_RANKS = 4;
export const MAXED_LEVEL_CASH = 500;
export const SPRAY_PRICE = 400;
export const SPRAY_PRICE_CARD = 100;
export const TOUGH_SKIN_HEALTH = 50;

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

const pct = (s: number) => `${Math.round(s * 100)}%`;

export const ALL_PERKS: readonly PerkDef[] = [
  { id: 'tough', group: 'SURVIVE', name: 'TOUGH', says: (r) => `+${PER_RANK.tough * r} MAX HEALTH` },
  { id: 'vest', group: 'SURVIVE', name: 'KEVLAR', says: (r) => `START EVERY LIFE WITH ${PER_RANK.vest * r} ARMOUR` },
  { id: 'bodywork', group: 'WHEELS', name: 'BODYWORK', says: (r) => `YOUR CAR TAKES ${pct(PER_RANK.bodywork * r)} LESS DAMAGE` },
  { id: 'nitro', group: 'WHEELS', name: 'NITRO JUNKIE', says: (r) => `NITRO FILLS ${pct(PER_RANK.nitro * r)} FASTER` },
  { id: 'slippery', group: 'HEAT', name: 'SLIPPERY', says: (r) => `COPS TAKE ${pct(PER_RANK.slippery * r)} LONGER TO CUFF YOU` },
  { id: 'ghost', group: 'HEAT', name: 'GHOST', says: (r) => `STARS FADE ${pct(PER_RANK.ghost * r)} SOONER` },
  { id: 'hustler', group: 'MONEY', name: 'HUSTLER', says: (r) => `HOSPITAL BILLS & FINES ${pct(PER_RANK.hustler * r)} LESS` },
  { id: 'banker', group: 'MONEY', name: 'BANKER', says: (r) => `BANKED CHAINS PAY ${pct(PER_RANK.banker * r)} MORE` },
];

export interface LifeSummary {
  points: number;
  seconds: number;
  peakStars: number;
  cash: number;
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

/** Live Chaos Score & Combo Chain Banking (`ScoreKeeper`). */
export class ScoreKeeper {
  score = 0;
  chainPoints = 0;
  chainMult = 1;
  chainTimer = 0;
  peakMult = 1;
  lastFeed = '';

  add(label: string, basePts: number, bumpMult = true): number {
    if (bumpMult) {
      this.chainMult = Math.min(12, this.chainMult + (this.chainTimer > 0 ? 1 : 0));
      if (this.chainMult > this.peakMult) this.peakMult = this.chainMult;
    }
    const pts = Math.round(basePts * this.chainMult);
    this.score += pts;
    this.chainPoints += pts;
    this.chainTimer = 4.6;
    this.lastFeed = `${label} +${pts}${this.chainMult > 1 ? ` ×${this.chainMult}` : ''}`;
    return pts;
  }

  /** Step decay; returns banked cash when a chain completes cleanly (`0` otherwise). */
  step(dt: number, stars: number, bankerRank: number): { bankedCash: number; bankedPts: number } {
    if (this.chainTimer <= 0) return { bankedCash: 0, bankedPts: 0 };
    this.chainTimer -= dt;
    if (this.chainTimer <= 0 && this.chainPoints > 0) {
      const starMult = 1 + Math.max(0, Math.min(5, stars)) * 0.25;
      const perkMult = 1 + bankerRank * PER_RANK.banker;
      const bankedCash = Math.max(5, Math.round((this.chainPoints / 25) * starMult * perkMult));
      const bankedPts = this.chainPoints;
      this.chainPoints = 0;
      this.chainMult = 1;
      this.chainTimer = 0;
      return { bankedCash, bankedPts };
    }
    return { bankedCash: 0, bankedPts: 0 };
  }

  /** A new life: its score starts at 0 (CRED is paid per life). */
  resetLife(): void {
    this.score = 0;
    this.peakMult = 1;
    this.dropChain();
  }

  dropChain(): void {
    this.chainPoints = 0;
    this.chainMult = 1;
    this.chainTimer = 0;
  }
}

/** All 13 Original Safehouse Shop Items. */
export type ShopItemKind = 'upgrade' | 'ammo' | 'armour';

export interface ShopItem {
  id: string;
  kind: ShopItemKind;
  name: string;
  blurb: string;
  price: number;
  weapon?: string;
  ammoAmount?: number;
  after?: string;
}

export const SHOP_ITEMS: readonly ShopItem[] = [
  { id: 'armour', kind: 'upgrade', name: 'TOUGH SKIN', blurb: `+${TOUGH_SKIN_HEALTH} max health, every life`, price: 3000 },
  { id: 'spraycard', kind: 'upgrade', name: "PAY 'N' SPRAY CARD", blurb: `Resprays cost $${SPRAY_PRICE_CARD} instead of $${SPRAY_PRICE}`, price: 1500 },
  { id: 'scanner', kind: 'upgrade', name: 'PACKAGE SCANNER', blurb: 'Hidden packages show on radar & map', price: 2000 },
  { id: 'vest', kind: 'armour', name: 'BODY ARMOUR', blurb: 'Full Kevlar vest (100 armour)', price: 600 },
  { id: 'ammo-pistol', kind: 'ammo', name: 'PISTOL ROUNDS', blurb: '+24 rounds', price: 150, weapon: 'pistol', ammoAmount: 24 },
  { id: 'ammo-smg', kind: 'ammo', name: 'SMG DRUM', blurb: '+90 rounds', price: 400, weapon: 'smg', ammoAmount: 90 },
  { id: 'ammo-shotgun', kind: 'ammo', name: 'SHOTGUN SHELLS', blurb: '+12 shells', price: 300, weapon: 'shotgun', ammoAmount: 12 },
  { id: 'ammo-grenade', kind: 'ammo', name: 'GRENADES', blurb: '+4 grenades', price: 500, weapon: 'grenade', ammoAmount: 4 },
  { id: 'ammo-horn', kind: 'ammo', name: 'AIR HORN', blurb: '+6 blasts: scatters crowd & alarms', price: 200, weapon: 'horn', ammoAmount: 6 },
  { id: 'ammo-taser', kind: 'ammo', name: 'TASER', blurb: '+4 cartridges: non-lethal drop', price: 450, weapon: 'taser', ammoAmount: 4 },
  { id: 'ammo-stinger', kind: 'ammo', name: 'STINGERS', blurb: '+2 spike strips: burst tyres behind you', price: 500, weapon: 'stinger', ammoAmount: 2 },
  { id: 'ammo-smoke', kind: 'ammo', name: 'SMOKE GRENADES', blurb: '+2 canisters: blind police pursuit', price: 600, weapon: 'smoke', ammoAmount: 2 },
  { id: 'ammo-charge', kind: 'ammo', name: 'STICKY CHARGES', blurb: '+2 remote C4 charges', price: 700, weapon: 'charge', ammoAmount: 2, after: 's5-ribbon' },
];

/** Hot-Car Exports Garage (Docks) — 8-car wanted list with archetype & colour match! */
export interface ExportOrder {
  id: string;
  archetype: VehicleArchetype;
  colour: string | null;
  label: string;
  basePrice: number;
}

export const EXPORT_LIST_BONUS = 5000;

export const CAR_NAMES: Readonly<Record<VehicleArchetype, string>> = {
  compact: 'COMPACT', sedan: 'SEDAN', van: 'VAN', pickup: 'PICKUP', taxi: 'TAXI',
  sports: 'SPORTS', muscle: 'MUSCLE CAR', limo: 'LIMO', police: 'POLICE CAR',
  police_suv: 'POLICE SUV', swat: 'SWAT TRUCK', ambulance: 'AMBULANCE', firetruck: 'FIRE TRUCK',
  garbage_truck: 'GARBAGE TRUCK', tow_truck: 'TOW TRUCK', ice_cream_van: 'ICE CREAM VAN', bus: 'BUS',
  scooter: 'SCOOTER', cop_bike: 'POLICE BIKE', logging_truck: 'LOGGING TRUCK',
  wagon: 'ESTATE', rv: 'MOTORHOME', snowplough: 'SNOWPLOUGH', atv: 'QUAD BIKE', snowmobile: 'SNOWMOBILE',
};

export const EXPORT_BASE: Readonly<Record<VehicleArchetype, number>> = {
  compact: 300, sedan: 400, van: 500, pickup: 500, taxi: 600, sports: 900, police: 1500,
  muscle: 1000, limo: 1200, police_suv: 1700, swat: 2500, ambulance: 1300, firetruck: 2000,
  garbage_truck: 800, tow_truck: 900, ice_cream_van: 700, bus: 1100, scooter: 250, cop_bike: 1400,
  logging_truck: 1600, wagon: 450, rv: 1300, snowplough: 1500, atv: 400, snowmobile: 600,
};

const COLOURS: ReadonlyArray<readonly [string, number, number, number]> = [
  ['RED', 200, 52, 43], ['BLUE', 47, 111, 192], ['WHITE', 222, 220, 212],
  ['YELLOW', 232, 185, 35], ['GREEN', 61, 122, 74], ['BLACK', 31, 35, 40],
  ['SILVER', 138, 143, 150], ['PURPLE', 122, 47, 90], ['ORANGE', 200, 106, 43],
  ['TEAL', 47, 181, 168], ['PINK', 217, 79, 138],
];

export function colourNameFromHex(hex: number): string {
  const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
  let best = 'WHITE';
  let bestD = Infinity;
  for (const [name, cr, cg, cb] of COLOURS) {
    const d = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
    if (d < bestD) { bestD = d; best = name; }
  }
  return best;
}

export function generateExportList(seed = 1): ExportOrder[] {
  const pool: [VehicleArchetype, string | null][] = [
    ['sports', 'RED'], ['taxi', null], ['muscle', 'BLUE'], ['pickup', null],
    ['van', 'WHITE'], ['police', null], ['limo', 'BLACK'], ['sedan', 'YELLOW'],
    ['compact', 'GREEN'], ['firetruck', null], ['ambulance', null], ['tow_truck', null],
  ];
  const out: ExportOrder[] = [];
  for (let i = 0; i < 8; i++) {
    const [arch, col] = pool[(seed * 3 + i) % pool.length];
    const basePrice = Math.round(EXPORT_BASE[arch] * (col ? 1.25 : 1.0));
    out.push({
      id: `${arch}-${col ?? 'any'}-${i}`,
      archetype: arch,
      colour: col,
      label: col ? `${col} ${CAR_NAMES[arch]}` : CAR_NAMES[arch],
      basePrice,
    });
  }
  return out;
}

/** Named Mayhem Stamps (12 iconic Curbside stamps). */
export interface StampDef {
  id: string;
  title: string;
  desc: string;
  bonusCash: number;
}

export const STAMPS: readonly StampDef[] = [
  { id: 'bonfire', title: 'BONFIRE NIGHT', desc: 'Set 3 vehicles ablaze with Molotovs or explosions', bonusCash: 500 },
  { id: 'parting-gift', title: 'PARTING GIFT', desc: 'Detonate a Sticky C4 on a moving vehicle', bonusCash: 450 },
  { id: 'airmail', title: 'AIRMAIL', desc: 'Clear a 45 m+ stunt ramp jump', bonusCash: 400 },
  { id: 'roadblock-buster', title: 'ROADBLOCK BUSTER', desc: 'Smash through a 3★+ police roadblock', bonusCash: 600 },
  { id: 'spike-artist', title: 'PUNCTURE SERVICE', desc: 'Blow out a pursuing cruiser with Stinger spikes', bonusCash: 400 },
  { id: 'smoke-ghost', title: 'NOW YOU SEE ME', desc: 'Vanish from police pursuit using a Smoke Grenade', bonusCash: 350 },
  { id: 'endangered-pandas', title: 'ENDANGERED PANDAS', desc: 'Wreck 3 police cruisers in one chase', bonusCash: 750 },
  { id: 'chain-reaction', title: 'DOMINO EFFECT', desc: 'Hit an ×8 Chaos Combo multiplier', bonusCash: 500 },
  { id: 'van-nicked', title: 'VAN NICKED', desc: 'Hijack a service or civic vehicle', bonusCash: 300 },
  { id: 'race-winner', title: 'CHECKERED FLAG', desc: 'Win a street checkpoint race', bonusCash: 500 },
  { id: 'collector', title: 'PACKAGE HUNTER', desc: 'Find 10 hidden packages (unlocks free Pistol)', bonusCash: 600 },
  { id: 'public-enemy', title: 'PUBLIC ENEMY #1', desc: 'Reach 5★ Helicopter Wanted Level', bonusCash: 800 },
];

/** Compute weighted 100% Completion Percentage (matches Curbside weights!). */
export function computeCompletionPct(progress: {
  jobsPassed: number; totalJobs: number;
  frenziesPassed: number; totalFrenzies: number;
  packagesFound: number; totalPackages: number;
  racesWon: number; totalRaces: number;
  exportsDone: number;
  taxiFares: number;
  chaosMedal: boolean;
}): number {
  const frac = (n: number, d: number) => (d > 0 ? Math.min(1, n / d) : 1);
  const score =
    frac(progress.jobsPassed, Math.max(1, progress.totalJobs)) * 30 +
    frac(progress.frenziesPassed, Math.max(1, progress.totalFrenzies)) * 15 +
    frac(progress.packagesFound, Math.max(1, progress.totalPackages)) * 15 +
    frac(progress.racesWon, Math.max(1, progress.totalRaces)) * 15 +
    frac(progress.exportsDone, 8) * 10 +
    frac(progress.taxiFares, 10) * 10 +
    (progress.chaosMedal ? 5 : 0);
  return Math.round(score * 10) / 10;
}
