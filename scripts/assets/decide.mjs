// Review the proposed allowlist diff before committing it. Timings belong in the report, never in runtime code.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { read } from '../models-table.mjs';
import { candidate, exactPositions } from './model-policy.mjs';
import { checkTowns, scenes } from './towns.mjs';
import { cache, groups, root, inGroup, selectedGroup } from './inventory.mjs';
import existingApproved from './approved-models.json' with { type: 'json' };
const group = selectedGroup();
const prefix = group === 'first' ? '' : group + '-';
const results = (k) =>
  JSON.parse(readFileSync(join(cache, k === 'models' ? 'models.json' : prefix + k + '.json')));
const timing = results('phone'),
  gl = results('webgl'),
  gpu = results('webgpu');
const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const median = (rows, k) => {
  const times = rows.map((r) => r[k]).sort((a, b) => a - b);
  return (times[1] + times[2]) / 2;
};
const groupRows = results('models').filter((r) => inGroup(r, group) && r.gzip - r.rounded > 10000);
if (!groupRows.length) throw Error('No candidate models for group ' + group + '. Run inventory.mjs first.');
// The other groups keep what was approved, as long as their files are still those: a changed one has to be measured again.
const plan = {};
for (const [name, [source, rounded]] of Object.entries(existingApproved)) {
  if (groups[group].has(name)) continue;
  const file = join(root, name);
  const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
  if (existsSync(file) && digest(file) === source && sha(candidate(name, read(file))) === rounded) plan[name] = [source, rounded];
  else console.log('Dropped, changed since it was approved: ' + name);
}
let saved = 0;
let keptCount = 0;
const count = 2 * scenes.reduce((n, page) => n + page.shots.length, 0);
const groupArg = group === 'first' ? '' : ' --group=' + group;
const reportPath = group === 'first' ? 'docs/roadmap/small-models.md' : 'docs/roadmap/small-models-second.md';
const lines =
  group === 'first'
    ? [
        '# Curbside model delivery',
        '',
        'The [inventory](model-inventory.md) starts with all 19 opening models. I tested the ten with over 10,000 bytes of potential gzip savings from rounding. Their archive stays ordinary glTF. No new decoder or extra request is needed. The authored GLBs and development server keep full precision. Both production builds pair an approved source digest with its measured output digest. A changed model falls back to source until it passes again.',
      ]
    : [
        '# Curbside model delivery (second group)',
        '',
        'The [inventory](model-inventory.md) lists the seven non-rival Curbside models in the `' +
          group +
          '` group (story rivals `vex`, `tuna` and `pike` stay out pending carved replacements). Each stays ordinary glTF with no new decoder or extra request. Authored GLBs and development keep full precision; production pairs each approved source digest with its measured output digest. Existing approvals outside this group keep their fingerprints unchanged.',
      ];
