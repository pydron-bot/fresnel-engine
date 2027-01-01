/**
 * Projects kept in one place, such as a browser's IndexedDB: saved in whole steps, undone in whole steps, and safe to
 * have open twice.
 *
 * A project is a small head record (the manifest, and the steps to undo) that names everything else by checksum. A save
 *   1. writes a journal: what the project is to become, from what, with every changed document,
 *   2. writes new binary files, one at a time,
 *   3. replaces the head, only if it is still the one this save started from, and clears the journal, in one go.
 * A page that dies before 3 leaves the project as it was and a journal, which the next open finishes when all the files
 * are there and drops when they aren't. A save that finds another tab's work puts the two together (`mergeProjects`),
 * and keeps both versions of a document that both changed.
 */
import { ENGINE_VERSION } from '../version';
import { canonicalJson, hashText, sameJson } from './canonicalJson';
import { ProjectKinds } from './projectKinds';
import {
  assetOf,
  checkProjectName,
  compareEngineVersions,
  documentOf,
  entryOf,
  fileNameFor,
  findProjectRefs,
  freePath,
  mapProjectRefs,
  mergeProjects,
  newManifest,
  newProjectId,
  parseProjectRef,
  pathProblem,
  PROJECT_LIMITS,
  ProjectError,
  readProjectManifest,
  resolveProjectRef,
  writeProjectManifest,
  type FoundReference,
  type ProjectAssetEntry,
  type ProjectBuild,
  type ProjectConflict,
  type ProjectDependency,
  type ProjectDocumentEntry,
  type ProjectManifest,
  type ProjectMerge,
  type ProjectRef,
  type ProjectReference,
} from './projectManifest';
import { isScriptFile, keepScripts, scriptEngine } from './projectScript';
import { sha256Hex } from './worldAssets';
import { headKey, textKey, assetKey, journalKey, lockName, UNDO_STEPS, type Head, type Step } from './projectRecords';
import { versionKey, retainedFiles, quotaError, releaseAutomatic } from './projectVersions';

export interface ProjectWrite {
  /** Write nothing unless this key holds a record of this commit (null: holds nothing). */
  expect?: { key: string; commit: string | null };
  put?: [key: string, value: unknown][];
  delete?: string[];
}
/** Where projects are kept. Text and bytes under string keys. */
export interface ProjectBackend {
  get(key: string): Promise<unknown>;
  keys(prefix: string): Promise<string[]>;
  /** All of it or none of it. False when `expect` did not hold. */
  write(batch: ProjectWrite): Promise<boolean>;
  /** Run one at a time under a name, among every page that has this storage open. */
  exclusive<T>(name: string, fn: () => Promise<T>): Promise<T>;
  /** Whether `exclusive` really reaches other pages. */
  readonly sharedLock: boolean;
  /** Tell other pages that a project changed, and hear it from them. */
  announce?(project: string): void;
  listen?(changed: (project: string) => void): () => void;
}

/** Everything in memory. For tests, and for a browser that keeps nothing. */
export class MemoryProjectBackend implements ProjectBackend {
  readonly sharedLock = true;
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly listeners = new Set<(project: string) => void>();
  constructor(readonly data = new Map<string, unknown>()) {}
  async get(key: string) {
    return structuredClone(this.data.get(key));
  }
  async keys(prefix: string) {
    return [...this.data.keys()].filter((k) => k.startsWith(prefix)).sort();
  }
  async write({ expect, put = [], delete: gone = [] }: ProjectWrite) {
    if (expect && ((this.data.get(expect.key) as { commit: string } | undefined)?.commit ?? null) !== expect.commit) return false;
    for (const [k, v] of put) this.data.set(k, structuredClone(v));
    for (const k of gone) this.data.delete(k);
    return true;
  }
  exclusive<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const next = (this.queues.get(name) ?? Promise.resolve()).then(fn, fn);
    this.queues.set(name, next.catch(() => {}));
    return next;
  }
  announce(project: string) {
    for (const f of this.listeners) f(project);
  }
  listen(changed: (project: string) => void) {
    this.listeners.add(changed);
    return () => this.listeners.delete(changed);
  }
}

/** A project's files, wherever they are: a store, an archive or a folder. */
export interface ProjectContents {
  manifest: ProjectManifest;
  text(id: string): Promise<string>;
  asset(id: string): Promise<ArrayBuffer>;
  /**
   * Checksums of what each file held, was called and where it was before, by ID, and of the project's own settings under
   * `project`. Tells which of two versions of a project is the older. See {@link projectBase}.
   */
  earlier?: Record<string, string[]>;
  /** What a person should know about how it was read. */
  notes?: string[];
  /** The manifest as the folder has it, when files in it are to be somewhere else. */
  held?: ProjectManifest;
}
interface Journal {
  project: string;
  commit: string;
  /** The commit it starts from, null for a new project. */
  base: string | null;
  baseManifest: string | null;
  manifest: string;
  label: string;
  at: number;
  /** Files that have to be there before it can be finished. */
  assets: { hash: string; bytes: number; name: string }[];
}
/** A deleted project can be brought back for this long. */
export const PROJECT_BIN_DAYS = 30;
/** Without locks between pages, a younger journal may still be somebody's running save. */
const LIVE_JOURNAL_MS = 120_000;

export interface ProjectInfo {
  id: string;
  name: string;
  savedAt: number;
  documents: number;
  assets: number;
  /** Of the binary files. */
  assetBytes: number;
  deleted?: number;
  /** Why it can't be opened by this version, when it can't. It stays as it is. */
  problem?: string;
}
/** A save that was cut off, and what became of it when the project was opened again. */
export interface ProjectRecovery {
  project: string;
  name: string;
  label: string;
  /** `waiting`: it could not be finished now, for a reason in the notes, and is tried again at the next open. */
  outcome: 'finished' | 'dropped' | 'waiting';
  conflicts: ProjectConflict[];
  notes: string[];
}
export interface ProjectSave {
  /** False when there was nothing to save. */
  changed: boolean;
  /** Whether another page had saved meanwhile, and the two were put together. */
  merged: boolean;
  conflicts: ProjectConflict[];
  notes: string[];
}
interface Facts {
  refs: FoundReference[];
  detail: string;
}

