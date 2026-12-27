/**
 * The first game's project as a beginner gets it: `examples/first-game/project` with every step, step 1 as
 * `src/main.ts`, and the packed engine in `vendor/`. `build-starter.mjs` zips it, `docs/first-game.mjs` plays it.
 * Needs `npm run build` first.
 */
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { npm } from './packed-game.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const from = join(root, 'examples/first-game');

/** The step files in order: `1-ground.ts` … */
export const STEPS = readdirSync(join(from, 'steps')).filter((f) => f.endsWith('.ts')).sort((a, b) => parseInt(a) - parseInt(b));

/** A step as a reader has it: without the `// #region` lines that say which part a lesson shows. */
export const stepText = (file) => readFileSync(join(from, 'steps', file), 'utf8').replace(/^[ \t]*\/\/ #(end)?region\b.*\n/gm, '');

/** Write the project into the empty folder `to`. */
export function writeProject(to) {
  assert.ok(existsSync(join(root, 'dist/index.js')), 'the engine is not built: npm run build');
  mkdirSync(join(to, 'vendor'), { recursive: true });
  cpSync(join(from, 'project'), to, { recursive: true, filter: (path) => !/[\\/](node_modules|dist)$/.test(path) });
  mkdirSync(join(to, 'steps'));
  for (const file of STEPS) writeFileSync(join(to, 'steps', file), stepText(file));
  writeFileSync(join(to, 'src/main.ts'), stepText(STEPS[0]));

  const [{ filename }] = JSON.parse(npm(root, 'pack', '--json', '--ignore-scripts', '--pack-destination', join(to, 'vendor')));
  renameSync(join(to, 'vendor', filename), join(to, 'vendor/fresnel-engine.tgz')); // the name package.json has for it
  const pkg = JSON.parse(readFileSync(join(to, 'package.json'), 'utf8'));
  // Exactly the versions this repository is tested with: what a beginner installs next year must still work.
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages;
  for (const [name, version] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }))
    if (name !== 'fresnel-engine') assert.equal(version, lock['node_modules/' + name].version, `examples/first-game/project/package.json: ${name}`);
  return filename;
}
