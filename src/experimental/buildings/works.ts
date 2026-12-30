import { paneWidth } from './metric';
import { sample, type Point } from './layout';
import { design, parcel, tone, type Parts, type Design, type Parcel, type Wall } from './parcel';
import { envelope } from './city';
import type { Brush } from './fronts';

function drum(m: Parts, x: number, z: number, h: number, r: number, stack: boolean) {
  const n = [16, 10, 6][m.level],
    c = stack ? 0xb85438 : 0xc4d3d3;
  function at(i: number, y: number, a = 1): Point {
    const w = r * a * (stack ? 1 - (0.34 * y) / h : 1),
      angle = (i * Math.PI * 2) / n;
    return [x + Math.sin(angle) * w, y, z + Math.cos(angle) * w];
  }
  for (let i = 0; i < n; i++) {
    const shade = 0.83 + Math.cos((i * Math.PI * 2) / n + 0.55) * 0.27;
    m.face(tone(c, shade), [at(i, 0), at(i + 1, 0), at(i + 1, h), at(i, h)]);
    m.face(stack ? 0x302d34 : 0xedebe3, [at(i, h), at(i + 1, h), [x, h + (stack ? 0 : 0.45), z]]);
    if (m.level < 2)
      for (const k of stack ? [0.68, 0.86, 0.97] : [0.07, 0.84, 0.98]) {
        const y = h * k;
        m.face(tone(stack ? 0xf5daa8 : 0x475a64, shade), [
          at(i, y, 1.03),
          at(i + 1, y, 1.03),
          at(i + 1, y - h * 0.046, 1.03),
          at(i, y - h * 0.046, 1.03),
        ]);
      }
  }
}
export function factory(input: Partial<Design>) {
  return parcel(design(input), (m, p) => {
    const r = p.recipe,
      w = r.width,
      d = r.depth,
      h = r.storey * 2.6,
      z = d / 2 + r.hall,
      a = w / 2,
      pitch = w / r.bays;
    const steel = 0x374e59,
      rust = 0xb96336;
    envelope(m, p, { x: 0, z: r.hall, w, d, h, bays: r.docks + 1, finish: 'works' });
    envelope(m, p, { x: a + 12, z: -6 + r.shed, w: 13, d: 10, h: 6.6, bays: 3, finish: 'shed' }, 4);
    envelope(m, p, { x: -a - 10, z: 4 + r.office, w: 11, d: 9, h: 7.5, bays: 3, finish: 'shed' }, 8);
    if (r.spacing && m.level === 2)
      m.face(0x526876, [
        [-a, h, z],
        [a, h, z],
        [a, h, z - d],
        [-a, h, z - d],
      ]);
    for (let j = 0; j < r.bays; j++) {
      const tooth = r.spacing ? 5 : pitch,
        start = -a + j * pitch,
        x = start + (pitch - tooth) * 0.5,
        l = x + tooth,
        ridge = l - tooth * 0.17;
      if (r.spacing && pitch > tooth && m.level < 2)
        for (const [left, right] of [
          [start, x],
          [l, start + pitch],
        ])
          m.face(0x526876, [
            [left, h, z],
            [right, h, z],
            [right, h, z - d],
            [left, h, z - d],
          ]);
      m.face(0x526876, [
        [x, h, z],
        [ridge, h + r.pitch, z],
        [ridge, h + r.pitch, z - d],
        [x, h, z - d],
      ]);
      m.face(0x96c6ce, [
        [ridge, h + r.pitch, z],
        [l, h, z],
        [l, h, z - d],
        [ridge, h + r.pitch, z - d],
      ]);
      for (const v of [z, z - d])
        m.face(0xa15b44, [
          [x, h, v],
          [l, h, v],
          [ridge, h + r.pitch, v],
        ]);
      if (!m.level)
        for (let q = 0; q < d; q += 1.4)
          m.face(steel, [
            [ridge, h + r.pitch + 0.012, z - q],
            [l, h + 0.012, z - q],
            [l, h + 0.012, z - q - 0.09],
            [ridge, h + r.pitch + 0.012, z - q - 0.09],
          ]);
    }
    for (let i = 0; i < r.chimneys; i++) drum(m, a + 3.1 + 4.8 * i, 5, 28 + 4 * i, 1.57, true);
    for (let i = 0; i < r.tanks; i++) drum(m, -a - 4.1 - i * 5.2, -8.6, 8.5 + i * 1.3, 2.27, false);
    const bay = w / (r.docks + 1);
    for (let i = 1; i <= r.docks; i++) {
      const x = -a + bay * (i + 0.5);
      if (m.level === 2) {
        m.panel(steel, x - 2.2, 1, x + 2.2, 5.1, z + 0.02);
        continue;
      }
      m.block(steel, x, 0.54, z + 1.5, 4.65, 1.08, 3);
      m.block(steel, x, 5.31, z + 1.3, 4.67, 0.18, 2.63);
      for (const s of [-1, 1]) m.block(0xf9ac34, x + s * 2.19, 1.09, z + 3.04, 0.17, 2.18, 0.17);
      if (!m.level)
        for (let j = 0; j < 12; j++)
          m.block(j % 2 ? 0xfdab28 : 0x212734, x - 2.09 + 0.38 * j, 0.88, z + 3.03, 0.38, 0.25, 0.06);
    }
    if (m.level === 2) return;
    for (const s of [-1, 1])
      for (let i = 0; i < 2; i++) {
        const link = s > 0 ? 5.5 : 4.5;
        m.block(
          i ? rust : steel,
          s * (a + link / 2),
          5.8 - i * 0.63,
          s > 0 ? -6 + r.shed : 4 + r.office,
          link,
          0.37,
          0.37,
        );
      }
    for (let i = 0; i < r.yard; i++) {
      const x = -a + ((i + 0.5) * w) / 8;
      const c = [0xb95635, 0x287578, 0xc19345][Math.floor(3 * sample(r.seed, i))];
      m.block(c, x, 1.2, z + 10 + sample(i, r.seed) * 3, 2.6, 2.4, 5.8);
    }
    for (const sign of [-1, 1]) {
      m.block(steel, sign * (a + 18), 1, z + 8, 0.18, 2, 22);
      for (let j = 0; j < 7; j++) m.block(0xffbe59, sign * (a + 18), 1.35, z + 3 * j, 0.28, 2.7, 0.28);
    }
  });
}

