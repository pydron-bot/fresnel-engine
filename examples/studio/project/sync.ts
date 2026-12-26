/**
 * Keeps a project and the six editors in step.
 *
 * An editor still owns its own store and knows nothing of projects. For each piece of work that was added to a project,
 * or opened from one, a link remembers both sides as they were when they last agreed. When the project is opened again:
 *
 *   only the editor changed    its version is taken into the project, as a step that can be undone
 *   only the project changed   the editor gets the project's version when the document is next opened there
 *   both changed               nothing is written until somebody chooses, and neither version is lost
 *
 * Links belong to this browser, so they are not part of the project.
 */
import {
  documentOf,
  hashText,
  canonicalJson,
  parseProjectRef,
  projectPacker,
  projectRef,
  projectUnpacker,
  type GameProject,
  type ProjectDraft,
  type ProjectEmbeds,
  type ProjectStore,
} from 'fresnel-engine/experimental';
import type { EditorWork, StudioEditor, WorkIdentity } from './editors';
import { gameOf } from './kinds';

interface Link {
  slot: string;
  project: string;
  doc: string;
  /** The editor's side and the project's side, when they last agreed. */
  stamp: string;
  hash: string;
  embeds: ProjectEmbeds;
  identity: WorkIdentity;
  at: number;
}
export interface SyncConflict {
  slot: string;
  doc: string;
  name: string;
  /** The editor that holds the other version. */
  editor: string;
}
export interface SyncReport {
  /** Taken into the project from an editor. */
  updated: { doc: string; name: string; editor: string }[];
  conflicts: SyncConflict[];
  /** Work that belongs to no project. */
  loose: (EditorWork & { editor: string })[];
  /** Work that belongs to another project. */
  elsewhere: (EditorWork & { editor: string; project: string })[];
  notes: string[];
}
export type OpenResult =
  | { url: string }
  /** The editor holds one thing at a time, and what is in it now belongs to no project. */
  | { held: EditorWork & { editor: string } }
  | { conflict: SyncConflict };

const LINK = 'link:';
function sameWork(a: WorkIdentity, b: WorkIdentity) {
  if (a.key !== undefined && a.key === b.key) return true;
  const [x, y] = [a.parts ?? [], b.parts ?? []];
  const small = Math.min(x.length, y.length);
  // Emptied, or started from nothing: there is nothing to tell them apart by.
  if (!small) return a.key === undefined;
  const has = new Set(x);
  return y.filter((part) => has.has(part)).length * 2 >= small;
}

export class StudioSync {
  constructor(
    readonly store: ProjectStore,
    readonly editors: readonly StudioEditor[],
  ) {}
  private get backend() {
    return this.store.backend;
  }
  private alone<T>(fn: () => Promise<T>) {
    return this.backend.exclusive('fresnel-studio-editors', fn);
  }
  private editorOf(slot: string) {
    return this.editors.find((e) => e.owns(slot))!;
  }
  editorFor(kind: string) {
    return this.editors.find((e) => e.kinds.includes(kind));
  }
  private async links() {
    const out = new Map<string, Link>();
    for (const key of await this.backend.keys(LINK)) {
      const link = (await this.backend.get(key)) as Link | undefined;
      if (link) out.set(link.slot, link);
    }
    return out;
  }
  private keep(link: Omit<Link, 'at'>) {
    return this.backend.write({ put: [[LINK + link.slot, { ...link, at: Date.now() }]] });
  }
  /** Everything the editors hold. One that can't be read says so, and the others still count. */
  private async work(notes: string[]) {
    const all: (EditorWork & { editor: string })[] = [];
    for (const e of this.editors)
      try {
        for (const w of await e.list()) all.push({ ...w, editor: e.label });
      } catch (error) {
        notes.push(`${e.label}’s work could not be read: ${(error as Error).message}`);
      }
    return all;
  }

