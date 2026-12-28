import { Site, type Plan, type Point } from './site';
import { pavement, pole, pumps, stripes, wheel, sleeper } from './services';

const mint = 0x76f6cf,
  navy = 0x192949,
  honey = 0xffd459;
const fabric = [0xba6250, 0x386585, 0x517565, 0xf4b64a, 0x733c56, 0xcbd1d4];

// Tapered rings between joints keep silhouettes legible through the storefront.
function guest(s: Site, x: number, z: number, index: number, scale = 1) {
  const skin = [0xb57450, 0xe6b594, 0x8f563a, 0xe4a478][index % 4];
  const shirt = fabric[index % fabric.length],
    stride = index % 2 ? 0.16 : 0.035;
  const link = (color: number, bottom: Point, top: Point, a: number, b: number, depth = 1) => {
    const n = s.phone ? 5 : 8;
    const pt = ([u, v, w]: Point, i: number, r: number): Point => [
      x + scale * (u + Math.cos((i * Math.PI * 2) / n) * r),
      v * scale,
      z + scale * (w + Math.sin((i * Math.PI * 2) / n) * r * depth),
    ];
    for (let i = 0; i < n; i++)
      s.quad('metal', color, [pt(bottom, i, a), pt(top, i, b), pt(top, i + 1, b), pt(bottom, i + 1, a)]);
  };
  for (const side of [-1, 1]) {
    link(0x303c50, [side * 0.1, 0.07, side * stride], [side * 0.09, 0.89, 0], 0.064, 0.111);
    link(shirt, [side * 0.254, 1.08, -side * stride * 0.42], [side * 0.171, 1.39, 0], 0.065, 0.084);
    link(skin, [side * 0.255, 0.82, -side * stride], [side * 0.25, 1.12, -side * stride * 0.4], 0.042, 0.063);
    s.box(
      'metal',
      0x2d2626,
      x + side * 0.1 * scale,
      0.062 * scale,
      z + (side * stride + 0.035) * scale,
      0.151 * scale,
      0.122 * scale,
      0.25 * scale,
    );
  }
  link(shirt, [0, 0.79, 0], [0, 1.39, 0], 0.208, 0.246, 0.72);
  link(shirt, [0, 1.39, 0], [0, 1.49, 0], 0.246, 0.086, 0.72);
  link(skin, [0, 1.46, 0], [0, 1.68, 0], 0.088, 0.135, 1.08);
  link(0x3a2621, [0, 1.65, 0], [0, 1.79, 0], 0.144, 0.068);
  link(0x3a2621, [0, 1.79, 0], [0, 1.81, 0], 0.068, 0);
}

function parked(s: Site, x: number, z: number, index: number) {
  const paint = [0xc54138, 0xaaaaad, 0x212c4c, 0x4d7072, 0xeee6d1][index % 5];
  const suv = index % 3 === 1,
    h = suv ? 1.78 : 1.48;
  // Closed side profiles, inset greenhouse, front and rear light lenses.
  const profile = [
    [0.2, 2.11, 0.84],
    [0.68, 2.27, 0.95],
    [0.91, 1.32, 0.94],
    [h, 0.48, 0.75],
    [h, suv ? -1.74 : -0.84, 0.75],
    [0.97, -2, 0.94],
    [0.55, -2.16, 0.95],
    [0.2, -2.04, 0.84],
  ];
  const pt = (i: number, t: number): Point => [x + t * profile[i][2], profile[i][0], z + profile[i][1]];
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    s.quad('metal', i === 2 || i === 4 ? 0x233343 : paint, [pt(i, -1), pt(j, -1), pt(j, 1), pt(i, 1)]);
  }
  for (const t of [-1, 1]) {
    for (const [a, b, c, d] of [
      [0, 1, 6, 7],
      [1, 2, 5, 6],
      [2, 3, 4, 5],
    ])
      s.quad('metal', a === 2 ? 0x192638 : paint, [pt(a, t), pt(b, t), pt(c, t), pt(d, t)]);
    for (const delta of [-1.37, 1.42]) wheel(s, x + t * 0.894, 0.348, z + delta, 0.351, 0.233);
    s.box('metal', paint, x + t * 0.961, 1.04, z + 1.08, 0.265, 0.14, 0.19);
    s.box('glass_lit', 0xff3826, x + t * 0.66, 0.79, z - 2.12, 0.44, 0.19, 0.12, 0.84);
    s.box('metal', 0xc8d4d4, x + t * 0.62, 0.68, z + 2.25, 0.49, 0.146, 0.08);
  }
  s.box('metal', 0x181c21, x, 0.478, z + 2.26, 0.87, 0.28, 0.08);
  s.solid(x, z, 2, 4.55);
}

function bike(s: Site, x: number, z: number, i: number) {
  for (const dz of [-0.72, 0.72]) wheel(s, x, 0.328, z + dz, 0.33, 0.18);
  s.box('metal', 0x494851, x, 0.49, z, 0.4, 0.44, 0.99);
  s.box('metal', fabric[i % 6], x, 0.8, z + 0.11, 0.49, 0.31, 0.6);
  s.box('metal', 0x251f22, x, 0.81, z - 0.51, 0.48, 0.14, 0.72);
  for (const t of [-1, 1]) s.box('metal', 0xbdb7a8, x + 0.134 * t, 0.69, z + 0.7, 0.05, 0.84, 0.062);
  s.box('metal', 0xbdb7a8, x, 1.11, z + 0.62, 0.96, 0.057, 0.084);
  s.box('glass_lit', 0xfcf7ea, x, 0.94, z + 0.79, 0.26, 0.24, 0.13, 1);
  s.solid(x, z, 0.93, 2.1);
}