export class ProjectStore {
  /** Called before each write of a save. For progress, and for tests that stop one part-way. */
  onStep?: (step: 'journal' | 'asset' | 'commit') => void | Promise<void>;
  readonly kinds: ProjectKinds;
  readonly dependencies: Readonly<Record<string, ProjectDependency>>;
  private readonly facts = new Map<string, Facts>();
  constructor(
    readonly backend: ProjectBackend,
    options: { kinds?: ProjectKinds; /** The games and extensions here, by name. */ dependencies?: Record<string, ProjectDependency> } = {},
  ) {
    this.kinds = options.kinds ?? new ProjectKinds();
    this.dependencies = options.dependencies ?? {};
  }

  /** Every project, the last saved first. */
  async list(): Promise<ProjectInfo[]> {
    const out: ProjectInfo[] = [];
    for (const key of await this.backend.keys('head:')) {
      const head = (await this.backend.get(key)) as Head | undefined;
      if (!head) continue;
      const id = key.slice(5);
      const base = { id, savedAt: head.at, ...(head.deleted !== undefined && { deleted: head.deleted }) };
      if (head.deleted !== undefined && Date.now() - head.deleted > PROJECT_BIN_DAYS * 864e5) {
        await this.purge(id);
        continue;
      }
      try {
        const m = readProjectManifest(head.manifest);
        const assets = Object.values(m.assets);
        out.push({ ...base, name: m.name, documents: Object.keys(m.documents).length, assets: assets.length, assetBytes: assets.reduce((n, a) => n + a.bytes, 0) });
      } catch (e) {
        let name = 'Project';
        try {
          name = String((JSON.parse(head.manifest) as { name: string }).name).slice(0, PROJECT_LIMITS.nameLength);
        } catch {
          // Not even JSON.
        }
        out.push({ ...base, name, documents: 0, assets: 0, assetBytes: 0, problem: (e as Error).message });
      }
    }
    return out.sort((a, b) => b.savedAt - a.savedAt);
  }

  create(name: string) {
    const manifest = newManifest(name);
    const none = () => Promise.reject(Error('Empty'));
    return this.add({ manifest, text: none, asset: none });
  }
  /** Keep a project read from a file or a folder, or a copy of one kept here. Refused when its ID is taken. */
  async add(contents: ProjectContents, label = 'Created'): Promise<GameProject> {
    const manifest = structuredClone(contents.manifest);
    const texts = new Map<string, string>();
    for (const [id, d] of Object.entries(manifest.documents)) texts.set(d.hash, await contents.text(id));
    const assets = new Map(Object.entries(manifest.assets).map(([id, a]) => [a.hash, () => contents.asset(id)] as const));
    await this.save({ project: manifest.id, base: null, mine: manifest, texts, assets, label });
    return (await this.open(manifest.id)).project;
  }
  async copy(contents: ProjectContents, name = `${contents.manifest.name.slice(0, PROJECT_LIMITS.nameLength - 5)} copy`) {
    checkProjectName(name);
    return this.add({ ...contents, manifest: { ...structuredClone(contents.manifest), id: newProjectId('p'), name } }, 'Copied');
  }
  async has(id: string) {
    return (await this.backend.get(headKey(id))) !== undefined;
  }

  /** Open a project, finishing or dropping a save that was cut off. */
  async open(id: string): Promise<{ project: GameProject; recovered: ProjectRecovery[] }> {
    const recovered = await this.recover(id);
    const project = new GameProject(this, id);
    await this.backend.exclusive(lockName(id), () => this.collect(id));
    await project.refresh();
    return { project, recovered };
  }
  /** Finish or drop every save that was cut off, also of projects that never got to exist. */
  async recoverAll() {
    const projects = new Set((await this.backend.keys('journal:')).map((k) => k.split(':')[1]));
    const out: ProjectRecovery[] = [];
    for (const id of projects) out.push(...(await this.recover(id)));
    return out;
  }

  /** Put it in the bin, where it stays for {@link PROJECT_BIN_DAYS} days. */
  async remove(id: string) {
    await this.stamp(id, Date.now());
  }
  async restore(id: string) {
    await this.stamp(id, undefined);
  }
  private async stamp(id: string, deleted: number | undefined) {
    await this.backend.exclusive(lockName(id), async () => {
      const head = (await this.backend.get(headKey(id))) as Head | undefined;
      if (head) await this.backend.write({ expect: { key: headKey(id), commit: head.commit }, put: [[headKey(id), { ...head, deleted }]] });
    });
    this.backend.announce?.(id);
  }
  /** Delete it for good. */
  async purge(id: string) {
    await this.backend.exclusive(lockName(id), async () => {
      const keys = [headKey(id), versionKey(id)];
      for (const kind of ['text', 'asset', 'journal', 'cache']) keys.push(...(await this.backend.keys(`${kind}:${id}:`)));
      await this.backend.write({ delete: keys });
    });
    this.backend.announce?.(id);
  }

