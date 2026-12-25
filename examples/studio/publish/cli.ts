import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { readProjectArchive } from '../../../src/experimental/projectArchive';
import { readProjectFiles } from '../../../src/experimental/projectFiles';
import { PROJECT_LIMITS } from '../../../src/experimental/projectManifest';
import missionPlayer from 'virtual:studio-mission';
import player from 'virtual:studio-player';
import { ComponentTypes } from '../../../src/experimental/components';
import { builtins } from '../project/components';
import { loadExtensions } from '../project/extensions';
import { prepareGame, extensionPreset } from './game';
import { buildSite, presets } from './site';

async function source(path: string) {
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
    { strict: true },
  );
}

const usage =
  'fresnel export <project folder or .fresnel.zip> --preset web|pwa|single [--out folder|game.zip|game.html] [--extension pack.studio.json]';
async function run() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      extension: { type: 'string', multiple: true },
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
  const game = await prepareGame(project, new ComponentTypes([...builtins, ...packages.map((p) => p.type)]));
  const item = packages.find((e) => e.output.id === values.preset);
  const preset = item ? await extensionPreset(project, game, item) : presets.find((p) => p.id === values.preset);
  if (!preset) throw Error('Unknown preset. ' + usage);
  const { json, used, skipped } = game;
  console.log(
    used.length + ' files · ' + used.reduce((n, v) => n + v.bytes, 0) + ' source bytes · ' + skipped + ' unused',
  );
  const site = await buildSite(project.manifest, json, preset, game.hasMission ? missionPlayer : player);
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
  console.error(error.message);
  process.exitCode = 1;
});
