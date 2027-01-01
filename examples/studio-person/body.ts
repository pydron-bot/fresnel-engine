import { relief } from './relief';
import { outerwear, type Look } from './wardrobe';
import { createShelfMaterial } from '../../src/experimental/materialsShelf/shelfMaterial';
import { getMaterialRecipe } from '../../src/experimental/materialsShelf/recipes';
import { createFabricMaterial } from '../../src/experimental/cloth/fabricMaterial';
import { complexion } from './head';
import * as T from 'three/webgpu';
import { Surface, xyz, smooth, lerp, curve, canvasMap } from './mesh';

export type OutfitPreset = 'default' | 'wool' | 'jersey' | import('./garments').Cut;

export function dress(atlas: T.Texture, phone: boolean, street = false, straight = false, outfit: OutfitPreset = 'default', look?: Look) {
  const neck = new Surface(),
    top = new Surface();
  const rings = phone ? 18 : 76;
  // Broaden towards the trapezius earlier at the back. In front the two
  // cords converge towards the hollow between the clavicles.
  const levels = [530, 640, 720, 785, 825, 865, 908, 943, 995, 1040];
  const widths = [113, 135, 143, 145, 151, 169, 201, 221, 224, 225];
  const depths = [114, 135, 144, 146, 150, 156, 170, 181, 183, 183];
  neck.grid(rings, phone ? 10 : 28, (u, v) => {
    const a = (u - 0.5) * 2 * Math.PI;
    const f = Math.cos(a), front = Math.max(0, f);
    const y = lerp(530, 954 + 108 * front, v);
    const flare = y - 69 * front * smooth(y, 692, 947);
    const x = curve(levels, widths, flare) * Math.sin(a);
    const muscle = Math.exp(-(((Math.abs(a) - lerp(1.31, 0.21, v)) / 0.19) ** 2));
    const cord = 10 * muscle * Math.sin(v * Math.PI);
    const hollow = 11 * Math.exp(-((x / 44) ** 2) - ((y - 965) / 52) ** 2);
    const z = 1172 + 22 * smooth(y, 710, 909) - f * (curve(levels, depths, flare) + cord - hollow);
    return {
      p: xyz(x, y, z),
      uv: [(350 + 99 * Math.sin(a)) / 1536, 1 - (803 + 142 * v) / 1024],

      follow: 1 - smooth(y, 640, 987),
    };
  });
  const base = neck.build(complexion(atlas, true, look === 'sienna'), 'Neck');
  if (outfit === 'overcoat' || outfit === 'pleats') return [base];
  const fabric = street || look
    ? null
    : canvasMap(128, 128, (c) => {
        c.fillStyle = '#fcfcfc';
        c.fillRect(0, 0, 128, 128);
        for (let j = 0; j < 128; j += 4)
          for (let i = 0; i < 128; i += 4) {
            c.fillStyle = 'rgba(40,40,40,' + (0.1 + 0.07 * Math.sin(i + j * 23)) + ')';
            c.fillRect(i, j, 1, 3);
            c.fillRect(i + 1, j + 2, 1, 1);
          }
      });
  if (fabric) fabric.wrapS = fabric.wrapT = T.RepeatWrapping;
  // Collar, seams, shoulders, ribcage and waist. Shape the neckline down
  // in front and carry its back above the lower end of the nape.
  const profile = [
    [145, 130, 876, 123],
    [214, 171, 876, 126],
    [236, 207, 899, 128],
    [242, 213, 923, 119],
    [259, 220, 926, 115],
    [335, 243, 972, 77],
    [430, 255, 1011, 55],
    [456, 268, 1058, 50],
    [473, 281, 1116, 36],
    [452, 304, 1210, 0],
    [441, 337, 1312, 0],
    [438, 352, 1390, 0],
    [431, 339, 1472, 0],
    [417, 305, 1520, 0],
    [412, 289, 1560, 0],
    [407, 278, 1608, 0],
    [392, 260, 1700, 0],
    [379, 250, 1770, 0],
    [374, 244, 1820, 0],
    [372, 241, 1860, 0],
    [379, 247, 1995, 0],
    [404, 260, 2130, 0],
    [456, 292, 2200, 0],
    [508, 339, 2320, 0],
    [551, 386, 2430, 0],
    [564, 394, 2510, 0],
  ];
  // Keep the portrait neckline. Follow the full sheet below the yoke,
  // easing the waist and pulling the hem back against the waistband.
  if (street)
    profile.splice(
      7,
      profile.length - 7,
      [456, 268, 1070, 42],
      [463, 281, 1131, 26],
      [452, 304, 1213, 0],
      [441, 337, 1312, 0],
      [455, 350, 1385, 0],
      [448, 341, 1470, 0],
      [439, 315, 1520, 0],
      [432, 304, 1570, 0],
      [426, 291, 1620, 0],
      [420, 280, 1690, 0],
      [414, 269, 1760, 0],
      [410, 265, 1820, 0],
      [414, 267, 1880, 0],
      [424, 275, 1945, 0],
      [439, 284, 2000, 0],
      [450, 297, 2060, 0],
      [465, 312, 2110, 0],
      [479, 325, 2165, 0],
      [488, 341, 2230, 0],
      [500, 352, 2290, 0],
      [514, 365, 2350, 0],
      [521, 371, 2430, 0],
      [522, 374, 2472, 0],
      [521, 373, 2488, 0],
    );
  if (straight)
    for (const row of profile) {
      const h = row[2];
      row[0] += 36 * smooth(h, 1190, 1580) * (1 - smooth(h, 2040, 2420));
      row[1] += 35 * smooth(h, 1400, 1730) * (1 - smooth(h, 2050, 2420));
    }
  function refine(rows: number[][], start: number) {
    // Mix only within each interval. Preserve all boundary and cuff rows.
    const keys = rows.map((_, i) => i),
      cols = rows[0].map((_, i) => rows.map((row) => row[i]));
    return rows.flatMap((r, j) =>
      j < start || j === rows.length - 1
        ? [r]
        : Array.from({ length: phone ? 2 : 4 }, (_, i) =>
            cols.map((col) => curve(keys, col, j + i / (phone ? 2 : 4))),
          ),
    );
  }
  const shape = street ? (phone ? profile : refine(profile, 10)) : profile;
  const cols = phone ? 20 : 80;
  top.grid(cols, shape.length - 1, (u, v, i, j) => {
    const a = (u - 0.5) * 2 * Math.PI;
    const [w, d, h, drop] = shape[j];
    const f = Math.cos(a);
    const x = w * Math.sin(a),
      y = h + drop * Math.max(0, f);
    const ridge = (line: number, span: number) => Math.exp(-(((y - line) / span) ** 2));
    const fold =
      Math.max(f, 0) *
        (11 * ridge(1530 + 0.13 * x, 56) -
          7 * ridge(1597 + 0.13 * x, 41) +
          9 * ridge(1808 - 0.14 * x, 65) -
          8 * ridge(1855 - 0.14 * x, 46)) +
      Math.sin(x * 0.053 + v * 4) * smooth(y, 1460, 1860) * 6 +
      Math.sin(a * 29 + (2 * y) / 100) * Math.exp(-(((y - 1130) / 124) ** 2)) * 2;
    const z = 1170 - (d + fold) * f - (straight ? 4 : 51) * Math.exp(-(((y - 1360) / 173) ** 2)) * Math.max(f, 0);
    if (look) {
      const waist = smooth(y, 1280, 1630);
      const edge = look === 'sienna' ? 14 * Math.exp(-(((Math.abs(u - 0.5) - 0.05) / 0.028) ** 2)) : 0;
      const hem = smooth(y, 2230, 2430);
      const bunch = ridge(2228 - x * 0.21, 64) - 0.55 * ridge(2300 - x * 0.21, 49);
      const ruffle = waist * (5 * Math.sin(0.007 * y + 7 * a) + (look === 'cornflower' ? 21 : 9) * bunch);
      const drop = hem * ((look === 'petrol' ? 24 : 48) + 12 * Math.sin(3 * a) + 11 * Math.cos(5 * a));
      return {
        p: xyz(x + Math.sin(a) * ruffle, y + drop, z - edge - f * ruffle),
        uv: [(2 + 1020 * u) / 1536, 1 - (y - 870) / 1650],
        color: new T.Color().setScalar((j < 4 ? 0.72 : 1) * (1 + 0.007 * ruffle - 0.09 * hem)),
      };
    }
    const color = new T.Color(j < 3 ? 0x244640 : j === 3 ? 0x162f28 : 0x31584f).multiplyScalar(0.78 + 0.22 * f);
    if (street) {
      const pinch = (line: number, width = 36) =>
        ridge(line, width) - 0.74 * ridge(line + width * 1.24, width * 0.83);
      const side = Math.abs(Math.sin(a));
      const r =
        17 * pinch(1560 + Math.abs(x) * 0.16) +
        12 * pinch(1800 + 0.21 * x) +
        18 * pinch(2000 - 0.31 * x) +
        16 * pinch(2150 + 0.15 * x) +
        11 * pinch(2290 + 0.07 * x) +
        22 * side * side * pinch(1320 + f * 170, 54) +
        8 * pinch(2400, 22);
      const hem = smooth(y, 2280, 2420);
      const shade =
        (j === 3 ? 0.56 : j < 3 ? 0.86 : 1) * (1 + 0.012 * r + 0.06 * Math.sin(6 * a + v * 15) - hem * 0.1);
      return {
        p: xyz(x + Math.sin(a) * r, y + hem * (15 * Math.sin(3 * a) + 8 * Math.cos(5 * a)), z - f * r + 12 * hem),
        uv: [u * 4, 1 - v * 3],
        color: new T.Color().setScalar(shade),
      };
    }
    return { p: xyz(x, y, z), uv: [u * 11, 1 - v * 5], color };
  });
  // Cut an armhole on either side of the yoke. Use its actual boundary
  // for the sleeve cap, so shoulder and sleeve never float past each other.
  const radius = cols / 10,
    first = 6,
    last = 10;
  const kept: number[] = [];
  for (let k = 0; k < top.indices.length; k += 3) {
    const tri = top.indices.slice(k, k + 3);
    const inside = tri.every(
      (i) =>
        Math.floor(i / (cols + 1)) >= first &&
        Math.floor(i / (cols + 1)) <= last &&
        Math.abs(Math.abs((i % (cols + 1)) - cols / 2) - cols / 4) <= radius,
    );
    if (!inside) kept.push(...tri);
  }
  top.indices = kept;
  for (const sign of [1, -1]) {
    const rim: number[] = [];
    function add(x: number, y: number) {
      rim.push(y * (cols + 1) + cols / 2 + sign * (cols / 4 + x));
    }
    for (let x = 0; x < radius; x++) add(x, first);
    for (let j = first; j < last; j++) add(radius, j);
    for (let x = radius; x > -radius; x--) add(x, last);
    for (let j = last; j > first; j--) add(-radius, j);
    for (let x = -radius; x < 0; x++) add(x, first);
    const sections = [
      [440, 1161, 86, 164, 131],
      [470, 1188, 124, 190, 125],
      [500, 1231, 142, 202, 100],
      [511, 1295, 149, 193, 50],
      [524, 1370, 151, 177, 26],
      [546, 1555, 138, 152, 0],
      [549, 1701, 128, 140, 0],
      [554, 1780, 125, 134, 0],
      [559, 1820, 132, 138, 0],
      [562, 1850, 119, 127, 0],
      [566, 1896, 128, 133, 0],
      [611, 1980, 115, 127, 0],
      [648, 2260, 119, 125, 0],
      [654, 2500, 112, 118, 0],
      [666, 2720, 107, 109, 0],
      [671, 2770, 89, 92, 0],
      [684, 2945, 83, 88, 0],
    ];
    if (street)
      sections.splice(
        1,
        sections.length - 1,
        [463, 1194, 107, 171, 116],
        [483, 1235, 130, 190, 95],
        [497, 1297, 144, 186, 58],
        [516, 1380, 149, 173, 28],
        [538, 1540, 141, 162, 0],
        [548, 1670, 126, 146, 0],
        [556, 1800, 115, 131, 0],
        [565, 1950, 117, 133, 0],
        [576, 2070, 121, 135, 0],
        [589, 2160, 117, 126, 0],
        [606, 2290, 119, 123, 0],
        [625, 2440, 110, 120, 0],
        [642, 2560, 100, 112, 0],
        [657, 2700, 97, 103, 0],
        [664, 2750, 96, 98, 0],
        [664, 2770, 89, 92, 0],
        [674, 2935, 92, 100, 0],
        [674, 2943, 58, 60, 0],
      );
    // Carry the shoulder point into the sleeve. Ease into the elbow,
    // then taper to the cuff. Keep wrist and sleeve opening registered.
    if (look) for (const row of sections) {
      const ease = smooth(row[1], 1330, 1780) * (1 - smooth(row[1], 2510, 2890));
      const hang = smooth(row[1], 1230, 1660) * (1 - smooth(row[1], 2120, 2880));
      row[0] += hang * (look === 'sienna' ? 34 : 18);
      row[2] *= 1 + (look === 'cornflower' ? 0.17 : 0.06) * ease;
      row[3] *= 1 + 0.11 * ease;
    }
    const sleeve = street ? (phone ? sections : refine(sections, 4)) : sections;
    const n = rim.length;
    top.grid(
      n,
      sleeve.length - 1,
      (u, v, i, j) => {
        const a = u * 2 * Math.PI;
        const [x, y, w, d, slope] = sleeve[j];
        const edge = top.vertices[rim[i % n]];
        const wrinkle = (center: number, span: number) => {
          const t = (y - center) / span;
          return Math.exp(-t * t) - 0.65 * Math.exp(-((t - 1.25) ** 2));
        };
        const crease = street
          ? 14 * wrinkle(1930 + Math.cos(a) * 58, 42) +
            16 * wrinkle(2080 - Math.sin(a) * 57, 51) +
            12 * wrinkle(2180 + Math.cos(a) * 75, 44) +
            10 * wrinkle(2650 - 41 * Math.cos(a), 50) +
            5 * Math.sin(a * 5 + y * 0.009) * smooth(j, 2, 5)
          : Math.sin(a * 4 + j) * 4 * smooth(j, 3, 9);
        const p = xyz(
          sign * (x + Math.cos(a) * (w + crease)),
          y - slope * Math.cos(a) + 7 * Math.sin(3 * a + (street ? 0.017 * y : j)),
          1170 + (d + crease) * Math.sin(a),
        );
        if (j === 0) p.copy(edge.p);
        if (j === 1) p.lerp(edge.p, 0.4);
        return {
          p,
          arm: smooth(j, 0, 4),
          // Circumference sets the number of ribs, height sets the rows.
          // Parameter v bunches up near the cap and across the elbow.
          uv: look ? [(1280 + (u - .5) * Math.min(496, 1.34 * (w + d))) / 1536,
            1 - (y - 1140) / 1820] : [u * 2, 1 - v * 3],
          color: street || look
            ? new T.Color().setScalar((j === 0 ? (look ? .94 : .68) : y >= 2770 ? 0.76 : 1) * (1 + crease * 0.013))
            : new T.Color(0x31584f).multiplyScalar(
                (j === 0 ? 0.62 : j >= 15 ? 0.74 : 0.93) - 0.17 * Math.sin(a) + 0.15 * Math.cos(a),
              ),
        };
      },
      sign < 0,
    );
  }
  const shirt: T.Material = look
    ? new T.MeshStandardMaterial({ map: outerwear(look, phone), ...relief('coat'), vertexColors: true, side: T.DoubleSide, roughness: 0.89 })
    : outfit === 'wool'
      ? createFabricMaterial({ color: 0x3b4840, accentColor: 0x26312a, weave: 'coating', uvScale: 8, seams: false })
      : outfit === 'jersey'
        ? createFabricMaterial({ color: 0x2b4e44, accentColor: 0x1b332c, weave: 'knit', uvScale: 10, seams: false })
        : street
          ? createShelfMaterial({
              ...getMaterialRecipe('cotton'),
              tileMeters: 0.034,
              relief: 0.06,
              roughness: 0.98,
              sheen: 0.08,
              baseColor: 0x243830,
              altColor: 0x14291f,
              accentColor: 0x314b3c,
            }).material
          : new T.MeshStandardMaterial({ map: fabric, vertexColors: true, side: T.DoubleSide, roughness: 0.92 });
  if (street && outfit === 'default') shirt.vertexColors = true;
  return [base, top.build(shirt, 'Pine jersey', 0)];
}
