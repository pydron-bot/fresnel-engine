// Deterministic offline foliage placement. Small independent files let cameras skip distant cells.
import { mkdir, writeFile } from 'node:fs/promises';
const dir = new URL('../examples/public/bay-cells/', import.meta.url);
await mkdir(dir, { recursive: true });
let seed = 2459;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
for (let row = 0; row < 3; row++)
  for (let column = 0; column < 6; column++) {
    const trees = [];
    for (let i = 0; i < 95; i++) {
      const x = Math.round((-89 + column * 30 + 28 * random()) * 10) / 10,
        z = Math.round((row * 24 + 23 * random()) * 10) / 10;
      if (Math.abs(x) < 35 && z < 30) continue;
      const height = +(2 + random() ** 2 * 6).toFixed(2);
      trees.push([x, z, height, Math.floor(random() * 5)]);
    }
    await writeFile(new URL(column + '-' + row + '.json', dir), JSON.stringify(trees) + '\n');
  }
