#!/usr/bin/env node
/**
 * Encode the SFX Lab flipbook atlases (`examples/public/assets/vfx/sfxlab/<kind>-<128|256>.webp`) to KTX2 / Basis
 * ETC1S with mipmaps, so they upload GPU-compressed (BC7 / ASTC / ETC2 by device: 1 byte a texel, a quarter of RGBA8)
 * through three's `KTX2Loader`. The images are flipped vertically first: compressed textures ignore `flipY`, so the
 * flipped KTX2 samples exactly like the WebP with `flipY = true` (one shader for both).
 *
 * Needs `ktx2-encoder` and `sharp`, which are not dependencies of the engine:
 *   npx -y -p ktx2-encoder@0.6.0 -p sharp node scripts/encode-sfx-ktx2.mjs
 * (or install both in a scratch folder and point `KTX2_TOOLS` at its `node_modules`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const tools = process.env.KTX2_TOOLS; // a node_modules folder holding both, if they aren't resolvable from here
const require = createRequire(tools ? path.join(tools, 'x.js') : import.meta.url);
const sharp = require('sharp');
const { encodeToKTX2 } = await import(tools ? pathToFileURL(path.join(tools, 'ktx2-encoder/dist/node/index.js')).href : 'ktx2-encoder');

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(here, '../examples/public/assets/vfx/sfxlab');
const KINDS = ['explosion', 'burning', 'smoke', 'sparks', 'shockwave', 'muzzle'];
const only = process.argv.slice(2);
for (const kind of KINDS) {
  for (const cell of [128, 256]) {
    const name = `${kind}-${cell}`;
    if (only.length && !only.includes(name)) continue;
    const { data, info } = await sharp(path.join(dir, `${name}.webp`)).ensureAlpha().flip().raw().toBuffer({ resolveWithObject: true });
    const t0 = Date.now();
    const out = await encodeToKTX2(new Uint8Array(1), {
      isUASTC: false, qualityLevel: 200, compressionLevel: 2, generateMipmap: true, isPerceptual: true, type: 1,
      imageDecoder: async () => ({ width: info.width, height: info.height, data: new Uint8Array(data) }),
    });
    fs.writeFileSync(path.join(dir, `${name}.ktx2`), out);
    console.log(`${name}.ktx2  ${(out.length / 1024).toFixed(1)} KB  (${Date.now() - t0} ms)`);
  }
}
