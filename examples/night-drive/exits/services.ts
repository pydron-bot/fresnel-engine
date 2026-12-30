import type { Brand } from '../ads/face';
import type { Site } from './site';

export function pavement(s: Site, step = 2) {
  const [cx, cz, w, d] = s.lot.boundary;
  const lo = cx - w,
    hi = cx + w,
    back = cz - d,
    front = cz + d;
  for (let i = lo; i < hi; i += step)
    for (let j = back; j < front; j += step) {
      const x = Math.min(i + step, hi),
        z = Math.min(j + step, front);
      s.quad('asphalt', 0x696974, [
        [i, 0, z],
        [x, 0, z],
        [x, 0, j],
        [i, 0, j],
      ]);
    }
  for (const side of [lo, hi]) {
    s.box('concrete', 0xaa9f93, side, 0.16, cz, 0.35, 0.32, d * 2);
    s.solid(side, cz, 0.35, 2 * d);
  }
  for (let x = lo + 2; x < hi; x += 4) {
    s.box('barrier', 0xc5bbb2, x, 0.46, back, 3.94, 0.92, 0.64);
    s.box('barrier', 0xff720e, x, 0.64, back + 0.33, 1.75, 0.22, 0.03, 0.55);
  }
  s.solid(cx, back, 2 * w, 1);
  // Keep the approach and return clear. Curbs mark the two driveway openings.
  for (const [l, r] of [
    [lo, -70],
    [-50, -8],
    [8, hi],
  ])
    if (r > l) {
      s.solid((l + r) / 2, front, r - l, 0.5);
      s.box('concrete', 0xe1d8c3, (l + r) / 2, 0.18, front, r - l, 0.36, 0.5);
    }
}
export function pole(s: Site, x: number, z: number, brand?: Brand) {
  const h = brand ? 12 : 8;
  s.box('metal', 0x96949c, x, h / 2, z, 0.27, h, 0.27);
  s.box('concrete', 0xddcbb6, x, 0.38, z, 0.67, 0.76, 0.67);
  s.solid(x, z, 0.7, 0.7);
  if (brand) {
    s.box('metal', 0x454459, x, h, z, 10.3, 2.8, 0.55);
    s.board(brand, x, h, z + 0.29, 10);
    s.lamp('sign', x, h - 1.5, z, 280, 14, true);
  } else {
    s.box('metal', 0x96949c, x, h, z + 0.8, 0.19, 0.19, 1.8);
    s.box('glass_lit', 0xffd9a3, x, h - 0.14, z + 1.7, 0.74, 0.18, 1.18, 96);
    s.lamp('pole', x, h - 0.3, z + 1.7, 4200, 24, true);
  }
}
export function stripes(s: Site, x: number, z: number, n: number) {
  for (let i = 0; i <= n; i++) {
    const u = x + i * 3.4;
    s.box('concrete', 0xffe7b5, u, 0.012, z, 0.105, 0.015, 5.6);
    if (i < n) s.box('concrete', 0xb5a999, u + 1.7, 0.095, z - 2.15, 1.75, 0.19, 0.22);
  }
}
export function pumps(s: Site, x: number, z: number, count: number, flagship = false) {
  const width = count * 7.5 + 1;
  const accent = flagship ? 0x76f6cf : 0xff7948;
  const ink = flagship ? 0x19294e : 0x52214f;
  s.box('canopy', ink, x, 5.85, z, width, 0.98, 10, 1.3);
  s.box('canopy', 0xebeae6, x, 5.32, z, width, 0.12, 10, 5);
  s.box('canopy', accent, x, 5.7, z, width + 0.04, 0.21, 10.04, 23);
  s.box('roof', 0x7b858a, x, 6.36, z, width + 0.06, 0.11, 10.06);
  if (!flagship) s.board('fuel', x, 6.42, z + 5.12, 7);
  for (let i = 0; i < count; i++) {
    const u = x + (i - (count - 1) / 2) * 7.5;
    s.lot.pumps.push([u, z, 3.55, 3.4]);
    s.solid(u, z, 1.15, 4.75);
    s.box('concrete', 0xa9a7a2, u, 0.115, z, 1.15, 0.23, 4.75);
    s.box('metal', 0xc5c3b9, u, 2.7, z - 0.86, 0.51, 5.4, 0.51);
    s.box('metal', ink, u, 0.81, z + 0.46, 0.98, 1.2, 0.82);
    if (!flagship || !s.phone) {
      s.box('metal', 0x15181c, u, 1.71, z + 0.915, 0.82, 0.52, 0.052, 1);
      s.box('glass_lit', 0xace4ea, u, 1.79, z + 0.96, 0.54, 0.21, 0.038, 7);
      for (let c = 0; c < 3; c++)
        s.box(
          'metal',
          [0xf4c955, 0x46c09b, 0xff9362][c],
          u - 0.23 + c * 0.23,
          1.55,
          z + 0.96,
          0.16,
          0.08,
          0.03,
          4,
        );
      for (let c = 0; c < 6; c++) s.box('metal', 0x15181c, u, 0.44 + c * 0.047, z + 0.884, 0.61, 0.023, 0.034);
    }
    s.box('metal', 0x9b9f9f, u, 1.72, z + 0.46, 1.03, 0.72, 0.87);
    s.box('glass_lit', accent, u, 2.11, z + 0.46, 1.08, 0.13, 0.9, 11);
    for (const side of [-1, 1]) {
      s.box('glass_lit', 0xc7ffff, u + 0.52 * side, 1.76, z + 0.46, 0.023, 0.31, 0.46, 5);
      s.box('glass_lit', 0xe4f4ff, u, 5.23, z + side * 3, 0.76, 0.07, 1.14, 114);
      if (!flagship || !s.phone) {
        s.box('metal', 0xfbc742, u, 0.62, z + side * 1.94, 0.16, 1.22, 0.16);
        s.box('metal', 0x242932, u + side * 0.57, 1.22, z + 0.15, 0.095, 1.43, 0.095);
        s.box('metal', 0x25272c, u + side * 0.57, 0.54, z + 0.45, 0.085, 0.085, 0.66);
      }
    }
    s.lamp('canopy', u, 5.18, z, 3400, 13);
    s.windows.push({
      position: [u, 5.27, z],
      normal: [0, -1, 0],
      size: [7.4, 9.98],
      color: [0.82, 0.93, 1],
      luminance: 64,
    });
  }
}
export function shop(s: Site, x: number, z: number, brand: Brand, width = 24) {
  s.solid(x, z - 6, width, 12);
  s.box('brick', 0xc08a66, x, 2.55, z - 6, width, 5.1, 12);
  s.box('roof', 0x504853, x, 5.15, z - 5.94, width + 0.43, 0.36, 12.63);
  if (brand === 'dot' || brand === 'steak')
    for (let i = 0; i < 18; i++)
      s.box(
        'canopy',
        i % 2 ? 0xffede0 : 0xb34630,
        x + ((i + 0.5) / 18 - 0.5) * width,
        3.12,
        z + 1.23,
        width / 18,
        0.32,
        0.09,
        3,
      );
  s.box('metal', 0x443943, x, 3.3, z + 0.56, width, 0.28, 1.45);
  s.box('glass_lit', brand === 'dot' ? 0x77f2d2 : 0xff9868, x, 3.43, z + 1.3, width, 0.088, 0.061, 24);
  s.board(brand, x, 4.47, z + 0.13, 8);
  for (let u = x - width / 2 + 2; u < x + width / 2 - 1; u += 4) {
    const door = u === x + 2;
    s.box('metal', 0x232633, u, door ? 1.41 : 1.8, z + 0.07, 3.56, door ? 2.82 : 2.26, 0.16);
    s.pane(u, door ? 1.41 : 1.8, z + 0.184, 3.25, door ? 2.63 : 2, true);
    s.box('metal', 0x5a4843, u, 1.52, z + 0.25, 0.112, 3, 0.084);
    if (!door) {
      for (const dx of [-0.78, 0.78]) {
        s.box('metal', 0x503838, u + dx, 1.04, z + 0.244, 1.32, 0.45, 0.05, 1.2);
        s.box('metal', 0xc57742, u + dx, 1.29, z + 0.253, 1.37, 0.065, 0.05, 3);
        s.box('metal', 0x442c36, u + dx, 2.41, z + 0.255, 0.023, 0.86, 0.034, 1.5);
        s.box('glass_lit', 0xffbe70, u + dx, 1.99, z + 0.282, 0.48, 0.16, 0.09, 28);
        s.box('metal', 0x522d24, u + dx, 2.1, z + 0.281, 0.29, 0.09, 0.09, 3);
      }
    }
    if (door) {
      for (const dx of [-0.2, 0.2]) s.box('metal', 0xe5d7bb, u + dx, 1.31, z + 0.33, 0.055, 0.52, 0.07, 3);
    } else {
      s.box('metal', 0x573f32, u, 1.15, z + 0.23, 3.23, 0.06, 0.05);
      s.box('concrete', 0xab9079, u, 0.61, z + 0.2, 3.64, 0.13, 0.46);
    }
    if (!door)
      for (let i = 0; i < 4; i++) s.box('metal', 0xa86b39, u, 2.25 + i * 0.15, z + 0.24, 3.23, 0.068, 0.052, 2);
    s.lamp('wallpack', u, 3.07, z + 1, 520, 9, true);
  }
  stripes(s, x - width / 2, z + 6, Math.floor(width / 3.4));
}
export function motel(s: Site, x: number, z: number) {
  s.solid(x, z - 5, 40, 12);
  s.box('siding', 0xcabc97, x, 3.52, z - 5, 40, 7, 10);
  for (const h of [0, 3.45, 6.94]) {
    s.box('concrete', 0x89797a, x, h + 0.1, z + 0.6, 40, 0.22, 1.6);
    if (h > 6) continue;
    for (let i = 0; i < 8; i++) {
      const u = x - 17.5 + i * 5;
      s.box('metal', 0x184a57, u - 1.48, h + 1.43, z + 0.1, 1.13, 2.47, 0.21);
      s.pane(u + 0.65, h + 1.78, z + 0.06, 2.36, 1.46, (i + Math.floor(h)) % 3 === 1);
      s.box('metal', 0xe2d1b4, u + 0.65, h + 1.78, z + 0.13, 0.06, 1.47, 0.06);
      s.box('metal', 0xeadecd, u + 0.65, h + 0.72, z + 0.21, 1.64, 0.46, 0.38);
      s.box('glass_lit', 0xffd192, u - 0.67, h + 2.54, z + 0.29, 0.24, 0.37, 0.28, 22);
      s.lamp('wallpack', u - 0.67, h + 2.54, z + 0.55, 165, 5, true);
      s.box('metal', 0xe7dfcc, u - 2.39, h + 1.76, z + 1.34, 0.14, 3.5, 0.15);
    }
  }
  for (let i = -19; i < 20; i += 0.5) s.box('metal', 0xb7afac, x + i, 4.09, z + 1.36, 0.052, 1.12, 0.052);
  s.box('metal', 0xb7afac, x, 4.64, z + 1.36, 39, 0.11, 0.12);
  s.board('inn', x, 8.18, z, 10);
  stripes(s, x - 18, z + 6, 11);
}

