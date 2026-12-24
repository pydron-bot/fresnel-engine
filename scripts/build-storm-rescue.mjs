/**
 * Storm Rescue for the site: built against the packed engine, as `external-game.mjs` checks it, into
 * `dist-demo/storm-rescue` (`--out=<dir>` for another place). Needs `npm run build` first.
 */
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installPacked, npm } from './packed-game.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const out = resolve(root, args.out ?? 'dist-demo/storm-rescue');
assert.ok(existsSync(join(root, 'dist/index.js')), 'the engine is not built: npm run build');

const work = mkdtempSync(join(tmpdir(), 'storm-rescue-site-'));
try {
  const { game } = installPacked('external/storm-rescue', work);
  npm(game, 'run', 'build');
  rmSync(out, { recursive: true, force: true });
  cpSync(join(game, 'dist'), out, { recursive: true });
} finally {
  rmSync(work, { recursive: true, force: true });
}

// What a phone needs to open it, install it and play it without a network.
const manifest = JSON.parse(readFileSync(join(out, 'manifest.webmanifest'), 'utf8'));
for (const file of ['index.html', 'sw.js', ...manifest.icons.map((icon) => icon.src)]) assert.ok(existsSync(join(out, file)), `the build has no ${file}`);
const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
const bytes = files.reduce((sum, f) => sum + statSync(join(f.parentPath, f.name)).size, 0);
console.log(`Storm Rescue ${JSON.parse(readFileSync(join(root, 'external/storm-rescue/package.json'), 'utf8')).version}: ${files.length} files, ${(bytes / 1e6).toFixed(1)} MB in ${out}`);
