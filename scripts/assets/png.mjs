// Build only. Recompress the same filtered scanlines. Leave colour, alpha,
// profile and all non-image chunks byte for byte where the artist put them.
import { crc32, deflateSync, inflateSync } from 'node:zlib';

export function repackPng(bytes) {
  const blocks = [];
  let start = -1,
    end = -1;
  for (let i = 8; i < bytes.length;) {
    const next = i + 12 + bytes.readUInt32BE(i);
    if (next > bytes.length) throw Error('Truncated PNG chunk');
    if (bytes.toString('ascii', i + 4, i + 8) === 'IDAT') {
      if (start < 0) start = i;
      if (end >= 0 && end !== i) throw Error('Non-contiguous PNG data');
      blocks.push(bytes.subarray(i + 8, next - 4));
      end = next;
    }
    i = next;
  }
  if (!blocks.length) throw Error('Missing PNG data');
  const filtered = inflateSync(Buffer.concat(blocks), { maxOutputLength: 64 * 1024 * 1024 });
  const compressed = deflateSync(filtered, { level: 9 });
  if (compressed.length + 12 >= end - start) return bytes;
  const data = Buffer.alloc(12 + compressed.length);
  data.writeUInt32BE(compressed.length);
  data.write('IDAT', 4);
  compressed.copy(data, 8);
  data.writeUInt32BE(crc32(data.subarray(4, -4)), data.length - 4);
  return Buffer.concat([bytes.subarray(0, start), data, bytes.subarray(end)]);
}