  // ---- saving --------------------------------------------------------------------------------
  /** Used by {@link GameProject.commit}. `texts` and `assets` hold what may not be stored yet, by checksum. */
  async save(change: {
    project: string;
    base: { commit: string; manifest: ProjectManifest } | null;
    mine: ProjectManifest;
    texts: ReadonlyMap<string, string>;
    assets: ReadonlyMap<string, () => Promise<ArrayBuffer>>;
    label: string;
  }): Promise<ProjectSave & { head: string }> {
    try {
      return await this.persist(change);
    } catch (error) {
      if (!quotaError(error)) throw error;
      // Versions are optional. Keep the current head and named versions intact.
      const id = change.project;
      const freed = await this.backend.exclusive(lockName(id), async () => {
        if (!this.backend.sharedLock || !(await releaseAutomatic(this.backend, id))) return false;
        await this.collect(id);
        return true;
      });
      if (!freed) throw error;
      const result = await this.persist(change);
      result.notes.push('Storage was short. Removed unnamed versions to save the latest edit. Export a backup.');
      return result;
    }
  }
  private async persist(change: Parameters<ProjectStore['save']>[0]): Promise<ProjectSave & { head: string }> {
    const { project, base, texts, assets, label } = change;
    return this.backend.exclusive(lockName(project), async () => {
      const mine = await this.withMissing(project, change.mine, texts, base?.manifest);
      const manifest = writeProjectManifest(mine);
      const have = new Set(await this.backend.keys(`asset:${project}:`));
      const wanted = new Map(Object.values(mine.assets).map((a) => [a.hash, a]));
      const journal: Journal = {
        project,
        commit: crypto.getRandomValues(new Uint32Array(3)).join('-'),
        base: base?.commit ?? null,
        baseManifest: base && canonicalJson(base.manifest),
        manifest,
        label,
        at: Date.now(),
        assets: [...wanted.values()].map((a) => ({ hash: a.hash, bytes: a.bytes, name: a.name })),
      };
      const named = new Set(Object.values(mine.documents).map((d) => d.hash));
      await this.onStep?.('journal');
      await this.backend.write({
        put: [...[...texts].filter(([hash]) => named.has(hash)).map(([hash, text]): [string, unknown] => [textKey(project, hash), text]), [journalKey(project, journal.commit), journal]],
      });
      try {
        for (const [hash, load] of assets) {
          const entry = wanted.get(hash);
          if (!entry || have.has(assetKey(project, hash))) continue;
          const data = await load();
          if (data.byteLength !== entry.bytes) throw new ProjectError(`“${entry.name}” changed while it was being saved.`);
          await this.onStep?.('asset');
          await this.backend.write({ put: [[assetKey(project, hash), data]] });
        }
        return await this.finish(journal);
      } catch (e) {
        // Still alive, so nothing has to be recovered later. What was written is collected at the next open.
        await this.backend.write({ delete: [journalKey(project, journal.commit)] }).catch(() => {});
        throw e;
      }
    });
  }
  /** The last step of a save, and all of a recovery. Under the project's lock. */
  private async finish(j: Journal): Promise<ProjectSave & { head: string }> {
    for (let attempt = 0; attempt < 8; attempt++) {
      const head = (await this.backend.get(headKey(j.project))) as Head | undefined;
      const mine = readProjectManifest(j.manifest);
      let next = mine;
      let merge: Pick<ProjectSave, 'conflicts' | 'notes'> = { conflicts: [], notes: [] };
      const merged = !!head && head.commit !== j.base;
      if (merged) {
        if (!j.baseManifest) throw new ProjectError('That project is already here.');
        const theirs = readProjectManifest(head.manifest);
        const m = mergeProjects(readProjectManifest(j.baseManifest), mine, theirs);
        // Something only this page still knew, such as a step another tab took back and then replaced, may be cleared away.
        const kept = new Set([...(await this.backend.keys(`text:${j.project}:`)), ...(await this.backend.keys(`asset:${j.project}:`))]);
        for (const [id, d] of Object.entries(m.manifest.documents)) if (!kept.has(textKey(j.project, d.hash))) this.leaveOut(m, id);
        for (const [id, a] of Object.entries(m.manifest.assets)) if (!kept.has(assetKey(j.project, a.hash))) this.leaveOut(m, id);
        next = await this.withMissing(j.project, m.manifest, new Map(), theirs);
        merge = m;
      }
      if (head?.deleted !== undefined) merge.notes.push('This project was put in the bin elsewhere. It is back, because it was changed here.');
      next.engine = { ...next.engine, saved: ENGINE_VERSION };
      const manifest = writeProjectManifest(next);
      const put: [string, unknown][] = [];
      let past: Step[] = [];
      if (head) {
        const hash = await hashText(head.manifest);
        put.push([textKey(j.project, hash), head.manifest]);
        past = [...head.past, { label: j.label, at: j.at, manifest: hash }].slice(-UNDO_STEPS);
      }
      const record: Head = { commit: j.commit, revision: (head?.revision ?? 0) + 1, at: j.at, manifest, past, future: [] };
      put.push([headKey(j.project), record]);
      await this.onStep?.('commit');
      if (await this.backend.write({ expect: { key: headKey(j.project), commit: head?.commit ?? null }, put, delete: [journalKey(j.project, j.commit)] })) {
        // Reclaim obsolete versions throughout long sessions. Cleanup cannot undo a committed save.
        if (record.revision % 8 === 0 && record.revision > UNDO_STEPS)
          await this.collect(j.project).catch(() => {});
        this.backend.announce?.(j.project);
        return { changed: true, merged, ...merge, head: j.commit };
      }
    }
    throw Error('Another tab keeps saving this project. Close it and try again.');
  }
  private leaveOut({ manifest, notes }: Pick<ProjectMerge, 'manifest' | 'notes'>, id: string) {
    const { kind, name } = entryOf(manifest, id)!;
    notes.push(`“${name}” had been taken out in another tab, and its file is gone. It was left out.`);
    manifest.missing[id] = { kind, name };
    delete manifest.documents[id];
    delete manifest.assets[id];
  }
  private async recover(id: string): Promise<ProjectRecovery[]> {
    const out: ProjectRecovery[] = [];
    if (!(await this.backend.keys(`journal:${id}:`)).length) return out;
    await this.backend.exclusive(lockName(id), async () => {
      const journals: { key: string; save: Journal }[] = [];
      for (const key of await this.backend.keys(`journal:${id}:`)) {
        const save = (await this.backend.get(key)) as Journal | undefined;
        if (save) journals.push({ key, save });
      }
      const head = (await this.backend.get(headKey(id))) as Head | undefined;
      for (const { key, save: j } of journals.sort((a, b) => a.save.at - b.save.at)) {
        if (!this.backend.sharedLock && Date.now() - j.at < LIVE_JOURNAL_MS) continue;
        const report = { project: id, name: 'Project', label: j.label, conflicts: [], notes: [] };
        // An unreadable current version must never be overwritten, even by an older journal.
        if (head) {
          try {
            report.name = readProjectManifest(head.manifest).name;
          } catch (e) {
            out.push({ ...report, outcome: 'waiting', notes: [(e as Error).message] });
            continue;
          }
        }
        try {
          if (j.project !== id || key !== journalKey(id, j.commit) || typeof j.manifest !== 'string' || !Array.isArray(j.assets))
            throw new ProjectError('The interrupted save is damaged.');
          const next = readProjectManifest(j.manifest);
          if (next.id !== id) throw new ProjectError('This save belongs to another project.');
          report.name = next.name;
          const have = new Set(await this.backend.keys(`asset:${id}:`));
          if (!Object.values(next.assets).every((a) => have.has(assetKey(id, a.hash))))
            throw new ProjectError('The interrupted save is missing files.');
          const { conflicts, notes } = await this.finish(j);
          out.push({ ...report, outcome: 'finished', conflicts, notes });
        } catch (e) {
          // Keep newer formats and transient failures for another attempt.
          const drop = e instanceof ProjectError && !e.newer;
          if (drop) await this.backend.write({ delete: [key] });
          out.push({ ...report, outcome: drop ? 'dropped' : 'waiting', notes: [(e as Error).message] });
        }
      }
    });
    return out;
  }
  /** @internal Release unreferenced files after pruning local checkpoints. */
  async reclaim(id: string) {
    await this.backend.exclusive(lockName(id), () => this.collect(id));
  }
  /** Under the project lock. Repair missing history even when another tab may be saving. */
  private async collect(id: string) {
    const head = (await this.backend.get(headKey(id))) as Head | undefined;
    if (!head) return;
    const live = new Set(await retainedFiles(this.backend, id));
    const retain = (m: ProjectManifest) => {
      for (const d of Object.values(m.documents)) live.add(textKey(id, d.hash));
      for (const a of Object.values(m.assets)) live.add(assetKey(id, a.hash));
    };
    retain(readProjectManifest(head.manifest));
    const valid = new Set<string>();
    let newer = false;
    await Promise.all([...head.past, ...head.future].map(async (s) => {
      const key = textKey(id, s.manifest);
      const text = await this.backend.get(key);
      if (typeof text !== 'string') return;
      try {
        retain(readProjectManifest(text));
        live.add(key);
        valid.add(s.manifest);
      } catch (e) {
        if (!(e instanceof ProjectError) || e.newer) newer = true;
      }
    }));
    if (newer) return; // Another version might need files we do not recognise.
    const past = head.past.filter((s) => valid.has(s.manifest));
    const future = head.future.filter((s) => valid.has(s.manifest));
    const repair = past.length !== head.past.length || future.length !== head.future.length;
    const gone: string[] = [];
    // Without a shared lock, an unfinished save could still need its new blobs.
    if (this.backend.sharedLock && !(await this.backend.keys(`journal:${id}:`)).length) {
      for (const prefix of ['text', 'asset', 'cache']) {
        for (const k of await this.backend.keys(`${prefix}:${id}:`)) {
          const owner = prefix === 'cache' ? textKey(id, k.slice(k.lastIndexOf(':') + 1)) : k;
          if (live.has(owner)) continue;
          gone.push(k);
          this.facts.delete(k);
        }
      }
    }
    if (repair || gone.length) await this.backend.write({
      expect: { key: headKey(id), commit: head.commit },
      put: repair ? [[headKey(id), { ...head, past, future }]] : [],
      delete: gone,
    });
  }

