/**
 * `examples/curbside-city/story/curbsideSave.ts` — 1:1 port of Curbside's `progressSave.ts`
 * (`curbside.save` / `curbside.save.<map>`) and `sharedSave.ts` (`curbside.player` shared wallet).
 */
import { keepOriginal, type WeatherState } from '../../../src/index';
import { defaultCred, sanitiseCred, type CredSave } from './curbsideProgression';
import { CURBSIDE_SIDE_MODES_UNLOCK } from './curbsideJobs';

export const SAVE_VERSION = 1;
export const SHARED_KEY = 'curbside.player';
export const SHARED_VERSION = 1;
export const LEGACY_BEST_KEY = 'curbside.best';
export const SHARED_UNLOCKS: readonly string[] = ['armour', 'spraycard', 'scanner'];

export type Medal = 'bronze' | 'silver' | 'gold';
export const MEDALS: readonly Medal[] = ['bronze', 'silver', 'gold'];

export function worldSaveKey(worldId: string): string {
  return worldId === 'city' ? 'curbside.save' : `curbside.save.${worldId}`;
}

export interface LifetimeStats {
  playTime: number;
  chaosPoints: number;
  cashEarned: number;
  cashSpent: number;
  bestChain: number;
  bestCombo: number;
  knockouts: number;
  carsWrecked: number;
  carjacks: number;
  wasted: number;
  busted: number;
  maxStars: number;
  fares: number;
  exportsDelivered: number;
  jobsReplayed: number;
}

export interface TownSave {
  sig: string;
  day: number;
  people: Record<string, [number, number, number, number]>;
}

export interface CurbsideSaveData {
  v: number;
  cash: number;
  stats: LifetimeStats;
  best: Record<string, number>;
  medals: Record<string, Medal>;
  raceTimes: Record<string, number>;
  packages: number[];
  frenzies: string[];
  exports: { done: string[]; lists: number };
  taxi: { bestStreak: number };
  missions: string[];
  unlocks: string[];
  tutorial: number;
  opening: boolean;
  respect: Record<string, number>;
  cred: CredSave;
  town?: TownSave;
  weather?: WeatherState;
  sharedWallet?: boolean;
  [extra: string]: unknown;
}

export interface SharedSave {
  v: number;
  cash: number;
  unlocks: string[];
  cred: CredSave;
  [extra: string]: unknown;
}

export interface CurbsideSaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  readonly length?: number;
  key?(index: number): string | null;
}

export function defaultStats(): LifetimeStats {
  return {
    playTime: 0, chaosPoints: 0, cashEarned: 0, cashSpent: 0,
    bestChain: 0, bestCombo: 1, knockouts: 0, carsWrecked: 0,
    carjacks: 0, wasted: 0, busted: 0, maxStars: 0,
    fares: 0, exportsDelivered: 0, jobsReplayed: 0,
  };
}

export function defaultSave(): CurbsideSaveData {
  return {
    v: SAVE_VERSION,
    cash: 0,
    stats: defaultStats(),
    best: { free: 0 },
    medals: {},
    raceTimes: {},
    packages: [],
    frenzies: [],
    exports: { done: [], lists: 0 },
    taxi: { bestStreak: 0 },
    missions: [],
    unlocks: [],
    tutorial: 0,
    opening: false,
    respect: {},
    cred: defaultCred(),
  };
}

export function defaultShared(): SharedSave {
  return { v: SHARED_VERSION, cash: 0, unlocks: [], cred: defaultCred() };
}

const TUTORIAL_STEPS = 3;
const TUTORIAL_SKIP_PLAYED = 120;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback = 0, int = true): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return fallback;
  return int ? Math.floor(v) : v;
};
const cashOf = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((s): s is string => typeof s === 'string'))] : []);
/** What `raw` holds that a port of this version's fields leaves out, so an older build hands it back to a newer one. */
const unknownIn = (raw: unknown, known: object): Record<string, unknown> =>
  isObj(raw) ? Object.fromEntries(Object.entries(raw).filter(([k]) => !(k in known))) : {};
