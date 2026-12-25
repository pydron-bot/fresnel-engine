// This module runs only on the build machine. The editor fetches the player on first publish.
import { build } from 'esbuild';
import { crc32, deflateSync } from 'node:zlib';
import { resolve } from 'node:path';

// A two-ink application badge, with a quiet border for launchers that round the corners.
function icon(size) {
  const word = (n) => {
    const buf = Buffer.alloc(4);
    buf.writeUInt32BE(n);
    return buf;
  };
  function chunk(tag, data) {
    const body = Buffer.concat([Buffer.from(tag), data]);
    return Buffer.concat([word(data.length), body, word(crc32(body))]);
  }
  const rows = Buffer.alloc(size * (1 + size / 8));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size,
        v = (y + 0.5) / size;
      const d = Math.hypot(u - 0.5, v - 0.5);
      if ((d < 0.34 && d > 0.3) || (u > 0.41 && u < 0.63 && Math.abs(v - 0.5) < (u - 0.41) * -0.65 + 0.15))
        rows[y * (1 + size / 8) + 1 + (x >> 3)] |= 128 >> (x % 8);
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([word(size), word(size), Buffer.from([1, 3, 0, 0, 0])])),
    chunk('PLTE', Buffer.from('101c2980eed3', 'hex')),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
}
export const settings = {
  bundle: true,
  minify: true,
  legalComments: 'inline',
  tsconfig: resolve('tsconfig.examples.json'),
  charset: 'ascii',
};
export async function playerModule(mission = false) {
  const { outputFiles } = await build({
    ...settings,
    entryPoints: ['examples/studio/publish/player.ts'],
    write: false,
    format: 'iife',
    define: { 'import.meta': '{}', __STUDIO_MISSION__: String(mission) },
    target: 'es2022',
  });
  const player = { script: outputFiles[0].text, icons: { '192.png': icon(192), '512.png': icon(512) } };
  return 'export default ' + JSON.stringify(player);
}
