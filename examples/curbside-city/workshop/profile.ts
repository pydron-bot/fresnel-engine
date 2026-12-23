import { NightCircuit, nightKey } from '../nightCircuit';
import { migrateCurbsideSave, sanitiseShared, worldSaveKey } from '../story/curbsideSave';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const maps = ['city', 'lowkey', 'northridge', 'testlake', 'sterling'] as const;
const legacy = 'fresnel-curbside-v5';
const keys = [...maps.map(nightKey), legacy, 'curbside.player', ...maps.map(worldSaveKey)];
export function profileStore(target: Store, prefix: string): Store {
  return {
    getItem: (key) => target.getItem(prefix + key),
    setItem: (key, value) => target.setItem(prefix + key, value),
    removeItem: (key) => target.removeItem(prefix + key),
  };
}
export function exportProfile(store: Store) {
  const saves = Object.fromEntries(keys.map((key) => [key, JSON.parse(store.getItem(key) ?? 'null')]));
  return JSON.stringify({ format: 'curbside-profile', version: 1, saves }, null, 2);
}
function validateValue(value: unknown, depth = 0): void {
  if (depth > 24) throw Error('Data is nested too deeply.');
  if (typeof value === 'number' && (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER))
    throw Error('Invalid number.');
  if (typeof value === 'string' && /[<>]/.test(value)) throw Error('Markup is not supported.');
  if (typeof value === 'object' && value) {
    for (const [key, child] of Object.entries(value)) {
      if (['constructor', '__proto__', 'prototype'].includes(key) || /[<>]/.test(key))
        throw Error('Invalid data field.');
      validateValue(child, depth + 1);
    }
  }
}
export function readJson(text: string) {
  if (text.length > 2_000_000) throw Error('File exceeds 2 MB.');
  const raw = JSON.parse(text);
  validateValue(raw);
  return raw;
}
export function parseProfile(text: string): Map<string, string | null> {
  const data = readJson(text);
  const fail = () => {
    throw Error('Choose a Curbside profile backup.');
  };
  if (data?.format === 'curbside-profile' && data.version > 1)
    throw Error(`This backup is from a newer Curbside (version ${data.version}). Update the game to restore it.`);
  if (data?.format !== 'curbside-profile' || data.version !== 1 || !data.saves) fail();
  const saves = data.saves;
  // Progress and the wallet are read whatever newer version wrote them, here as in the game.
  const readable = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 1;
  const changes = new Map<string, string | null>();
  for (const key of keys) {
    let value = saves[key];
    // Profiles exported before Port Sterling have no entry for it.
    if (value === undefined && key === worldSaveKey('sterling')) continue;
    const region = maps.find((map) => nightKey(map) === key);
    if (region) {
      if (value === undefined) continue;
      if (value === null) {
        changes.set(key, null);
        continue;
      }
      if (!Array.isArray(value) || value.length > 3) fail();
      const parsed = new NightCircuit({ getItem: () => JSON.stringify(value), setItem() {} }, region);
      if (parsed.records.length !== value.length) fail();
      changes.set(key, JSON.stringify(parsed.records));
      continue;
    }
    if (value === null && key.startsWith('curbside.save')) {
      changes.set(key, null);
      continue;
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
    if (key === legacy) {
      const d = value.data;
      if (
        value.v !== 5 ||
        typeof d?.cash !== 'number' ||
        !Array.isArray(d.stamps) ||
        !d.stamps.every((s: unknown) => typeof s === 'string')
      )
        fail();
    } else if (key === 'curbside.player') {
      if (!readable(value.v) || typeof value.cash !== 'number' || !value.cred) fail();
      value = sanitiseShared(value);
    } else {
      if (!readable(value.v) || typeof value.cash !== 'number' || !value.cred || !Array.isArray(value.missions)) fail();
      value = migrateCurbsideSave(value);
    }
    changes.set(key, JSON.stringify(value));
  }
  return changes;
}
export function importProfile(store: Store, text: string) {
  const changes = parseProfile(text);
  const previous = new Map<string, string | null>();
  const write = (key: string, value: string | null) =>
    value === null ? store.removeItem(key) : store.setItem(key, value);
  try {
    for (const [key, value] of changes) {
      const old = store.getItem(key);
      write(key, value);
      previous.set(key, old);
    }
  } catch (error) {
    for (const [key, old] of [...previous].reverse()) write(key, old);
    throw error;
  }
}
