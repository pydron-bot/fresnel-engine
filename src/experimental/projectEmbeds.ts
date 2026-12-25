/**
 * Moving one editor's work into a project and out again. An editor's file has its models and scores inside, so on the
 * way in each is found again among the project's files, and on the way out what went where is remembered.
 */
import { canonicalJson, hashText } from './canonicalJson';
import { entryOf, parseProjectRef, projectRef, ProjectError, type ProjectRef } from './projectManifest';
import type { ProjectPacker, ProjectUnpacker } from './projectPack';
import type { GameProject, ProjectDraft } from './projectStore';
import { sha256Hex } from './worldAssets';

/** What was put inside a file when it was last taken out of the project, by checksum. */
export type ProjectEmbeds = Record<string, ProjectRef>;

/**
 * Files what a document has inside it. Something that was handed out with the file and hasn't changed keeps its
 * reference, even when the project's own version has moved on since: only the document was edited, not that.
 * Otherwise the same content is the same file, and anything new is added.
 */
export function projectPacker(draft: ProjectDraft, embeds: ProjectEmbeds = {}): ProjectPacker & { embeds: ProjectEmbeds } {
  const now: ProjectEmbeds = {};
  const known = (hash: string) => (Object.hasOwn(embeds, hash) && entryOf(draft.manifest, parseProjectRef(embeds[hash])!.id) ? embeds[hash] : undefined);
  return {
    embeds: now,
    async asset(kind, name, data, extension) {
      const hash = await sha256Hex(data);
      return (now[hash] = known(hash) ?? projectRef(kind, await draft.addAsset(kind, name, data, extension)));
    },
    async document(kind, name, data) {
      const hash = await hashText(canonicalJson(data));
      const same = () => Object.entries(draft.manifest.documents).find(([, d]) => d.kind === kind && d.hash === hash)?.[0];
      return (now[hash] = known(hash) ?? projectRef(kind, same() ?? (await draft.add(kind, name, data))));
    },
  };
}
/** Hands out what a document refers to, and notes it for {@link projectPacker}. */
export function projectUnpacker(project: GameProject): ProjectUnpacker & { embeds: ProjectEmbeds } {
  const embeds: ProjectEmbeds = {};
  const find = (ref: ProjectRef) => {
    const r = parseProjectRef(ref)!;
    const e = r.dependency ? undefined : entryOf(project.manifest, r.id);
    if (!e || e.kind !== r.kind) {
      const what = `a ${project.store.kinds.label(r.kind)}`;
      const name = r.dependency ? r.id : Object.hasOwn(project.manifest.missing, r.id) && project.manifest.missing[r.id].name;
      throw new ProjectError(`This uses ${what}${name ? `, “${name}”,` : ''} that is missing. Mend that reference first.`);
    }
    embeds[e.hash] = ref;
    return { id: r.id, name: e.name };
  };
  return {
    embeds,
    async asset(ref) {
      const { id, name } = find(ref);
      return { name, data: await project.asset(id) };
    },
    async document(ref) {
      return project.read(find(ref).id);
    },
  };
}