  // ---- what is in a document -----------------------------------------------------------------
  private factsKey(project: string, entry: Pick<ProjectDocumentEntry, 'kind' | 'hash'>) {
    return `cache:${project}:facts1:${entry.kind}:${entry.hash}`;
  }
  /** @internal Warm a small batch of reference summaries. Read full documents one by one on cache misses. */
  async warmReferences(project: string, entries: ProjectDocumentEntry[]) {
    const keys = new Set(entries.map((d) => this.factsKey(project, d)));
    await Promise.all([...keys].map(async (key) => {
      if (this.facts.has(key)) return;
      const facts = await this.backend.get(key) as Facts | undefined;
      if (facts) {
        if (this.facts.size >= 512) this.facts.delete(this.facts.keys().next().value!);
        this.facts.set(key, facts);
      }
    }));
  }
  /** References and a short description, worked out once for each version of a document and kept in the cache. */
  async factsOf(project: string, entry: Pick<ProjectDocumentEntry, 'kind' | 'hash'>, texts?: ReadonlyMap<string, string>): Promise<Facts> {
    const key = this.factsKey(project, entry);
    // Bound the per-tab cache even where cross-tab locking prevents collection.
    if (this.facts.size >= 512 && !this.facts.has(key)) this.facts.delete(this.facts.keys().next().value!);
    const known = this.facts.get(key) ?? ((await this.backend.get(key)) as Facts | undefined);
    if (known) {
      this.facts.set(key, known);
      return known;
    }
    const text = texts?.get(entry.hash) ?? ((await this.backend.get(textKey(project, entry.hash))) as string | undefined);
    if (text === undefined) return { refs: [], detail: 'Its file is missing from this browser' };
    const data = JSON.parse(text) as unknown;
    let detail = '';
    try {
      detail = this.kinds.documents.get(entry.kind)?.describe?.(data) ?? '';
    } catch {
      // A description is a nicety.
    }
    const facts = { refs: findProjectRefs(data), detail };
    this.facts.set(key, facts);
    await this.backend.write({ put: [[key, facts]] }).catch(() => {});
    return facts;
  }
  /** Fill in what the documents still refer to and the manifest doesn't have, with the last known name. */
  private async withMissing(project: string, m: ProjectManifest, texts: ReadonlyMap<string, string>, before?: ProjectManifest): Promise<ProjectManifest> {
    const missing: ProjectManifest['missing'] = {};
    const note = (ref: ProjectRef) => {
      const r = parseProjectRef(ref)!;
      if (r.dependency || entryOf(m, r.id)) return;
      const last = (before && entryOf(before, r.id)) ?? (Object.hasOwn(m.missing, r.id) ? m.missing[r.id] : before && Object.hasOwn(before.missing, r.id) ? before.missing[r.id] : undefined);
      missing[r.id] = { kind: last?.kind ?? r.kind, name: last?.name ?? '' };
    };
    if (m.entry) note(m.entry);
    for (const d of Object.values(m.documents)) for (const { ref } of (await this.factsOf(project, d, texts)).refs) note(ref);
    return { ...m, missing };
  }
}

