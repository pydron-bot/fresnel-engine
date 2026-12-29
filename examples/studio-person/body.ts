import * as T from 'three/webgpu';
import { Surface, xyz, smooth, lerp, curve, canvasMap } from './mesh';

export function dress(atlas: T.Texture, phone: boolean) {
  const neck = new Surface(),
    top = new Surface();
  const rings = phone ? 32 : 76;
  const levels = [530, 640, 740, 805, 865, 923, 970, 1030, 1130];
  neck.grid(rings, phone ? 10 : 22, (u, v) => {
    const y = lerp(530, 1130, v),
      a = (u - 0.5) * 2 * Math.PI;
    const w = curve(levels, [108, 129, 138, 144, 152, 161, 165, 172, 178], y);
    const x = w * Math.sin(a),
      z = 1182 - Math.cos(a) * w * 1.06;
    const shadow = (0.62 + 0.36 * smooth(y, 742, 924)) * (0.83 + 0.17 * Math.cos(a));
    return {
      p: xyz(x, y, z),
      uv: [(350 + 99 * Math.sin(a)) / 1536, 1 - (803 + 142 * v) / 1024],
      color: new T.Color().setScalar(shadow),
      follow: 1 - smooth(y, 640, 987),
    };
  });
  const base = neck.build(new T.MeshBasicMaterial({ map: atlas, vertexColors: true, side: T.DoubleSide }), 'Neck');
  const fabric = canvasMap(128, 128, (c) => {
    c.fillStyle = '#fcfcfc';
    c.fillRect(0, 0, 128, 128);
    for (let j = 0; j < 128; j += 4)
      for (let i = 0; i < 128; i += 4) {
        c.fillStyle = 'rgba(40,40,40,' + (0.1 + 0.07 * Math.sin(i + j * 23)) + ')';
        c.fillRect(i, j, 1, 3);
        c.fillRect(i + 1, j + 2, 1, 1);
      }
  });
  fabric.wrapS = fabric.wrapT = T.RepeatWrapping;
  // Collar, seams, shoulders, ribcage and waist. Shape the neckline down
  // in front and carry its back above the lower end of the nape.
  const profile = [
    [139, 147, 923, 91],
    [183, 193, 925, 102],
    [220, 224, 941, 116],
    [226, 229, 950, 116],
    [246, 239, 951, 110],
    [335, 244, 989, 66],
    [413, 255, 1021, 55],
    [454, 268, 1063, 50],
    [473, 281, 1116, 36],
    [452, 304, 1210, 0],
    [441, 337, 1312, 0],
    [438, 352, 1390, 0],
    [431, 339, 1472, 0],
    [412, 289, 1560, 0],
    [392, 260, 1700, 0],
    [372, 241, 1860, 0],
    [379, 247, 1995, 0],
    [404, 260, 2130, 0],
    [430, 270, 2200, 0],
  ];
  top.grid(phone ? 40 : 96, profile.length - 1, (u, v, i, j) => {
    const a = (u - 0.5) * 2 * Math.PI;
    const [w, d, h, drop] = profile[j];
    const f = Math.cos(a);
    const x = w * Math.sin(a),
      y = h + drop * Math.max(0, f);
    const fold =
      Math.sin(x * 0.053 + v * 4) * smooth(y, 1460, 1860) * 6 +
      Math.sin(a * 29 + (2 * y) / 100) * Math.exp(-(((y - 1130) / 124) ** 2)) * 2;
    const z = 1170 - (d + fold) * f - 51 * Math.exp(-(((y - 1360) / 173) ** 2)) * Math.max(f, 0);
    const color = new T.Color(j < 3 ? 0x244640 : j === 3 ? 0x162f28 : 0x31584f).multiplyScalar(0.78 + 0.22 * f);
    return { p: xyz(x, y, z), uv: [u * 11, 1 - v * 5], color };
  });
  for (const sign of [1, -1]) {
    const sleeve = [
      [396, 1024, 1, 1],
      [445, 1033, 71, 119],
      [478, 1085, 117, 174],
      [494, 1171, 151, 210],
      [516, 1277, 162, 213],
      [538, 1480, 150, 185],
      [546, 1685, 139, 150],
      [566, 1880, 127, 135],
      [584, 2320, 125, 136],
    ];

    top.grid(
      phone ? 18 : 42,
      sleeve.length - 1,
      (u, v, i, j) => {
        const a = (u - 0.5) * Math.PI * 2,
          [x, y, w, d] = sleeve[j];
        const f = Math.cos(a);
        return {
          p: xyz(sign * (x + Math.sin(a) * w), y, 1185 - f * d),
          uv: [u * 4, 1 - v * 5],
          color: new T.Color(0x31584f).multiplyScalar(0.72 + 0.2 * f - 0.15 * Math.cos(a + 1)),
        };
      },
      sign < 0,
    );
  }
  return [
    base,
    top.build(
      new T.MeshStandardMaterial({ map: fabric, vertexColors: true, side: T.DoubleSide, roughness: 0.92 }),
      'Pine jersey',
      0,
    ),
  ];
}
