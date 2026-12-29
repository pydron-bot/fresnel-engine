import { createShelfMaterial } from '../../src/experimental/materialsShelf/shelfMaterial';
import { getMaterialRecipe } from '../../src/experimental/materialsShelf/recipes';
import { complexion } from './head';
import * as T from 'three/webgpu';
import { Surface, xyz, smooth, lerp, curve, canvasMap } from './mesh';

export function dress(atlas: T.Texture, phone: boolean, street = false) {
  const neck = new Surface(),
    top = new Surface();
  const rings = phone ? 32 : 76;
  const levels = [530, 640, 740, 805, 865, 923, 970, 1030, 1130];
  neck.grid(rings, phone ? 10 : 22, (u, v) => {
    const y = lerp(530, 1130, v),
      a = (u - 0.5) * 2 * Math.PI;
    const w = curve(levels, [108, 121, 123, 124, 129, 146, 153, 166, 175], y);
    const x = w * Math.sin(a),
      z = 1182 - Math.cos(a) * w * 1.06;

    return {
      p: xyz(x, y, z),
      uv: [(350 + 99 * Math.sin(a)) / 1536, 1 - (803 + 142 * v) / 1024],

      follow: 1 - smooth(y, 640, 987),
    };
  });
  const base = neck.build(complexion(atlas, true), 'Neck');
  const fabric = street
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
    [127, 134, 923, 91],
    [183, 193, 925, 102],
    [220, 224, 941, 116],
    [226, 229, 950, 116],
    [246, 239, 951, 110],
    [335, 244, 989, 66],
    [430, 255, 1013, 55],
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
  const cols = phone ? (street ? 20 : 40) : 80;
  top.grid(cols, profile.length - 1, (u, v, i, j) => {
    const a = (u - 0.5) * 2 * Math.PI;
    const [w, d, h, drop] = profile[j];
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
    const z = 1170 - (d + fold) * f - 51 * Math.exp(-(((y - 1360) / 173) ** 2)) * Math.max(f, 0);
    const color = new T.Color(j < 3 ? 0x244640 : j === 3 ? 0x162f28 : 0x31584f).multiplyScalar(0.78 + 0.22 * f);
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
    const n = rim.length;
    top.grid(
      n,
      sections.length - 1,
      (u, v, i, j) => {
        const a = u * 2 * Math.PI;
        const [x, y, w, d, slope] = sections[j];
        const edge = top.vertices[rim[i % n]];
        const crease = Math.sin(a * 4 + j) * 4 * smooth(j, 3, 9);
        const p = xyz(
          sign * (x + Math.cos(a) * (w + crease)),
          y - slope * Math.cos(a) + 7 * Math.sin(3 * a + j),
          1170 + (d + crease) * Math.sin(a),
        );
        if (j === 0) p.copy(edge.p);
        if (j === 1) p.lerp(edge.p, 0.4);
        return {
          p,
          arm: smooth(j, 0, 4),
          uv: [u * 4, 1 - v * 5],
          color: new T.Color(0x31584f).multiplyScalar(
            (j === 0 ? 0.62 : j >= 15 ? 0.74 : 0.93) - 0.17 * Math.sin(a) + 0.15 * Math.cos(a),
          ),
        };
      },
      sign < 0,
    );
  }
  const shirt = street
    ? createShelfMaterial({
        ...getMaterialRecipe('cotton'),
        tileMeters: 0.034,
        relief: 0.06,
        baseColor: 0x2b4c42,
        altColor: 0x1a332a,
        accentColor: 0x3d6256,
      }).material
    : new T.MeshStandardMaterial({ map: fabric, vertexColors: true, side: T.DoubleSide, roughness: 0.92 });
  return [base, top.build(shirt, 'Pine jersey', 0)];
}