/** Changes to a project, collected and then saved in one step. */
export class ProjectDraft {
  readonly texts = new Map<string, string>();
  readonly files = new Map<string, () => Promise<ArrayBuffer>>();
  constructor(
    private readonly project: GameProject,
    readonly manifest: ProjectManifest,
  ) {}
  /** Make some of the changes, or none of them when that throws, and carry on. Returns what went wrong. */
  async attempt(change: () => Promise<void>): Promise<Error | undefined> {
    const before = structuredClone(this.manifest);
    try {
      await change();
      return undefined;
    } catch (e) {
      Object.assign(this.manifest, before);
      return e as Error;
    }
  }
  private entry(id: string) {
    const e = entryOf(this.manifest, id);
    if (!e) throw new ProjectError('That is no longer in the project.');
    return e;
  }
  private async keep(kind: string, name: string, data: unknown) {
    const k = this.project.store.kinds.documents.get(kind);
    try {
      if (typeof data !== 'object' || data === null) throw Error('it is empty');
      k?.check(data);
    } catch (e) {
      throw new ProjectError(`“${name}” can’t be saved: ${(e as Error).message}`);
    }
    const text = canonicalJson(data);
    if (text.length > PROJECT_LIMITS.documentBytes) throw new ProjectError(`“${name}” is larger than ${PROJECT_LIMITS.documentBytes >> 20} MB, the most one document can be.`);
    const hash = await hashText(text);
    this.texts.set(hash, text);
    return hash;
  }
  /** The data of a document as it is in this draft. */
  async read(id: string): Promise<unknown> {
    const d = documentOf(this.manifest, id);
    const text = d && this.texts.get(d.hash);
    return text !== undefined ? JSON.parse(text) : this.project.read(id);
  }
  /** Add a document. Returns its ID, for good. */
  async add(kind: string, name: string, data: unknown, place: { folder?: string; id?: string } = {}) {
    checkProjectName(name);
    const k = this.project.store.kinds.documents.get(kind);
    const id = place.id ?? newProjectId('d');
    if (entryOf(this.manifest, id)) throw new ProjectError('That ID is already used.');
    const hash = await this.keep(kind, name, data);
    this.manifest.documents[id] = { kind, name: name.trim(), hash, path: freePath(this.manifest, place.folder ?? k?.folder ?? 'Other', fileNameFor(name), k?.extension ?? `${kind}.json`) };
    if (isScriptFile(this.manifest.documents[id]) && compareEngineVersions(this.manifest.engine.min, scriptEngine())! < 0)
      this.manifest.engine.min = scriptEngine();
    return id;
  }
  async write(id: string, data: unknown) {
    const d = documentOf(this.manifest, id);
    if (!d) throw new ProjectError('That document is no longer in the project.');
    d.hash = await this.keep(d.kind, d.name, data);
  }
  /** Add a binary file. The same bytes twice are one file. */
  async addAsset(kind: string, name: string, data: ArrayBuffer, extension: string) {
    const clean = name.trim().slice(0, PROJECT_LIMITS.nameLength) || 'File';
    const hash = await this.check(kind, clean, data);
    const same = Object.entries(this.manifest.assets).find(([, a]) => a.hash === hash && a.kind === kind);
    this.files.set(hash, async () => data);
    if (same) return same[0];
    const id = newProjectId('a');
    const folder = this.project.store.kinds.assets.get(kind)?.folder ?? 'Assets';
    this.manifest.assets[id] = { kind, name: clean, hash, bytes: data.byteLength, path: freePath(this.manifest, folder, this.assetFile(clean, hash, extension), extension) };
    return id;
  }
  /** New bytes under the same ID, so everything that uses it follows. Also fills in one that is missing. */
  async replaceAsset(id: string, data: ArrayBuffer, extension: string, as?: { kind: string; name: string }) {
    const a = assetOf(this.manifest, id);
    const { kind, name } = a ?? as ?? this.manifest.missing[id] ?? { kind: 'model', name: 'File' };
    const hash = await this.check(kind, name || 'File', data);
    this.files.set(hash, async () => data);
    const folder = a ? a.path.slice(0, Math.max(0, a.path.lastIndexOf('/'))) : (this.project.store.kinds.assets.get(kind)?.folder ?? 'Assets');
    this.manifest.assets[id] = {
      ...(a ?? { kind, name: name || 'File' }),
      hash,
      bytes: data.byteLength,
      path: freePath(this.manifest, folder, this.assetFile(name || 'File', hash, extension), extension, id),
    };
    delete this.manifest.missing[id];
  }
  private assetFile(name: string, hash: string, extension: string) {
    const stem = name.toLowerCase().endsWith('.' + extension) ? name.slice(0, -extension.length - 1) : name;
    return `${fileNameFor(stem)}-${hash.slice(0, 12)}`;
  }
  private async check(kind: string, name: string, data: ArrayBuffer) {
    if (!data.byteLength || data.byteLength > PROJECT_LIMITS.assetBytes) throw new ProjectError(`“${name}” is empty or larger than ${PROJECT_LIMITS.assetBytes >> 20} MB.`);
    try {
      this.project.store.kinds.assets.get(kind)?.check?.(data);
    } catch (e) {
      throw new ProjectError(`“${name}” can’t be used: ${(e as Error).message}`);
    }
    return sha256Hex(data);
  }
  /** Changes the name and the file with it. Nothing that refers to it notices. */
  rename(id: string, name: string) {
    checkProjectName(name);
    const e = this.entry(id);
    if (e.name === name.trim()) return;
    e.name = name.trim();
    const slash = e.path.lastIndexOf('/');
    const folder = e.path.slice(0, Math.max(0, slash));
    const file = e.path.slice(slash + 1);
    if ('bytes' in e) {
      const extension = file.slice(file.lastIndexOf('.') + 1);
      e.path = freePath(this.manifest, folder, this.assetFile(name, e.hash, extension), extension, id);
    } else {
      const extension = this.project.store.kinds.documents.get(e.kind)?.extension;
      e.path = freePath(this.manifest, folder, fileNameFor(name), extension && file.endsWith('.' + extension) ? extension : file.slice(file.indexOf('.', 1) + 1), id);
    }
  }
  /** Into another folder of the project, `''` for the top. */
  move(id: string, folder: string) {
    const e = this.entry(id);
    const clean = folder.normalize('NFC').replace(/^\/+|\/+$/g, '');
    const file = e.path.slice(e.path.lastIndexOf('/') + 1);
    const problem = pathProblem(clean ? `${clean}/${file}` : file);
    if (problem) throw new ProjectError(`That folder can’t be used: ${problem}.`);
    if (!('bytes' in e)) keepScripts({ ...e, path: clean ? `${clean}/${file}` : file });
    const dot = file.indexOf('.', 1);
    e.path = freePath(this.manifest, clean, file.slice(0, dot), file.slice(dot + 1), id);
  }
  /** Take it out. What refers to it says it is missing, and by which name, until that is mended. */
  remove(id: string) {
    const e = this.entry(id);
    delete this.manifest.documents[id];
    delete this.manifest.assets[id];
    this.manifest.missing[id] = { kind: e.kind, name: e.name };
  }
  duplicate(id: string) {
    const d = this.entry(id);
    const copy = newProjectId('bytes' in d ? 'a' : 'd');
    const { copyOf: _, ...rest } = d;
    if ('bytes' in rest) this.manifest.assets[copy] = rest;
    else this.manifest.documents[copy] = rest;
    this.rename(copy, `${d.name.slice(0, PROJECT_LIMITS.nameLength - 5)} copy`);
    return copy;
  }
  /** Bring back something that was removed, as it last was. False when no step to undo still has it. */
  async bringBack(id: string) {
    const lost = await this.project.lost(id);
    if (!lost || entryOf(this.manifest, id)) return false;
    const section = ('bytes' in lost ? this.manifest.assets : this.manifest.documents) as Record<string, ProjectDocumentEntry | ProjectAssetEntry>;
    const slash = lost.path.lastIndexOf('/');
    const dot = lost.path.indexOf('.', slash + 2);
    section[id] = { ...lost, path: freePath(this.manifest, lost.path.slice(0, Math.max(0, slash)), lost.path.slice(slash + 1, dot), lost.path.slice(dot + 1)) };
    delete this.manifest.missing[id];
    return true;
  }
  /** Change a reference in one document (or, for null, the project's start). `undefined` takes it out. */
  async repoint(from: string | null, old: ProjectRef, next: ProjectRef | undefined) {
    if (from === null) {
      if (this.manifest.entry === old) this.manifest.entry = next ?? null;
      return;
    }
    const data = mapProjectRefs(await this.read(from), (ref) => (ref === old ? next : ref));
    const kind = documentOf(this.manifest, from)?.kind;
    await this.write(from, (next === undefined && kind && this.project.store.kinds.documents.get(kind)?.without?.(data)) || data);
  }
  set(fields: { name?: string; entry?: ProjectRef | null; dependencies?: Record<string, string>; builds?: Record<string, ProjectBuild> }) {
    if (fields.name !== undefined) checkProjectName(fields.name, 'a project name');
    Object.assign(this.manifest, fields, fields.name !== undefined && { name: fields.name.trim() });
  }
  /** The project says it takes things from this game or extension. */
  needs(dependency: string) {
    const here = this.project.store.dependencies[dependency];
    if (here && !Object.hasOwn(this.manifest.dependencies, dependency)) this.manifest.dependencies[dependency] = here.version;
  }
}

