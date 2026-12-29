import { Pattern, mix, type Point, type Section } from './pattern';

export const skin = 0xe5a272,
  shade = 0xc07953,
  ink = 0x211518,
  hair = 0x261b1d,
  glint = 0x493031;
const porcelain = 0xffebc4;
const profile: Section[] = [
  [1530, 2, 2, 0, -8],
  [1520, 47, 51, 0, -6],
  [1482, 83, 84, 0, -4],
  [1448, 93, 94, 0, -1],
  [1413, 93, 97],
  [1387, 88, 94, 0, 3],
  [1361, 78, 84, 0, 8],
  [1338, 59, 63, 0, 23],
  [1322, 36, 36, 0, 45],
  [1318, 3, 4, 0, 66],
];
function front(x: number, y: number, lift = 2): Point {
  const j = profile.findIndex((r) => r[0] <= y);
  const a = profile[j - 1],
    b = profile[j];
  const t = (a[0] - y) / (a[0] - b[0]);
  const width = mix(a[1], b[1], t);
  const z = mix(a[4] ?? 0, b[4] ?? 0, t) + mix(a[2], b[2], t) * Math.sqrt(Math.max(0, 1 - (x / width) ** 2));
  return [x, y, z + lift];
}
export function portrait(g: Pattern) {
  g.outline = true;
  g.loft('head', skin, profile, 24);
  g.outline = false;
  const line = (tone: number, p: Point[], r: number, to = r) => g.stroke('head', tone, p, r, to);
  for (const s of [-1, 1]) {
    g.loft(
      'head',
      skin,
      [
        [1416, 1, 2, 87 * s, 12],
        [1409, 13, 15, 91 * s, 11],
        [1381, 10, 10, 91 * s, 13],
        [1373, 3, 2, 86 * s, 13],
      ],
      7,
    );
    line(
      shade,
      [
        [98 * s, 1400, 23],
        [94 * s, 1406, 26],
        [93 * s, 1390, 27],
      ],
      2,
      1,
    );
    const lid = (u: number, v: number, lift: number) => {
      const x = (17 + 46 * u) * s;
      const y = 1409 + 4 * u + (v * 15 - 6) * Math.sin(Math.PI * u);
      return front(x, y, lift);
    };
    g.surface(g.close ? 18 : 8, 2, 'eyes', porcelain, (u, v) => lid(u, v, 1.8));
    g.surface(8, 3, 'eyes', ink, (u, v) => lid(0.45 + (u - 0.5) * (0.31 + 0.09 * Math.sin(v * Math.PI)), v, 3.2));
    g.stroke(
      'eyes',
      ink,
      [0, 0.22, 0.44, 0.72, 1, 1.12].map((u) => lid(u, 1, 4)),
      2.1,
      3.35,
    );
    g.stroke('eyes', ink, [lid(0.79, 1, 4), front(s * 68, 1417, 4)], 2, 0.1);
    g.stroke(
      'brows',
      ink,
      [
        front(s * 14, 1433 + s * 4, 3),
        front(s * 38, 1441 + s * 5, 3),
        front(s * 51, 1443 + s * 5, 3),
        front(s * 69, 1434 + s * 3, 3),
      ],
      4.4,
      1.2,
    );
    if (g.close) {
      g.stroke('eyes', 0xffffff, [lid(0.38, 0.71, 5.4), lid(0.41, 0.77, 4.6)], 1.6, 1.1);
      g.stroke('eyes', glint, [lid(0.26, 0.04, 3), lid(0.54, 0.05, 3)], 0.7, 0.5);
    }
    for (const [x, y] of [
      [37, 1394],
      [45, 1386],
      [49, 1391],
      [58, 1395],
      [54, 1387],
      [65, 1390],
    ])
      g.surface(
        7,
        1,
        'head',
        0x964425,
        (u, v) =>
          front(s * x + v * 1.6 * Math.sin(u * 2 * Math.PI), y + s * 1.6 + v * 1.5 * Math.cos(u * 2 * Math.PI), 3),
        true,
      );
  }
  g.loft(
    'head',
    skin,
    [
      [1411, 4, 4, 0, 93],
      [1384, 9, 11, 0, 98],
      [1379, 11, 10, 0, 99],
      [1375, 6, 5, 0, 95],
    ],
    8,
  );
  line(
    shade,
    [
      [-9, 1378, 104],
      [0, 1375, 103],
      [7, 1379, 108],
    ],
    0.6,
    1.3,
  );
  g.stroke('smile', 0x5d1e17, [front(-23, 1355), front(-6, 1353), front(12, 1356), front(26, 1365)], 1.48, 1.3);
  if (g.close) {
    line(
      0x8e432d,
      [
        [-10, 1379, 105],
        [-5, 1377, 107],
      ],
      1,
      0.45,
    );
    line(
      0x8e432d,
      [
        [6, 1378, 107],
        [9, 1380, 105],
      ],
      1,
      0.4,
    );
    line(
      0xffc194,
      [
        [0, 1390, 105],
        [1, 1384, 110],
      ],
      1.4,
      0.7,
    );
    g.stroke('smile', 0xb76044, [front(-17, 1357), front(-4, 1355), front(12, 1358)], 0.5, 1.2);
    line(0x8e432d, [front(24, 1366), front(28, 1364)], 1.1, 0.35);
  }
  if (g.close) line(0xf6bc8e, [front(-7, 1349), front(6, 1350)], 1.6, 1);
  // Cap curves down behind the ears and opens above the outer brows.
  g.surface(
    g.close ? 42 : 22,
    8,
    'head',
    hair,
    (u, v) => {
      const a = u * Math.PI * 2,
        c = Math.cos(a);
      const angle = v * (1.81 - 0.875 * c);
      return [101 * Math.sin(angle) * Math.sin(a), 1432 + 113 * Math.cos(angle), -9 + 114 * Math.sin(angle) * c];
    },
    true,
  );
  for (const s of [-1, 1]) {
    g.stroke(
      'locks',
      hair,
      [
        [s * 18, 1529, 39],
        [s * 55, 1496, 78],
        [s * 83, 1448, 62],
        [s * 83, 1401, 50],
        [s * 77, 1372, 59],
      ],
      18,
      0.3,
    );
    line(
      glint,
      [
        [s * 21, 1539, 34],
        [s * 68, 1502, 68],
        [s * 89, 1461, 57],
      ],
      2,
      0.1,
    );
  }
  // Sweep four separate blades from the high part. Their broad
  // roots tuck under the hair, with gaps down to the forehead.
  for (const [root, x, y, radius] of [
    [-5, -85, 1437, 17],
    [9, -47, 1445, 14],
    [24, -9, 1453, 10],
    [32, 79, 1449, 14],
  ]) {
    const path: Point[] = [
      [root, 1521, 46],
      [mix(root, x, 0.27), 1504, 84],
      [mix(root, x, 0.65), 1480, 104 - 0.004 * x * x],
      [x, y, 111 - 0.006 * x * x],
    ];
    g.stroke('head', hair, path, radius, 0.32, 7);
    line(
      glint,
      path.map(([a, b, c], i) => [a + 3, b + 2, c + radius * (1 - i / 3)]),
      1.1,
      0.12,
    );
  }
  g.stroke(
    'locks',
    hair,
    [
      [57, 1500, 77],
      [92, 1455, 67],
      [94, 1414, 56],
      [114, 1381, 59],
      [102, 1347, 79],
      [110, 1330, 80],
    ],
    7,
    0.3,
  );
  // The tie sits high so that the tail reads from above.
  const tail: Point[] = [
    [0, 1498, -86],
    [-18, 1541, -148],
    [-37, 1517, -196],
    [-12, 1446, -240],
    [15, 1321, -232],
    [9, 1227, -198],
  ];
  g.stroke('tail', hair, tail, 53, 4, 9);
  for (const s of [-1, 1]) {
    g.stroke(
      'tail',
      hair,
      [
        [-6, 1525, -136],
        [28 * s - 17, 1547, -177],
        [52 * s - 20, 1509, -219],
        [58 * s, 1415, -228],
        [48 * s, 1298, -208],
      ],
      29,
      0.6,
    );
    g.stroke(
      'tail',
      glint,
      [
        [0, 1506, -120],
        [43 * s, 1554, -164],
        [70 * s, 1496, -217],
        [64 * s, 1398, -246],
      ],
      3,
      0.15,
    );
  }
  g.stroke(
    'head',
    0xbe4520,
    [
      [0, 1505, -87],
      [-7, 1526, -117],
    ],
    57,
    56,
    14,
  );
}