  /** Take in what the editors changed since the project was last open, and see what else they hold. */
  pull(project: GameProject): Promise<SyncReport> {
    return this.alone(() => this.pullNow(project));
  }
  private async pullNow(project: GameProject): Promise<SyncReport> {
    await project.refresh();
    const report: SyncReport = { updated: [], conflicts: [], loose: [], elsewhere: [], notes: [] };
    const links = await this.links();
    const others = new Map((await this.store.list()).filter((p) => p.deleted === undefined).map((p) => [p.id, p.name]));
    for (const w of await this.work(report.notes)) {
      const link = links.get(w.slot);
      if (link && link.project !== project.id && others.has(link.project)) {
        report.elsewhere.push({ ...w, project: others.get(link.project)! });
        continue;
      }
      const doc = link?.project === project.id ? documentOf(project.manifest, link.doc) : undefined;
      if (!link || !doc) {
        report.loose.push(w);
        continue;
      }
      if (w.stamp === link.stamp) continue;
      try {
        const state = await this.compare(project, link, w);
        if (state === 'other work') {
          await this.backend.write({ delete: [LINK + w.slot] });
          report.loose.push(w);
        } else if (state === 'conflict') report.conflicts.push({ slot: w.slot, doc: link.doc, name: doc.name, editor: w.editor });
        else if (state === 'taken') report.updated.push({ doc: link.doc, name: doc.name, editor: w.editor });
      } catch (e) {
        report.notes.push(`The ${w.editor} editor’s version of “${doc.name}” was not taken over: ${(e as Error).message}`);
      }
    }
    return report;
  }
  /** One linked piece of work whose editor saved it again. */
  private async compare(project: GameProject, link: Link, w: EditorWork): Promise<'same' | 'taken' | 'conflict' | 'other work'> {
    const links = await this.links();
    const doc = documentOf(project.manifest, link.doc)!;
    const decide = (packed: Awaited<ReturnType<StudioSync['pack']>>) => {
      if (packed.hash === link.hash || packed.hash === doc.hash) return 'same';
      const old = link.identity.parts, next = packed.identity.parts;
      // Clearing a scene or starting an unrelated campaign can reuse the same slot and title.
      // Let the author decide whether these drafts should replace the original.
      if (old?.length && next) {
        if (!next.length && (doc.kind === 'scene' || doc.kind === 'world')) return 'conflict';
        if (doc.kind === 'campaign' && link.identity.key === packed.identity.key && !next.some((id) => old.includes(id)))
          return 'conflict';
      }
      if (!sameWork(link.identity, packed.identity)) return 'other work';
      return doc.hash === link.hash ? 'taken' : 'conflict';
    };
    const found: { state: ReturnType<typeof decide>; packed: Awaited<ReturnType<StudioSync['pack']>> }[] = [];
    await project.commit(`“${doc.name}” from the ${this.editorOf(w.slot).label} editor`, async (draft) => {
      const before = structuredClone(draft.manifest);
      const packed = await this.pack(project, draft, w, links, link.embeds, link.doc);
      const state = decide(packed);
      found.push({ state, packed });
      if (state === 'taken') await draft.write(link.doc, packed.data);
      else Object.assign(draft.manifest, before); // Packing may have added a score or a model.
    });
    const [{ state, packed }] = found;
    if (state === 'same' || state === 'taken') await this.keep({ ...link, stamp: w.stamp, hash: packed.hash, embeds: packed.embeds, identity: packed.identity });
    return state;
  }
  private async pack(project: GameProject, draft: ProjectDraft, w: EditorWork, links: ReadonlyMap<string, Link>, embeds: ProjectEmbeds = {}, linkedDoc?: string) {
    const editor = this.editorOf(w.slot);
    const to = projectPacker(draft, embeds);
    const data = await editor.pack(w.slot, {
      to,
      linked: (slot) => {
        const l = links.get(slot);
        const d = l?.project === project.id ? documentOf(draft.manifest, l.doc) : undefined;
        return d && projectRef(d.kind, l!.doc);
      },
    });
    // Worlds stores tiles and spawn. Its editor never owns the project's Play interface.
    if (linkedDoc && w.kind === 'world') {
      const { hud, sea, storm } = (await draft.read(linkedDoc)) as { hud?: string; sea?: boolean; storm?: boolean };
      if (sea === true) Object.assign(data as object, { sea });
      if (storm === true) Object.assign(data as object, { storm });
      if (hud) Object.assign(data as object, { hud });
    }
    return { data, hash: await hashText(canonicalJson(data)), embeds: to.embeds, identity: editor.identity(data) };
  }

