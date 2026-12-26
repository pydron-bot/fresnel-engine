// This module runs only where Studio and the `fresnel` command are built. Studio fetches the player when a game is published.
import { build } from 'esbuild';
import { crc32, deflateSync } from 'node:zlib';
import { resolve } from 'node:path';

/** The badge of an installed game: a ring round a play sign, inside the circle Android may cut it to. */
export function icon(size) {
  const word = (n) => {
    const buf = Buffer.alloc(4);
    buf.writeUInt32BE(n);
    return buf;
  };
  function chunk(tag, data) {
    const body = Buffer.concat([Buffer.from(tag), data]);
    return Buffer.concat([word(data.length), body, word(crc32(body))]);
  }
  // Sixteen steps from one ink to the other, two pixels to a byte: smooth edges in a few kilobytes.
  const INK = [0x10, 0x1c, 0x29],
    MARK = [0x80, 0xee, 0xd3];
  const palette = Buffer.from(Array.from({ length: 16 }, (_, i) => INK.map((c, k) => Math.round(c + ((MARK[k] - c) * i) / 15))).flat());
  const line = 1 + size / 2;
  const rows = Buffer.alloc(size * line);
  /** How much of a pixel an edge covers: `inside` is the distance to it, in widths of the picture. */
  const cover = (inside) => Math.min(1, Math.max(0, inside * size + 0.5));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5,
        v = (y + 0.5) / size - 0.5;
      const d = Math.hypot(u, v);
      const ring = Math.min(cover(0.36 - d), cover(d - 0.31));
      // Three straight edges; the tip points right, and the middle of the triangle is the middle of the ring.
      const play = Math.min(cover(u + 0.09), cover((0.18 - u) * 0.5 - Math.abs(v) * 0.866));
      rows[y * line + 1 + (x >> 1)] |= Math.round(15 * Math.max(ring, play)) << (x % 2 ? 0 : 4);
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([word(size), word(size), Buffer.from([4, 3, 0, 0, 0])])),
    chunk('PLTE', palette),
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
/** How each player is built. The check for editor code in the players builds with the same options. */
export const playerBuild = (mission = false, motion = false, trees = false) => ({
  ...settings,
  entryPoints: ['examples/studio/publish/player.ts'],
  write: false,
  format: 'iife',
  define: {
    'import.meta': '{}',
    __STUDIO_MISSION__: String(mission),
    __STUDIO_MOTION__: String(motion || mission),
    __STUDIO_TREES__: String(trees),
  },
  target: 'es2022',
});
export async function player(...parts) {
  const { outputFiles } = await build(playerBuild(...parts));
  return { script: outputFiles[0].text, icons: Object.fromEntries([180, 192, 512].map((n) => [n + '.png', icon(n)])) };
}
export const playerModule = async (...parts) => 'export default ' + JSON.stringify(await player(...parts));
