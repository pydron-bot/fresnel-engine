import { worldSaveKey } from '../story/curbsideSave';
import { profileStore, showcaseSaves } from './profile';
import { nightKey } from '../nightCircuit';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
/** The maps the classic game had. */
const maps = ['city', 'lowkey', 'northridge', 'testlake'] as const;
const saveKeys = ['curbside.player', ...maps.map(worldSaveKey)];
const optional = ['curbside.best', 'curbside.settings'];
const showcaseOnly = ['fresnel-curbside-v5', ...maps.map(nightKey)];
const marker = 'classic-copy-v1';
/** Only the actual replacement at /curbside/ inherits classic data. Keep
 * old showcase saves in their own namespace and leave custom drives alone. */
export function carryClassicProgress(raw: Store, prefix: string) {
  const showcase = prefix === showcaseSaves;
  if (!showcase && prefix !== 'curbside:/curbside/:') return 'separate';
  const target = profileStore(raw, prefix);
  // A page can disappear between two synchronous writes. On the next open
  // complete the interrupted copy before any game system can write to it.
  const state = target.getItem(marker);
  if (state === 'complete') return 'complete';
  if (state !== 'copying' && [...saveKeys, 'fresnel-curbside-v5'].some((key) => target.getItem(key) !== null))
    return 'existing';
  const items: [string, string][] = [];
  for (const key of saveKeys) {
    const text = raw.getItem(key);
    if (text === null) continue;
    const data = JSON.parse(text);
    if (!data || data.v !== 1 || !Number.isFinite(data.cash))
      throw new Error('Unsupported classic save at ' + key);
    items.push([key, text]);
  }
  if (showcase)
    for (const key of showcaseOnly) {
      const value = raw.getItem(key);
      if (value !== null) items.push([key, value]);
    }
  if (!items.length) return 'empty';
  for (const key of optional) {
    const value = raw.getItem(key);
    if (value !== null && target.getItem(key) === null) items.push([key, value]);
  }
  target.setItem(marker, 'copying');
  for (const [key, value] of items) target.setItem(key, value);
  target.setItem(marker, 'complete');
  return 'copied';
}
