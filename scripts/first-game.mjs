/**
 * The first game's project as a beginner gets it: `examples/first-game/project` with every step, step 1 as
 * `src/main.ts`, and the packed engine in `vendor/`. `build-starter.mjs` zips it, `docs/first-game.mjs` plays it.
 * Needs `npm run build` first.
 */
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { npm } from './packed-game.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const from = join(root, 'examples/first-game');

/** The step files in order: `1-ground.ts` … */
export const STEPS = readdirSync(join(from, 'steps')).filter((f) => f.endsWith('.ts')).sort((a, b) => parseInt(a) - parseInt(b));

/** Write the project into the empty folder `to`. */
export function writeProject(to) {
  assert.ok(existsSync(join(root, 'dist/index.js')), 'the engine is not built: npm run build');
  mkdirSync(join(to, 'vendor'), { recursive: true });
  cpSync(join(from, 'project'), to, { recursive: true, filter: (path) => !/[\\/](node_modules|dist)$/.test(path) });
  cpSync(join(from, 'steps'), join(to, 'steps'), { recursive: true });
  cpSync(join(from, 'steps', STEPS[0]), join(to, 'src/main.ts'));

  const [{ filename }] = JSON.parse(npm(root, 'pack', '--json', '--ignore-scripts', '--pack-destination', join(to, 'vendor')));
  const file = join(to, 'package.json');
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  pkg.dependencies['fresnel-engine'] = 'file:vendor/' + filename;
  // Exactly the versions this repository is tested with: what a beginner installs next year must still work.
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages;
  for (const [name, version] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }))
    if (name !== 'fresnel-engine') assert.equal(version, lock['node_modules/' + name].version, `examples/first-game/project/package.json: ${name}`);
  writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
  return filename;
}
