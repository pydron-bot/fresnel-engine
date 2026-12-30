import forestPlayer from 'virtual:studio-forest';
import { rename, unlink, lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { writeProjectArchive, readProjectArchive } from '../../../src/experimental/projectArchive';
import { readProjectFiles } from '../../../src/experimental/projectFiles';
import { PROJECT_LIMITS } from '../../../src/experimental/projectManifest';
import motionPlayer from 'virtual:studio-motion';
import missionPlayer from 'virtual:studio-mission';
import player from 'virtual:studio-player';
import { ComponentTypes } from '../../../src/experimental/components';
import { builtins } from '../project/components';
import { loadExtensions } from '../project/extensions';
import { prepareGame, extensionPreset } from './game';
import { buildSite, presets } from './site';
import { preflight, checkDownload, exportLimit } from './preflight';
import { merge, compare, snapshot, contents } from '../team/review';
import { joinedHistory } from '../../../src/experimental/projectStore';
import { display, type Change, type Answers } from '../team/fields';

async function source(path: string, strict = true) {
  const info = await lstat(path).catch(() => {
    throw Error('There is no project at “' + path + '”.');
  });
  if (info.isFile()) {
    if (info.size > PROJECT_LIMITS.totalBytes) throw Error('Choose a project archive smaller than 1 GB.');
    return readProjectArchive(new Blob([new Uint8Array(await readFile(path))]));
  }
  if (!info.isDirectory()) throw Error('Choose a project folder or a .fresnel.zip file.');
  const paths = new Set<string>();
  async function walk(folder: string) {
    for (const item of await readdir(join(path, folder), { withFileTypes: true })) {
      if (item.name.startsWith('.')) continue;
      const key = folder + item.name;
      if (item.isDirectory()) await walk(key + '/');
      else if (item.isFile()) paths.add(key);
      else throw Error('Remove links and special files from the project folder: ' + key);
    }
  }
  await walk('');
  return readProjectFiles(
    {
      paths: [...paths],
      async bytes(key, limit) {
        if (!paths.has(key)) throw Error('Missing project file: ' + key);
        const file = join(path, key);
        if ((await lstat(file)).size > limit) throw Error(key + ' is too large.');
        return new Uint8Array(await readFile(file)).buffer;
      },
    },
    { strict },
  );
}

const usage =
  'fresnel preflight <game folder or .zip or .html> [--json]\n' +
  'fresnel export <project folder or .fresnel.zip> --preset web|pwa|single [--out folder|game.zip|game.html] [--extension pack.studio.json] [--source]\n' +
  'fresnel diff <a> <b> [--json]\n' +
  'fresnel merge <base> <ours> <theirs> [--pick /path=ours|theirs] [--rest ours|theirs] [--out result.fresnel.zip | --driver] [--json]';
const brief = (v: unknown) => {
  const s = display(v);
  return s.length > 140 ? s.slice(0, 137) + '…' : s;
};
/** Names and texts are somebody else's. One line each, and nothing in them that a terminal would act on. */
const plain = (line: string) => line.replace(/[\p{Cc}\p{Bidi_Control}]+/gu, ' ');
const say = (line: string) => console.log(plain(line));
const describe = (v: Change) => v.message + ' · ' + brief(v.before) + ' → ' + brief(v.after);
async function review(
  paths: string[],
  options: { json?: boolean; pick?: string[]; rest?: string; out?: string; driver?: boolean },
) {
  const [cmd, ...args] = paths;
  if (args.length !== (cmd === 'merge' ? 3 : 2) || (options.out && options.driver)) throw Error(usage);
  const inputs = await Promise.all(args.map((path) => source(path, false)));
  const snapshots = await Promise.all(inputs.map(snapshot));
  if (cmd === 'diff') {
    const changes = compare(snapshots[0], snapshots[1]);
    if (options.json) console.log(JSON.stringify(changes));
    else for (const line of changes.length ? changes.map(describe) : ['No changes.']) say(line);
    return;
  }
  const answers: Answers = Object.create(null);
  for (const option of options.pick ?? []) {
    const match = /^(\/.*)=(ours|theirs)$/.exec(option);
    if (!match) throw Error('Use --pick /path=ours or --pick /path=theirs.');
    answers[match[1]] = match[2] as 'ours' | 'theirs';
  }
  const picked = Object.keys(answers),
    { rest } = options;
  if (rest !== undefined && rest !== 'ours' && rest !== 'theirs') throw Error('Use --rest ours or --rest theirs.');
  // One answer can settle a question that was asked before it. Only a path that never was one is a mistake.
  const asked = picked.length ? (await merge(snapshots[0], snapshots[1], snapshots[2])).questions : [];
  let review = await merge(snapshots[0], snapshots[1], snapshots[2], answers);
  // An answer can lead to another question, such as a file that one side deleted and the other still uses.
  for (let open; rest && (open = review.questions.filter((q) => !q.choice)).length; ) {
    for (const q of open) answers[q.path] = rest;
    review = await merge(snapshots[0], snapshots[1], snapshots[2], answers);
  }
  const { result, questions, issues, changes, notes, left } = review;
  for (const key of picked)
    if (![...asked, ...questions].some((q) => q.path === key)) throw Error('No question for ' + key);
  const open = questions.filter((q) => !q.choice);
  if (options.json) console.log(JSON.stringify({ changes, questions, issues, notes, left }));
  else {
    for (const c of changes) say(describe(c));
    for (const c of left) say(c.message + ' · deleted in ours, still in theirs');
    for (const q of open) {
      say(describe(q));
      say('  --pick ' + q.path + '=ours or =theirs');
    }
    for (const line of [...issues, ...notes]) say(line);
    console.log(changes.length + ' changes · ' + open.length + ' open questions · ' + issues.length + ' issues');
  }
  if (open.length || issues.length) {
    process.exitCode = 1;
    return;
  }
  if (!options.driver && !options.out) return;
  if (options.driver && !(await lstat(args[1])).isFile()) throw Error('The Git driver needs project archives.');
  // Whoever has one of the three versions can then see that this one is newer.
  const earlier = await joinedHistory(result.manifest, inputs);
  const { blob } = await writeProjectArchive({ ...contents(result, inputs), earlier });
  const data = new Uint8Array(await blob.arrayBuffer());
  if (options.driver) {
    // Git passes temporary filenames without extensions. Replace ours atomically only after a clean review.
    const tmp = args[1] + '.' + crypto.randomUUID();
    try {
      await writeFile(tmp, data, { flag: 'wx' });
      await rename(tmp, args[1]);
    } catch (e) {
      await unlink(tmp).catch(() => {});
      throw e;
    }
  } else await writeFile(options.out!, data, { flag: 'wx' });
}
async function checkInput(path: string) {
  const info = await lstat(path);
  let left = exportLimit;
  const files = new Map<string, ArrayBuffer>();
  async function bytes(file: string) {
    const stat = await lstat(file);
    if (!stat.isFile() || stat.size > left || files.size >= 4096)
      throw Error('Choose a regular game export under 384 MiB and 4096 files. Remove links.');
    const data = new Uint8Array(await readFile(file));
    left -= data.byteLength;
    return data.buffer;
  }
  if (!info.isDirectory()) return checkDownload(new Blob([await bytes(path)]), /\.html?$/i.test(path));
  async function walk(dir: string) {
    for (const item of await readdir(join(path, dir), { withFileTypes: true })) {
      const key = dir + item.name;
      if (item.isDirectory()) await walk(key + '/');
      else files.set(key, await bytes(join(path, key)));
    }
  }
  await walk('');
  return preflight(files);
}

async function run() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      driver: { type: 'boolean' },
      pick: { type: 'string', multiple: true },
      rest: { type: 'string' },
      extension: { type: 'string', multiple: true },
      source: { type: 'boolean', default:false },
      preset: { type: 'string', default: 'web' },
      out: { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  const [command, input] = positionals;
  if (command === 'preflight' && positionals.length === 2) {
    const findings = await checkInput(input);
    if (values.json) console.log(JSON.stringify(findings));
    else if (!findings.length) say('Web files checked. Test playback at the published address.');
    else for (const f of findings) say(f.level + ' · ' + f.path + ' · ' + f.advice);
    if (findings.some((f) => f.level === 'error')) process.exitCode = 1;
    return;
  }
  if (command === 'diff' || command === 'merge') return review(positionals, values);
  if (command !== 'export' || positionals.length !== 2) throw Error(usage);
  const packages = loadExtensions(
    await Promise.all(
      (values.extension ?? []).map(async (path) => {
        if ((await lstat(path)).size > 32768) throw Error('Choose a package under 32 KB.');
        return readFile(path, 'utf8');
      }),
    ),
  );
  const project = await source(input);
  const game = await prepareGame(project, new ComponentTypes([...builtins, ...packages.map((p) => p.type)]),values.source);
  const item = packages.find((e) => e.output.id === values.preset);
  const preset = item ? await extensionPreset(project, game, item) : presets.find((p) => p.id === values.preset);
  if (!preset) throw Error('Unknown preset. ' + usage);
  const { json, used, skipped } = game;
  console.log(
    used.length + ' files · ' + used.reduce((n, v) => n + v.bytes, 0) + ' source bytes · ' + skipped + ' unused',
  );
  const site = await buildSite(project.manifest, json, preset, game.hasTrees ? forestPlayer : game.hasMission ? missionPlayer : game.hasMotion ? motionPlayer : player);
  const findings = preflight(site.files);
  for (const f of findings) say(f.level + ' · ' + f.path + ' · ' + f.advice);
  if (findings.some((f) => f.level === 'error')) throw Error('Fix the web files before publishing.');
  const out = values.out ?? (preset.base === 'single' ? 'game.html' : 'game');
  if (out.endsWith(site.extension)) {
    await writeFile(out, new Uint8Array(await site.blob.arrayBuffer()), { flag: 'wx' });
  } else {
    if (/\.(html|zip)$/i.test(out))
      throw Error('Choose a new folder or a ' + site.extension + ' file for this preset.');
    await mkdir(out, { recursive: true });
    if ((await readdir(out)).length) throw Error('Choose an empty output folder.');
    for (const [key, bytes] of site.files) await writeFile(join(out, key), new Uint8Array(bytes), { flag: 'wx' });
  }
  console.log(
    'Created ' +
      out +
      ' · ' +
      (out.endsWith(site.extension)
        ? site.blob.size
        : [...site.files.values()].reduce((n, b) => n + b.byteLength, 0)) +
      ' bytes',
  );
}
run().catch((error) => {
  console.error(error.message.endsWith(usage) ? error.message : plain(error.message));
  process.exitCode = ['merge', 'diff'].includes(process.argv[2]) ? 2 : 1;
});
