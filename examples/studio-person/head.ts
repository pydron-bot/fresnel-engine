import { diffuseSkin, facialRelief } from './skinLayers';
import * as T from 'three/webgpu';
import { attribute, texture, uv, mix, normalMap, vec2, vec3, float } from 'three/tsl';
import { Surface, xyz, curve, smooth, lerp, canvasMap, type Vertex } from './mesh';

// The drawings share a vertical ruler. Each transverse section gives the
// height, half-width and depths from the midline to the ear.
const stations = [0, 14, 28, 46, 64, 100, 138, 167, 196, 216, 230];
const sections = [
  [43, 5, 1150, 1150, 1150, 1150, 1150, 1150, 1150, 1150, 1150, 1150, 1150],
  [54, 72, 1064, 1065, 1065, 1066, 1068, 1073, 1079, 1086, 1096, 1110, 1150],
  [86, 128, 986, 986, 987, 988, 992, 999, 1011, 1021, 1040, 1070, 1150],
  [155, 182, 906, 906, 907, 908, 910, 915, 933, 959, 988, 1040, 1150],
  [225, 205, 859, 859, 861, 863, 866, 878, 902, 930, 967, 1020, 1150],
  [295, 217, 835, 835, 836, 838, 841, 854, 880, 912, 951, 1012, 1150],
  [356, 222, 821, 821, 822, 823, 823, 834, 859, 895, 948, 1005, 1150],
  [380, 224, 822, 823, 827, 834, 839, 847, 864, 902, 952, 1010, 1150],
  [407, 225, 833, 835, 843, 869, 887, 873, 891, 921, 957, 1010, 1150],
  [430, 226, 835, 836, 850, 883, 898, 880, 899, 922, 956, 1012, 1150],
  [450, 228, 829, 833, 856, 877, 891, 885, 886, 910, 946, 1002, 1150],
  [481, 230, 809, 816, 850, 870, 872, 873, 876, 891, 935, 989, 1150],
  [512, 226, 787, 792, 837, 863, 865, 868, 876, 896, 932, 985, 1144],
  [543, 220, 764, 767, 794, 824, 854, 860, 876, 896, 935, 985, 1140],
  [561, 216, 770, 778, 800, 812, 848, 857, 877, 901, 939, 981, 1132],
  [574, 212, 789, 805, 825, 828, 848, 858, 880, 907, 941, 985, 1129],
  [588, 209, 815, 818, 830, 839, 849, 862, 884, 913, 942, 990, 1124],
  [610, 206, 816, 816, 821, 834, 843, 867, 891, 915, 945, 997, 1119],
  [628, 202, 810, 810, 816, 831, 849, 871, 895, 919, 948, 998, 1114],
  [644, 198, 814, 814, 820, 832, 850, 875, 895, 920, 951, 998, 1110],
  [659, 194, 829, 829, 833, 843, 856, 879, 899, 924, 956, 998, 1105],
  [675, 189, 817, 817, 823, 838, 855, 879, 900, 927, 956, 1000, 1098],
  [692, 182, 824, 825, 831, 846, 860, 881, 901, 930, 957, 1000, 1092],
  [715, 170, 839, 840, 845, 851, 862, 881, 905, 933, 958, 996, 1070],
  [744, 143, 834, 835, 838, 845, 854, 871, 896, 919, 950, 978, 1044],
  [771, 108, 840, 841, 843, 848, 855, 868, 882, 902, 929, 960, 995],
  [790, 70, 856, 857, 858, 861, 865, 872, 883, 898, 913, 927, 940],
  [801, 29, 876, 876, 877, 878, 879, 881, 884, 887, 891, 894, 897],
  [804, 1, 888, 888, 888, 888, 888, 888, 888, 888, 888, 888, 888],
];
const heights = sections.map((a) => a[0]);
const columns = sections[0].map((_, i) => sections.map((a) => a[i]));
const width = (y: number) => curve(heights, columns[1], y);
// The dense nose and lip sections used to continue across the cheeks.
// Grazing light picked up those changes in slope as horizontal bands.
// Low-pass only the broad cheek surface, preserving the lid and lip rims.
const cheek = columns.slice(2).map((column) => {
  const samples = Array.from({ length: 426 }, (_, i) => curve(heights, column, 380 + i));
  return Array.from({ length: 302 }, (_, i) => {
    let sum = 0,
      weight = 0;
    for (let j = -54; j <= 54; j += 2) {
      const w = Math.exp(-0.5 * (j / 24) ** 2);
      sum += samples[i + 70 + j] * w;
      weight += w;
    }
    return sum / weight;
  });
});
function depth(x: number, y: number) {
  const s = Math.abs(x);
  const amount =
    smooth(y, 450, 512) *
    (1 - smooth(y, 680, 750)) *
    smooth(s, 38 + 38 * smooth(y, 574, 638), 107 + 25 * smooth(y, 574, 638)) *
    (1 - smooth(s, 196, 230));
  const row = Math.floor(y) - 450;
  const values = columns.slice(2).map((c, i) => {
    const d = curve(heights, c, y);
    if (!amount) return d;
    const a = cheek[i];
    return lerp(d, lerp(a[row], a[row + 1], y % 1), amount);
  });
  const d = curve(stations, values, s);
  // The last two stations approach a vertical tangent. A clamped
  // polynomial rounds that tangent the wrong way and pinches the temple.
  if (s <= 216 || y >= 690) return d;
  const [start, end] = values.slice(-2);
  const arc = lerp(end, start, Math.sqrt(Math.max(0, (230 - s) / 14)));
  return lerp(d, arc, smooth(s, 216, 228) * (1 - smooth(y, 600, 690)));
}
const lids = [52, 63, 77, 95, 109, 127, 141, 153];
const upper = [437, 426, 415, 410, 409, 412, 418, 429],
  lower = [437, 440, 442, 443, 444, 441, 437, 429];