export function millFront(c: Brush, p: Parcel, w: Wall, hour: number) {
  const night = hour >= 18 || hour < 7,
    works = w.finish === 'works',
    pitch = w.width / w.bays;
  const fill = (color: string, x: number, y: number, a: number, b: number) => {
    c.fillStyle = color;
    c.fillRect(x, y, a, b);
  };
  fill(works ? '#a4573a' : '#a4b3ae', 0, 0, w.width, w.height);
  if (!works) for (let y = 0; y < w.height; y += 0.18) fill('#27171426', 0, y, w.width, 0.028);
  fill('#655f56', 0, w.height - 1.1, w.width, 1.1);
  for (let j = 0; j < w.bays; j++) {
    const left = j * pitch,
      x = left + pitch / 2;
    fill('#493d3a', left, 0, 0.21, w.height);
    const width = p.recipe.spacing ? paneWidth(p.recipe, false, !works) : pitch - 0.92;
    if (p.recipe.spacing) fill('#26313a', x - width / 2 - 0.07, 0.55, width + 0.16, 1.95);
    else fill('#26313a', left + 0.39, 0.55, pitch - 0.76, 1.95);
    // Glaze complete vertical lights. Narrow service buildings need fewer
    // uprights than an assembly bay at the same distance.
    const span = p.recipe.spacing ? width + 0.04 : pitch - 0.88;
    const panes = Math.max(2, Math.round(span / 1.18));
    const a = span / panes,
      start = p.recipe.spacing ? x - width / 2 : left + 0.46;
    for (let k = 0; k < panes; k++) {
      const lit = night && sample(p.recipe.seed, j * 43 + k + Math.round(w.width)) > 0.36;
      fill(lit ? '#ffd789' : night ? '#24354e' : '#71919b', start + k * a, 0.66, a - 0.09, 1.72);
    }
    if (works && w.front && j > 0) {
      fill('#22333b', x - 2.24, w.height - 5.1, 4.48, 4.13);
      for (let i = 0; i < 13; i++) fill('#65818a', x - 2.08, w.height - 4.86 + i * 0.28, 4.16, 0.25);
      fill('#ffde83', x - 0.46, w.height - 6.16, 0.92, 0.91);
      c.fillStyle = '#151825';
      c.save();
      c.translate(x, w.height - 5.47);
      c.scale(0.02, 0.02);
      c.textAlign = 'center';
      c.font = 'bold 34px sans-serif';
      c.fillText(String(j), 0, 0);
      c.restore();
    } else if (w.front && j === (works ? 0 : 1)) fill('#233642', x - 0.65, w.height - 2.36, 1.3, 2.36);
  }
  if (night) fill('#12234367', 0, 0, w.width, w.height);
}
