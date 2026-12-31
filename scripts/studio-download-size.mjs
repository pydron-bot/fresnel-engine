// Run at the engine root. Keep this file the same across the revisions being compared.
// Include lazy designers, shared modules once, and the styles linked from the entry pages.
import { existsSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const pages = ['home', 'project', 'shell', 'languages', 'faces'];
const path = (file) => 'examples/studio/' + file;
const entryPoints = ['home', 'project/page', 'shell/main', 'languages/work', 'faces/work']
  .map((id) => path(id + '.ts'))
  .filter(existsSync);
if (entryPoints.length < 3)
  throw new Error('Run from the repository root with Studio home, project and shell present.');
const result = await build({
  entryPoints,
  external: ['virtual:*'],
  format: 'esm',
  target: 'es2022',
  bundle: true,
  splitting: true,
  minify: true,
  write: false,
  tsconfig: 'tsconfig.examples.json',
  outdir: 'out',
  loader: { '.glb': 'file', '.png': 'file', '.svg': 'file', '.woff2': 'file' },
});
const staticFiles = [
  ...pages.flatMap((name) => [name + '.html', name + '.css']),
  'project/project.css',
  'shell/style.css',
  'languages/work.css',
  'faces/look.css',
]
  .map(path)
  .filter(existsSync);
const compressed = (contents) => gzipSync(contents, { level: 9 }).length;
const bytes =
  result.outputFiles.reduce((n, f) => n + compressed(f.contents), 0) +
  staticFiles.reduce((n, file) => n + compressed(readFileSync(file)), 0);
console.log(entryPoints.length, 'Studio entries,', bytes, 'gzip bytes');
