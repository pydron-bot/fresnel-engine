import type { AdDrawCommand, AdSpec } from '../contract';
import { brands } from './face';

export async function loadLetters() {
  const scope = globalThis as unknown as { fonts: FontFaceSet };
  await Promise.all(
    [...new Set([...Object.values(brands).map((b) => b[1]), 'oswald'])].map(async (family) => {
      const src = new URL(`./fonts/${family}.woff2`, import.meta.url);
      const letters = await new FontFace(family, `url("${src}")`).load();
      scope.fonts.add(letters);
    }),
  );
}
type Pen = OffscreenCanvasRenderingContext2D;
function emblem(c: Pen, p: Extract<AdDrawCommand, { op: 'motif' }>) {
  c.save();
  c.translate(p.x, p.y);
  c.scale(p.size / 100, p.size / 100);
  const gold = p.color,
    a = p.accent ?? gold,
    dark = '#132443';
  function oval(x: number, y: number, w: number, h: number, color: string, angle = 0) {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x, y, w, h, angle, 0, Math.PI * 2);
    c.fill();
  }
  function bar(x: number, y: number, w: number, h: number, color = gold) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  switch (p.kind) {
    case 'firefly':
      c.rotate(-0.26);
      for (const s of [-1, 1]) {
        oval(28 * s, 0, 20, 10, a, -s * 0.56);
        oval(26 * s, 13, 13, 6, '#e5fff1', s * 0.15);
        oval(9 * s, -32, 1.6, 11, gold, s * 0.6);
        oval(15 * s, -40, 3, 3, gold);
      }
      c.shadowColor = gold;
      c.shadowBlur = 15;
      oval(0, 26, 14, 18, gold);
      c.shadowBlur = 0;
      oval(0, 19, 14, 3, dark);
      oval(0, -3, 16, 18, dark);
      oval(0, -13, 21, 18, a);
      for (const s of [-1, 1]) {
        oval(8 * s, -14, 4, 7, dark);
        oval(8 * s + 1, -16, 1.5, 2, '#ffffff');
      }
      c.strokeStyle = dark;
      c.lineWidth = 2.5;
      c.beginPath();
      c.arc(0, -10, 8, 0.45, 2.7);
      c.stroke();
      oval(-5, 30, 4, 7, '#fffbe7', -0.2);
      break;
    case 'coffee':
      oval(23, 6, 18, 15, gold);
      oval(23, 6, 11, 9, a);
      oval(-6, 9, 28, 22, gold);
      bar(-34, -6, 56, 16);
      oval(-6, -6, 28, 6, a);
      oval(-5, 32, 38, 3, gold);
      for (let i = -1; i <= 1; i++) oval(i * 13 - 5, -26, 3, 10, a, 0.24);
      break;
    case 'fuel':
      bar(-34, -34, 47, 66);
      bar(-39, 31, 58, 6);
      bar(-27, -25, 33, 19, a);
      bar(11, 12, 23, 6);
      bar(28, -19, 6, 32);
      bar(21, -24, 13, 8);
      break;
    case 'bed':
      bar(-40, -15, 6, 47);
      bar(-40, 12, 80, 6);
      bar(34, 16, 6, 16);
      oval(-22, 0, 9, 9, a);
      bar(-10, -6, 50, 17);
      oval(12, -29, 11, 11, a);
      break;
    case 'pine':
      for (let i = 0; i < 3; i++) {
        c.fillStyle = gold;
        c.beginPath();
        c.moveTo(0, i * 17 - 40);
        c.lineTo(-20 - i * 7, i * 17 - 9);
        c.lineTo(20 + i * 7, i * 17 - 9);
        c.fill();
      }
      bar(-4, 25, 8, 13);
      break;
    case 'star':
    case 'arrow':
      c.fillStyle = gold;
      c.beginPath();
      if (p.kind === 'star')
        for (let i = 0; i < 10; i++) {
          const r = i % 2 ? 19 : 44;
          c.lineTo(Math.sin((i * Math.PI) / 5) * r, -Math.cos((i * Math.PI) / 5) * r);
        }
      else {
        bar(-42, -7, 60, 14);
        c.moveTo(0, -35);
        c.lineTo(43, 0);
        c.lineTo(0, 35);
      }
      c.fill();
  }
  c.restore();
}
export function paint(ad: AdSpec, phone: boolean) {
  const [w, h] = ad.resolution,
    k = phone ? Math.min(1, 768 / w) : 1;
  const canvas = new OffscreenCanvas(Math.round(w * k), Math.round(h * k)),
    c = canvas.getContext('2d', { alpha: false })!;
  c.scale(canvas.width / w, canvas.height / h);
  c.fillStyle = ad.background;
  c.fillRect(0, 0, w, h);
  for (const p of ad.commands)
    switch (p.op) {
      case 'text': {
        c.fillStyle = p.color;
        c.font = p.size + 'px "' + p.font + '"';
        c.textAlign = p.align ?? 'left';
        c.textBaseline = 'middle';
        c.letterSpacing = (p.letterSpacing ?? 0) + 'px';
        const edge = p.align === 'center' ? 2 * Math.min(p.x, w - p.x) : p.align === 'right' ? p.x : w - p.x;
        c.fillText(p.text, p.x, p.y, Math.max(1, edge - 20));
        break;
      }
      case 'rect':
        c.fillStyle = p.fill;
        c.beginPath();
        c.roundRect(p.x, p.y, p.w, p.h, p.radius ?? 0);
        c.fill();
        break;
      case 'circle':
        c.fillStyle = p.fill;
        c.beginPath();
        c.arc(p.cx, p.cy, p.r, 0, Math.PI * 2);
        c.fill();
        break;
      case 'line':
        c.strokeStyle = p.stroke;
        c.lineWidth = p.width;
        c.beginPath();
        c.moveTo(p.x0, p.y0);
        c.lineTo(p.x1, p.y1);
        c.stroke();
        break;
      case 'motif':
        emblem(c, p);
    }
  if (ad.placement.mount === 'wall' && !ad.lit) {
    let seed = 912;
    const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < 7600; i++) {
      c.fillStyle = i % 2 ? '#48241260' : '#e7d5bd13';
      c.fillRect(rand() * w, rand() * h, 1 + rand() * 2, rand() * 10);
    }
    for (let i = 0; i < w; i += 42) {
      c.fillStyle = '#130f0b99';
      c.fillRect(i, 0, 2, h);
      for (const y of [14, h - 14]) c.fillRect(i + 6, y, 4, 4);
    }
  } else if (ad.lit && ad.placement.kind === 'road') {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#05041557');
    g.addColorStop(1, '#05041500');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 3; i++) {
      const x = ((i + 0.5) * w) / 3;
      const g = c.createRadialGradient(x, h, 0, x, h, w * 0.23);
      g.addColorStop(0, '#ffefd645');
      g.addColorStop(1, '#ffefd600');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    }
  }
  return canvas.transferToImageBitmap();
}
