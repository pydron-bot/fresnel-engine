/**
 * Paints and lights the garden and writes it as one .spz file with the page that shows it.
 *
 *   npx vite-node scripts/splats/bake.ts [-- --rays=48 --out=examples/features/scans/garden.spz]
 */
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { pickSplats, type SplatCloud } from '../../src/experimental/splats/cloud';
import { writeSpz } from '../../src/experimental/splats/formats';
import { garden } from './garden';
import { light } from './light';
import { Painter } from './painter';

const args = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--') && a.includes('=')).map((a) => a.slice(2).split('=')));
const started = Date.now(), say = (text: string): void => console.log(`${((Date.now() - started) / 1000).toFixed(0)} s  ${text}`);

/** Neighbours in the place next to each other in the file: it packs smaller, and the graphics chip finds them quicker. */
function inPlace(cloud: SplatCloud): SplatCloud {
  const spread = (v: number): number => {
    let x = 0;
    for (let b = 0; b < 10; b++) x += ((v >> b) & 1) * 2 ** (3 * b);
    return x;
  };
  const code = Float64Array.from({ length: cloud.count }, (_, i) => {
    const [x, y, z] = [0, 1, 2].map((a) => Math.min(1023, Math.max(0, Math.round((cloud.position[i * 3 + a] + 16) * 32))));
    // What the wind moves comes last.
    return spread(x) + 2 * spread(y) + 4 * spread(z) + (cloud.sway![i] ? 2 ** 31 : 0);
  });
  return pickSplats(cloud, Uint32Array.from(code.keys()).sort((a, b) => code[a] - code[b]));
}

const m = new Painter();
garden(m);
m.parts.forEach((p, i) => say(`${p.name}: ${(m.parts[i + 1]?.spots ?? m.count) - p.spots}`));
let cloud = light(m, Number(args.rays ?? 48), say);
const keep = Uint32Array.from({ length: cloud.count }, (_, i) => i).filter((i) => cloud.color[i * 4 + 3] > 4);
cloud = inPlace(pickSplats(cloud, keep));
// A change with the view too weak to see is left out: runs of zeros pack to almost nothing.
for (let i = 0; i < cloud.count; i++) {
  const own = cloud.sh.subarray(i * 9, i * 9 + 9);
  if (own.every((v) => Math.abs(v) < 20)) own.fill(0);
}
const still = cloud.sway!.findIndex((v) => v > 0), raw = Buffer.from(writeSpz(cloud, { version: 2, fractionalBits: 9, shBits: 4 })), out = args.out ?? 'examples/features/scans/garden.spz', packed = gzipSync(raw, { level: 9 });
writeFileSync(out, packed);
// How much each gives way to the wind does not fit into the file; it goes by height and size, from this splat on.
writeFileSync(out.replace(/\.spz$/, '.json'), JSON.stringify({ splats: cloud.count, still: still < 0 ? cloud.count : still }) + '\n');
say(`${cloud.count} splats, ${(packed.length / 1e6).toFixed(2)} MB`);
