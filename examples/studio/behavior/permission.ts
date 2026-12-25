import { choose } from '../project/sheet';
import type { Binding } from './document';
/** A name is somebody else's. It may not turn the rest of the question around, or start a line of its own. */
const plain = (name: string) => '“' + name.replace(/[\p{Cc}\p{Bidi_Control}]+/gu, ' ') + '”';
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
  const pending = new Map<string, string>();
  for (const { behavior: b } of items)
    if (b) {
      const id = key(project, b);
      if (!allowed(id)) pending.set(id, plain(b.name) + ' · ' + b.revision.slice(0, 10));
    }
  if (!pending.size) return true;
  const ok = await choose(
    'Run project code?',
    Array.from(pending.values()).join(' / ') +
      '. These behaviors read player distance, keys and time. They can move their objects and show text. No browser or network calls. Allow these versions on this device?',
    [
      { label: 'Allow and play', value: true },
      { label: 'Keep editing', value: false },
    ],
  );
  if (!ok) return false;
  for (const id of pending.keys()) {
    memory.add(id);
    try {
      localStorage.setItem(id, 'allow');
    } catch {
      /* In private browsing the grant lasts only for this page. */
    }
  }
  return true;
}
