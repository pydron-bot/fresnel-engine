import { readDirectory, unpack } from '../../../src/experimental/zipReader';
import { dimensions, imageEdge, matchMap, type MapImage } from '../../../src/experimental/materialsShelf/pictures';
const maxFile = 24 << 20,
  maxBatch = 96 << 20,
  maxCount = 24,
  // A phone's ordinary photo: 24 megapixels (5712 × 4284) on a recent iPhone.
  maxPixels = 25_000_000;
const allowed = /\.(jpe?g|png|webp)$/i;
export async function pictures(files: File[]) {
  const pending: { name: string; read: () => Promise<Blob> }[] = [];
  let total = 0;
  function add(name: string, bytes: number, read: () => Promise<Blob>) {
    if (bytes > maxFile) throw Error(name + ' exceeds 24 MiB. Export a smaller picture.');
    total += bytes;
    if (total > maxBatch || pending.length >= maxCount)
      throw Error('Choose at most 24 pictures and 96 MiB in one import.');
    pending.push({ name, read });
  }
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      if (file.size > maxBatch) throw Error('The ZIP exceeds 96 MiB. Choose a smaller set.');
      const entries = await readDirectory(file);
      for (const e of entries) {
        if (!allowed.test(e.path) || e.path.split('/').some((p) => p.startsWith('.') || p === '__MACOSX'))
          continue;
        add(e.path, e.size, async () => new Blob([await unpack(file, e, maxFile)]));
      }
    } else if (allowed.test(file.name)) add(file.name, file.size, async () => file);
  }
  if (!pending.length) throw Error('Choose PNG, JPEG or WebP pictures, or a ZIP containing them.');
  return pending;
}
export async function readPicture(file: Blob, color = false): Promise<MapImage> {
  const { width: w, height: h } = dimensions(new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer()));
  if (!w || !h || w * h > maxPixels || Math.max(w, h) > 8192)
    throw Error('Picture too large. Choose up to 25 megapixels, for example 5712 × 4284.');
  const bitmap = await createImageBitmap(file, { colorSpaceConversion: 'none' });
  try {
    const scale = Math.min(1, imageEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale)),
      height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    // Do not introduce chroma subsampling into packed channels or normal maps.
    const data = canvas.toDataURL(color ? 'image/webp' : 'image/png', 0.94);
    return { width, height, data };
  } finally {
    bitmap.close();
  }
}
export async function readSet(files: File[]) {
  const set = [];
  const chosen = await pictures(files);
  for (const item of chosen) {
    const usage = matchMap(item.name);
    // One photo with an ordinary name is meant to be seen.
    if (chosen.length === 1 && !usage.slot) usage.slot = 'color';
    const image = await readPicture(await item.read(), usage.slot === 'color');
    set.push({ name: item.name, image, ...usage });
  }
  return set;
}
