import type { ResolvedEntities } from '../../../src/experimental/components';
import { parseProjectRef, type ProjectManifest } from '../../../src/experimental/projectManifest';
import { checkGraph, type LogicFile } from '../logic/graph';
import { canonicalJson, hashText } from '../../../src/experimental/canonicalJson';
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
  read: (ref: string, id: string) => Promise<BehaviorFile | LogicFile>,
  includeSource = false,
) {
  const instances = resolved.entities.filter((e) => e.components.behavior);
  if (!instances.length) return;
  if (instances.length > 128) throw Error('Use at most 128 behaviors in a scene.');
  const programs = new Map<string, { program: Program; revision: string; source?: string }>();
  const byPath = new Map(items.map((n) => [n.id, n]));
  for (const e of instances) {
    const data = e.components.behavior,
      ref = String(data.graph ?? data.script);
    if (data.graph && data.script) throw Error(e.name + ' · Use either a graph or a script.');
    const r = parseProjectRef(ref),
      entry = r && m.documents[r.id];
    const kind = data.graph ? 'logic' : 'behavior';
    if (!r || r.kind !== kind || entry?.kind !== kind)
      throw Error(e.name + ' · Choose a TypeScript file or a logic graph for Behavior.');
    try {
      let doc = programs.get(ref);
      if (!doc) {
        const file = await read(ref, r.id);
        if (kind === 'logic') {
          checkGraph(file);
          doc = {
            program: { defaults: {}, code: [], graph: file },
            revision: await hashText(canonicalJson(file)),
          };
        } else {
          if (file.format !== 'fresnel-behavior-v1') throw Error('Choose a behavior file.');
          const { source } = file;
          const revision = await hashText(source);
          doc = { program: await check(source, revision), revision, ...(includeSource && { source }) };
        }
        programs.set(ref, doc);
      }
      byPath.get(e.path)!.behavior = { ref, name: entry.name, ...doc, values: values(data, doc.program) };
    } catch (err) {
      throw Error(entry.name + ' · ' + e.name + ' · ' + (err as Error).message);
    }
  }
}