const sharedIds = (v: unknown): string[] => (Array.isArray(v) ? SHARED_UNLOCKS.filter((id) => v.includes(id)) : []);
/** Shared unlocks a newer version added: kept in the wallet, not given to a game that doesn't know them. */
const unknownIds = (v: unknown): string[] => strings(v).filter((id) => !SHARED_UNLOCKS.includes(id));
function numberMap(v: unknown, int = true): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isObj(v)) return out;
  for (const [k, n] of Object.entries(v)) {
    const x = num(n, -1, int);
    if (x >= 0) out[k] = x;
  }
  return out;
}

function sanitiseTown(raw: unknown): TownSave | undefined {
  if (!isObj(raw) || typeof raw.sig !== 'string' || !isObj(raw.people)) return undefined;
  const people: TownSave['people'] = {};
  for (const [k, v] of Object.entries(raw.people)) {
    if (!/^\d+$/.test(k) || !Array.isArray(v) || v.length !== 4 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) continue;
    people[k] = [Math.max(-100, Math.min(100, v[0])), v[1] & 255, Math.max(0, v[2]), Math.max(0, v[3])];
  }
  return { sig: raw.sig, day: Math.max(0, Math.floor(num(raw.day))), people };
}

function sanitiseWeather(raw: unknown): WeatherState | undefined {
  if (!isObj(raw)) return undefined;
  const clamp01 = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null;
  const rain = clamp01(raw.rain);
  const wetness = clamp01(raw.wetness);
  const target = clamp01(raw.target);
  const timer = typeof raw.timer === 'number' && Number.isFinite(raw.timer) && raw.timer >= 0 ? raw.timer : null;
  if (typeof raw.raining !== 'boolean' || rain === null || wetness === null || target === null || timer === null) {
    return undefined;
  }
  const out: WeatherState = { raining: raw.raining, rain, wetness, target, timer };
  if (typeof raw.snowing === 'boolean') out.snowing = raw.snowing;
  const snow = clamp01(raw.snow);
  if (snow !== null) out.snow = snow;
  const cover = clamp01(raw.cover);
  if (cover !== null) out.cover = cover;
  return out;
}

export function migrateCurbsideSave(raw: unknown, legacyBest = 0): CurbsideSaveData {
  const save = defaultSave();
  if (isObj(raw)) {
    for (const [k, v] of Object.entries(raw)) if (!(k in save)) save[k] = v;
    save.cash = num(raw.cash);
    const stats = isObj(raw.stats) ? raw.stats : {};
    const s = save.stats as unknown as Record<string, number>;
    for (const key of Object.keys(s)) s[key] = num(stats[key], s[key], key !== 'playTime');
    Object.assign(save.stats, unknownIn(raw.stats, s));
    save.best = numberMap(raw.best);
    if (isObj(raw.medals)) {
      // A medal this version doesn't know is a newer version's: carried, not awarded.
      for (const [k, m] of Object.entries(raw.medals)) if (MEDALS.includes(m as Medal) || (num(raw.v) > SAVE_VERSION && typeof m === 'string')) save.medals[k] = m as Medal;
    }
    save.raceTimes = numberMap(raw.raceTimes, false);
    if (Array.isArray(raw.packages)) {
      save.packages = [...new Set(raw.packages.filter((i): i is number => Number.isInteger(i) && i >= 0))].sort((a, b) => a - b);
    }
    save.frenzies = strings(raw.frenzies);
    if (isObj(raw.exports)) save.exports = { ...unknownIn(raw.exports, save.exports), done: strings(raw.exports.done), lists: num(raw.exports.lists) };
    if (isObj(raw.taxi)) save.taxi = { ...unknownIn(raw.taxi, save.taxi), bestStreak: num(raw.taxi.bestStreak) };
    save.missions = strings(raw.missions);
    save.unlocks = strings(raw.unlocks);
    const veteran = save.stats.playTime >= TUTORIAL_SKIP_PLAYED;
    save.tutorial = Math.min(TUTORIAL_STEPS, num(raw.tutorial, veteran ? TUTORIAL_STEPS : 0));
    if (typeof raw.opening === 'boolean') save.opening = raw.opening;
    else if (veteran) {
      save.opening = true;
      if (!save.unlocks.includes(CURBSIDE_SIDE_MODES_UNLOCK)) save.unlocks.push(CURBSIDE_SIDE_MODES_UNLOCK);
    }
    save.cred = sanitiseCred(raw.cred);
    if (isObj(raw.respect)) {
      save.respect = {};
      for (const [k, r] of Object.entries(raw.respect)) {
        if (typeof r === 'number' && Number.isFinite(r)) save.respect[k] = Math.max(-100, Math.min(100, Math.round(r)));
      }
    }
    const town = sanitiseTown(raw.town);
    if (town) save.town = town;
    const weather = sanitiseWeather(raw.weather);
    if (weather) save.weather = weather;
    else delete save.weather;
    if (raw.sharedWallet === true) save.sharedWallet = true;
    else delete save.sharedWallet;
  }
  save.best.free = Math.max(save.best.free ?? 0, num(legacyBest));
  save.v = Math.max(SAVE_VERSION, isObj(raw) ? num(raw.v) : 0);
  return save;
}

