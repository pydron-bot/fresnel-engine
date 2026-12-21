import { MapFormatError, parseMap } from '../sim/mapio.ts';
import { buildMap, upgradeDoc, type EditorDoc } from './doc.ts';

export interface RestoredDoc {
  doc: EditorDoc;
  savedId: string | null;
  dirty: boolean;
  note: string;
}

/** Where an autosave that can't be opened is kept, so the next edit doesn't overwrite the only copy. */
export const unreadableKey = (key: string) => `${key}.unreadable`;

/**
 * The last session's map. A map still being built (a stage without spawns, a team with none) is not playable yet but
 * is somebody's work: it opens, with what's missing in the note. Null when there is nothing, or nothing readable.
 */
export function restoreAutosave(key: string, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): RestoredDoc | null {
  let raw: string | null = null;
  try {
    raw = storage.getItem(key);
    if (!raw) return null;
    const a = JSON.parse(raw) as { doc: EditorDoc; savedId: string | null; dirty: boolean };
    const doc = upgradeDoc(a.doc);
    const { map } = buildMap(doc);
    let note = 'Restored your last session';
    try {
      parseMap(map);
    } catch (e) {
      if (!(e instanceof MapFormatError)) throw e;
      note += ` · not playable yet: ${e.message}`;
    }
    return { doc, savedId: a.savedId ?? null, dirty: !!a.dirty, note };
  } catch {
    try {
      if (raw) storage.setItem(unreadableKey(key), raw);
    } catch {
      // storage full: nothing more to do
    }
    return null;
  }
}
