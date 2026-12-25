/** Models in a project: the file, its setup, and who uses what (`importModel`, `buildProjectModel`, `ProjectUses`). */
import { parseProjectRef, ProjectError, projectRef, type ProjectManifest } from '../projectManifest';
import type { GameProject, ProjectDraft, ProjectSave } from '../projectStore';
import { sha256Hex } from '../worldAssets';
import { buildModel, type BuildModelOptions, type BuiltModel } from './buildModel';
import { MODEL_SETUP_KIND, type ModelSetup } from './modelSetup';
import { firstImport, planReimport, type ReimportPlan } from './reimport';

export interface ImportedModel {
  /** The setup's ID in the project. */
  id: string;
  /** What changed, for a file that was there before. */
  plan: ReimportPlan | null;
  /** False when the file is the one the project already has, or asks something first. */
  saved: boolean;
  /** Documents another page saved in the same moment. Both versions are kept. */
  conflicts: ProjectSave['conflicts'];
}
const nameOf = (file: string): string => file.replace(/^.*[\\/]/, '').replace(/\.glb$/i, '').trim().slice(0, 100) || 'Model';
const setups = (m: Readonly<ProjectManifest>): [string, { name: string }][] => Object.entries(m.documents).filter(([, d]) => d.kind === MODEL_SETUP_KIND);

/** The setup made for a file of this name, or undefined. */
export async function setupForFile(project: GameProject, file: string): Promise<string | undefined> {
  const plain = file.replace(/^.*[\\/]/, ''), found: string[] = [];
  for (const [id] of setups(project.manifest)) if ((await project.read<ModelSetup>(id)).file === plain) found.push(id);
  if (found.length > 1) throw new ProjectError(`${found.length} models came from “${plain}”. Say which one this is.`);
  return found[0];
}

/**
 * Bring a GLB into a project, or a newer version of one that is there: the file under the ID it has, so that
 * everything that uses it follows, and its setup with everything that was set. One step, undone whole.
 *
 * `into` says which model it is; without it, the one that came from a file of the same name, or a new one. With open
 * questions nothing is saved unless `anyway` is set. Then the settings in question wait in the setup.
 */
export async function importModel(project: GameProject, file: string, bytes: ArrayBuffer, options: { into?: string; asNew?: boolean; answers?: Readonly<Record<string, string | null>>; anyway?: boolean } = {}): Promise<ImportedModel> {
  // What another page saved since counts too.
  await project.refresh();
  const plain = file.replace(/^.*[\\/]/, ''), id = options.into ?? (options.asNew ? undefined : await setupForFile(project, plain));
  if (id === undefined) {
    let made = '';
    const { conflicts } = await project.commit(`Imported ${nameOf(plain)}`, async (draft) => {
      const asset = await draft.addAsset('model', nameOf(plain), bytes, 'glb');
      made = await draft.add(MODEL_SETUP_KIND, nameOf(plain), firstImport(bytes, projectRef('model', asset), plain));
    });
    return { id: made, plan: null, saved: true, conflicts };
  }
  if (project.manifest.documents[id]?.kind !== MODEL_SETUP_KIND) throw new ProjectError('That is not a model of this project.');
  const hash = await sha256Hex(bytes);
  const look = async (setup: ModelSetup, manifest: Readonly<ProjectManifest>): Promise<{ plan: ReimportPlan; asset: string; same: boolean }> => {
    const asset = parseProjectRef(setup.source)!.id;
    return { plan: planReimport(setup, bytes, { file: plain, answers: options.answers }), asset, same: manifest.assets[asset]?.hash === hash };
  };
  const first = await look(await project.read<ModelSetup>(id), project.manifest);
  const waits = (l: typeof first): boolean => (l.same && l.plan.same) || (l.plan.questions.length > 0 && !options.anyway);
  let { plan } = first, saved = !waits(first);
  if (!saved) return { id, plan, saved, conflicts: [] };
  const { conflicts } = await project.commit(`Imported ${project.manifest.documents[id].name} again`, async (draft: ProjectDraft) => {
    // Another change of this page may have been under way: this step starts from what is there now.
    const now = await look((await draft.read(id)) as ModelSetup, draft.manifest);
    plan = now.plan;
    saved = !waits(now);
    if (!saved) return;
    if (!now.same) await draft.replaceAsset(now.asset, bytes, 'glb', { kind: 'model', name: nameOf(plain) });
    await draft.write(id, plan.setup);
  });
  return { id, plan, saved, conflicts };
}

/** The file a game loads for a model, made anew where something changed. */
export async function buildProjectModel(project: GameProject, id: string, options: BuildModelOptions): Promise<BuiltModel> {
  const setup = await project.read<ModelSetup>(id);
  return buildModel(await project.asset(parseProjectRef(setup.source)!.id), setup, options);
}

/** Who uses what in a project, over any number of steps. Made once; make another after a change. */
export class ProjectUses {
  private constructor(private readonly down: ReadonlyMap<string, ReadonlySet<string>>, private readonly up: ReadonlyMap<string, ReadonlySet<string>>) {}

  static async of(project: GameProject): Promise<ProjectUses> {
    const down = new Map<string, Set<string>>(), up = new Map<string, Set<string>>();
    const add = (m: Map<string, Set<string>>, a: string, b: string): void => void (m.get(a) ?? m.set(a, new Set()).get(a)!).add(b);
    for (const r of await project.references()) {
      const to = parseProjectRef(r.ref);
      if (!to || to.dependency || r.from === null) continue;
      add(down, r.from, to.id);
      add(up, to.id, r.from);
    }
    return new ProjectUses(down, up);
  }
  /** What this needs, by ID, nearest first. Things that need each other are listed once. */
  needs(id: string): string[] {
    return walk(this.down, [id]);
  }
  /** What has to be looked at again when any of these change, nearest first. */
  affectedBy(...ids: string[]): string[] {
    return walk(this.up, ids);
  }
}
function walk(edges: ReadonlyMap<string, ReadonlySet<string>>, from: readonly string[]): string[] {
  const seen = new Set(from), out: string[] = [];
  let next = [...from];
  while (next.length) {
    const more: string[] = [];
    for (const id of next) for (const to of edges.get(id) ?? []) {
      if (seen.has(to)) continue;
      seen.add(to);
      more.push(to);
    }
    out.push(...more);
    next = more;
  }
  return out;
}
