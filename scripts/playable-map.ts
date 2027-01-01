import { readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'vite';
import { playableMap } from '../examples/studio/publish/map';

const [game, file, destination, ...rest] = process.argv.slice(2).filter((arg) => arg !== '--');
if (!destination || rest.length)
  throw Error('Usage: vite-node scripts/playable-map.ts -- <curbside|tether> <map.json> <new-folder>');
const map = playableMap(game, await readFile(file, 'utf8'));
const outDir = resolve(destination);
// Refuse existing output, even an empty directory. Never empty a user-selected path.
await mkdir(outDir);
await build({
  configFile: resolve('vite.' + game + '.config.ts'),
  define: { [map.define]: JSON.stringify(map.text) },
  build: { outDir, emptyOutDir: false },
});
console.log('Built', map.name, '(' + map.id + ') in', outDir);