export function sanitiseShared(raw: unknown): SharedSave | null {
  if (!isObj(raw) || typeof raw.v !== 'number') return null;
  return {
    ...raw,
    v: Math.max(SHARED_VERSION, Math.floor(raw.v) || 0),
    cash: cashOf(raw.cash),
    unlocks: [...sharedIds(raw.unlocks), ...unknownIds(raw.unlocks)],
    cred: sanitiseCred(raw.cred),
  };
}

export function migrateShared(saves: readonly unknown[]): SharedSave {
  const out = defaultShared();
  let copy = 0;
  let best = -1;
  for (const s of saves) {
    if (!isObj(s)) continue;
    if (s.sharedWallet === true) copy = Math.max(copy, cashOf(s.cash));
    else out.cash += cashOf(s.cash);
    for (const id of sharedIds(s.unlocks)) if (!out.unlocks.includes(id)) out.unlocks.push(id);
    const cred = sanitiseCred(s.cred);
    if (cred.total > best) {
      best = cred.total;
      out.cred = cred;
    }
  }
  out.cash += copy;
  out.unlocks.sort((a, b) => SHARED_UNLOCKS.indexOf(a) - SHARED_UNLOCKS.indexOf(b));
  return out;
}

export function applyShared(save: Pick<CurbsideSaveData, 'cash' | 'unlocks' | 'cred' | 'sharedWallet'>, shared: SharedSave): void {
  save.cash = shared.cash;
  save.unlocks = [...save.unlocks.filter((id) => !SHARED_UNLOCKS.includes(id)), ...sharedIds(shared.unlocks)];
  save.cred = { ...shared.cred, perks: { ...shared.cred.perks } };
  save.sharedWallet = true;
}

export function sharedFrom(save: Pick<CurbsideSaveData, 'cash' | 'unlocks' | 'cred'>, prev: SharedSave | null = null): SharedSave {
  return { ...(prev ?? {}), v: Math.max(SHARED_VERSION, prev?.v ?? 0), cash: save.cash, unlocks: [...sharedIds(save.unlocks), ...unknownIds(prev?.unlocks)], cred: save.cred };
}

const WORLD_KEYS = ['city', 'lowkey', 'northridge', 'testlake', 'sterling'].map(worldSaveKey);

/** Whether there is progress here. An empty wallet with no map's save is only what opening the game once leaves. */
export function hasCurbsideSave(store: CurbsideSaveStorage, worldId = 'city'): boolean {
  if ([...WORLD_KEYS, worldSaveKey(worldId)].some((k) => store.getItem(k) !== null)) return true;
  try {
    const wallet = sanitiseShared(JSON.parse(store.getItem(SHARED_KEY) ?? 'null'));
    return !!wallet && (wallet.cash > 0 || wallet.unlocks.length > 0 || wallet.cred.total > 0);
  } catch {
    return false;
  }
}

