// "Cassius Frontier": connected 8-sector lattice campaign war linking every
// shipped arena into a persistent frontline map. Pure state machine; no DOM
// dependencies except optional localStorage persistence helpers.

import { keepOriginal } from '../../../../src/core/storage.ts';
import { Rng } from './rng.ts';

export interface SectorDef {
  id: string;
  map: string;
  name: string;
  short: string;
  mode: 'TDM' | 'RELAY' | 'ASSAULT';
  /** Normalized map position (0..1) for the SVG lattice war graph. */
  x: number;
  y: number;
  links: string[];
  hq?: 0 | 1;
}

export const FRONTIER_SECTORS: readonly SectorDef[] = [
  { id: 'terminal', map: 'terminal', name: 'Ore Terminal', short: 'TERM', mode: 'TDM', x: 0.08, y: 0.5, links: ['railhead'], hq: 0 },
  { id: 'railhead', map: 'railhead', name: 'Railhead', short: 'RAIL', mode: 'TDM', x: 0.24, y: 0.5, links: ['terminal', 'yard', 'basin'] },
  { id: 'yard', map: 'yard', name: 'Refinery Yard', short: 'YARD', mode: 'TDM', x: 0.42, y: 0.24, links: ['railhead', 'smelter'] },
  { id: 'basin', map: 'basin', name: 'Tailings Basin', short: 'BASIN', mode: 'TDM', x: 0.46, y: 0.64, links: ['railhead', 'smelter', 'rift'] },
  { id: 'smelter', map: 'smelter', name: 'Smelter Nine', short: 'SMELT', mode: 'TDM', x: 0.64, y: 0.26, links: ['yard', 'basin', 'nightfall'] },
  { id: 'rift', map: 'rift', name: 'Rift Crossing', short: 'RIFT', mode: 'RELAY', x: 0.67, y: 0.68, links: ['basin', 'nightfall'] },
  { id: 'nightfall', map: 'nightfall', name: 'Nightfall Array', short: 'NGHT', mode: 'RELAY', x: 0.79, y: 0.44, links: ['smelter', 'rift', 'deepcut'] },
  { id: 'deepcut', map: 'deepcut', name: 'Deepcut Station', short: 'DEEP', mode: 'ASSAULT', x: 0.92, y: 0.5, links: ['nightfall'], hq: 1 },
];

export interface CampaignLogEntry {
  cycle: number;
  turn: number;
  sectorId: string;
  winner: 0 | 1;
  ai: boolean;
}

export interface CampaignState {
  version: 1;
  cycle: number;
  turn: number;
  /** Sector id -> owning team (0 Local 9, 1 Cassius Ore). */
  owners: Record<string, 0 | 1>;
  /** Last winner of the full theater (both HQs held or enemy HQ captured), or -1. */
  lastTheaterWinner: -1 | 0 | 1;
  battlesWon: [number, number];
  log: CampaignLogEntry[];
}

const STORAGE_KEY = 'tether.campaign.v1';

export function sectorById(id: string): SectorDef | undefined {
  return FRONTIER_SECTORS.find((s) => s.id === id);
}

export function createCampaign(cycle = 1): CampaignState {
  const owners: Record<string, 0 | 1> = {
    terminal: 0,
    railhead: 0,
    yard: 0,
    basin: 0,
    smelter: 1,
    rift: 1,
    nightfall: 1,
    deepcut: 1,
  };
  return {
    version: 1,
    cycle,
    turn: 1,
    owners,
    lastTheaterWinner: -1,
    battlesWon: [0, 0],
    log: [],
  };
}

/** True if at least one linked sector belongs to the opposing faction. */
export function isFrontline(state: CampaignState, sectorId: string): boolean {
  const def = sectorById(sectorId);
  if (!def) return false;
  const mine = state.owners[sectorId];
  return def.links.some((l) => state.owners[l] !== mine);
}

/** Sectors owned by the enemy that are adjacent to a sector owned by `team`. */
export function attackableSectors(state: CampaignState, team: 0 | 1): SectorDef[] {
  return FRONTIER_SECTORS.filter(
    (s) => state.owners[s.id] !== team && s.links.some((l) => state.owners[l] === team),
  );
}

/** Sectors currently contested on the lattice (frontline for either side). */
export function contestedSectors(state: CampaignState, team?: 0 | 1): SectorDef[] {
  if (team !== undefined) {
    return FRONTIER_SECTORS.filter(
      (s) => isFrontline(state, s.id) && (state.owners[s.id] === team || s.links.some((l) => state.owners[l] === team)),
    );
  }
  return FRONTIER_SECTORS.filter((s) => isFrontline(state, s.id));
}

export function sectorCounts(state: CampaignState): [number, number] {
  let c0 = 0;
  let c1 = 0;
  for (const s of FRONTIER_SECTORS) {
    if (state.owners[s.id] === 0) c0++;
    else c1++;
  }
  return [c0, c1];
}

