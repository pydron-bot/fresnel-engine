/**
 * A game on the published package: packs the engine as it is built in `dist/`, copies the game to a directory outside
 * this repository and installs the packed file there. `external-game.mjs` plays the result, `build-storm-rescue.mjs`
 * puts it on the site, so the game people play is the one that was checked.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

export function npm(cwd, ...command) {
  const cli = process.env.npm_execpath;
  return execFileSync(cli ? process.execPath : 'npm', [...(cli ? [cli] : []), ...command], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

/** Install the game at `from` (relative to the repository) into `work`/game. */
export function installPacked(from, work) {
  const game = join(work, 'game');
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages;
  const [artifact] = JSON.parse(npm(root, 'pack', '--json', '--ignore-scripts', '--pack-destination', work));
  cpSync(join(root, from), game, { recursive: true, filter: (path) => !/[\\/](node_modules|dist)$/.test(path) });
  const pkg = JSON.parse(readFileSync(join(game, 'package.json'), 'utf8'));
  pkg.dependencies['fresnel-engine'] = 'file:../' + artifact.filename;
  // The versions this repository is tested with; ranges would test whatever came out last night.
  for (const group of [pkg.dependencies, pkg.devDependencies])
    for (const name of Object.keys(group)) if (name !== 'fresnel-engine') group[name] = lock['node_modules/' + name].version;
  writeFileSync(join(game, 'package.json'), JSON.stringify(pkg, null, 2));
  npm(game, 'install', '--no-audit', '--no-fund', '--prefer-offline', '--ignore-scripts');
  return { game, artifact };
}