  /** Add work to the project, in one step. What can't be added is named, and stays where it is with everything else. */
  add(project: GameProject, slots: readonly string[]) {
    return this.alone(() => this.addNow(project, slots));
  }
  private async addNow(project: GameProject, slots: readonly string[]) {
    const problems: string[] = [];
    const all = await this.work(problems);
    const links = await this.links();
    const mine = (slot: string) => {
      const l = links.get(slot);
      return l?.project === project.id && !!documentOf(project.manifest, l.doc);
    };
    const wanted = new Set(slots);
    // A campaign brings the map it was made on, unless that is in the project already.
    for (const w of all) if (wanted.has(w.slot) && w.needs && !mine(w.needs)) wanted.add(w.needs);
    const work = all.filter((w) => wanted.has(w.slot));
    const added: { slot: string; doc: string; name: string }[] = [];
    const fresh: Link[] = [];
    await project.commit(work.length === 1 ? `Added “${work[0].name}”` : `Added ${work.length} things from the editors`, async (draft) => {
      for (const w of work) {
        const problem =
          w.problem ??
          (
            await draft.attempt(async () => {
              const packed = await this.pack(project, draft, w, new Map([...links, ...fresh.map((l): [string, Link] => [l.slot, l])]));
              const same = Object.entries(draft.manifest.documents).find(([, d]) => d.kind === w.kind && d.hash === packed.hash)?.[0];
              const doc = same ?? (await draft.add(w.kind, w.name, packed.data));
              if (gameOf[w.kind]) draft.needs(gameOf[w.kind]);
              // Campaigns made on this world before its map was edited here follow the edited one now.
              const followed: Link[] = [];
              for (const l of links.values()) {
                const d = l.project === project.id ? documentOf(draft.manifest, l.doc) : undefined;
                if (d?.kind !== 'campaign' || all.find((x) => x.slot === l.slot)?.needs !== w.slot) continue;
                const world = w.slot.slice(w.slot.lastIndexOf(':') + 1);
                const before = d.hash;
                await draft.repoint(l.doc, projectRef('curbside-map', 'curbside/' + world), projectRef(w.kind, doc));
                // The editor would say the same now, so the two still agree.
                const hash = documentOf(draft.manifest, l.doc)!.hash;
                if (l.hash === before && hash !== before) followed.push({ ...l, hash });
              }
              fresh.push(...followed);
              fresh.push({ slot: w.slot, project: project.id, doc, stamp: w.stamp, hash: packed.hash, embeds: packed.embeds, identity: packed.identity, at: 0 });
              added.push({ slot: w.slot, doc, name: w.name });
            })
          )?.message;
        if (problem) problems.push(`“${w.name}” was not added: ${problem}`);
      }
      if (!draft.manifest.entry) {
        const first = added.find((a) => ['curbside-map', 'tether-map', 'world', 'scene'].includes(draft.manifest.documents[a.doc].kind));
        if (first) draft.set({ entry: projectRef(draft.manifest.documents[first.doc].kind, first.doc) });
      }
    });
    for (const l of fresh) await this.keep(l);
    return { added, problems };
  }

