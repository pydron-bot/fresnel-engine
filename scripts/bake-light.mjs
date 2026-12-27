/**
 * Bake a scene of boxes and lamps into a `.fblt` file: light that bounces, worked out once (docs/roadmap/baked-light.md).
 *
 *   node scripts/bake-light.mjs <scene.json> <out.fblt>
 *
 * It bakes twice and refuses to write if the two differ, since a file must come out the same on every machine.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import { build } from 'esbuild';

const [scenePath, outPath] = process.argv.slice(2);
if (!scenePath || !outPath) {
  console.error('usage: node scripts/bake-light.mjs <scene.json> <out.fblt>');
  process.exit(2);
}
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const work = mkdtempSync(join(tmpdir(), 'bake-light-'));
try {
  const outfile = join(work, 'baker.mjs');
  await build({ entryPoints: [join(root, 'src/webgpu/lighting/lightBaker.ts')], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'error' });
  const { bakedFileGpuBytes, bakeSceneLight, encodeFblt } = await import(pathToFileURL(outfile).href);
  const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
  const start = performance.now();
  const file = bakeSceneLight(scene);
  const seconds = (performance.now() - start) / 1000;
  const bytes = encodeFblt(file);
  if (Buffer.compare(bytes, encodeFblt(bakeSceneLight(scene)))) throw new Error('The same scene gave two different files');
  mkdirSync(dirname(resolve(outPath)), { recursive: true });
  writeFileSync(outPath, bytes);
  console.log(JSON.stringify({
    file: outPath,
    bytes: bytes.length,
    brotliBytes: brotliCompressSync(bytes).length,
    gpuBytes: bakedFileGpuBytes(file),
    probes: file.probeGrids.reduce((n, g) => n + g.solid.length, 0),
    probesInWalls: file.probeGrids.reduce((n, g) => n + g.solid.reduce((a, b) => a + b, 0), 0),
    seconds: +seconds.toFixed(1),
    sha256: createHash('sha256').update(bytes).digest('hex'),
  }, null, 2));
} finally {
  rmSync(work, { recursive: true, force: true });
}