export function house(s: Site, x: number, z: number, index: number, church = false) {
  const width = church ? 14 : 11,
    h = church ? 5 : 3;
  s.solid(x, z - 5, width, 10);
  s.box('siding', church ? 0xfff3d3 : [0x8f968d, 0xcca98b, 0xa3b7c4][index % 3], x, h / 2, z - 5, width, h, 10);
  for (const sign of [-1, 1]) {
    const e = x + sign * (width / 2 + 0.55);
    s.quad('roof', 0x594b49, [
      [e, h, z + 0.62],
      [x, h + 3, z + 0.62],
      [x, h + 3, z - 10.6],
      [e, h, z - 10.6],
    ]);
    s.quad('siding', 0xc0aa92, [
      [x, h, z],
      [e, h, z],
      [x, h + 3, z],
      [x, h + 3, z],
    ]);
    s.pane(x + sign * 3.35, h * 0.55, z + 0.07, 1.64, h * 0.45, index % 3 === sign + 1 || church);
    s.box('metal', 0xd3bb9d, x + sign * 3.35, h * 0.55, z + 0.13, 0.075, h * 0.45, 0.09);
  }
  s.box('metal', 0x613820, x, 1.21, z + 0.08, 1.4, 2.42, 0.21);
  s.box('glass_lit', 0xffdc9a, x + 0.9, 2.25, z + 0.25, 0.21, 0.34, 0.22, 8);
  s.lamp('wallpack', x + 0.9, 2.3, z + 0.4, 84, 5, true);
  if (church) {
    s.box('siding', 0xd8c9ad, x, 7.8, z - 2, 2.86, 5, 2.86);
    s.box('glass_lit', 0xffdb91, x, 11.6, z - 2, 0.16, 3, 0.16, 10);
    s.box('glass_lit', 0xffdb91, x, 12, z - 2, 1.89, 0.16, 0.16, 10);
    s.board('chapel', x, 3.89, z + 0.21, 7);
  }
}

