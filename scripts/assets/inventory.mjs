// From the first record of studio-first-loads.mjs on rc.112, City, Phone, chase, seed 17.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, relative, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { candidate } from './model-policy.mjs';
import { glbs, read, make, part } from '../models-table.mjs';

export const root = 'examples/public/assets';
export const cache = 'node_modules/.small-models';
const first = new Set(
  'coachwork props facades fracture pickups debris weapons player player_f ped_coat ped_slim ped_stocky cop heli island landmarks pigeon crow street_furniture'
    .split(' ')
    .map((n) => 'curbside/' + n + '.glb'),
);
export const models = [...glbs(root)]
  .map((p) => relative(root, p))
  .sort((a, b) => Number(first.has(b)) - Number(first.has(a)) || a.localeCompare(b, 'en'));
export const gzip = (b) => gzipSync(b, { level: 9 }).length;
export function embedded(model) {
  const { json } = model;
  const role = new Map();
  for (const material of json.materials ?? []) {
    for (const [usage, texture] of [
      ['color', material.pbrMetallicRoughness?.baseColorTexture],
      ['color', material.emissiveTexture],
      ['normal', material.normalTexture],
    ]) {
      const t = json.textures?.[texture?.index];
      if (t) role.set(t.extensions?.EXT_texture_webp?.source ?? t.source, usage);
    }
  }
  return (json.images ?? []).map((img, i) => ({
    usage: role.get(i) ?? 'data',
    data: img.bufferView == null ? Buffer.from(img.uri.split(',')[1], 'base64') : part(model, img.bufferView),
  }));
}
export function collect() {
  const rows = [];
  for (const name of models) {
    const model = read(join(root, name)),
      { json, file } = model;
    const triangles = (json.meshes ?? [])
      .flatMap((m) => m.primitives)
      .reduce((total, p) => {
        const count = json.accessors[p.indices ?? p.attributes.POSITION].count;
        return (
          total + ((p.mode ?? 4) === 4 ? Math.floor(count / 3) : p.mode >= 5 ? Math.max(0, count - 2) : 0)
        );
      }, 0);
    const pictures = embedded(model).reduce((n, img) => n + img.data.length, 0);
    const row = { name, first: first.has(name), triangles, pictures, bytes: file.length, gzip: gzip(file) };
    for (const way of ['rounded', 'packed']) {
      const buf = way === 'rounded' ? candidate(name, model) : make(model, way),
        dest = join(cache, way, name);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, buf);
      row[way] = gzip(buf);
    }
    rows.push(row);
  }
  writeFileSync(join(cache, 'models.json'), JSON.stringify(rows, null, 2));
  return rows;
}
if (process.argv[1]?.endsWith('/assets/inventory.mjs')) {
  const rows = collect();
  const lines = [
    '# Model inventory',
    '',
    'Each path starts under `examples/public/assets`. The first column names the consumer by asset folder. The opening group was observed in a fresh Curbside City chase start on rc.112 with the Phone preset and seed 17. Other rows identify asset ownership, including optional and legacy files. They do not imply a boot download.',
    '',
    'Triangles count each mesh primitive once, before instancing. Texture share is the fraction of raw bytes in embedded pictures. Gzip columns use level 9. Rounded uses the delivery precision policy, including exact positions for coachwork, street furniture and props. Packed estimates full rounding with meshopt coding. Neither estimate includes a decoder.',
    '',
  ];
  for (const [title, group] of [
    ['City before play', rows.filter((r) => r.first)],
    ['Other models', rows.filter((r) => !r.first)],
  ]) {
    lines.push(
      '## ' + title,
      '',
      '| Asset | Bytes | Triangles | Texture bytes | Share | Gzip | Rounded gzip | Packed gzip |',
      '|---|---:|---:|---:|---:|---:|---:|---:|',
    );
    for (const r of group)
      lines.push(
        '| ' +
          [
            r.name,
            r.bytes,
            r.triangles,
            r.pictures,
            ((100 * r.pictures) / r.bytes).toFixed(1) + '%',
            r.gzip,
            r.rounded,
            r.packed,
          ].join(' | ') +
          ' |',
      );
    lines.push('');
  }
  writeFileSync('docs/roadmap/model-inventory.md', lines.join('\n'));
  console.log(rows.length, 'files,', rows.filter((r) => r.first).length, 'first load');
}