export interface CampaignResult {
  state: CampaignState;
  theaterWinner: -1 | 0 | 1;
  aiFlip?: { sectorId: string; winner: 0 | 1 };
}

/**
 * Record a battle outcome on `sectorId` and advance the dynamic frontline.
 * Capturing the enemy HQ wins the theater and opens the next war cycle.
 */
export function recordSectorResult(state: CampaignState, sectorId: string, winner: number, seed = 1): CampaignResult {
  const next: CampaignState = {
    ...state,
    owners: { ...state.owners },
    battlesWon: [state.battlesWon[0], state.battlesWon[1]],
    log: [...state.log],
  };
  // Only a sector on the front line can change hands: a win far behind it (the enemy's HQ on turn one) moves nothing.
  if ((winner !== 0 && winner !== 1) || !sectorById(sectorId) || !isFrontline(state, sectorId)) {
    return { state: next, theaterWinner: -1 };
  }
  const winTeam: 0 | 1 = winner;
  next.owners[sectorId] = winTeam;
  next.battlesWon[winTeam]++;
  next.log.unshift({ cycle: next.cycle, turn: next.turn, sectorId, winner: winTeam, ai: false });

  // Theater victory if a faction holds both HQs.
  const checkVictory = (): -1 | 0 | 1 => {
    const hq0 = next.owners.terminal;
    const hq1 = next.owners.deepcut;
    if (hq0 === 1 && hq1 === 1) return 1;
    if (hq0 === 0 && hq1 === 0) return 0;
    return -1;
  };

  let theaterWinner = checkVictory();
  let aiFlip: CampaignResult['aiFlip'];
  if (theaterWinner === -1) {
    // AI-driven dynamic campaign: resolve one skirmish on another frontline non-HQ sector.
    const rng = new Rng(seed * 4099 + next.turn * 131);
    const others = FRONTIER_SECTORS.filter(
      (s) => s.id !== sectorId && s.hq === undefined && isFrontline(next, s.id),
    );
    if (others.length > 0 && rng.chance(0.45)) {
      const target = others[rng.int(others.length)];
      const aiWinner: 0 | 1 = rng.chance(0.5) ? 0 : 1;
      if (next.owners[target.id] !== aiWinner) {
        next.owners[target.id] = aiWinner;
        aiFlip = { sectorId: target.id, winner: aiWinner };
        next.log.unshift({ cycle: next.cycle, turn: next.turn, sectorId: target.id, winner: aiWinner, ai: true });
      }
    }
    theaterWinner = checkVictory();
  }

  next.log = next.log.slice(0, 12);
  next.turn++;

  if (theaterWinner !== -1) {
    const fresh = createCampaign(next.cycle + 1);
    fresh.lastTheaterWinner = theaterWinner;
    fresh.battlesWon = next.battlesWon;
    fresh.log = next.log;
    return { state: fresh, theaterWinner, aiFlip };
  }

  return { state: next, theaterWinner: -1, aiFlip };
}

/** A stored war that this version can't read (a newer game's, or damaged): kept before another is written over it. */
let unread: string | null = null;

function readCampaign(raw: string): CampaignState | null {
  try {
    const parsed = JSON.parse(raw) as Partial<CampaignState> | null;
    if (parsed?.version !== 1 || !parsed.owners || typeof parsed.owners !== 'object') return null;
    const base = createCampaign(typeof parsed.cycle === 'number' ? parsed.cycle : 1);
    for (const s of FRONTIER_SECTORS) {
      const o = parsed.owners[s.id];
      if (o === 0 || o === 1) base.owners[s.id] = o;
    }
    if (typeof parsed.turn === 'number' && parsed.turn >= 1) base.turn = parsed.turn;
    if (parsed.lastTheaterWinner === 0 || parsed.lastTheaterWinner === 1) base.lastTheaterWinner = parsed.lastTheaterWinner;
    if (Array.isArray(parsed.battlesWon) && parsed.battlesWon.length === 2) {
      base.battlesWon = [Number(parsed.battlesWon[0]) || 0, Number(parsed.battlesWon[1]) || 0];
    }
    if (Array.isArray(parsed.log)) base.log = parsed.log.filter((e) => e && typeof e === 'object').slice(0, 12);
    return base;
  } catch {
    return null;
  }
}

export function loadCampaign(): CampaignState {
  unread = null;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    // No storage: a war for this visit.
  }
  const state = raw === null ? null : readCampaign(raw);
  if (raw !== null && !state) unread = raw;
  return state ?? createCampaign();
}

export function saveCampaign(state: CampaignState): void {
  try {
    if (unread !== null) keepOriginal(localStorage, STORAGE_KEY, unread);
    unread = null;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or private mode: the war lasts as long as the page.
  }
}
