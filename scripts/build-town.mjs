// node scripts/build-town.mjs sketch.town.json town.play.json
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';

const [input, output] = process.argv.slice(2);
if (!input || !output || resolve(input) === resolve(output))
  throw Error('Give a town sketch and a different path for the game file.');
const { outputFiles } = await build({
  entryPoints: ['src/experimental/townFile.ts'],
  platform: 'node',
  bundle: true,
  format: 'esm',
  write: false,
});
const { townBytes, readTown } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
);
const bytes = townBytes(readTown(await readFile(input, 'utf8')));
await writeFile(output, bytes);
console.log(bytes.length + ' bytes');
