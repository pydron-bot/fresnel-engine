import { Pattern, mix, fade, type Binding, type Point, type Section } from './pattern';
import { skin, shade } from './head';

const mustard = 0xe5a439,
  cuff = 0xc5832c,
  navy = 0x283554,
  indigo = 0x26283a,
  cream = 0xffe0a3;
const red = 0xb12f19,
  hem = 0x741a12;
const torso: Binding = ([, y]) =>
  y > 1000 ? ['spine', 'chest', fade(y, 1000, 1160)] : ['hips', 'spine', fade(y, 890, 1000)];

function hoodie(g: Pattern) {
  g.loft(
    torso,
    mustard,
    [
      [1271, 55, 54],
      [1250, 103, 77],
      [1230, 142, 91],
      [1196, 165, 108],
      [1146, 165, 116],
    ],
    16,
  );
  g.loft(
    torso,
    navy,
    [
      [1146, 165, 116],
      [1050, 151, 112],
    ],
    16,
  );
  g.loft(
    torso,
    mustard,
    [
      [1050, 151, 112],
      [932, 151, 113],
      [854, 173, 132],
      [826, 155, 112],
      [812, 152, 109],
    ],
    16,
  );
  g.loft(
    torso,
    cuff,
    [
      [824, 158, 115],
      [784, 155, 111],
      [782, 100, 80],
    ],
    16,
  );
  // Raised kangaroo pocket. The side openings stay free, so the hands
  // can slip under the front instead of covering the stitching.
  g.surface(g.close ? 22 : 12, 5, torso, mustard, (u, v) => {
    const x = (u * 2 - 1) * (73 + 39 * fade(v, 0, 0.68));
    const y = 982 - 130 * v;
    const surface = (115 + 20 * v) * Math.sqrt(1 - (x / (151 + 22 * v)) ** 2);
    return [x, y, surface + 3 + 40 * Math.sin(v * Math.PI) * Math.cos((u - 0.5) * 2.1)];
  });
  // The hood folds back and rests on the shoulders.
  g.loft(
    'chest',
    mustard,
    [
      [1300, 65, 46, 0, -66],
      [1276, 117, 76, 0, -72],
      [1227, 133, 79, 0, -81],
      [1155, 75, 38, 0, -104],
      [1139, 4, 4, 0, -124],
    ],
    14,
  );
  for (const s of [-1, 1]) {
    g.stroke(
      'chest',
      cuff,
      [
        [0, 1213, 99],
        [s * 63, 1260, 79],
        [s * 95, 1286, 15],
        [s * 92, 1292, -66],
      ],
      12,
      18,
      7,
    );
    g.stroke(
      'chest',
      mustard,
      [
        [0, 1216, 102],
        [s * 65, 1265, 79],
        [s * 95, 1291, 15],
        [s * 92, 1296, -66],
      ],
      11,
      17,
      7,
    );
    g.stroke(
      torso,
      cuff,
      [
        [0, 982, 116],
        [s * 75, 981, 101],
        [s * 116, 896, 94],
        [s * 112, 854, 106],
        [0, 851, 133],
      ],
      3,
    );
  }
}

