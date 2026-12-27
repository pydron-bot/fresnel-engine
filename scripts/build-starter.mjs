/**
 * The first game's project as a download: `dist-demo/get/first-game.zip` (`--out=<file>` for another place), with the
 * packed engine inside. Checked by unpacking it into an empty folder, installing and building it there.
 * Needs `npm run build` first, and the programs `zip` and `unzip`.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeProject } from './first-game.mjs';
import { npm } from './packed-game.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const out = resolve(root, args.out ?? 'dist-demo/get/first-game.zip');
const work = mkdtempSync(join(tmpdir(), 'first-game-zip-'));
try {
  const engine = writeProject(join(work, 'first-game'));
  mkdirSync(dirname(out), { recursive: true });
  rmSync(out, { force: true });
  execFileSync('zip', ['-qrX', out, 'first-game'], { cwd: work });

  const empty = join(work, 'empty');
  mkdirSync(empty);
  execFileSync('unzip', ['-q', out], { cwd: empty });
  const project = join(empty, 'first-game');
  npm(project, 'install', '--no-audit', '--no-fund', '--prefer-offline');
  npm(project, 'run', 'build');
  assert.ok(existsSync(join(project, 'dist/index.html')) && existsSync(join(project, 'dist/walker.glb')), 'the built game is not whole');
  const { version } = JSON.parse(readFileSync(join(project, 'node_modules/fresnel-engine/package.json'), 'utf8'));
  console.log(`first-game.zip: ${(statSync(out).size / 1e6).toFixed(1)} MB with ${engine}; unpacked, installed (${version}) and built in an empty folder`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
