import { Pattern, mix, fade, type Binding, type Point, type Section } from './pattern';
import { skin, shade } from './head';

const mustard = 0xe5a439,
  cuff = 0xc5832c,
  navy = 0x2e4057,
  indigo = 0x39435a,
  cream = 0xffe0a3;
const red = 0xb12f19,
  hem = 0x4a2019;
const torso: Binding = ([, y]) =>
  y > 1000 ? ['spine', 'chest', fade(y, 1000, 1160)] : ['hips', 'spine', fade(y, 890, 1000)];

function hoodie(g: Pattern) {
  g.loft(
    torso,
    mustard,
    [
      [1273, 59, 55],
      [1241, 104, 76],
      [1208, 144, 98],
      [1150, 140, 110, 0, 7],
      [1120, 135, 115, 0, 10],
    ],
    16,
  );
  g.loft(
    torso,
    navy,
    [
      [1120, 135, 115, 0, 10],
      [1033, 130, 122, 0, 13],
    ],
    16,
  );
  g.loft(
    torso,
    mustard,
    [
      [1033, 130, 122, 0, 13],
      [953, 130, 126, 0, 13],
      [860, 158, 128, 0, 12],
      [818, 162, 120, 0, 11],
      [805, 152, 118, 0, 10],
    ],
    16,
  );
  g.loft(
    torso,
    cuff,
    [
      [810, 157, 121, 0, 9],
      [765, 157, 116, 0, 9],
      [763, 98, 67],
    ],
    16,
  );
  // The hood falls between the shoulder blades. Two folded flaps
  // cross below the throat and close at the back without a cord.
  g.loft(
    'chest',
    mustard,
    [
      [1303, 71, 44, 0, -47],
      [1288, 100, 55, 0, -57],
      [1240, 119, 61, 0, -69],
      [1185, 91, 61, 0, -78],
      [1122, 56, 43, 0, -93],
      [1108, 19, 15, 0, -110],
    ],
    14,
  );
  g.outline = false;
  for (const s of [-1, 1]) {
    const edge: Point[] = [
      [0, 1221, 107],
      [s * 58, 1254, 76],
      [s * 98, 1276, 9],
      [s * 99, 1270, -65],
      [s * 76, 1201, -133],
      [s * 37, 1137, -138],
      [0, 1121, -140],
    ];
    g.stroke('chest', 0x693913, edge, 4, 3);
    g.surface(6, 1, 'chest', mustard, (u, v, i) => {
      const [x, y, z] = edge[i];
      return [x * (1 - 0.17 * v), y + v * (i < 3 ? 32 : 14), z - 1];
    });
    g.stroke(
      'chest',
      0x663717,
      edge.slice(0, 4).map(([x, y, z]) => [x * 0.83, y + 32, z]),
      3,
    );
  }
  const pocket = (u: number, v: number): Point => {
    const x = (u * 2 - 1) * (74 + 49 * fade(v, 0, 0.76));
    return [x, 943 - v * 129, 12 + 127 * Math.sqrt(1 - (x / (133 + 29 * v)) ** 2) + 16 * Math.sin(v * Math.PI)];
  };
  g.surface(14, 6, torso, 0xe6a33e, pocket);
  g.stroke(
    torso,
    0x75421d,
    Array.from({ length: 9 }, (_, i) => pocket(i / 8, 0)),
    3,
  );
  for (const side of [0, 1])
    g.stroke(
      torso,
      0x6a3a1d,
      Array.from({ length: 6 }, (_, i) => pocket(side, i / 5)),
      4.2,
      2.5,
    );
  g.outline = true;
}
function tunic(g: Pattern) {
  g.loft(
    'neck',
    red,
    [
      [1350, 43, 41],
      [1344, 46, 44],
      [1319, 47, 46],
      [1309, 54, 52],
    ],
    14,
  );
  g.loft(
    torso,
    red,
    [
      [1324, 43, 44],
      [1306, 79, 67],
      [1282, 127, 81],
      [1230, 124, 89],
      [1172, 115, 89, 0, 7],
      [1109, 99, 81, 0, 6],
      [1066, 98, 83],
      [1015, 112, 95],
      [958, 128, 104],
    ],
    16,
  );
  g.outline = false;
  g.stroke(
    torso,
    hem,
    [
      [23, 1344, 40],
      [20, 1313, 50],
      [-25, 1278, 83],
      [-71, 1220, 82],
      [-100, 1160, 55],
      [-107, 1122, 14],
    ],
    3.2,
    2.7,
  );
  g.outline = true;
  function panel(u: number, t: number, s: number): Point {
    const a = (u - 0.5) * Math.PI;
    const w = 128 + (s < 0 ? 61 : 68) * t + 15 * Math.sin(t * Math.PI);
    return [Math.sin(a) * w, 958 - 536 * t, s * (Math.cos(a) * (104 + 35 * t) + 9 * t + 5 * Math.sin(14 * u) * t)];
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
    g.surface(g.close ? 28 : 14, 8, cloth(s), red, (u, t) => panel(s === 1 ? u : 1 - u, t, s));
    g.outline = false;
    for (const edge of [0, 1]) {
      g.surface(2, 8, cloth(s), 0x3e1916, (u, t) => {
        const p = panel(Math.abs(edge - u * 0.19 * t), t, s);
        p[2] += s * 2;
        return p;
      });
      g.stroke(
        cloth(s),
        0x321917,
        Array.from({ length: 9 }, (_, i) => panel(edge, i / 8, s)),
        2.6,
        4.5,
      );
    }
    g.stroke(
      cloth(s),
      hem,
      Array.from({ length: 15 }, (_, i) => panel(i / 14, 1, s)),
      3,
    );
    g.outline = true;
  }
  g.outline = false;
  for (let k = 0; k < 3; k++) {
    g.surface(g.close ? 30 : 16, 2, cloth(1), cream, (u, v) => {
      const wave = Math.sin(u * Math.PI * (2.54 + k * 0.16) - 0.48);
      const width = [0.051, 0.077, 0.063][k] * Math.pow(Math.sin(u * Math.PI), 0.68);
      const t = 0.506 + 0.157 * k + 0.032 * wave + (v - 0.5) * width;
      const p = panel(0.257 + u * (0.31 + 0.033 * k), t, 1);
      p[2] += 5;
      return p;
    });
  }
  g.outline = true;
}
function legs(g: Pattern, night: boolean, s: number) {
  const thigh = s > 0 ? 'thighL' : 'thighR',
    shin = s > 0 ? 'shinL' : 'shinR',
    foot = s > 0 ? 'footL' : 'footR';
  const leg: Binding = ([, y]) =>
    y > 660 ? ['hips', thigh, 1 - fade(y, 677, 840)] : [thigh, shin, 1 - fade(y, 340, 493)];
  const x = s * (night ? 82 : 118);
  const rows: Section[] = night
    ? [
        [899, 61, 70, s * 62],
        [805, 70, 94, s * 74],
        [652, 72, 106, s * 75],
        [458, 76, 118, s * 77, -8],
        [289, 86, 127, s * 87, -12],
        [77, 94, 134, s * 95, -17],
        [67, 93, 132, s * 94, -17],
        [64, 29, 68, s * 94],
      ]
    : [
        [814, 63, 72, 70 * s],
        [759, 74, 106, 77 * s, 10],
        [650, 85, 104, 88 * s, 8],
        [510, 88, 108, 99 * s, 0],
        [411, 91, 109, 101 * s, -11],
        [329, 90, 98, 105 * s, -17],
        [292, 96, 103, 109 * s, -28],
        [207, 98, 118, x, -29],
        [168, 85, 103, x, -23],
        [121, 90, 114, x, -17],
        [90, 80, 93, x, -11],
        [65, 75, 95, x, -12],
        [62, 55, 66, x, -20],
      ];
  g.loft(leg, night ? 0x2a2028 : indigo, rows, 12);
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
    g.outline = false;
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
        [19, 66, 143, x, 30],
      ],
      10,
    );
    g.outline = false;
    g.loft(
      foot,
      cream,
      [
        [57, 43, 42, x, 113],
        [47, 52, 55, x, 118],
        [18, 57, 60, x, 118],
      ],
      10,
    );
    g.loft(
      foot,
      0xf5d8aa,
      [
        [26, 69, 146, x, 30],
        [6, 69, 146, x, 30],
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
      0xc18753,
      rows
        .slice(2, -2)
        .map(([, w, d, cx = 0, z = 0], j) => [
          cx + s * w * (0.68 - 0.042 * j),
          rows[j + 2][0],
          z + d * Math.sqrt(1 - (0.68 - 0.042 * j) ** 2) + 4,
        ]),
      1.35,
    );
    g.stroke(
      leg,
      0xd6a35d,
      [
        [s * 35, 723, -75],
        [s * 112, 714, -83],
        [s * 123, 654, -89],
        [s * 80, 625, -103],
        [s * 38, 650, -88],
        [s * 35, 723, -75],
      ],
      1.9,
    );
  }
  g.outline = true;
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
  const x = 159 * s;
  if (night) {
    g.loft(
      arm,
      red,
      [
        [1294, 6, 13, 95 * s],
        [1276, 19, 38, 116 * s],
        [1250, 29, 49, 122 * s],
        [1187, 38, 55, 125 * s],
        [1095, 39, 50, 129 * s],
        [1003, 40, 48, 139 * s],
        [940, 40, 46, 145 * s],
        [880, 42, 49, x],
        [873, 25, 37, x],
      ],
      10,
    );
    g.loft(
      arm,
      skin,
      [
        [895, 24, 33, x],
        [804, 19, 27, x],
        [749, 22, 29, x],
      ],
      8,
    );
  } else {
    g.loft(
      arm,
      mustard,
      [
        [1256, 11, 23, s * 93],
        [1230, 36, 58, s * 124],
        [1197, 46, 68, s * 132],
        [1121, 50, 74, s * 144],
      ],
      10,
    );
    g.loft(
      arm,
      navy,
      [
        [1121, 50, 74, s * 144],
        [1025, 51, 76, s * 155],
      ],
      10,
    );
    g.loft(
      arm,
      mustard,
      [
        [1025, 51, 76, s * 155],
        [965, 57, 77, x],
        [892, 76, 84, x],
        [860, 79, 88, x],
        [833, 63, 78, x],
        [810, 39, 55, x],
      ],
      10,
    );
    g.loft(
      arm,
      cuff,
      [
        [810, 39, 54, x],
        [769, 35, 42, x],
        [766, 16, 32, x],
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
  g.outline = false;
  for (let j = 0; j < 4; j++) {
    const z = 26 - 17 * j;
    const tip = night ? y - 28 : y - 48 + 4 * (j - 1) ** 2;
    g.loft(
      night && s > 0 ? 'fingers' : hand,
      skin,
      [
        [y + 11, 11, 10, x + 12 * s, z],
        [y - 17, 12, 10, x + 12 * s, z],
        [tip + 6, 10, 8, night ? x - 9 * s : x + 2 * s, z],
        [tip, 3, 3, night ? x - 12 * s : x - 9 * s, z],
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
      [1370, 32, 34],
      [1268, 33, 38],
      [1231, 53, 55],
    ],
    12,
  );
  if (night) tunic(g);
  else hoodie(g);
  for (const s of [-1, 1]) {
    g.outline = true;
    legs(g, night, s);
    sleeve(g, night, s);
  }
}
