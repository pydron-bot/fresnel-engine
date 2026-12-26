import type { ResolvedEntities } from '../../../src/experimental/components';
import { parseProjectRef, type ProjectManifest } from '../../../src/experimental/projectManifest';
import { hashText } from '../../../src/experimental/canonicalJson';
import { values, type BehaviorFile, type Program } from './document';
import type { Item } from '../shell/document';

/** Every edit of a scene binds it again. A text always gives the same program, or the same mistake: only a new one is checked. */
const checked = new Map<string, Program | Error>();
async function check(source: string, revision: string) {
  let result = checked.get(revision);
  if (!result) {
    const { compile } = await import('./compiler');
    try {
      result = compile(source);
    } catch (e) {
      result = e as Error;
    }
    if (checked.size >= 256) checked.delete(checked.keys().next().value!);
    checked.set(revision, result);
  }
  if (result instanceof Error) throw result;
  return result;
}

/** Both Studio and publication lower the exact same source snapshot. No calls to the game happen here. */
export async function bind(
  items: Item[],
  resolved: ResolvedEntities,
  m: ProjectManifest,
  read: (ref: string, id: string) => Promise<BehaviorFile>,
  includeSource = false,
) {
  const instances = resolved.entities.filter((e) => e.components.behavior);
  if (!instances.length) return;
  if (instances.length > 128) throw Error('Use at most 128 behaviors in a scene.');
  const programs = new Map<string, { program: Program; revision: string; source?: string }>();
  const byPath = new Map(items.map((n) => [n.id, n]));
  for (const e of instances) {
    const data = e.components.behavior,
      ref = String(data.script);
    const r = parseProjectRef(ref),
      entry = r && m.documents[r.id];
    if (!r || entry?.kind !== 'behavior') throw Error(e.name + ' · Choose a TypeScript file for Behavior.');
    try {
      let doc = programs.get(ref);
      if (!doc) {
        const { source } = await read(ref, r.id);
        const revision = await hashText(source);
        doc = { program: await check(source, revision), revision, ...(includeSource && { source }) };
        programs.set(ref, doc);
      }
      byPath.get(e.path)!.behavior = { ref, name: entry.name, ...doc, values: values(data, doc.program) };
    } catch (err) {
      throw Error(entry.name + ' · ' + e.name + ' · ' + (err as Error).message);
    }
  }
}