const at = (x: number, edge: number[]) => curve(lids, edge, Math.abs(x));
const seam = (x: number) => curve([0, 14, 29, 48, 68, 79, 86], [660, 660, 659, 659, 659, 659, 657], Math.abs(x));
const delta = (x: number, y: number, d = 0) => xyz(x, y, d).sub(xyz(0, 0, 0));
function expression(x: number, y: number, bottom: boolean) {
  const sign = Math.sign(x);
  x = Math.abs(x);
  const nearLips = Math.exp(-(((y - 657) / 68) ** 2)) * (1 - smooth(x, 86, 165));
  const corner = smooth(x, 19, 76);
  const squint = smooth(y, 400, 446) * (1 - smooth(y, 450, 499)) * (1 - smooth(Math.abs(x - 103), 34, 70));
  const rise = Math.exp(-(((x - 116) / 83) ** 2 + ((y - 535) / 80) ** 2));
  return delta(
    sign * (nearLips * corner * 20 + rise * 4),
    nearLips * lerp(bottom ? 16 : -13, -24, corner) - rise * 15 - 5 * squint + smooth(y, 684, 785) * 13,
    nearLips * (corner * 18 - 3) - rise * 8,
  );
}
const atlas = (x: number, y: number) => [x / 1536, 1 - y / 1024];
function skin(x: number, y: number, d: number, sx: number, sy: number, lower = false): Vertex {
  const side = smooth(Math.abs(x), 155, 217);
  return {
    p: xyz(x, y, d),
    uv: atlas(350 + sx * (1 - 0.13 * smooth(Math.abs(x), 100, 184) * smooth(y, 630, 754)), sy),
    side: [...atlas(d + 12, y - smooth(y, 615, 764) * 40), side],
    smile: expression(x, y, lower),
  };
}
const xlines = [
  0, 9, 16, 23, 30, 39, 46, 52, 58, 65, 72, 79, 86, 93, 100, 107, 114, 121, 128, 135, 142, 148, 153, 161, 172, 182, 192,
  202, 211, 218, 223, 226, 229, 230,
];
const phoneXlines = [0, 16, 30, 52, 65, 79, 86, 100, 114, 128, 142, 153, 172, 192, 211, 223, 230];
const rows = [
  43, 54, 86, 120, 155, 195, 225, 255, 295, 325, 350, 370, 388, 398, 405, 410, 444, 450, 460, 470, 481, 495, 512, 525,
  535, 543, 550, 557, 562, 567, 574, 580, 588, 600, 615, 624, 633, 641, 649, 655, 659, 659, 664, 672, 682, 692, 700,
  715, 730, 744, 759, 771, 782, 790, 797, 801, 804,
];
const phoneRows = [
  43, 86, 155, 225, 295, 350, 388, 405, 410, 444, 460, 481, 512, 543, 562, 580, 600, 624, 641, 655, 659, 659, 672, 692,
  715, 744, 771, 790, 804,
];
const split = (a: number[], n: number) => [
  ...a.slice(1).flatMap((v, i) => Array.from({ length: n }, (_, j) => lerp(a[i], v, j / n))),
  a.at(-1)!,
];
function contour(s: number, y: number, bottom: boolean) {
  const ax = Math.abs(s),
    edge = y <= 410 ? 410 : 444,
    value = at(s, y <= 410 ? upper : lower);
  const closed = lerp(at(s, upper), at(s, lower), 0.79);
  const across = 1 - smooth(Math.abs(ax - 102.5), 50.5, 76);
  const fall = across * (1 - smooth(Math.abs(y - edge), 0, y <= 410 ? 49 : 39));
  const sy =
    y + (value - edge) * fall + (seam(s) - 659) * (1 - smooth(Math.abs(y - 659), 0, 31)) * (1 - smooth(ax, 86, 108));
  const x = (s * width(sy)) / 230;
  const inEye =
    (1 - smooth(Math.abs(ax - 102.5), 50.5, 66)) * (1 - smooth(Math.min(Math.abs(y - 410), Math.abs(y - 444)), 0, 21));
  const eye = 870 + (ax - 100) ** 2 * 0.009 + (sy - 426) ** 2 * 0.009 + (ax - 100) * 0.12;
  const d = lerp(depth(s, sy), eye - 2, inEye);
  const sx = lerp(x, s, (1 - smooth(ax, 153, 190)) * smooth(y, 320, 390) * (1 - smooth(y, 680, 771)));
  const v = skin(x, sy, d, sx, sy + (y <= 410 ? -3 : 2) * fall, bottom);
  // Fade to the side projection before the seam even where the skull narrows.
  v.side![2] = Math.max(v.side![2], smooth(ax, 188, 228));
  // Both lids inherit one cheek displacement when closed, even mid-smile.
  v.seal = expression((s * width(closed)) / 230, closed, false)
    .sub(v.smile!)
    .multiplyScalar(fall);
  const closeDepth = eye - 2 - (sy - 426) ** 2 * 0.009;
  v.blink = delta(((s * width(closed)) / 230 - x) * fall, (closed - value) * fall, (closeDepth - d) * fall);
  return v;
}
// Very fine tangent-space relief with an independent roughness channel.
// The same pore tile wraps the neck without stretching the diffuse atlas.
export function complexion(map: T.Texture, neck = false, sculpted = false) {
  const m = new T.MeshSSSNodeMaterial({ side: T.DoubleSide, ior: 1.38 });
  const side = attribute('portraitSide', 'vec3');
  const base = sculpted
    ? diffuseSkin(map, neck)
    : neck
      ? texture(map, uv()).rgb
      : mix(texture(map, uv()).rgb, texture(map, side.xy).rgb, side.z);
  const relief = canvasMap(256, 256, (c) => {
    const a = c.createImageData(256, 256);
    let seed = 6;
    for (let i = 0; i < a.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      a.data.set([108 + (seed % 40), 108 + (((seed >> 8) & 255) % 40), 255, 145 + (((seed >> 16) & 255) % 48)], i);
    }
    c.putImageData(a, 0, 0);
  });
  relief.colorSpace = T.NoColorSpace;
  relief.wrapS = relief.wrapT = T.RepeatWrapping;
  const detail = texture(relief, uv().mul(vec2(7, 5)));
  m.colorNode = base;
  m.roughnessNode = detail.a;
  m.normalNode = normalMap(detail.rgb, vec2(0.33, 0.33));
  if (sculpted && !neck) {
    const face = facialRelief();
    m.aoNode = face.shade;
    m.normalNode = face.normal;
  }
  m.thicknessColorNode = base.mul(vec3(1, 0.24, 0.11));
  m.thicknessAttenuationNode = float(0.08);
  m.thicknessAmbientNode = float(0.31);
  m.thicknessScaleNode = float(1.3);
  return m;
}
// Coordinates for the removable hairline follow the same cross sections
// as the face, including the curve from the temples down to the nape.
const reachAt = (y: number) =>
  curve([43, 54, 86, 155, 390, 580, 690, 750, 780, 804], [0, 66, 119, 188, 286, 262, 214, 156, 72, 0], y);
