// Review the proposed allowlist diff before committing it. Timings belong in the report, never in runtime code.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { cache, root } from './inventory.mjs';
const results = (k) => JSON.parse(readFileSync(join(cache, k + '.json')));
const timing = results('phone'),
  gl = results('webgl'),
  gpu = results('webgpu');
const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const median = (rows, k) => {
  const times = rows.map((r) => r[k]).sort((a, b) => a - b);
  return (times[1] + times[2]) / 2;
};
const plan = {};
const lines = [
  '# Curbside model delivery',
  '',
  'The [inventory](model-inventory.md) starts with all 19 opening models. I tested the ten with over 10,000 bytes of potential gzip savings from rounding. Their archive stays ordinary glTF. No new decoder or extra request is needed. The authored GLBs and development server keep full precision. Both production builds pair an approved source digest with its measured output digest. A changed model falls back to source until it passes again.',
  '',
  'Each row compares four uncached, alternating downloads per variant with a fresh Three.js parse, in Chromium at 390 × 844, 4× CPU slowdown, 10 Mbit/s and 45 ms latency. The parse column is included in total time. Median milliseconds are for this desktop simulation, with each file loaded separately. Parallel game startup will differ.',
  '',
  'Each source and candidate is rendered to 512 × 512 in software WebGL 2 and WebGPU, once from a distance and once on the largest mesh. The vehicle view selects the RV because all 25 bodies share one origin. This checks geometry, materials and skinning at rest, without game lighting or animation. Tests reject changed names, transforms, skin weights, indices and clip summaries. The pixel column is the worst fraction with any RGB channel more than 12 levels apart. The acceptance limits are 0.5%, mean error 0.2/255, coordinate difference 0.5 mm and a shorter combined time.',
  '',
  '| Model | Gzip bytes saved | Total ms before → after | Parse ms before → after | Max change, mm | Pixels | Choice |',
  '|---|---:|---:|---:|---:|---:|---|',
];
for (const { name, first, gzip, rounded } of results('models')) {
  if (!first || gzip - rounded <= 10000) continue;
  const { source, rounded: next } = timing[name];
  if (source?.length !== 4 || next?.length !== 4) throw Error('Missing timing ' + name);
  const worst = (k) => Math.max(gl[name][k], gpu[name][k]);
  const a = median(source, 'total'),
    b = median(next, 'total');
  const ok = b < a && worst('changed') < 0.005 && worst('worst') < 0.2 && worst('maxError') < 0.0005;
  if (ok) plan[name] = [digest(join(root, name)), digest(join(cache, 'rounded', name))];
  const pair = (x, y) => x.toFixed(1) + ' → ' + y.toFixed(1);
  lines.push(
    '| ' +
      [
        name,
        gzip - rounded,
        pair(a, b),
        pair(median(source, 'parse'), median(next, 'parse')),
        (1000 * worst('maxError')).toFixed(3),
        (100 * worst('changed')).toFixed(3) + '%',
        ok ? 'Round' : 'Keep',
      ].join(' | ') +
      ' |',
  );
}
lines.push(
  '',
  'Reproduce in order. The final command regenerates this report and the proposed fingerprint list. Review both diffs before accepting any new assets.',
  '',
  '```sh',
  'node scripts/assets/inventory.mjs',
  'node scripts/assets/measure.mjs',
  'node scripts/assets/decide.mjs',
  '```',
  '',
);
writeFileSync('docs/roadmap/small-models.md', lines.join('\n'));
writeFileSync('scripts/assets/approved-models.json', JSON.stringify(plan, null, 2) + '\n');