/** The fields the game's own `fresnel-curbside-v5` store shares with this save. */
export interface CurbsideProgress {
  cash: number;
  totalCred: number;
  bestCred: number;
  foundPackages: number[];
  passedJobs: string[];
  passedFrenzies: string[];
  exportsDone: string[];
  ownedUpgrades: string[];
  gangRespect: Record<string, number>;
}

/**
 * What the `fresnel-curbside-v5` store must hold when this map opens. It is one store for every map, so what belongs to
 * a map comes from that map's save: package 3 of the city is not package 3 of the island. Jobs, frenzies and upgrades
 * have names of their own, so what either store has counts.
 */
export function progressFor(save: CurbsideSaveData, held: CurbsideProgress): CurbsideProgress {
  const both = (a: readonly string[], b: readonly string[]) => [...new Set([...a, ...b])];
  return {
    cash: save.cash,
    totalCred: save.cred.total,
    bestCred: Math.max(held.bestCred, save.best.free ?? 0),
    foundPackages: [...save.packages],
    passedJobs: both(save.missions, held.passedJobs),
    passedFrenzies: both(save.frenzies, held.passedFrenzies),
    exportsDone: [...save.exports.done],
    ownedUpgrades: sharedIds([...save.unlocks, ...held.ownedUpgrades]),
    gangRespect: { ...save.respect },
  };
}

export function loadCurbsideSave(store: CurbsideSaveStorage | null, worldId = 'city'): CurbsideSaveData {
  if (!store) return defaultSave();
  const key = worldSaveKey(worldId);
  const legacy = (): number => {
    if (worldId !== 'city') return 0;
    try { return Number(store.getItem(LEGACY_BEST_KEY)) || 0; } catch { return 0; }
  };
  let save: CurbsideSaveData;
  const text = store.getItem(key);
  if (!text) {
    save = migrateCurbsideSave(null, legacy());
  } else {
    try {
      const raw: unknown = JSON.parse(text);
      if (!isObj(raw)) throw Error('Not a save');
      save = migrateCurbsideSave(raw);
    } catch {
      try { keepOriginal(store, key, text, 'corrupt'); } catch { /* ignore */ }
      save = migrateCurbsideSave(null, legacy());
    }
  }
  // Merge shared wallet (`curbside.player`)
  let shared: SharedSave | null = null;
  const wallet = store.getItem(SHARED_KEY);
  try {
    if (wallet) shared = sanitiseShared(JSON.parse(wallet));
  } catch { /* rebuilt below */ }
  if (!shared) {
    try { if (wallet) keepOriginal(store, SHARED_KEY, wallet, 'corrupt'); } catch { /* ignore */ }
    const rawSaves: unknown[] = [];
    for (const k of WORLD_KEYS) {
      try {
        const rawText = store.getItem(k);
        if (rawText) rawSaves.push(JSON.parse(rawText));
      } catch { /* ignore */ }
    }
    shared = migrateShared(rawSaves);
    try { store.setItem(SHARED_KEY, JSON.stringify(shared)); } catch { /* ignore */ }
  }
  applyShared(save, shared);
  return save;
}

export function storeCurbsideSave(save: CurbsideSaveData, store: CurbsideSaveStorage | null, worldId = 'city'): boolean {
  if (!store) return false;
  try {
    let prevShared: SharedSave | null = null;
    try {
      const st = store.getItem(SHARED_KEY);
      if (st) prevShared = sanitiseShared(JSON.parse(st));
    } catch { /* ignore */ }
    store.setItem(worldSaveKey(worldId), JSON.stringify({ ...save, sharedWallet: true }));
    store.setItem(SHARED_KEY, JSON.stringify(sharedFrom(save, prevShared)));
    return true;
  } catch {
    return false;
  }
}
