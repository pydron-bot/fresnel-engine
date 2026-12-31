import { canvasMap } from './mesh';

export const wardrobe = {
  sienna: { top: 0x995038, trousers: 0x39404c, shoes: 0x543725, sole: 0x281c18 },
  petrol: { top: 0x215156, trousers: 0xab8e6e, shoes: 0x602f2e, sole: 0x321c1a },
  cornflower: { top: 0x6277a4, trousers: 0x686041, shoes: 0xf1e4c9, sole: 0xb18d62 },
};
export type Look = keyof typeof wardrobe;

/** A continuous front panel on the existing shirt UVs. The sleeves use the
 * plain strip at the back, keeping the cuffs out of the pockets and placket. */
export function outerwear(id: Look, phone: boolean) {
  const jacket = id === 'sienna', knit = id === 'petrol';
  const width = phone ? 512 : 1024;
  return canvasMap(width, width / 2, (c) => {
    c.scale(width / 1024, width / 1024);
    c.fillStyle = '#' + wardrobe[id].top.toString(16).padStart(6, '0');
    c.fillRect(0, 0, 1024, 512);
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
    // Vertical ribs on the cardigan, slanted twill on the jacket.
    for (let x = -512; x < 1024; x += 4) {
      const dx = jacket ? 360 : 0;
      panel('#f4dfbf14', x, 0, x + 1, 0, x + dx + 1, 512, x + dx, 512);
      c.fillStyle = '#0a080823';
      c.fillRect(x, knit ? 0 : 482, 2, 512);
    }
  });
}
