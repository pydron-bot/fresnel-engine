import { relief } from './relief';
import * as T from 'three/webgpu';
import { canvasMap } from './mesh';

export const wardrobe = {
  sienna: { top: 0x995038, trousers: 0x39404c, shoes: 0x543725, sole: 0x281c18 },
  petrol: { top: 0x215156, trousers: 0xab8e6e, shoes: 0x602f2e, sole: 0x321c1a },
  cornflower: { top: 0x6277a4, trousers: 0x686041, shoes: 0xf1e4c9, sole: 0xb18d62 },
};
export type Look = keyof typeof wardrobe;

/** A continuous front panel on the existing shirt UVs. The sleeves use the
 * right third of the atlas, separated from pockets, collar and placket. */
export function outerwear(id: Look, phone: boolean) {
  const jacket = id === 'sienna', knit = id === 'petrol';
  const width = phone ? 512 : 1024;
  return canvasMap(width * 1.5, width / 2, (c) => {
    c.scale(width / 1024, width / 1024);
    c.fillStyle = '#' + wardrobe[id].top.toString(16).padStart(6, '0');
    c.fillRect(0, 0, 1536, 512);
    function panel(tint: string, ...xy: number[]) {
      c.fillStyle = tint;
      c.beginPath();
      for (let i = 0; i < xy.length; i += 2) c.lineTo(xy[i], xy[i + 1]);
      c.closePath();
      c.fill();
    }
    if (jacket || knit) {
      const w = jacket ? 42 : 0;
      panel('#dfd2ba', 414, 0, 610, 0, 512 + w, 119, 512 + w, 512, 512 - w, 512, 512 - w, 119);
      for (const sign of [-1, 1]) {
        c.save();
        c.translate(512, 0);
        c.scale(sign, 1);
        const stripe = c.createLinearGradient(w, 0, w + 24, 0);
        stripe.addColorStop(0, '#10080499');
        stripe.addColorStop(0.3, '#08050433');
        stripe.addColorStop(0.9, '#ecd2a31c');
        stripe.addColorStop(1, '#14090466');
        c.fillStyle = stripe;
        c.fillRect(w, 112, 24, 400);
        panel('#10080461', w, 119, 105, 0, 145, 0, w + 24, 122);
        if (jacket) {
          panel('#3f211c88', 48, 92, 137, 10, 134, 152);
          panel('#ad6147', 48, 86, 137, 5, 134, 141);
          c.fillStyle = '#9f593d';
          c.fillRect(78, 316, 112, 153);
          c.strokeStyle = '#42291c99';
          c.lineWidth = 5;
          c.strokeRect(78, 316, 112, 153);
          c.strokeStyle = '#e9b188aa';
          c.lineWidth = 1.5;
          c.strokeRect(83, 324, 102, 140);
        }
        c.restore();
      }
      for (let y = 150; y < 492; y += 65) {
        const x = jacket ? 458 : 512;
        c.fillStyle = '#150e0b75';
        c.beginPath();
        c.ellipse(x - 2, y + 3, 10, 9, 0, 0, 2 * Math.PI);
        c.fill();
        c.fillStyle = '#342722';
        c.beginPath();
        c.ellipse(x, y, 9, 8, 0, 0, 2 * Math.PI);
        c.fill();
        c.fillStyle = '#c3966d';
        c.fillRect(x - 4, y - 3, 7, 2);
      }
    } else {
      panel('#202c4c77', 472, 60, 552, 60, 512, 111);
      panel('#9cafd680', 479, 62, 545, 62, 512, 105);
    }
    // Draw the weave at the panel's physical scale even on the small map.
    // Mips integrate the yarn over a pixel as the person walks away.
    const image = c.getImageData(0, 0, width * 1.5, width / 2);
    weave(image.data, width * 1.5, jacket ? 'cord' : knit ? 'rib' : 'fleece');
    c.putImageData(image, 0, 0);
  });
}

function weave(pixels: Uint8ClampedArray | Uint8Array, width: number, cut: 'cord' | 'rib' | 'fleece' | 'jeans' | 'canvas') {
  let state = 331;
  const random = () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296 - 0.5;
  };
  const tau = 2 * Math.PI;
  const bottom = cut === 'jeans' || cut === 'canvas';
  const scale = (bottom ? 256 : 1536) / width;
  const warp = Float32Array.from({ length: width }, random);
  for (let i = 0; i < pixels.length; i += 4) {
    const col = (i / 4) % width;
    const x = col * scale, y = Math.floor(i / 4 / width) * scale;
    const thread = Math.cos(x * tau / 8);
    const slub = random() + 0.54 * warp[col] + 0.38 * Math.sin(0.77 * x + 0.32 * Math.sin(y / 17));
    // Long raised ribs on the work jacket, linked V stitches on the cardigan,
    // shorter mottled loops on the sweatshirt and diagonal weft in the jeans.
    let gain = 1 + 0.18 * slub + 0.04 * Math.sin(y * 1.66);
    if (cut === 'cord') gain += 0.16 * thread - 0.055 * Math.cos(x * tau / 4);
    if (cut === 'rib') gain += 0.16 * thread + 0.19 * Math.sin(y * tau / 7 + thread * 2);
    if (cut === 'fleece') gain += 0.105 * Math.cos(0.9 * y + thread * 2) + 0.16 * random();
    if (cut === 'jeans') gain += 0.18 * Math.sin((x + y) * tau / 4) + 0.21 * random();
    if (cut === 'canvas') gain += 0.035 * Math.cos((x + y) * tau / 8);
    for (let k = 0; k < 3; k++) pixels[i + k] = Math.min(255, Math.round(gain * pixels[i + k]));
  }
}

export function trouserFabric(look: (typeof wardrobe)[Look]) {
  const width = 256;
  const pixels = new Uint8Array(width * width * 4);
  const tint = new T.Color(look.trousers).convertLinearToSRGB();
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = tint.r * 255;
    pixels[i + 1] = tint.g * 255;
    pixels[i + 2] = tint.b * 255;
    pixels[i + 3] = 255;
  }
  weave(pixels, width, look === wardrobe.sienna ? 'jeans' : 'canvas');
  const map = new T.DataTexture(pixels, width, width);
  map.colorSpace = T.SRGBColorSpace;
  map.generateMipmaps = true;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return new T.MeshStandardMaterial({ map, ...relief('jeans'), vertexColors: true, side: T.DoubleSide, roughness: 0.93 });
}
