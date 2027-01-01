// Build-only. The source and the tested output must both match, including the packing algorithm.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { candidate } from './model-policy.mjs';
import { read } from '../models-table.mjs';
import approved from './approved-models.json' with { type: 'json' };
const hash = (data) => createHash('sha256').update(data).digest('hex');
export function gameAsset(name, path) {
  const source = readFileSync(path);
  if (!name.startsWith('assets/')) return source;
  const test = approved[name.slice('assets/'.length)];
  if (!test || hash(source) !== test[0]) return source;
  const bytes = candidate(name.slice('assets/'.length), read(path));
  return hash(bytes) === test[1] ? bytes : source;
}
/** @returns {import("vite").Plugin} */
export function smallModels(publicDir) {
  return {
    name: 'measured-models',
    apply: 'build',
    generateBundle() {
      for (const name of Object.keys(approved)) {
        const fileName = 'assets/' + name,
          path = join(publicDir, fileName);
        this.addWatchFile(path);
        this.emitFile({ type: 'asset', fileName, source: gameAsset(fileName, path) });
      }
    },
  };
}
