import { choose } from '../project/sheet';
import type { Binding } from './document';
/** A name is somebody else's. It may not turn the question around, start a line of its own or close its quotation marks. */
const plain = (name: string) =>
  '“' + name.replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]+/gu, ' ').replace(/[\p{Pi}\p{Pf}"＂„‟″‶〝〞〟❝❞❠]/gu, "'") + '”';
const memory = new Set<string>();
const key = (project: string, b: Pick<Binding, 'revision' | 'ref'>) =>
  'studio:allow-v1:' + JSON.stringify([project, b.ref, b.revision]);
export function allowed(id: string) {
  try {
    return memory.has(id) || localStorage.getItem(id) === 'allow';
  } catch {
    return memory.has(id);
  }
}
export async function permit(project: string, items: { behavior?: Pick<Binding, 'name' | 'revision' | 'ref'> }[]) {
  // One question per file version, however many objects use it. Include already approved
  // files when deciding if two display names need a document ID to tell them apart.
  function selection() {
    const files = new Map<string, { name: string; ref: string; revision: string }>();
    for (const { behavior } of items) {
      if (!behavior) continue;
      const { name, ref, revision } = behavior;
      files.set(key(project, behavior), { name: plain(name), ref, revision });
    }
    return files;
  }
  const files = selection();
  const names = new Map<string, number>();
  for (const { name } of files.values()) names.set(name, (names.get(name) ?? 0) + 1);
  const pending = new Map<string, string>();
  for (const [id, b] of files) {
    if (allowed(id)) continue;
    const label = names.get(b.name)! > 1 ? b.name + ' (' + b.ref.split(':').at(-1) + ')' : b.name;
    pending.set(id, label + ' · ' + b.revision.slice(0, 10));
  }
  if (!pending.size) return true;
  const ok = await choose(
    'Run project code?',
    // A row for each file, then what is the same for all of them.
    Array.from(pending.values()).join('\n') +
      '\n\nThese behaviors see player distance, footing, keys and time. They can move objects, carry the player, play cues, change scenes and show text. No browser or network calls. Allow these versions on this device?',
    [
      { label: 'Allow and play', value: true },
    ],
  );
  if (!ok) return false;
  // Never apply a decision to a different selection or ignore a revocation in another tab.
  const now = selection();
  if (now.size !== files.size) return false;
  for (const [id, file] of now) {
    if (files.get(id)?.name !== file.name || (!pending.has(id) && !allowed(id))) return false;
  }
  for (const id of pending.keys()) {
    try {
      localStorage.setItem(id, 'allow');
    } catch {
      // Only keep a page-local fallback when the browser refused storage.
      memory.add(id);
    }
  }
  return true;
}