export function scalp(s: number, y: number, back = false) {
  if (!back) return contour(s, y, false).p;
  const a = (s * Math.PI) / 2;
  const d = 1200 - contour(230, y, false).p.z * 3200;
  return xyz(width(y) * Math.sin(a), y, d + Math.cos(a) * reachAt(y));
}
export function face(phone: boolean, street = false, ears = false) {
  const g = new Surface(),
    n = phone ? 1 : 2;
  const xx = phone ? phoneXlines : split(xlines, n);
  // Apertures share edge samples with the lids and lips.
  const srcRows = phone ? phoneRows : rows;
  const yy = srcRows.flatMap((y, i) =>
    !i || y === 444 || srcRows[i - 1] === y ? [y] : split([srcRows[i - 1], y], n).slice(1),
  );
  const bottom = yy.lastIndexOf(659);
  for (const sign of [1, -1]) {
    const offset = g.vertices.length;
    yy.forEach((y, j) =>
      xx.forEach((x, i) => {
        g.vertices.push(contour(sign * x, y, j >= bottom));
        if (i && j && !(y === 444 && x > 52 && x <= 153) && !(j === bottom && x <= 86)) {
          const c = offset + j * xx.length + i,
            a = c - xx.length - 1,
            b = a + 1,
            d = c - 1;
          if (sign === 1) g.indices.push(a, d, b, b, d, c);
          else {
            // Share the centre column, just as we already share the temples.
            // With separate indices the lit and shaded halves never average
            // their normals, even after the expression changes.
            const seam = i === 1 ? offset : 0;
            g.indices.push(a - seam, b, d - seam, d - seam, b, c);
          }
        }
      }),
    );
  }
  // Use the temple vertices for both halves. Coincident but separate
  // vertices used to leave two different normals up to the crown.
  const cols = phone ? (street ? 8 : 12) : 52;
  const join = (j: number, left: boolean) => ((left ? yy.length : 0) + j + 1) * xx.length - 1;
  let prev: number[] = [];
  for (const [j, y] of yy.entries()) {
    const row = [join(j, true)];
    const d = 1200 - g.vertices[row[0]].p.z * 3200;
    const reach = reachAt(y);
    for (let i = 1; i < cols; i++) {
      const a = (i / cols - 0.5) * Math.PI;
      const z = d + Math.cos(a) * reach;
      const x = width(y) * Math.sin(a);
      const v = skin(x, y, z, x, y, j >= bottom);
      v.side![2] = 1;
      row.push(g.vertices.length);
      g.vertices.push(v);
    }
    row.push(join(j, false));
    if (j) {
      for (let i = 1; i <= cols; i++) {
        g.indices.push(prev[i - 1], prev[i], row[i - 1], row[i - 1], prev[i], row[i]);
      }
    }
    prev = row;
  }
  // The short crop exposes the ear from the front. Lift the rim off the
  // profile, rolling both edges into the head, and use the side UV throughout.
  if (ears) {
    // At the jaw a frontal projection stretches the whiskers horizontally.
    for (const v of g.vertices)
      if (v.side && v.uv) {
        const across = Math.abs(v.uv[0] * 1536 - 350);
        v.side[2] = Math.max(v.side[2], smooth(across, 90, 154) * smooth((1 - v.uv[1]) * 1024, 525, 628));
      }
    for (const sign of [-1, 1]) {
      g.grid(
        phone ? 9 : 20,
        phone ? 8 : 22,
        (u, v) => {
          const t = 2 * v - 1;
          const section = Math.sqrt(1 - t * t);
          const d = 1228 + (u - 0.5) * 148 * section - 23 * t;
          const y = 500 + 111 * t;
          const rim = Math.sin(u * Math.PI) * section;
          const flare = 1 - 0.32 * t - 0.35 * Math.cos(2 * Math.PI * (u - 0.38));
          const x = width(y) - 24 + 70 * rim * flare;
          const p = skin(sign * x, y, d, 0, y);
          p.side![2] = 1;
          return p;
        },
        sign < 0,
      );
    }
  }
  return g;
}
function iris(colors?: string[]) {
  return canvasMap(512, 256, (c) => {
    c.fillStyle = '#d5c8c2';
    c.fillRect(0, 0, 512, 256);
    const g = c.createRadialGradient(256, 128, 7, 256, 128, 114);
    g.addColorStop(0, '#30190f');
    g.addColorStop(0.36, colors?.[0] ?? '#a87940');
    g.addColorStop(0.7, colors?.[1] ?? '#605b3d');
    g.addColorStop(0.94, colors?.[2] ?? '#484934');
    g.addColorStop(1, '#201d1a');
    c.fillStyle = g;
    c.beginPath();
    c.arc(256, 128, 114, 0, Math.PI * 2);
    c.fill();
    c.translate(256, 128);
    for (let i = 0; i < 360; i++) {
      c.rotate(Math.PI / 180);
      c.fillStyle = i % 4 ? '#1f1d0e66' : '#f8da8938';
      c.fillRect(37 + Math.sin(i * 37) * 8, 0, 34 + Math.sin(i * 16) * 21, 1.2);
    }
    c.fillStyle = '#151517';
    c.beginPath();
    c.arc(0, 0, 46, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#fff9e5ee';
    c.fillRect(-29, -42, 19, 26);
    c.fillRect(-6, -42, 10, 26);
    c.fillStyle = '#fff6';
    c.beginPath();
    c.arc(38, 36, 7, 0, Math.PI * 2);
    c.fill();
  });
}
export function eyes(phone: boolean, colors?: string[], brow?: number) {
  const eyes = new Surface(),
    lashes = new Surface();
  const baseX = phone ? phoneXlines : xlines;
  const xx = split(baseX.slice(baseX.indexOf(52), baseX.indexOf(153) + 1), phone ? 1 : 2);
  for (const sign of [-1, 1]) {
    eyes.grid(
      xx.length - 1,
      phone ? 4 : 12,
      (u, v, i) => {
        const s = xx[i] * sign,
          top = contour(s, 410, false),
          base = contour(s, 444, false);
        const y = lerp(at(s, upper), at(s, lower), v);
        const p = top.p.clone().lerp(base.p, v);
        p.z +=
          (13 * Math.sin(Math.PI * v) * Math.sin(Math.PI * u) +
            5 * Math.sin(Math.PI * v) * (1 - smooth(Math.abs(s - sign * 103), 13, 25)) -
            0.05) /
          3200;
        const color = new T.Color().setScalar(
          lerp(0.45, 1, smooth(v, 0, 0.42)) * (0.36 + 0.62 * Math.sin(Math.PI * u)),
        );
        return {
          p,
          uv: [0.5 + (s - sign * 103) / 96, 0.5 - (y - 425) / 48],
          gaze: 0.16,
          color,
          blink: top
            .blink!.clone()
            .lerp(base.blink!, v)
            .add(
              delta(
                0,
                0,
                13 * Math.sin(Math.PI * v) * Math.sin(Math.PI * u) +
                  5 * Math.sin(Math.PI * v) * (1 - smooth(Math.abs(s - sign * 103), 13, 25)),
              ),
            ),
          seal: top.seal!.clone().lerp(base.seal!, v),
          smile: top.smile!.clone().lerp(base.smile!, v),
        };
      },
      sign < 0,
    );
    function lash(s: number, v: number, tip: number) {
      const edge = contour(s * sign, 410, false);
      const f = smooth(s, 52, 100);
      edge.p.add(delta(sign * v * tip * f, -v * (1 + tip * 0.6) * f, -0.8 - v * tip));
      edge.color = new T.Color(0x331e18);
      return edge;
    }
    lashes.grid(xx.length - 1, 1, (_, v, i) => lash(xx[i], v, 2), sign > 0);
    // The penumbra lives on the removable mask. Only occasional
    // tapered hairs catch direct light above it.
    for (let i = 0; i < (phone ? 26 : 104); i++) {
      const u = (i * 0.618034 + 0.013 * sign + 1) % 1;
      const jitter = Math.sin(i * 21.12 + sign);
      const tail = smooth(u, 0.64, 1);
      const lift = smooth(u, 0.01, 0.39);
      const arc = 378 - 21 * Math.sin(u * Math.PI * 0.89) + 2 * u;
      const x = 52 + 122 * u;
      const root = arc + 1 + jitter * (5 - tail * 3);
      const length = 3 + 14 * lift + 3 * jitter;
      lashes.grid(1, 1, (t, v) => {
        const edge = contour(
          sign * (x + v * length + t * (1 - v) * (phone ? 1.18 : 0.8) * (1 - 0.58 * tail)),
          root + v * (-10 + 5 * lift + 10 * tail + Math.sin(13.8 * i) * 3),
          false,
        );
        edge.p.z += 0.00038;
        edge.color = brow
          ? new T.Color(brow).multiplyScalar(i % 3 ? 1 : 1.24)
          : new T.Color(i % 3 ? 0x78533a : 0x87644a);
        return edge;
      });
    }
    for (let i = 0; i < (phone ? 18 : 36); i++) {
      const s = 62 + (phone ? 5.0 : 2.5) * i;
      lashes.grid(1, 1, (u, v) => lash(s + (1 - v) * u * 1.4, v, 7 + Math.sin(i * 3.41) * 3), sign > 0);
    }
  }
  return {
    eyes: eyes.build(
      new T.MeshStandardMaterial({ map: iris(colors), vertexColors: true, side: T.DoubleSide, roughness: 0.36 }),
      'Iris and sclera',
    ),
    lashes,
  };
}
export function smile(g: Surface, phone: boolean) {
  const baseX = phone ? phoneXlines : xlines;
  const xx = split(baseX.slice(0, baseX.indexOf(86) + 1), phone ? 1 : 2);
  // A recessed oral cavity and curved upper arcade. The jaw uncovers
  // the incisors first, with the outer teeth turning into the cheeks.
  for (const sign of [-1, 1]) {
    g.grid(
      xx.length - 1,
      phone ? 2 : 3,
      (u, v, i) => {
        const a = contour(sign * xx[i], 659, false);
        const b = contour(sign * xx[i], 659, true);
        a.smile!.lerp(b.smile!, v);
        a.p.z -= (0.2 + 39 * Math.sin(v * Math.PI)) / 3200;
        a.color = new T.Color(v > 0.75 ? 0x78362e : 0x3b1819);
        return a;
      },
      sign < 0,
    );
    const edges = [0, 25, 46, 63, 77, 88];
    for (let i = 0; i < 5; i++) {
      g.grid(
        phone ? 2 : 9,
        phone ? 1 : 3,
        (u, v) => {
          const x = lerp(edges[i], edges[i + 1], u);
          const round = Math.sin(u * Math.PI);
          const y = 628 + v * (37 + round * 2 - i * 1.8) - (x / 90) ** 2 * 18;
          const d = 838 + 0.011 * x * x - 2 * round;
          return {
            p: xyz(sign * x, y, d + 34),
            smile: delta(0, 0, -34),
            color: new T.Color(0xfff5e3).multiplyScalar((0.65 + 0.29 * round) * (0.56 + 0.4 * v) * (1 - i * 0.13)),
          };
        },
        sign < 0,
      );
    }
  }
  return g.build(
    new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.72 }),
    'Lashes and smile',
  );
}