function market(s: Site) {
  const z = -168;
  s.solid(0, z - 9, 96, 18);
  s.box('concrete', 0xcfc9b5, 0, 0.08, z - 6, 98, 0.16, 24);
  s.box('brick', 0x854631, 0, 4, z - 18, 96, 8, 0.46);
  for (const t of [-1, 1]) {
    s.box('brick', 0xc08150, t * 47.9, 4, z - 9, 0.4, 8, 18);
    s.box('brick', 0xac6542, t * 43, 3, z, 10, 6, 0.44);
    s.box('brick', 0xc48559, t * 12, 3, z, 1.34, 6, 0.96);
    s.box('metal', navy, t * 32, 4, z + 4, 0.75, 8, 0.76);
  }
  s.box('roof', navy, 0, 7.2, z - 5.9, 98, 3, 21, 2);
  for (let i = 0; i < 3; i++)
    s.box('glass_lit', i === 1 ? honey : mint, 0, 6.2 + i * 0.43, z + 4.66, 98, 0.155, 0.1, 38);
  s.box('canopy', navy, 0, 9.55, z + 4.65, 32.5, 8.45, 0.33, 1);
  s.board('bug', 0, 9.55, z + 4.85, 32);
  for (let i = -9; i <= 9; i++) {
    const x = i * 4;
    s.box('metal', 0x303844, x - 2, 2.84, z + 0.02, 0.15, 5.68, 0.18);
    s.quad(
      'glazing',
      0x6b989d,
      [
        [x - 2, 0.17, z],
        [x + 2, 0.17, z],
        [x + 2, 5.71, z],
        [x - 2, 5.71, z],
      ],
      3,
    );
    s.windows.push({
      position: [x, 2.94, z],
      normal: [0, 0, 1],
      size: [3.86, 5.45],
      luminance: 18,
      color: [1, 0.86, 0.63],
    });
    s.box('glass_lit', 0xffefd7, x, 5.65, z - 4, 0.46, 0.085, 14, 61);
    s.lamp('wallpack', x, 5.45, z - 3, 3200, 14, true);
    s.lamp('wallpack', x, 5.47, z + 4, 1100, 13);
    s.box('metal', navy, x, 1.28, z + 0.14, 4, 0.108, 0.12);
    if (Math.abs(x) < 6) {
      s.box('metal', navy, x, 2.75, z + 0.12, 4, 0.21, 0.3);
      s.box('metal', navy, x, 1.46, z + 0.13, 0.094, 2.69, 0.15);
      continue;
    }
    for (let j = 0; j < 2; j++) {
      const a = z - 4 - j * 6;
      s.box('metal', 0x4c4947, x, 1.21, a, 3.56, 2.14, 0.51);
      for (let k = 0; k < 5; k++) {
        s.box('metal', 0xe9c687, x, 0.34 + 0.4 * k, a + 0.23, 3.61, 0.066, 0.49);
        for (let l = 0; l < 9; l++) {
          const px = x - 1.52 + l * 0.38,
            y = 0.38 + 0.4 * k,
            h = 0.24 + 0.045 * ((l + k) % 3);
          s.quad(
            'metal',
            [0xcf3a2a, 0xffb83c, 0x55867b, 0xffe9be, 0x9a4728][(Math.abs(i) + k + Math.floor(l / 3) + j) % 5],
            [
              [px - 0.17, y, a + 0.38],
              [px + 0.17, y, a + 0.38],
              [px + 0.17, y + h, a + 0.38],
              [px - 0.17, y + h, a + 0.38],
            ],
          );
        }
      }
    }
  }
  for (let i = 0; i < 11; i++) guest(s, -34 + i * 6.4, z - 1.2 - (i % 3) * 0.61, i);
  for (const t of [-1, 1])
    for (let i = 0; i < 6; i++) s.box('metal', honey, t * (3.4 + i * 2.8), 0.7, z + 3, 0.19, 1.36, 0.19);
}

export function arrival(plan: Plan) {
  const s = new Site(plan, [-2, -94, 120, 102]);
  pavement(s, s.phone ? 2.5 : 1.5);
  for (const t of [-1, 1]) {
    for (let i = 0; i < 5; i++) pumps(s, 48 * t, -17 - i * 19, 10, true);
    for (let i = 0; i < 4; i++) pole(s, t * 94, -26 - i * 37);
    for (let i = 0; i < 3; i++) sleeper(s, t * (100 + i * 5), -30, i);
    stripes(s, t === 1 ? 15 : -76.2, -137, 18);
    for (let i = 0; i < 18; i++) if (i % 4 !== 1) parked(s, t * (16.7 + 3.4 * i), -137, i);
    for (let i = 0; i < 4; i++) bike(s, t * (8.9 + i * 1.55), -137, i);
    for (let i = 0; i < 5; i++) pole(s, t * (19 + i * 15), -143);
    for (let i = 0; i < 3; i++) {
      const x = t * (8 + i * 15);
      guest(s, x, -148 - i * 2, i + 1);
      guest(s, x + t * 0.68, -148 - i * 2, i + 3, 0.66);
      guest(s, x + t * 1.5, -148 - i * 2.1, i, 0.96);
    }
  }
  // Raised double-sided approach marker, and a clear straight aisle to the doors.
  s.box('metal', navy, 85, 19, -6, 2.6, 38, 2.6);
  s.solid(85, -6, 3, 3);
  s.box('canopy', honey, 85, 39, -6, 1.4, 9, 34, 19);
  for (const t of [-1, 1]) s.board('bug', 85 + t * 0.74, 39, -6, 33, (t * Math.PI) / 2);
  market(s);
  return s.finish();
}