function tunic(g: Pattern) {
  g.loft(
    'neck',
    hem,
    [
      [1313, 47, 49],
      [1280, 52, 52],
      [1262, 61, 56],
    ],
    14,
  );
  g.loft(
    torso,
    red,
    [
      [1285, 54, 51],
      [1253, 100, 71],
      [1234, 141, 82],
      [1190, 156, 94],
      [1134, 154, 105],
      [1078, 136, 99],
      [1006, 126, 90],
      [958, 131, 96],
    ],
    16,
  );
  g.stroke(
    torso,
    hem,
    [
      [0, 1282, 54],
      [-52, 1231, 80],
      [-98, 1172, 74],
      [-146, 1135, 24],
    ],
    1.4,
  );
  // Two free panels meet only at the waist. Curves follow the same
  // ellipse as the waist seam and open at either side over the trousers.
  function panel(u: number, t: number, s: number): Point {
    const a = (u - 0.5) * Math.PI;
    const w = 131 + 61 * t + 9 * Math.sin(t * Math.PI);
    const d = 96 + 24 * fade(t, 0, 0.36) + 17 * t;
    return [Math.sin(a) * w, 958 - 537 * t, s * (Math.cos(a) * d + 42 * t + 4 * Math.sin(u * 19) * t)];
  }
  const cloth =
    (s: number): Binding =>
    ([, y]) =>
      s < 0 && y < 728
        ? ['back', 'hem', 1 - fade(y, 592, 728)]
        : y > 890
          ? ['hips', 'spine', fade(y, 890, 1000)]
          : ['hips', s > 0 ? 'front' : 'back', 1 - fade(y, 728, 890)];
  for (const s of [-1, 1]) {
    g.surface(g.close ? 32 : 16, 9, cloth(s), red, (u, t) => panel(u, t, s));
    g.surface(16, 1, cloth(s), hem, (u, v) => {
      const p = panel(u, 1 - v * 0.017, s);
      p[2] += s * 2;
      return p;
    });
  }
  for (let k = 0; k < 3; k++) {
    g.surface(g.close ? 32 : 14, 2, cloth(1), cream, (u, v) => {
      const t = 0.6 + 0.115 * k + 0.018 * Math.sin(u * 3 * Math.PI) + (0.04 * v - 0.02) * (1 - u ** 4);
      const p = panel(0.12 + u * (0.44 + k * 0.045), t, 1);
      p[2] += 4;
      return p;
    });
  }
}

function legs(g: Pattern, night: boolean, s: number) {
  const thigh = s > 0 ? 'thighL' : 'thighR',
    shin = s > 0 ? 'shinL' : 'shinR',
    foot = s > 0 ? 'footL' : 'footR';
  const leg: Binding = ([, y]) =>
    y > 660 ? ['hips', thigh, 1 - fade(y, 677, 840)] : [thigh, shin, 1 - fade(y, 340, 493)];
  const x = s * 86;
  const rows: Section[] = night
    ? [
        [888, 61, 73, x * 0.76],
        [809, 79, 94, x * 0.91],
        [674, 76, 83, x],
        [457, 77, 88, x],
        [242, 81, 88, x],
        [64, 86, 87, x],
        [61, 45, 51, x],
      ]
    : [
        [844, 66, 83, x * 0.81],
        [794, 82, 99, x * 0.9],
        [644, 77, 89, x],
        [468, 74, 93, x, 8],
        [388, 79, 85, x, 9],
        [252, 76, 84, x],
        [167, 88, 89, x, -8],
        [128, 83, 88, x, 6],
        [99, 87, 84, x],
        [76, 75, 78, x],
        [74, 52, 52, x],
      ];
  g.loft(leg, night ? 0x251f2b : indigo, rows, 12);
  if (night) {
    g.loft(
      foot,
      skin,
      [
        [89, 34, 49, x, 4],
        [51, 39, 73, x, 21],
        [29, 48, 107, x, 51],
        [5, 48, 109, x, 51],
        [2, 3, 5, x, 56],
      ],
      12,
    );
    for (let j = 0; j < 5; j++) {
      const cx = x + s * (j * 18 - 34),
        z = 144 - j * j * 1.5;
      g.loft(
        foot,
        skin,
        [
          [27, 2, 3, cx, z],
          [18, 12 - j, 26, cx, z],
          [3, 10 - j, 24, cx, z],
          [2, 1, 1, cx, z],
        ],
        6,
      );
    }
  } else {
    g.loft(
      foot,
      0x393440,
      [
        [109, 46, 55, x],
        [82, 54, 91, x, 32],
        [53, 57, 115, x, 54],
        [19, 59, 120, x, 55],
      ],
      10,
    );
    g.loft(
      foot,
      cream,
      [
        [57, 11, 10, x, 129],
        [47, 52, 55, x, 118],
        [18, 57, 60, x, 118],
      ],
      10,
    );
    g.loft(
      foot,
      0xf5d8aa,
      [
        [26, 61, 123, x, 57],
        [6, 61, 123, x, 57],
        [3, 1, 1, x, 57],
      ],
      12,
    );
    for (let j = 0; j < 3; j++)
      g.stroke(
        foot,
        cream,
        [
          [x - 33, 78 - j * 8, 91 + j * 12],
          [x, 84 - j * 8, 97 + j * 12],
          [x + 33, 78 - j * 8, 91 + j * 12],
        ],
        3,
      );
    g.stroke(
      leg,
      0x856142,
      [
        [x - 57, 766, -75],
        [x - 47, 680, -71],
        [x, 651, -92],
        [x + 46, 681, -74],
        [x + 56, 766, -71],
      ],
      1.55,
    );
  }
}