  /** Put a document in its editor, as the project has it, and say which page opens it. `over` is held work a person let go. */
  open(project: GameProject, id: string, over?: EditorWork): Promise<OpenResult> {
    return this.alone(async () => {
      const { conflicts } = await this.pullNow(project);
      const conflict = conflicts.find((c) => c.doc === id);
      if (conflict) return { conflict };
      const doc = documentOf(project.manifest, id);
      if (!doc) throw Error('That document is no longer in the project.');
      const editor = this.editorFor(doc.kind);
      if (!editor) throw Error('No editor here opens that.');
      const data = await project.read(id);
      const notes: string[] = [];
      const all = await this.work(notes);
      const links = await this.links();
      const mine = [...links.values()]
        .filter((l) => l.project === project.id && l.doc === id && editor.page(l.slot) && all.some((w) => w.slot === l.slot))
        .sort((a, b) => b.at - a.at);
      let slot = mine.find((l) => this.fits(project, l, data, links, all))?.slot;
      const link = slot !== undefined ? links.get(slot) : undefined;
      if (link && this.current(project, link, all)) return { url: editor.page(slot!)! };

      slot ??= editor.shared?.(data);
      const there = all.find((w) => w.slot === slot);
      const owner = slot !== undefined ? links.get(slot) : undefined;
      const waiting = conflicts.find((c) => c.slot === slot);
      if (waiting) return { conflict: waiting };
      if (there && owner?.project === project.id && documentOf(project.manifest, owner.doc)) {
        if (owner.stamp !== there.stamp) throw Error(`The ${there.editor} editor’s version of “${there.name}” could not be read, so nothing was opened over it.`);
      } else if (there && !(over?.slot === there.slot && over.stamp === there.stamp)) {
        const held = { held: there };
        // Also what was in this project and has been taken out: the editor may have the only copy.
        if (!owner || owner.project === project.id || !(await this.store.has(owner.project))) {
          if (!there.problem) return held;
        } else {
          // Another project's. If it was edited since, it goes home first.
          const other = (await this.store.open(owner.project)).project;
          if (!documentOf(other.manifest, owner.doc)) return held;
          const state = owner.stamp === there.stamp ? 'same' : await this.compare(other, owner, there);
          if (state === 'other work') return held;
          if (state === 'conflict') throw Error(`${there.editor} holds “${there.name}” of the project “${other.manifest.name}”, which was changed in both places. Open that project first.`);
        }
      }
      const from = projectUnpacker(project);
      const placed = await editor.place(slot, { id, name: doc.name, data }, from);
      const now = (await editor.list()).find((w) => w.slot === placed);
      if (!now) throw Error(`The ${editor.label} editor could not take it.`);
      await this.keep({ slot: placed, project: project.id, doc: id, stamp: now.stamp, hash: doc.hash, embeds: from.embeds, identity: editor.identity(data) });
      return { url: editor.page(placed)! };
    });
  }
  /** Whether both sides, and everything inside the document, are as they were when they last agreed. */
  private current(project: GameProject, link: Link, all: readonly EditorWork[]) {
    return (
      documentOf(project.manifest, link.doc)?.hash === link.hash &&
      all.find((w) => w.slot === link.slot)?.stamp === link.stamp &&
      Object.entries(link.embeds).every(([hash, ref]) => {
        const id = parseProjectRef(ref)!.id;
        return (project.manifest.documents[id] ?? project.manifest.assets[id])?.hash === hash;
      })
    );
  }
  /** A campaign kept beside a world of Curbside is shown on whatever map is there. It has to be the campaign's own. */
  private fits(project: GameProject, link: Link, data: unknown, links: ReadonlyMap<string, Link>, all: readonly EditorWork[]) {
    const world = /^studio:director:1:(.+)$/.exec(link.slot)?.[1];
    if (!world || world === 'import') return true;
    if (world === 'dead-air') return this.current(project, link, all); // Always shown on its own map.
    const map = (data as { map?: string }).map;
    const beside = 'studio:curbside:1:' + world;
    if (map === projectRef('curbside-map', 'curbside/' + world)) return !all.some((w) => w.slot === beside);
    const other = links.get(beside);
    return !!other && other.project === project.id && map === projectRef('curbside-map', other.doc) && this.current(project, other, all);
  }

  /** Settle a document that was changed in the project and in an editor. */
  settle(project: GameProject, conflict: SyncConflict, choice: 'editor' | 'project' | 'both') {
    return this.alone(async () => {
      await project.refresh();
      const links = await this.links();
      const link = links.get(conflict.slot);
      const w = (await this.editorOf(conflict.slot).list()).find((x) => x.slot === conflict.slot);
      const doc = link && documentOf(project.manifest, link.doc);
      if (!link || !w || !doc) throw Error('That has changed since. Look again.');
      const ours = await project.read(link.doc);
      let packed!: Awaited<ReturnType<StudioSync['pack']>>;
      let id = link.doc;
      await project.commit(`“${doc.name}” from the ${conflict.editor} editor`, async (draft) => {
        packed = await this.pack(project, draft, w, links, link.embeds, link.doc);
        if (choice === 'both') {
          id = await draft.add(doc.kind, `${doc.name.slice(0, 70)} (${conflict.editor} editor)`, packed.data);
          draft.manifest.documents[id].copyOf = link.doc;
        } else await draft.write(id, packed.data);
      });
      // The editor's version is in the project's history now, so keeping the project's own loses nothing.
      if (choice === 'project') await project.commit(`Kept the project’s “${doc.name}”`, (draft) => draft.write(id, ours));
      await this.keep({ ...link, doc: id, stamp: w.stamp, hash: packed.hash, embeds: packed.embeds, identity: packed.identity });
    });
  }
}
