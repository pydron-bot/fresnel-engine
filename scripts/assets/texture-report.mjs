import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cache } from './inventory.mjs';
const result = (name) => JSON.parse(readFileSync(join(cache, name + '.json')));
const rows = result('pictures'),
  samples = result('texture-cost');
if (rows.some((r) => r.error) || samples.length !== 18)
  throw Error('Finish all texture trials before generating the table');
const options = (r) => {
  if (/\/(icons|screenshots)\//.test(r.name)) return 'Browser UI';
  if (r.name.startsWith('vfx/')) return 'Keep existing pair';
  if (r.name.startsWith('render-lab/textures/')) return 'Keep existing paths';
  if (r.targetGzip >= r.sourceGzip) return 'Larger';
  if (r.name.endsWith('-light.png')) return 'Gradient blocks';
  if (r.role === 'normal' || r.codec === 'UASTC') return 'Detail';
  if (r.name.includes('.glb#')) return 'Embedded';
  if (r.name.startsWith('tethered/')) return 'Decoder cost';
  if (r.name.startsWith('curbside/materials/')) return 'Street cost';
  return 'No measured gain';
};
const amount = (n) => n.toLocaleString('en');
const lines = [
  '# Texture delivery review',
  '',
  'Keep the current game texture paths. The standalone trial covers 103 PNG, WebP and JPEG files. The embedded trial counts each of the 78 picture slots independently, even where two models contain identical images. The encoder cache reuses identical bytes with the same role. No candidate in the table below is installed by this experiment. Existing SFX and Render Lab KTX2 files stay available.',
  '',
  'We used the [MIT KTX2 encoder](https://github.com/gz65555/ktx2-encoder) 0.6.0 (3,435,553 bytes unpacked per the npm registry) and Sharp 0.35.6 as development dependencies. The underlying [Basis Universal](https://github.com/BinomialLLC/basis_universal) codec uses Apache 2.0. No new runtime decoder, worker or licence copy is shipped. The existing [credits](../../ASSETS_CREDITS.md) and original assets stay in place. Curbside shares a KTX2 loader per pipeline and disposes it when the map leaves. The installed app includes the Basis JS and WASM locally. The ten [smaller models](small-models.md) require no decoder.',
  '',
  '## Totals in bytes',
  '',
  '| Set | Original | KTX2 | Gzip original | Gzip KTX2 | RGBA8 | 4×4 blocks | Smaller gzip |',
  '|---|---:|---:|---:|---:|---:|---:|---:|',
];
for (const [label, group] of [
  ['Standalone', rows.filter((r) => !r.name.includes('#'))],
  ['Embedded', rows.filter((r) => r.name.includes('#'))],
]) {
  lines.push(
    '| ' +
      [
        label,
        ...['source', 'target', 'sourceGzip', 'targetGzip', 'rgba', 'blocks'].map((k) =>
          amount(group.reduce((s, r) => s + r[k], 0)),
        ),
        group.filter((r) => r.targetGzip < r.sourceGzip).length + ' / ' + group.length,
      ].join(' | ') +
      ' |',
  );
}
lines.push(
  '',
  'The GPU columns estimate complete mip chains in RGBA8 and 16-byte 4×4 blocks such as BC7 or ASTC 4×4. They exclude padding and allocation overhead. ETC2 RGB can be smaller. Hardware lacking a compatible target can fall back to RGBA. These are alternative storage costs, not observed memory usage. Browser icons and screenshots are counted for coverage even though browsers need their ordinary image formats. Embedded gzip is per picture, before container and decoder costs.',
  '',
  '## Three sampled groups',
  '',
  'Chromium, software WebGPU, 4× CPU slowdown, 10 Mbit/s and 45 ms latency. Each row is the median of three sequential group loads in milliseconds with cache-busting URLs. Each compressed pass initializes one new KTX2Loader and reuses its single worker for the group. The timer covers downloads through texture creation, before GPU upload. The order alternates. These are lab probes, not phone timings.',
  '',
  '| Group | Source ms | KTX2 ms |',
  '|---|---:|---:|',
);
for (const game of ['curbside', 'signoff', 'tethered']) {
  const chosen = samples.filter((r) => r.rows[0].name.startsWith(game + '/'));
  const time = (ktx) => {
    const a = chosen
      .filter((r) => r.ktx === ktx)
      .map((r) => r.rows.reduce((s, x) => s + x.ms, 0))
      .sort((a, b) => a - b);
    if (a.length !== 3 || !a[0]) throw Error('Missing trial');
    return a[1];
  };
  lines.push(
    '| ' +
      [chosen[0].rows.map((x) => x.name.split('/').pop()).join(', '), time(false), time(true)].join(' | ') +
      ' |',
  );
}
lines.push(
  '',
  'Every 512 px street tile increased in size. At 1024 px some became smaller, but the street trial took longer overall and the fine grass lost definition. SIGN-OFF’s lightmaps loaded faster as a group, but the decoded room texture showed block boundaries around the amber gradient. A warm worker is not guaranteed when loading a single room. The face scan and normal-map crops retained fine detail in UASTC at a high byte cost. Smaller embedded candidates lack a measured end-to-end win including their GLB and runtime loader. They stay embedded as authored.',
  '',
  '## Reproduce',
  '',
  '```sh',
  'node scripts/assets/textures.mjs --proof',
  'node scripts/assets/texture-cost.mjs',
  'node scripts/assets/texture-report.mjs',
  '```',
  '',
  'The first command decodes every mip with the Three.js Basis transcoder. It writes source and decoded center crops side by side under `node_modules/.small-models/textures`. RMS compares the full top level in 8-bit RGBA before device-specific block encoding. A crop check cannot establish quality on every mobile decoder. Color textures use sRGB, normals and data textures use linear sampling. UASTC covers normals and face sets, with ETC1S for other pictures. The final column explains why each original path stays.',
  '',
  '| Asset or GLB image index | Codec | Gzip bytes | KTX2 gzip | RGBA8 bytes | Block bytes | RMS | Keep reason |',
  '|---|---|---:|---:|---:|---:|---:|---|',
);
for (const r of rows)
  lines.push(
    '| ' +
      [r.name, r.codec, r.sourceGzip, r.targetGzip, r.rgba, r.blocks, r.rms, options(r)].join(' | ') +
      ' |',
  );
writeFileSync('docs/roadmap/texture-inventory.md', lines.join('\n') + '\n');
