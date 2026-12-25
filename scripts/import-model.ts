/**
 * Models of a project folder from the command line:
 *
 *   npm run model -- import <project> <file.glb> [--into <model>] [--new] [--answer <part>=<new path>]… [--anyway]
 *   npm run model -- list <project>
 *   npm run model -- build <project> [<model>…] [--meshopt]
 *   npm run model -- watch <project> <file.glb> [--into <model>]
 *
 * `build` writes to `.fresnel/models/`, and keeps the results of its steps in `.fresnel/cache/`. Both can be deleted at
 * any time. `--answer` with nothing after `=` says that the part is gone.
 */
import { existsSync, watchFile } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import {
  buildProjectModel, importModel, MemoryProjectBackend, modelSetupKind, MODEL_SETUP_KIND, ProjectKinds, ProjectStore, readProjectFolder, syncProjectFolder, type BuildCache, type GameProject, type MeshPacker, type ModelSetup, type ReimportPlan,
} from '../src/experimental/index';
import { hudKind } from '../src/experimental/projectKinds';

/** A real folder as the project code knows it from a browser. */
function folder(path: string): FileSystemDirectoryHandle {
  const missing = (name: string): never => {
    throw Object.assign(Error(`“${name}” is not there`), { name: 'NotFoundError' });
  };
  const file = (name: string) => ({
    kind: 'file', name,
    async getFile() {
      const at = join(path, name), data = await readFile(at);
      return { name, size: data.byteLength, text: async () => data.toString('utf8'), arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) };
    },
    // Beside it first and then in its place, so that a stop in the middle leaves the old file whole.
    async createWritable() {
      const part = join(path, `.${name}.part`), chunks: Buffer[] = [];
      return {
        write: async (d: string | ArrayBuffer) => void chunks.push(typeof d === 'string' ? Buffer.from(d) : Buffer.from(d)),
        abort: async () => rm(part, { force: true }),
        close: async () => {
          await writeFile(part, Buffer.concat(chunks));
          await rename(part, join(path, name));
        },
      };
    },
  });
  return {
    kind: 'directory', name: basename(path),
    async getDirectoryHandle(name: string, o?: { create?: boolean }) {
      if (o?.create) await mkdir(join(path, name), { recursive: true });
      else if (!existsSync(join(path, name))) missing(name);
      return folder(join(path, name));
    },
    async getFileHandle(name: string, o?: { create?: boolean }) {
      if (!o?.create && !existsSync(join(path, name))) missing(name);
      return file(name);
    },
    removeEntry: (name: string) => rm(join(path, name)),
    async *values() {
      for (const e of await readdir(path, { withFileTypes: true })) if (e.isDirectory()) yield folder(join(path, e.name));
      else if (e.isFile()) yield file(e.name);
    },
  } as unknown as FileSystemDirectoryHandle;
}