lines.push(
  '',
  'Each row compares four uncached, alternating downloads per variant with a fresh Three.js parse, in Chromium at 390 × 844, 4× CPU slowdown, 10 Mbit/s and 45 ms latency. The parse column is included in total time. Median milliseconds are for this desktop simulation, with each file loaded separately. Parallel game startup will differ.',
  '',
  group === 'first'
    ? 'Each source and candidate is rendered to 512 × 512 in software WebGL 2 and WebGPU, once from a distance and once on the largest mesh. The vehicle view selects the RV because all 25 bodies share one origin. This checks geometry, materials and skinning at rest, without game lighting or animation. Tests reject changed names, transforms, skin weights, indices and clip summaries. The pixel column is the worst fraction with any RGB channel more than 12 levels apart. The acceptance limits are 0.5%, mean error 0.2/255, coordinate difference 0.5 mm and a shorter combined time.'
    : 'Each source and candidate is rendered to 512 × 512 in software WebGL 2 and WebGPU, once from a distance and once on the largest mesh. This checks geometry, materials and skinning at rest, without game lighting or animation. Tests reject changed names, transforms, skin weights, indices and clip summaries. The pixel column is the worst fraction with any RGB channel more than 12 levels apart. The acceptance limits are 0.5%, mean error 0.2/255, coordinate difference 0.5 mm and a shorter combined time.',
  '',
  'The game check runs the proposed set together. Day and night in all seven Phone towns, plus five High views each of City and Northridge, on both software backends. A single failed picture stops publication. The Towns column counts pictures for the whole set, including any models kept at source precision. It does not imply each object is visible in every view.',
  '',
  '| Model | Gzip bytes saved | Total ms before → after | Parse ms before → after | Max change, mm | Pixels | Choice | Towns |',
  '|---|---:|---:|---:|---:|---:|---|---:|',
);
for (const { name, gzip, rounded } of groupRows) {
  const { source, rounded: next } = timing[name];
  if (source?.length !== 4 || next?.length !== 4) throw Error('Missing timing ' + name);
  const worst = (k) => Math.max(gl[name][k], gpu[name][k]);
  const a = median(source, 'total'),
    b = median(next, 'total');
  const ok = b < a && worst('changed') < 0.005 && worst('worst') < 0.2 && worst('maxError') < 0.0005;
  const original = join(root, name);
  const file = join(cache, 'rounded', name);
  const hashes = [digest(original), digest(file)];
  if (!candidate(name, read(original)).equals(readFileSync(file)))
    throw Error('Recipe changed. Run inventory and measure again for ' + name);
  for (const trial of [timing, gl, gpu])
    if (JSON.stringify(trial[name].hashes) !== JSON.stringify(hashes))
      throw Error('Missing or stale measurements for ' + name);
  if (ok) {
    plan[name] = hashes;
    saved += gzip - rounded;
    keptCount++;
  }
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
        ok ? (exactPositions.has(name) ? 'Keep positions' : 'Round') : 'Keep source',
        count + '/' + count,
      ].join(' | ') +
      ' |',
  );
}
lines.push(
  '',
  'The selected `' +
    group +
    '` models save ' +
    saved +
    ' gzip bytes. Keep positions preserves every float POSITION accessor and its bounds. Normals and texture coordinates can still be rounded. Rounding positions changed the City High street even with the original file layout. Preserving normals alone did not fix it. Keeping the named models’ positions did.',
  '',
  ...(group === 'first'
    ? [
        'City High, first WebGPU view. Compare the windows at the far left and the end of the street. Each strip shows the reference, the trial and the difference. These are diagnostic captures, separate from the all-town run.',
        '',
        '![Earlier rounding lost the windows](small-models/before.png)',
        '![Windows restored with exact positions](small-models/after.png)',
        '',
      ]
    : []),
  'On Linux check that system-ui resolves to DejaVu Sans before comparing the shop lettering in Northridge. A different font failed the original and smaller models alike. Keep the reference images and limits unchanged.',
  '',
  'Reproduce in order. The final command regenerates this report and the proposed fingerprint list. Review both diffs before accepting any new assets.',
  '',
  '```sh',
  'node scripts/assets/inventory.mjs' + groupArg,
  'node scripts/assets/measure.mjs' + groupArg,
  'npm run build:demo',
  'node scripts/assets/decide.mjs' + groupArg,
  '```',
  '',
  'The last command runs npm run test:visual -- --only=curbside in shards against a private copy of dist-demo. After an interruption add --resume to the last command to reuse completed shards with the same site, asset scripts, visual scripts and reference pictures.',
  '',
);
console.log(
  keptCount + '/' + groupRows.length,
  group,
  'candidates selected, saving',
  saved,
  'bytes (total approved:',
  Object.keys(plan).length + ')',
);
checkTowns(plan, process.argv.includes('--resume'));
writeFileSync(reportPath, lines.join('\n'));
writeFileSync('scripts/assets/approved-models.json', JSON.stringify(plan, null, 2) + '\n');
