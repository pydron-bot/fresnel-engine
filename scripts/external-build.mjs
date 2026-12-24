/**
 * Storm Rescue, built the way someone else would: the engine is packed, the game is copied out of this repository, and
 * the packed file is installed there. `external-game.mjs` plays the result; the site publishes it.
 *
 *   npm run build && npm run build:storm-rescue        (writes dist-demo/storm-rescue; --out=<dir> for another place)
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

function npm(cwd, ...command) {
  const cli = process.env.npm_execpath;
  return execFileSync(cli ? process.execPath : 'npm', [...(cli ? [cli] : []), ...command], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}
export const filesIn = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
export const bytesIn = (files) => files.reduce((n, f) => n + readFileSync(f).byteLength, 0);

/** Pack the engine into `work` and install it in a copy of the game there. */
export function installGame(work) {
  const game = join(work, 'game');
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages;
  const [artifact] = JSON.parse(npm(root, 'pack', '--json', '--ignore-scripts', '--pack-destination', work));
  cpSync(join(root, 'external/storm-rescue'), game, {
    recursive: true,
    filter: (path) => !/[\\/](node_modules|dist)$/.test(path),
  });
  const pkg = JSON.parse(readFileSync(join(game, 'package.json'), 'utf8'));
  pkg.dependencies['fresnel-engine'] = 'file:../' + artifact.filename;
  // The versions this repository is tested with; ranges would test whatever came out last night.
  for (const group of [pkg.dependencies, pkg.devDependencies])
    for (const name of Object.keys(group)) if (name !== 'fresnel-engine') group[name] = lock['node_modules/' + name].version;
  writeFileSync(join(game, 'package.json'), JSON.stringify(pkg, null, 2));
  npm(game, 'install', '--no-audit', '--no-fund', '--prefer-offline', '--ignore-scripts');
  return { game, artifact };
}

/** Typecheck and build the copy, and move the result to `out`. */
export function buildGame(game, out) {
  npm(game, 'run', 'build');
  rmSync(out, { recursive: true, force: true });
  cpSync(join(game, 'dist'), out, { recursive: true });
  rmSync(join(game, 'dist'), { recursive: true });
  return filesIn(out);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const arg = process.argv.find((a) => a.startsWith('--out='))?.slice('--out='.length);
  const out = resolve(root, arg ?? 'dist-demo/storm-rescue');
  const work = mkdtempSync(join(tmpdir(), 'storm-rescue-'));
  const started = Date.now();
  try {
    const files = buildGame(installGame(work).game, out);
    console.log(`Storm Rescue built on the packed engine: ${files.length} files, ${(bytesIn(files) / 1e6).toFixed(1)} MB, in ${((Date.now() - started) / 1000).toFixed(0)} s`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
