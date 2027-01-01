import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { root, cache, models, embedded, gzip } from './inventory.mjs';
import sharp from 'sharp';
import { read } from '../models-table.mjs';
import { encode, pixels } from './texture.mjs';
import { createHash } from 'node:crypto';
const output = join(cache, 'textures');
mkdirSync(output, { recursive: true });
const dir = 'node_modules/three/examples/jsm/libs/basis';
const js = join(output, 'basis.cjs');
copyFileSync(join(dir, 'basis_transcoder.js'), js);
const basis = await createRequire(import.meta.url)(resolve(js))({
  wasmBinary: readFileSync(join(dir, 'basis_transcoder.wasm')),
});
basis.initializeBasis();
function decode(data, src, preview) {
  const f = new basis.KTX2File(data);
  try {
    if (!f.isValid() || !f.startTranscoding()) throw Error('Invalid KTX2');
    const w = f.getWidth(),
      h = f.getHeight();
    if (w !== src.width || h !== src.height) throw Error('Dimensions changed');
    const start = performance.now();
    let rgba = 0,
      blocks = 0,
      changed = 0,
      maxDelta = 0,
      squared = 0;
    for (let mip = 0; mip < f.getLevels(); mip++) {
      const buf = new Uint8Array(f.getImageTranscodedSizeInBytes(mip, 0, 0, 13));
      if (!f.transcodeImage(buf, mip, 0, 0, 13, 0, -1, -1)) throw Error('Transcode failed');
      rgba += buf.length;
      blocks += 16 * Math.ceil(Math.max(1, w >> mip) / 4) * Math.ceil(Math.max(1, h >> mip) / 4);
      if (!mip) {
        if (preview) preview.push(buf);
        if (buf.length !== src.data.length) throw Error('Unexpected pixel count');
        for (let i = 0; i < buf.length; i += 4) {
          let delta = 0;
          for (let channel = 0; channel < 4; channel++) {
            const d = Math.abs(buf[i + channel] - src.data[i + channel]);
            squared += d * d;
            delta = Math.max(delta, d);
          }
          if (delta) changed++;
          maxDelta = Math.max(maxDelta, delta);
        }
      }
    }
    return {
      w,
      h,
      mips: f.getLevels(),
      rgba,
      blocks,
      changed,
      maxDelta,
      rms: +Math.sqrt(squared / src.data.length).toFixed(2),
      checkMs: Math.round(performance.now() - start),
    };
  } finally {
    f.close();
    f.delete();
  }
}
const rows = [];
async function picture(name, data, role) {
  const detail = /leeperry|signoff\/(dale|rox)\.glb/i.test(name);
  const key = createHash('sha256')
    .update(data)
    .update(role + detail)
    .digest('hex');
  const dest = join(output, key + '.ktx2');
  const normal = role === 'normal';
  const record = {
    name,
    key,
    role,
    source: data.length,
    sourceGzip: gzip(data),
    codec: normal || detail ? 'UASTC' : 'ETC1S',
  };
  try {
    const src = await pixels(data);
    const out = existsSync(dest) ? readFileSync(dest) : await encode(data, { color: role === 'color', normal, detail });
    const proof =
      process.argv.includes('--proof') &&
      /LeePerrySmith|street_furniture_normal_1024|room-light|dale.glb#0|grass-1024|grating_albedo/.test(name)
        ? []
        : undefined;
    const checks = decode(out, src, proof);
    if (proof) {
      const { width, height } = src,
        side = Math.min(width, height, 320);
      const pair = await Promise.all(
        [src.data, proof[0]].map((b) =>
          sharp(b, { raw: { width, height, channels: 4 } })
            .extract({
              width: side,
              height: side,
              left: Math.floor((width - side) / 2),
              top: Math.floor((height - side) / 2),
            })
            .png()
            .toBuffer(),
        ),
      );
      await sharp({ create: { width: side * 2, height: side, channels: 4, background: 'black' } })
        .composite(pair.map((input, i) => ({ input, left: side * i, top: 0 })))
        .png()
        .toFile(join(output, name.replaceAll('/', '-') + '.png'));
    }
    writeFileSync(dest, out);
    Object.assign(record, checks, { target: out.length, targetGzip: gzip(out) });
  } catch (e) {
    record.error = e.message;
    process.exitCode = 1;
  }
  rows.push(record);
  console.log(rows.length, name, record.target, record.rms, record.error ?? '');
  writeFileSync(join(cache, 'pictures.json'), JSON.stringify(rows, null, 2));
}
for (const name of readdirSync(root, { recursive: true })
  .filter((f) => /\.(png|jpe?g|webp)$/i.test(f))
  .sort()) {
  const role = /normal|[-_]norm\b/i.test(name)
    ? 'normal'
    : /[_-]orm|rough|mask|height|[-_]ao\b/i.test(name)
      ? 'data'
      : 'color';
  await picture(name, readFileSync(join(root, name)), role);
}
for (const name of models) {
  const model = read(join(root, name));
  for (const [i, img] of embedded(model).entries()) await picture(name + '#' + i, img.data, img.usage);
}