class FolderCache implements BuildCache {
  constructor(private readonly at: string) {}
  async get(key: string): Promise<ArrayBuffer | undefined> {
    const data = await readFile(join(this.at, key)).catch(() => undefined);
    return data && (data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
  }
  async put(key: string, data: ArrayBuffer): Promise<void> {
    await mkdir(this.at, { recursive: true });
    await writeFile(join(this.at, `${key}.part`), Buffer.from(data));
    await rename(join(this.at, `${key}.part`), join(this.at, key));
  }
}

async function open(path: string): Promise<{ project: GameProject; save: () => Promise<void> }> {
  const kinds = new ProjectKinds().with(modelSetupKind, hudKind), root = folder(path), contents = await readProjectFolder(root, { kinds });
  for (const n of contents.notes ?? []) console.info(n);
  const project = await new ProjectStore(new MemoryProjectBackend(), { kinds }).add(contents), before = contents.manifest;
  return {
    project,
    async save() {
      const done = await syncProjectFolder(project, root, before);
      for (const n of done.notes) console.info(n);
      if (done.conflicts.length) console.info(`${done.conflicts.length} documents were changed here at the same time. Both versions are kept.`);
    },
  };
}
const models = (p: GameProject): [string, string][] => Object.entries(p.manifest.documents).filter(([, d]) => d.kind === MODEL_SETUP_KIND).map(([id, d]) => [id, d.name]);
function modelOf(p: GameProject, name: string): string {
  const hits = models(p).filter(([id, n]) => id === name || n === name);
  if (hits.length !== 1) throw Error(hits.length ? `${hits.length} models are called “${name}”. Use the ID.` : `The project has no model called “${name}”.`);
  return hits[0][0];
}

function tell(plan: ReimportPlan): void {
  const by = { key: 'its ID', path: 'its name', name: 'its name', shape: 'its shape', place: 'its place', answer: 'your answer' };
  for (const p of plan.parts) console.info(`  ${p.name}: ${p.what}${p.was ? `, was “${p.was}”` : ''}${p.by && p.what !== 'back' ? `, known by ${by[p.by]}` : ''}`);
  for (const m of plan.materials) console.info(`  material ${m.name}: ${m.what}${m.was ? `, was “${m.was}”` : ''}`);
  for (const c of plan.carried) console.info(`  ${c.name}: ${c.setting} ${c.why === 'guess' ? 'may need a look, the part has another shape or was turned or mirrored' : c.why === 'scale' ? 'was scaled with it' : 'stays on its spot, the origin was moved'}`);
  for (const q of plan.questions) console.info(`  Which part is “${q.path}” now?\n${q.candidates.map((c) => `    --answer '${q.id}=${c}'`).join('\n')}\n    --answer '${q.id}=' if it is gone`);
}

async function bring(path: string, file: string, options: { into?: string; asNew?: boolean; answers?: Record<string, string | null>; anyway?: boolean }): Promise<boolean> {
  const { project, save } = await open(path), data = await readFile(file);
  const done = await importModel(project, basename(file), data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer, { ...options, into: options.into && modelOf(project, options.into) });
  const name = project.manifest.documents[done.id].name;
  if (done.saved) await save();
  console.info(done.plan ? (done.saved ? `Imported ${name} again.` : done.plan.questions.length ? `${name} was not imported yet:` : `${name} has not changed.`) : `Imported ${name}.`);
  if (done.plan) tell(done.plan);
  return done.saved || !done.plan?.questions.length;
}

async function packer(): Promise<MeshPacker | undefined> {
  const name = 'meshoptimizer';
  try {
    return ((await import(name)) as { MeshoptEncoder: MeshPacker }).MeshoptEncoder;
  } catch {
    throw Error('--meshopt needs the package meshoptimizer (MIT): npm install --no-save meshoptimizer');
  }
}

async function main(args: string[]): Promise<number> {
  const plain: string[] = [], answers: Record<string, string | null> = {}, flags = new Set<string>();
  let into: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--into') into = args[++i];
    else if (args[i] === '--answer') {
      const [id, ...rest] = (args[++i] ?? '').split('=');
      if (!rest.length) throw Error('--answer needs <part>=<new path>');
      answers[id] = rest.join('=') || null;
    } else if (['--new', '--anyway', '--meshopt'].includes(args[i])) flags.add(args[i]);
    else if (args[i].startsWith('--')) throw Error(`${args[i]} is not known`);
    else plain.push(args[i]);
  }
  const [what, where, ...rest] = plain;
  if (!where || !['import', 'list', 'build', 'watch'].includes(what) || (['import', 'watch'].includes(what) && rest.length !== 1)) {
    console.error('npm run model -- import|watch <project> <file.glb> · list <project> · build <project> [<model>…]');
    return 2;
  }
  const path = resolve(where);
  if (!(await stat(path).catch(() => null))?.isDirectory()) throw Error(`There is no folder “${path}”`);
  if (what === 'import') return (await bring(path, rest[0], { into, asNew: flags.has('--new'), answers, anyway: flags.has('--anyway') })) ? 0 : 3;
  if (what === 'watch') {
    let busy = Promise.resolve();
    const run = (): void => {
      busy = busy.then(async () => void (await bring(path, rest[0], { into }))).catch((e: Error) => console.error(`Not imported: ${e.message}`));
    };
    run();
    // A file that is still being written is refused and read again at its next change.
    watchFile(rest[0], { interval: 500 }, (now, was) => { if (now.size && now.mtimeMs !== was.mtimeMs) run(); });
    console.info(`Watching ${rest[0]}. Stop with Ctrl+C.`);
    return new Promise(() => {});
  }
  const { project } = await open(path);
  if (what === 'list') {
    for (const [id, name] of models(project)) {
      const s = await project.read<ModelSetup>(id);
      console.info(`${name}  ${id}  from ${s.file}, ${await project.describe(id)}`);
    }
    return 0;
  }
  const cache = new FolderCache(join(path, '.fresnel', 'cache')), out = join(path, '.fresnel', 'models'), meshopt = flags.has('--meshopt') ? await packer() : undefined;
  await mkdir(out, { recursive: true });
  for (const id of rest.length ? rest.map((n) => modelOf(project, n)) : models(project).map(([m]) => m)) {
    const name = project.manifest.documents[id].name, built = await buildProjectModel(project, id, { cache, meshopt });
    // Two models may have one name.
    const file = `${project.manifest.documents[id].path.replace(/^.*\//, '').replace(/\.model\.json$/, '')}.glb`;
    await writeFile(join(out, file), Buffer.from(built.glb));
    const count = (r: Record<string, number>): string => Object.entries(r).map(([k, n]) => `${n} ${k}`).join(', ') || 'nothing';
    console.info(`${name}: ${file}, ${(built.glb.byteLength / 1024).toFixed(1)} KB, ${built.triangles.join(' / ')} triangles. Made ${count(built.made)}; kept ${count(built.kept)}.`);
    for (const i of built.issues) console.info(`  ${i}`);
  }
  return 0;
}

process.exitCode = await main(process.argv.slice(2)).catch((e: Error) => {
  console.error(e.message);
  return 1;
});
