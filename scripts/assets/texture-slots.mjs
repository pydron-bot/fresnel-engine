// Join independent quality, transfer, residency and browser checks. Never
// recommend shipping a changed image solely on a size or timing win.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cache } from './inventory.mjs';
const get = (name) => JSON.parse(readFileSync(join(cache, name + '.json')));
const pictures = get('pictures'),
  { data } = get('texture-slots'),
  png = get('png-trial');
const median = (xs) => {
  const a = xs.slice().sort((l, r) => l - r),
    i = Math.floor(a.length / 2);
  return (a[i] + a[a.length - i - 1]) / 2;
};
const costs = data.flatMap(({ ktx, rows }) => rows.map((row) => ({ ...row, ktx })));
function samples(name, ktx) {
  const trial = costs.filter((row) => row.name === name && row.ktx === ktx);
  if (trial.length !== 3 || new Set(trial.map((r) => r.bytes)).size !== 1)
    throw Error('Incomplete or inconsistent samples for ' + name);
  return { bytes: trial[0].bytes, ms: median(trial.map((r) => r.ms)) };
}
const lines = [];
for (const r of pictures) {
  const a = samples(r.name, false),
    b = samples(r.name, true);
  if (r.error || a.bytes !== r.rgba || !Number.isInteger(r.changed)) throw Error('Recheck ' + r.name);
  lines.push(
    ['`' + r.name + '`', r.sourceGzip, r.targetGzip, a.bytes, b.bytes, a.ms, b.ms, r.changed, r.maxDelta].join(' | '),
  );
}
if (costs.length !== pictures.length * 6) throw Error('Unexpected extra samples');
const totals = [0, 0, 0, 0, 0];
const rows = Object.entries(png).map(([name, r]) => {
  const values = [r.source, r.packed, ...r.gzip, r.bytes];
  values.forEach((value, i) => (totals[i] += value));
  return ['`' + name + '`', ...values, ...r.ms.map(median)].join(' | ');
});
const table = (xs) => xs.map((row) => '| ' + row + ' |').join('\n');
const report = `# Release 118 · texture trials

## Same pixels in a smaller file

The four build candidates keep their PNG format and all non-image chunks.
The packer recompresses the same filtered scanlines with deflate level 9.
The originals remain in the repository. Only a matching source and output
digest can select the smaller build asset. A different zlib result, changed
artist file or new filename falls back to the original bytes.

| File | Original B | Packed B | Gzip before B | Gzip after B | RGBA8 B either | Before ms | After ms |
|---|---:|---:|---:|---:|---:|---:|---:|
${table(rows)}
| Total | ${totals.join(' | ')} | — | — |

The browser alternated six pairs per image, timed from setting the source
through native image decode, including download. Both the full decoded
RGBA arrays from Sharp and every browser canvas channel agreed. The tests
also compare every scanline before unfiltering and all other PNG chunks.
This covers dark areas, transparent decals and flat colours. There is no
new sampler or loader. The four median load times and transfers improve.
Texture memory is unchanged.

## KTX2 screening

${pictures.length} image slots on Three r188. ${pictures.filter((r) => r.targetGzip < r.sourceGzip).length} shrink in transit.
${pictures.filter((r) => r.changed > 0).length} change decoded pixels. The approved list takes no KTX2 replacements.
The previous [texture review](texture-inventory.md) explains the street
grain and lightmap issues. Inspect the eight paired crops written by
the proof command, including a face, skin normals, furniture, grating,
grass and a room lightmap. A crop alone can miss a changed window or a
flat patch elsewhere. This pass uses the entire top level as the
automatic acceptance check. Existing KTX2 files remain in use.

Both trials used local Chromium with a touch viewport, fourfold CPU
slowdown, 10 Mbit/s down and 45 ms latency on shared hardware. These
measurements do not predict physical phone performance. Transfer is
gzip level 9 in bytes. Memory is mip payload in bytes before driver
alignment. Native is RGBA8 with a complete mip chain. KTX2 uses the
actual transcode result from Three's loader on software WebGPU. Other
devices can select different block formats. KTX2 timings use three
passes per format alternating order, with a new worker every twelve
slots. The first row of each group includes startup. Times cover load
through texture creation, excluding GPU upload. A GLB slot was timed
as a separate image to isolate it, so it cannot establish whole-scene
loading speed. The changed count compares RGBA texels after Basis decode,
before device blocks. Max is the largest absolute channel change out of 255.

| Slot | Native gzip | KTX2 gzip | Native memory | KTX2 memory | Native ms | KTX2 ms | Changed | Max |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
${table(lines)}

## Repeat

\`\`\`sh
node scripts/assets/textures.mjs --proof
node scripts/assets/texture-cost.mjs --each
node scripts/assets/png-trial.mjs
node scripts/assets/texture-slots.mjs
npm test -- tests/smallTextures.test.ts tests/smallModels.test.ts
\`\`\`

Use \`--each --resume\` only for an interrupted run with the same inputs,
loader, lockfile and measurement script. Repeating the experiment
updates the timing table. It never edits either approval list.
`;
writeFileSync('docs/roadmap/texture-slots.md', report);
