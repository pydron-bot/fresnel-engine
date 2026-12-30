// Compare the front elevation without putting any study sheet in the build.
// node scripts/studio-outline.mjs <study.jpg> <frame.png> <output.png> <x> <top> <width> <height>
import { PNG, jpegjs } from 'playwright-core/lib/utilsBundle';
import { readFileSync, writeFileSync } from 'node:fs';
const [reference, shot, path, ...rect] = process.argv.slice(2);
const a = jpegjs.decode(readFileSync(reference));
const b = PNG.sync.read(readFileSync(shot));
const [x, y, w, h, minX = 0, maxX = a.width, minY = 0, maxY = a.height, referenceRed = 210] = rect.map(Number);
if (![x, y, w, h].every(Number.isFinite) || Math.min(w, h) <= 0)
  throw new RangeError('Expected a positive reference rectangle');
const left = new PNG({ width: b.width, height: b.height });
for (let j = 0; j < b.height; j++)
  for (let i = 0; i < b.width; i++) {
    const sx = Math.floor(x + (i * w) / b.width),
      sy = Math.floor(y + (j * h) / b.height),
      k = 4 * (j * b.width + i);
    if (
      sx < minX ||
      sx >= maxX ||
      sx < 0 ||
      sx >= a.width ||
      sy < Math.max(minY, 0) ||
      sy >= Math.min(maxY, a.height)
    )
      left.data.writeUInt32BE(0xfffaf2ff, k);
    else left.data.writeUInt32BE(a.data.readUInt32BE((sy * a.width + sx) * 4), k);
  }
// The outline is the edge of the component against the flat background.
function silhouette(im, red = 210) {
  const bits = new Uint8Array(im.width * im.height);
  for (let i = 0; i < bits.length; i++)
    bits[i] = Number(im.data[i * 4] < red || im.data[i * 4 + 1] < red - 10 || im.data[i * 4 + 2] < red - 25);
  return bits;
}
const src = silhouette(left, referenceRed),
  model = silhouette(b);
const result = new PNG({ width: b.width * 3, height: b.height });
function edge(mask, i) {
  return mask[i] && (!mask[i - 1] || !mask[i + 1] || !mask[i - b.width] || !mask[i + b.width]);
}
for (let i = 0; i < src.length; i++) {
  const offset = Math.floor(i / b.width) * result.width + (i % b.width);
  const put = (col, color) => result.data.writeUInt32BE(color, (offset + col * b.width) * 4);
  put(0, left.data.readUInt32BE(i * 4));
  put(1, b.data.readUInt32BE(i * 4));
  put(2, edge(src, i) ? 0xe1481dff : edge(model, i) ? 0x007597ff : b.data.readUInt32BE(i * 4));
}
writeFileSync(path, PNG.sync.write(result));