/** One project, open. Its manifest is the last one saved or loaded here; {@link refresh} takes over other pages' work. */
export class GameProject {
  private head!: Head;
  private current!: ProjectManifest;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(
    readonly store: ProjectStore,
    readonly id: string,
  ) {}
  get manifest(): Readonly<ProjectManifest> {
    return this.current;
  }
  /** Changes with every save. */
  get commitId() {
    return this.head.commit;
  }
  get savedAt() {
    return this.head.at;
  }
  /** What undo would take back, or null. */
  get undoLabel() {
    return this.head.past.at(-1)?.label ?? null;
  }
  get redoLabel() {
    return this.head.future.at(-1)?.label ?? null;
  }
  /** Take over what is stored. True when that was newer. */
  async refresh() {
    const head = (await this.store.backend.get(headKey(this.id))) as Head | undefined;
    if (!head) throw new ProjectError('That project is not on this device.');
    if (this.head?.commit === head.commit) {
      this.head = head; // A bin stamp or history repair does not change the document version.
      return false;
    }
    this.current = readProjectManifest(head.manifest);
    this.head = head;
    return true;
  }
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => {});
    return next;
  }

  async text(id: string): Promise<string> {
    const d = documentOf(this.current, id);
    if (!d) throw new ProjectError('That document is not in the project.');
    const text = await this.store.backend.get(textKey(this.id, d.hash));
    if (typeof text !== 'string') throw new ProjectError(`The file of “${d.name}” is missing from this browser.`);
    return text;
  }
  /** A document's data, with its references as they are. */
  async read<T = unknown>(id: string): Promise<T> {
    return JSON.parse(await this.text(id)) as T;
  }
  async asset(id: string): Promise<ArrayBuffer> {
    const a = assetOf(this.current, id);
    if (!a) throw new ProjectError('That file is not in the project.');
    const data = await this.store.backend.get(assetKey(this.id, a.hash));
    if (!(data instanceof ArrayBuffer) || data.byteLength !== a.bytes) throw new ProjectError(`“${a.name}” is missing from this browser, or damaged.`);
    return data;
  }
  contents(): ProjectContents {
    return { manifest: structuredClone(this.current), text: (id) => this.text(id), asset: (id) => this.asset(id) };
  }
  /** Read-only restore points, newest first. Inspecting one never moves the undo cursor. */
  restorePoints() {
    return this.head.past.slice().reverse().map(({ label, at, manifest }) => ({ label, at, hash: manifest }));
  }
  /** Read a retained revision by manifest checksum. History cleanup can retire it between reads. */
  async restorePoint(hash: string): Promise<ProjectContents> {
    const expired = () => new ProjectError('This restore point is no longer available. Choose another.');
    if (!this.head.past.some((s) => s.manifest === hash)) throw expired();
    const get = async (key: string) => {
      const value = await this.store.backend.get(textKey(this.id, key));
      if (typeof value !== 'string' || (await hashText(value)) !== key) throw expired();
      return value;
    };
    const manifest = readProjectManifest(await get(hash));
    return {
      manifest,
      text: async (id) => {
        const d = documentOf(manifest, id);
        if (!d) throw expired();
        return get(d.hash);
      },
      asset: async (id) => {
        const a = assetOf(manifest, id);
        if (!a) throw expired();
        const bytes = await this.store.backend.get(assetKey(this.id, a.hash));
        if (!(bytes instanceof ArrayBuffer) || bytes.byteLength !== a.bytes || (await sha256Hex(bytes)) !== a.hash) throw expired();
        return bytes;
      },
    };
  }
  /** What every file and setting was in the steps that can still be undone, for {@link ProjectContents.earlier}. */
  async earlier(): Promise<Record<string, string[]>> {
    const seen = new Map<string, Set<string>>();
    const note = (m: ProjectManifest, set: (known: Set<string>, value: string) => void) => {
      for (const [id, value] of states(m)) {
        if (!seen.has(id)) seen.set(id, new Set());
        set(seen.get(id)!, value);
      }
    };
    for (const s of this.head.past) note(JSON.parse((await this.store.backend.get(textKey(this.id, s.manifest))) as string) as ProjectManifest, (known, v) => known.add(v));
    note(this.current, (known, v) => known.delete(v));
    const out: Record<string, string[]> = {};
    for (const [id, values] of seen) out[id] = await Promise.all([...values].map(stateHash));
    return out;
  }

  /** Make changes and save them as one step, under a label a person will read next to Undo. Nothing is saved if it throws. */
  commit(label: string, change: (draft: ProjectDraft) => void | Promise<void>): Promise<ProjectSave> {
    return this.serial(async () => {
      const base = { commit: this.head.commit, manifest: this.current };
      const draft = new ProjectDraft(this, structuredClone(this.current));
      await change(draft);
      if (sameJson(draft.manifest, this.current)) return { changed: false, merged: false, conflicts: [], notes: [] };
      const { head: _, ...result } = await this.store.save({ project: this.id, base, mine: draft.manifest, texts: draft.texts, assets: draft.files, label });
      await this.refresh();
      return result;
    });
  }
  /** Make this project what `contents` is, keeping its own ID, as one step that can be undone. */
  replace(contents: ProjectContents, label: string) {
    return this.commit(label, async (draft) => {
      for (const [id, d] of Object.entries(contents.manifest.documents)) draft.texts.set(d.hash, await contents.text(id));
      for (const [id, a] of Object.entries(contents.manifest.assets)) draft.files.set(a.hash, () => contents.asset(id));
      Object.assign(draft.manifest, structuredClone(contents.manifest), { id: this.id });
    });
  }
  /**
   * Put someone else's changes together with this project's, both made since `base`: what a folder or a file holds, and
   * what is here. Documents both changed are kept twice.
   */
  async mergeIn(base: ProjectManifest, theirs: ProjectContents, label: string) {
    let merge: Pick<ProjectSave, 'conflicts' | 'notes'> = { conflicts: [], notes: [] };
    const result = await this.commit(label, async (draft) => {
      const m = mergeProjects(base, theirs.manifest, draft.manifest);
      merge = m;
      for (const [id, d] of Object.entries(theirs.manifest.documents)) draft.texts.set(d.hash, await theirs.text(id));
      for (const [id, a] of Object.entries(theirs.manifest.assets)) draft.files.set(a.hash, () => theirs.asset(id));
      Object.assign(draft.manifest, m.manifest, { id: this.id });
    });
    return { ...result, conflicts: [...merge.conflicts, ...result.conflicts], notes: [...merge.notes, ...result.notes] };
  }
  /** Take back the last step, whichever page made it. False when there is none, or when this page hadn't seen it yet. */
  undo() {
    return this.step('past');
  }
  redo() {
    return this.step('future');
  }
  private step(from: 'past' | 'future') {
    return this.serial(async () => {
      const done = await this.store.backend.exclusive(lockName(this.id), async () => {
        if (await this.refresh()) return false;
        const head = this.head;
        if (head.deleted !== undefined) return false;
        const step = head[from].at(-1);
        if (!step) return false;
        const manifest = (await this.store.backend.get(textKey(this.id, step.manifest))) as string;
        const hash = await hashText(head.manifest);
        const back: Step = { label: step.label, at: step.at, manifest: hash };
        const next: Head = {
          commit: crypto.getRandomValues(new Uint32Array(3)).join('-'),
          revision: head.revision + 1,
          at: Date.now(),
          manifest,
          past: from === 'past' ? head.past.slice(0, -1) : [...head.past, back],
          future: from === 'past' ? [...head.future, back] : head.future.slice(0, -1),
        };
        return this.store.backend.write({
          expect: { key: headKey(this.id), commit: head.commit },
          put: [
            [textKey(this.id, hash), head.manifest],
            [headKey(this.id), next],
          ],
        });
      });
      if (done) {
        await this.refresh();
        this.store.backend.announce?.(this.id);
      }
      return done;
    });
  }

  /** Every reference in the project, whole or broken. */
  async references(): Promise<ProjectReference[]> {
    const out: ProjectReference[] = [];
    const m = this.current;
    if (m.entry) out.push(resolveProjectRef(m, null, { ref: m.entry, at: 'entry' }, this.store.dependencies));
    const docs = Object.entries(m.documents);
    for (let i = 0; i < docs.length; i += 24) {
      const batch = docs.slice(i, i + 24);
      if (docs.length > 8) await this.store.warmReferences(this.id, batch.map(([, d]) => d));
      for (const [id, d] of batch)
        for (const found of (await this.store.factsOf(this.id, d)).refs)
          out.push(resolveProjectRef(m, id, found, this.store.dependencies));
    }
    return out;
  }
  async describe(id: string) {
    const d = documentOf(this.current, id);
    return d ? (await this.store.factsOf(this.id, d)).detail : '';
  }
  /** The last entry of something that was removed, from the steps that can still be undone. */
  async lost(id: string): Promise<ProjectDocumentEntry | ProjectAssetEntry | undefined> {
    for (const s of [...this.head.past, ...this.head.future].sort((a, b) => b.at - a.at)) {
      const text = (await this.store.backend.get(textKey(this.id, s.manifest))) as string | undefined;
      const e = text && entryOf(JSON.parse(text) as ProjectManifest, id);
      if (e) return e;
    }
    return undefined;
  }
}