function sleeve(g: Pattern, night: boolean, s: number) {
  const upper = s > 0 ? 'upperArmL' : 'upperArmR',
    lower = s > 0 ? 'lowerArmL' : 'lowerArmR',
    hand = s > 0 ? 'handL' : 'handR';
  // Taper the sleeve cap into the chest and carry its outer edge
  // with the upper arm through the slope of the shoulder.
  const arm: Binding = ([x, y]) =>
    y > 1100
      ? ['chest', upper, 1 - fade(y, 1110, 1250) * (1 - fade(Math.abs(x), 112, 200))]
      : [upper, lower, 1 - fade(y, 916, 1044)];
  const x = 184 * s;
  if (night) {
    g.loft(
      arm,
      red,
      [
        [1258, 9, 21, 81 * s],
        [1235, 30, 48, 109 * s],
        [1221, 38, 56, 126 * s],
        [1199, 44, 59, 139 * s],
        [1163, 46, 57, 150 * s],
        [1111, 46, 53, 160 * s],
        [983, 41, 45, 173 * s],
        [878, 46, 51, x],
        [799, 57, 59, x],
        [795, 6, 6, x],
      ],
      10,
    );
    g.loft(
      arm,
      hem,
      [
        [810, 57, 60, x],
        [799, 59, 61, x],
      ],
      10,
    );
    g.loft(
      arm,
      skin,
      [
        [826, 25, 32, x],
        [753, 21, 27, x],
      ],
      8,
    );
  } else {
    g.loft(
      arm,
      mustard,
      [
        [1260, 12, 25, s * 75],
        [1241, 28, 46, s * 97],
        [1220, 45, 61, s * 119],
        [1199, 51, 68, s * 140],
        [1178, 54, 68, s * 152],
        [1146, 55, 65, s * 162],
      ],
      10,
    );
    g.loft(
      arm,
      navy,
      [
        [1146, 55, 65, s * 162],
        [1050, 56, 59, s * 171],
      ],
      10,
    );
    g.loft(
      arm,
      mustard,
      [
        [1050, 56, 59, s * 171],
        [970, 63, 66, s * 177],
        [890, 72, 76, x],
        [843, 78, 80, x],
        [806, 62, 68, x],
        [789, 36, 43, x],
      ],
      10,
    );
    g.loft(
      arm,
      cuff,
      [
        [793, 40, 46, x],
        [744, 34, 39, x],
        [740, 22, 22, x],
      ],
      10,
    );
  }
  const y = night ? 704 : 693;
  g.loft(
    hand,
    skin,
    [
      [768, 21, 28, x],
      [726, 25, 36, x],
      [y, 24, 38, x],
      [y - 18, 17, 26, x],
    ],
    8,
  );
  for (let j = 0; j < 4; j++) {
    const z = 26 - 17 * j;
    const tip = night ? y - 32 : y - 65 + 3 * (j - 1) ** 2;
    g.loft(
      night && s > 0 ? 'fingers' : hand,
      skin,
      [
        [y + 11, 11, 10, x + 12 * s, z],
        [y - 17, 12, 10, x + 12 * s, z],
        [tip + 6, 10, 8, night ? x - 9 * s : x + 7 * s, z],
        [tip, 3, 3, night ? x - 12 * s : x + 6 * s, z],
      ],
      6,
    );
  }
  g.stroke(
    hand,
    skin,
    [
      [x - 9 * s, y + 35, 21],
      [x - 17 * s, y + 12, 37],
      [x - 23 * s, y - 11, 29],
    ],
    13,
    9,
    7,
  );
  if (g.close)
    g.stroke(
      hand,
      shade,
      [
        [x - 20 * s, y + 4, 36],
        [x - 17 * s, y - 6, 22],
      ],
      1.2,
    );
}

export function clothes(g: Pattern, night: boolean) {
  g.loft(
    'neck',
    skin,
    [
      [1355, 43, 44],
      [1280, 41, 46],
      [1231, 53, 55],
    ],
    12,
  );
  if (night) tunic(g);
  else hoodie(g);
  for (const s of [-1, 1]) {
    legs(g, night, s);
    sleeve(g, night, s);
  }
}
