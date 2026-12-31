// Node-only tooling. Compressed data uses the model's original orientation.
import sharp from 'sharp';
import { encodeToKTX2 } from 'ktx2-encoder';
export async function pixels(picture, size) {
  let decoder = sharp(picture, { limitInputPixels: 8192 ** 2 });
  if (size) decoder = decoder.resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true });
  const {
    data,
    info: { width, height },
  } = await decoder.toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width, height, data };
}
export async function encode(picture, { color, normal, size, detail = false }) {
  const srgb = color && !normal;
  return encodeToKTX2(picture, {
    imageDecoder: (input) => pixels(input, size),
    type: 1,
    isUASTC: normal || detail,
    qualityLevel: 200,
    compressionLevel: 1,
    generateMipmap: true,
    isInputSRGB: srgb,
    isNormalMap: normal,
    isPerceptual: srgb,
    isSetKTX2SRGBTransferFunc: srgb,
  });
}
export const ktx2 = {
  id: 'ktx2-encoder-0.6.0-sharp-0.35.6-v1',
  async pack(picture, opts) {
    if (opts.format !== 'ktx2') throw Error('KTX2 packer requires KTX2 output');
    return encode(picture, opts);
  },
};
