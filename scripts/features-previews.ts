// Stage inspected software pictures. Deliberately separate from --publish, which requires hardware.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FEATURES } from '../examples/features/catalog';
import {
  frameCounts,
  levels,
  offSwitch,
  type Index,
  type Pair,
  type Report,
} from '../examples/features/compare/data';
import { ENGINE_VERSION } from '../src/version';

const root = 'examples/public/quality';
const sources = process.argv.slice(2);
if (!sources.length) throw Error('Provide one or more software capture directories');
const files = new Map<string, Buffer>();
const index: Index = JSON.parse(readFileSync(join(root, 'index.json'), 'utf8'));
const json = (path: string, data: unknown) => files.set(path, Buffer.from(JSON.stringify(data) + '\n'));
let count = 0;
for (const { slug } of FEATURES) {
  const dir = sources
    .map((s) => join(s, slug))
    .reverse()
    .find((d) => existsSync(join(d, 'report.json')));
  if (!dir) continue;
  if (Object.values(index[slug] ?? {}).some((p) => !p?.on?.software))
    throw Error('Refusing to replace hardware data for ' + slug);
  const { device, date, size, version, rows }: Report = JSON.parse(
    readFileSync(join(dir, 'report.json'), 'utf8'),
  );
  if (
    device !== 'Software preview' ||
    version !== ENGINE_VERSION ||
    !/^\d{4}-\d\d-\d\d$/.test(date) ||
    (size !== '480 × 270' && size !== '960 × 540')
  )
    throw Error('Expected current software previews at 480 × 270 or 960 × 540 for ' + slug);
  const clean: Report = { device, date, size, version, rows: {} };
  for (const [i, tier] of levels.entries()) {
    const pair: Pair = {};
    for (const key of ['on', 'off'] as const) {
      if (key === 'off' && !offSwitch[slug]) continue;
      const r = rows[tier]?.[key],
        picture = tier + '-' + key + '.webp';
      if (!r || r.error || r.picture !== picture || (r.same && (key !== 'on' || r.same !== levels[i - 1])))
        throw Error(slug + '/' + picture + ' is missing or inconsistent');
      const bytes = readFileSync(join(dir, picture));
      if (
        bytes.length > 150000 ||
        bytes.toString('ascii', 0, 4) !== 'RIFF' ||
        bytes.toString('ascii', 8, 12) !== 'WEBP' ||
        bytes.readUInt32LE(4) + 8 !== bytes.length
      )
        throw Error('Invalid or oversized WebP for ' + slug + '/' + picture);
      files.set(join(root, slug, picture), bytes);
      const frame = frameCounts(r);
      if (!frame) throw Error('Expected untimed software frame counts for ' + slug + '/' + picture);
      pair[key] = { picture, software: true, same: r.same, frame };
    }
    clean.rows[tier] = pair;
  }
  index[slug] = clean.rows;
  json(join(root, slug, 'report.json'), clean);
  count++;
}
if (!count) throw Error('No reports found');
json(join(root, 'index.json'), index);
function retained(dir: string): number {
  return readdirSync(dir).reduce((sum, entry) => {
    const path = join(dir, entry),
      info = statSync(path);
    return sum + (info.isDirectory() ? retained(path) : files.has(path) ? 0 : info.size);
  }, 0);
}
const bytes = retained(root) + [...files.values()].reduce((sum, b) => sum + b.length, 0);
if (bytes > 25 * 1024 * 1024) throw Error('Comparison data over 25 MiB');
for (const [path, data] of files) {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, data);
}
console.log(count, 'features staged.', Object.keys(index).length, 'total.', bytes, 'bytes.');