/** One field of a file or a setting of the project, as text. A file's content is its checksum alone. */
const state = (field: string, value: unknown) => `${field} ${canonicalJson(value ?? null)}`;
const stateHash = async (text: string) => (/^[0-9a-f]{64}$/.test(text) ? text : hashText(text));
function* states(m: ProjectManifest): Generator<[id: string, value: string]> {
  for (const [id, e] of [...Object.entries(m.documents), ...Object.entries(m.assets)]) {
    yield [id, e.hash];
    yield [id, state('name', e.name)];
    yield [id, state('path', e.path)];
  }
  yield ['project', state('name', m.name)];
  yield ['project', state('entry', m.entry)];
  for (const section of ['dependencies', 'builds'] as const) for (const [key, v] of Object.entries(m[section])) yield ['project', state(`${section} ${key}`, v)];
}
/**
 * {@link ProjectContents.earlier} for a project put together from others: everything any of them held or knew of that it
 * does not hold itself. A device that has one of those versions then sees that this one is newer.
 */
export async function joinedHistory(result: ProjectManifest, from: readonly Pick<ProjectContents, 'manifest' | 'earlier'>[]): Promise<Record<string, string[]>> {
  const seen = new Map<string, Set<string>>();
  const note = (id: string, hash: string) => void (seen.get(id) ?? seen.set(id, new Set()).get(id)!).add(hash);
  for (const { manifest, earlier = {} } of from) {
    for (const [id, hashes] of Object.entries(earlier)) for (const hash of hashes) note(id, hash);
    for (const [id, value] of states(manifest)) note(id, await stateHash(value));
  }
  for (const [id, value] of states(result)) seen.get(id)?.delete(await stateHash(value));
  return Object.fromEntries([...seen].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, hashes]) => [id, [...hashes].sort()]));
}
/**
 * A starting point for merging a copy of a project that went its own way, for example edited on another device: for each
 * file and setting, the version both knew. Where neither history says, it is one that neither has, so a merge keeps both
 * versions of a document, and of a name the one that is here with a note of the other.
 */
