/** What the pictures inside a GLB take once they are open: a small file can hold a very large one. */
import type { ParsedGlb } from '../../src/experimental/glb';

/** Width and height from the first bytes of a PNG, JPEG, WebP or AVIF, without opening it. */
export function pictureSize(b: Uint8Array): [number, number] | undefined {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const name = (at: number) => String.fromCharCode(...b.subarray(at, at + 4));
  if (b.length < 30) return;
  if (name(12) === 'IHDR') return [v.getUint32(16), v.getUint32(20)];
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let at = 2; at + 9 < b.length; ) {
      if (b[at] !== 0xff) return;
      const mark = b[at + 1];
      if (mark === 0xff) {
        at++;
        continue;
      }
      // The frame header, whichever kind: every C0 to CF but the tables among them.
      if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark))
        return [v.getUint16(at + 7), v.getUint16(at + 5)];
      at += 2 + v.getUint16(at + 2);
    }
    return;
  }
  if (name(0) === 'RIFF' && name(8) === 'WEBP') {
    const kind = name(12);
    if (kind === 'VP8X') return [1 + (v.getUint32(24, true) & 0xffffff), 1 + (v.getUint32(26, true) >>> 8)];
    if (kind === 'VP8 ') return [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff];
    if (kind === 'VP8L') {
      const bits = v.getUint32(21, true);
      return [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)];
    }
    return;
  }
  if (name(4) === 'ftyp') {
    let size: [number, number] | undefined;
    for (let at = 8; at + 16 <= Math.min(b.length, 4096); at++)
      if (name(at) === 'ispe') {
        const w = v.getUint32(at + 8),
          h = v.getUint32(at + 12);
        if (!size || w * h > size[0] * size[1]) size = [w, h];
      }
    return size;
  }
}
export const pictureLimit = 2048;
/** The pictures' size in bytes on the GPU, with their smaller copies. Throws for one no phone should open. */
export function pictureBytes(data: ArrayBuffer, { doc, binByteOffset }: ParsedGlb): number {
  type View = { byteOffset?: number; byteLength: number };
  const views = (doc.bufferViews ?? []) as View[];
  let bytes = 0;
  for (const image of (doc.images ?? []) as { bufferView?: number }[]) {
    const view = views[image.bufferView ?? -1];
    const size =
      view && pictureSize(new Uint8Array(data, (binByteOffset ?? 0) + (view.byteOffset ?? 0), view.byteLength));
    if (!size) throw Error('Use PNG, JPEG or WebP pictures in the model.');
    if (Math.max(...size) > pictureLimit)
      throw Error(
        'A picture in this model is ' + size.join(' × ') + '. Shrink it to ' + pictureLimit + ' pixels or less.',
      );
    bytes += (size[0] * size[1] * 4 * 4) / 3;
  }
  return bytes;
}