export function sleeper(s: Site, x: number, z: number, i: number) {
  const cab = [0x9e3030, 0xc1c5ca, 0x2a426a][i % 3];
  s.solid(x, z - 8, 2.7, 18);
  s.box('metal', 0x94999f, x, 2.42, z - 10.55, 2.62, 3.24, 12.6);
  for (let k = 0; k < 10; k++) s.box('metal', 0x675d50, x, 2.42, z - 5 - k * 1.22, 2.67, 3.21, 0.05);
  s.box('metal', cab, x, 2.01, z - 2.98, 2.56, 3.27, 2.37);
  s.box('metal', cab, x, 1.14, z - 1.1, 2.46, 1.03, 2);
  s.box('glass_dark', 0x111e2d, x, 2.25, z - 1.78, 2.32, 0.92, 0.1);
  s.box('metal', 0xbcb4b1, x, 0.58, z + 0.09, 2.55, 0.21, 0.19);
  for (let k = 0; k < 8; k++) s.box('metal', 0xb2afb0, x, 0.74 + 0.1 * k, z + 0.04, 1.28, 0.034, 0.08);
  for (const t of [-1, 1]) {
    s.box('glass_lit', 0xb4c5da, x + t * 0.977, 1.03, z - 0.045, 0.4, 0.21, 0.15, 0.64);
    s.box('metal', 0xb5a89e, x + t * 1.4, 2.23, z - 1.85, 0.26, 0.49, 0.19);
    s.box('glass_dark', 0x213146, x + t * 1.29, 2.24, z - 2.5, 0.06, 0.93, 1.23);
    for (let k = 0; k < 3; k++)
      s.box('glass_lit', 0xff9b4f, x + t * (0.28 + k * 0.41), 3.51, z - 1.77, 0.097, 0.11, 0.13, 2.7);
  }
  s.box('metal', 0x3a3638, x, 1.1, z - 0.06, 1.42, 0.96, 0.14);
  for (const sign of [-1, 1]) {
    s.box('metal', 0x969699, x + sign * 1.31, 2.44, z - 3.74, 0.16, 3, 0.17);
    for (const d of [1, 4, 5.2, 14, 15.2]) wheel(s, x + sign * 1.16, 0.52, z - d, 0.52, 0.42);
    for (const d of [1, 4, 9, 13, 16])
      s.box('glass_lit', 0xff7936, x + sign * 1.34, 0.91, z - d, 0.072, 0.1, 0.24, 1.8);
  }
}

export function wheel(s: Site, x: number, y: number, z: number, r: number, w: number) {
  const n = s.phone ? 8 : 14;
  for (let i = 0; i < n; i++) {
    const p = (j: number, t: number, side: number): [number, number, number] => [
      x + side * w * 0.5,
      y + Math.cos((j * 2 * Math.PI) / n) * r * t,
      z + Math.sin((j * 2 * Math.PI) / n) * r * t,
    ];
    s.quad('metal', 0x161619, [p(i, 1, -1), p(i, 1, 1), p(i + 1, 1, 1), p(i + 1, 1, -1)]);
    for (const side of [-1, 1]) {
      s.quad('metal', 0x2f2a2a, [p(i, 1, side), p(i + 1, 1, side), p(i + 1, 0.58, side), p(i, 0.58, side)]);
      if (i % 2 === 0)
        s.quad('metal', 0xcccabe, [p(i, 0.58, side), p(i + 1, 0.58, side), p(i + 2, 0.58, side), p(i, 0, side)]);
    }
  }
}