export async function projectBase(project: GameProject, theirs: ProjectContents): Promise<ProjectManifest> {
  const ours = project.manifest;
  const [weHad, theyHad] = [await project.earlier(), theirs.earlier ?? {}];
  const had = async (from: Record<string, string[]>, id: string, value: string) => Object.hasOwn(from, id) && from[id].includes(await stateHash(value));
  /** Of two values, the older one, or undefined when nobody knows. */
  const older = async <T>(id: string, field: string, a: T, b: T): Promise<T | undefined> => {
    if (sameJson(a, b) || (await had(theyHad, id, state(field, a)))) return a;
    return (await had(weHad, id, state(field, b))) ? b : undefined;
  };
  const base = structuredClone(ours) as ProjectManifest;
  for (const section of ['documents', 'assets'] as const) {
    const out: Record<string, ProjectDocumentEntry | ProjectAssetEntry> = {};
    for (const id of new Set([...Object.keys(ours[section]), ...Object.keys(theirs.manifest[section])])) {
      const [a, b] = [entryOf(ours, id), entryOf(theirs.manifest, id)];
      if (a && b) {
        const known = a.hash === b.hash || (await had(theyHad, id, a.hash)) ? a : (await had(weHad, id, b.hash)) ? b : { ...a, hash: '' };
        out[id] = { ...known, name: (await older(id, 'name', a.name, b.name)) ?? '', path: (await older(id, 'path', a.path, b.path)) ?? '' };
      } else if (a ? await had(theyHad, id, a.hash) : await had(weHad, id, b!.hash)) out[id] = (a ?? b)!;
    }
    base[section] = out as never;
  }
  base.name = (await older('project', 'name', ours.name, theirs.manifest.name)) ?? '';
  base.entry = (await older('project', 'entry', ours.entry, theirs.manifest.entry)) ?? null;
  for (const section of ['dependencies', 'builds'] as const) {
    const [a, b] = [ours[section], theirs.manifest[section]] as Record<string, unknown>[];
    const out: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const known = await older('project', `${section} ${key}`, a[key], b[key]);
      if (known !== undefined) out[key] = known;
    }
    base[section] = out as never;
  }
  return base;
}
