import * as T from 'three/webgpu';
import { scalp } from './head';
import { Surface, xyz, canvasMap, smooth } from './mesh';

// Follow the fibres down the lock. Stagger the bands of reflected light
// across individual fibres so adjacent locks don't share a painted stripe.
function chestnut(tint?: number) {
  let state = 5432;
  function rand() {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  }
  const map = canvasMap(512, 1024, (c) => {
    const base = tint
      ? new T.Color(tint).convertLinearToSRGB().multiplyScalar(255)
      : new T.Color().setRGB(103, 66, 47);
    c.fillStyle = tint ? '#' + tint.toString(16).padStart(6, '0') : '#3e2216';
    c.fillRect(0, 0, 512, 1024);
    for (let i = 0; i < 1950; i++) {
      const x = rand() * 540 - 14;
      const w = 0.5 + rand() * 2.3;
      const swish = rand() * 6;
      const glow = 0.46 + rand() * 0.98 + 0.07 * Math.sin(0.17 * x) + 0.04 * Math.sin(0.48 * x);
      const offset = 0.036 * Math.sin(x * 0.032) + 0.02 * rand();
      const g = c.createLinearGradient(0, 0, 0, 1024);
      for (const [f, b] of [
        [0, 0.35],
        [0.16, 0.67],
        [0.23, 1.28],
        [0.3, 0.84],
        [0.43, 0.69],
        [0.54, 1.1],
        [0.64, 0.65],
        [0.76, 0.91],
        [0.88, 0.55],
        [1, 0.35],
      ]) {
        const h = glow * b * (i % 9 === 0 ? 1.37 : 1);
        g.addColorStop(
          T.MathUtils.clamp(f + offset, 0, 1),
          'rgb(' + base.r * h * (tint ? 1 : 1.12) + ',' + base.g * h * (tint ? 1 : 1.055) + ',' + base.b * h + ')',
        );
      }
      c.strokeStyle = g;
      c.lineWidth = w;
      c.beginPath();
      c.moveTo(x, 0);
      c.bezierCurveTo(x + 11 + swish, 310, x - 21 - swish, 570, x, 1024);
      c.stroke();
    }
    // Random fibre lengths break up the cut at the hem. Alpha-to-coverage
    // keeps the ends sortable in a single opaque pass.
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 512; i++) {
      const end = 1004 + 6 * Math.sin(i * 0.13) + 9 * Math.cos(i * 0.045) + rand() * 4;
      const fade = c.createLinearGradient(0, end - 19, 0, end);
      fade.addColorStop(0, '#0000');
      fade.addColorStop(1, '#000');
      c.fillStyle = fade;
      c.fillRect(i, 768, 1, 256);
    }
  });
  map.wrapS = T.RepeatWrapping;
  return map;
}

export interface BobLockGuide {
  /** Exact centerline points in `studio-person` head space (`segments` samples along `v ∈ [0, 1]`). */
  center: T.Vector3[];
  normals: T.Vector3[];
  binormals: T.Vector3[];
  /** Elliptical cross-section half-widths in metres (`w / 3200`, `h / 3200`). */
  rx: number;
  ry: number;
  twist: number;
  light: number;
  index: number;
  sideSign: number;
  fly: boolean;
}

type LockFn = (path: number[][], w: number, h: number, light: number, twist: number, fly?: boolean) => void;

/** Exact lock path list for Chestnut's chin-length bob (shared 1:1 between old hair mesh and strand hair guides). */
function emitBobLocks(lock: LockFn, bobOnly: boolean, silver = false): void {
  // Underlayer fans out from the part to the nape, leaving room for the collar.
  for (let i = -5; i <= 5; i++) {
    const a = i * 0.35,
      x = Math.sin(a),
      z = Math.cos(a);
    lock(
      [
        [26, 97, 1010],
        [x * 112, 37, 1130 + z * 68],
        [x * 209, 123, 1180 + z * 202],
        [x * 256, 276, 1200 + z * 252],
        [x * 270, 503, 1210 + z * 282],
        [x * 256, 633, 1184 + z * 270],
        [x * 283 + 23 * Math.cos(i * 2.6), 733, 1180 + z * 276],
        [x * 209 + 22 * Math.sin(i * 2), 870 + 31 * Math.sin(i * 2.8), 1160 + z * 230],
      ],
      82,
      74,
      0.62 + 0.19 * Math.sin(i * 5),
      2.2,
      Math.abs(i) > 2,
    );
  }
  for (const s of [-1, 1]) {
    // Tuck the right-hand waves behind the cheekbone and expose the temple.
    if (s > 0) {
      for (let i = 0; i < 4; i++) {
        const z = i * 41;
        lock(
          [
            [39, 165, 960],
            [104, 71, 921 + z],
            [194, 127, 954 + z],
            [233, 234, 1045 + z],
            [238, 345, 1131 + z],
            [264 + 8 * i, 479, 1164 + z],
            [240 + i * 14, 648, 1113 + z],
            [278 + i * 6, 776, 1131 + z],
            [185 + i * 28, 832 + 36 * Math.sin(i * 7), 1185 + z],
          ],
          61,
          47,
          0.83 + i * 0.04,
          -2,
          true,
        );
      }
      lock(
        [
          [27, 162, 933],
          [101, 111, 913],
          [167, 165, 912],
          [218, 249, 987],
          [246, 370, 1053],
          [261, 461, 1062],
          [219, 584, 1014],
          [198, 712, 1026],
          [245, 831, 1058],
          [221, 920, 1086],
        ],
        37,
        31,
        1.16,
        2,
        true,
      );
      lock(
        [
          [21, 161, 919],
          [93, 123, 895],
          [161, 165, 906],
          [209, 249, 962],
          [222, 315, 1012],
          [208, 450, 996],
          [238, 535, 969],
          [224, 645, 944],
          [193, 708, 930],
        ],
        12,
        10,
        0.92,
        1,
        true,
      );
      lock(
        [
          [61, 156, 940],
          [176, 173, 927],
          [220, 303, 1000],
          [222, 441, 999],
          [214, 513, 960],
          [201, 575, 985],
        ],
        5,
        5,
        1.02,
        1,
      );
      continue;
    }
    const sweep = -35;
    for (let k = 0; k < 4; k++) {
      const d = k * 64;
      lock(
        [
          [31, 177, 938 + d],
          [s * 68, 74 + sweep, 875 + d],
          [s * 173, 86 + sweep + 9 * k, 878 + d],
          [s * (252 + 4 * k), 204, 905 + d],
          [s * (265 + 10 * k), 326 + 30 * k, 963 + d],
          [s * (276 + 12 * Math.sin(k)), 472, 979 + d],
          [s * (230 + 22 * k), 579 + 28 * k, 940 + d],
          [s * (240 + 21 * k), 735, 966 + d],
          [s * (131 + 44 * k), 864 + 62 * Math.sin(k * 9 + s), 985 + d],
        ],
        65,
        58,
        0.92 + Math.cos(k * 8 + s) * 0.21,
        -1.2 * s,
        true,
      );
    }
    lock(
      [
        [39, 162, 945],
        [s * 59, 95 + sweep, 858],
        [s * 156, 124 + sweep, 829],
        [s * 229, 214, 852],
        [s * 256, 363, 899],
        [s * 212, 467, 932],
        [s * 239, 628, 894],
        [s * 288, 746, 912],
        [s * 196, 853, 919],
        [s * 234, 963, 932],
      ],
      36,
      38,
      1.22,
      s * 2,
      true,
    );
    lock(
      [
        [46, 160, 948],
        [s * 94, 109 + sweep, 881],
        [s * 203, 189 + sweep, 867],
        [s * 238, 289, 885],
        [s * 214, 405, 882],
        [s * 203, 527, 902],
        [s * 229, 641, 884],
        [s * 203, 734, 871],
      ],
      18,
      16,
      0.94,
      s * 2,
      true,
    );
    lock(
      [
        [33, 144, 960],
        [s * 102, 76 + sweep, 851],
        [s * 175, 148 + sweep, 816],
        [s * 206, 240, 826],
        [s * 153, 326, 818],
        [s * 189, 439, 841],
        [s * 242, 518, 905],
      ],
      9,
      7,
      1.13,
      s,
      true,
    );
  }
  lock(
    [
      [12, 157, 967],
      [-32, 94, 890],
      [-115, 135, 815],
      [-239, 193, 816],
      [-269, 263, 818],
      [-230, 390, 901],
      [-252, 498, 895],
    ],
    10,
    8,
    1.1,
    2,
    true,
  );
  lock(
    [
      [6, 156, 969],
      [-85, 54, 879],
      [-194, 115, 845],
      [-202, 224, 798],
      [-153, 311, 801],
      [-171, 424, 845],
    ],
    4,
    4,
    1.1,
    2,
  );
  lock(
    [
      [37, 164, 938],
      [88, 136, 881],
      [193, 162, 913],
      [240, 364, 1002],
      [205, 480, 961],
      [228, 592, 979],
    ],
    4,
    4,
    1.05,
    1,
  );
  lock(
    [
      [58, 116, 975],
      [95, 69, 1035],
      [91, 33, 1104],
      [86, 36, 1194],
      [138, 125, 1341],
      [173, 372, 1396],
    ],
    68,
    48,
    0.81,
    -1,
  );
  lock(
    [
      [44, 132, 943],
      [106, 72, 925],
      [195, 139, 976],
      [216, 196, 1104],
      [262, 272, 1191],
      [292, 440, 1202],
      [263, 582, 1176],
    ],
    37,
    43,
    1.05,
    1,
    true,
  );
  lock(
    [
      [32, 128, 945],
      [107, 72, 911],
      [202, 150, 942],
      [250, 341, 997],
      [266, 459, 1024],
      [216, 660, 981],
      [260, 813, 1014],
      [225, 940, 1039],
    ],
    13,
    15,
    1.25,
    1.2,
    true,
  );
  lock(
    [
      [-27, 96, 948],
      [-109, 79, 843],
      [-229, 199, 854],
      [-264, 384, 924],
      [-260, 542, 887],
      [-193, 763, 901],
      [-224, 903, 962],
    ],
    11,
    12,
    1.3,
    -1,
    true,
  );
  // Eight shorter surface waves turn back into the eleven deeper
  // ones. Offset the crests so there is no level shelf across the back.
  const count = bobOnly ? 8 : 3;
  for (let i = 0; i < count; i++) {
    const a = (i / (count - 1) - 0.5) * 3.15;
    const phase = i * 2.4;
    const ring = (y: number, radius: number, drift: number) => {
      if (silver && i === 1) radius -= 64 * smooth(y, 170, 410);
      const b = a + drift + 0.08 * Math.sin(phase);
      return [Math.sin(b) * radius, y, 1180 + Math.cos(b) * radius];
    };
    lock([
      [0, 100, 1100],
      ring(29, 141, -0.25),
      ring(135, 270, -0.1),
      ring(270, 326, 0.08),
      ring(434, 354, -0.06),
      ring(564, 321, -0.15),
      ring(686 + 32 * Math.sin(phase), 347, 0),
      ring(804 + 60 * Math.cos(phase), 307 + 38 * Math.cos(phase), 0.13),
    ], 30 + 7 * Math.sin(phase), 24, 0.95 + 0.16 * Math.cos(phase), 1.4, true);
  }
}

/** Extract the exact 40 centerlines and cross-section radii of Chestnut's bob directly from `hair.ts`. */
export function bobLockGuides(segments = 16): BobLockGuide[] {
  const out: BobLockGuide[] = [];
  let index = 0;
  emitBobLocks((rawPath, w, h, light, twist, fly = false) => {
    const n = ++index;
    const path = rawPath.map((pt) => [...pt]);
    if (n > 11 && path[0][2] < 1010) {
      const s = Math.sign(path[1][0]);
      path[0] = [18 + s * (7 + (n % 4) * 4), 132 + (n % 5) * 2, 962 + (n % 3) * 8];
      path[1][0] = s * Math.max(58, Math.abs(path[1][0]));
    }
    const guide = new T.CatmullRomCurve3(path.map(([x, y, d]) => xyz(x, y, d)));
    const frames = guide.computeFrenetFrames(segments - 1, false);
    const center: T.Vector3[] = [];
    for (let j = 0; j < segments; j++) {
      const v = j / (segments - 1);
      const t = guide.getPointAt(v);
      t.y -= 0.007 * smooth(t.y, 0.064, 0.14);
      const bend = smooth(v, 0.24, 0.72);
      const end = smooth(v, 0.65, 1);
      const phase = 2.4 * n;
      const wave = v * 15 + 0.85 * Math.sin(phase);
      const outer = Math.tanh(t.x * 38);
      t.x += bend * (0.004 * Math.sin(wave) + outer * (0.003 + 0.0045 * Math.cos(wave)));
      t.z += bend * 0.007 * Math.cos(wave + phase);
      t.x += end * (0.007 * Math.sin(phase) + 0.002 * outer);
      t.y += end * (0.007 * Math.cos(phase) + 0.006);
      center.push(t);
    }
    const sideHint = path[1]?.[0] ?? center[Math.min(4, segments - 1)].x * 3200;
    out.push({
      center,
      normals: frames.normals.map((v) => v.clone()),
      binormals: frames.binormals.map((v) => v.clone()),
      rx: Math.max(0.002, w / 3200),
      ry: Math.max(0.002, h / 3200),
      twist,
      light,
      index: n - 1,
      sideSign: sideHint >= 0 ? 1 : -1,
      fly,
    });
  }, true);
  return out;
}

export function hair(phone: boolean, street = false, tint?: number, style: 'bob' | 'silver' | 'curl' = 'bob') {
  const locks = new Surface();
  // Lift the ends behind the ear and roll them in towards the nape.
  // The young man's curls fall forward across his forehead instead.
  function cut(t: T.Vector3, phase: number) {
    if (style === 'bob') return t;
    const curl = style === 'curl';
    const low = smooth(-t.y, -0.067, 0.142);
    const front = smooth(t.z, -0.015, 0.068);
    const wave = 41 * t.y + phase;
    const side = Math.tanh(t.x * 40);
    t.y += low * (0.041 + 0.06 * front);
    if (curl) {
      t.x += 0.005 * Math.sin(wave * 1.24) + side * 0.004;
      t.z += 0.006 * Math.cos(wave * 1.26);
      t.y += 0.006 * Math.sin(phase + t.z * 43) + 0.01 + low * 0.036;
    } else {
      t.x += 0.004 * Math.sin(wave) + 0.009 * smooth(t.y, 0.032, 0.118);
      t.z += 0.006 * Math.sin(phase + t.y * 30);
    }
    t.x *= 1 - 0.19 * low;
    t.z -= low * front * 0.052;
    return t;
  }
  const seams: [number, number][] = [];
  let index = 0;
  function lock(path: number[][], w: number, h: number, light: number, twist: number, fly = false) {
    const n = ++index;
    // The front waves split at a narrow exposed part. Bury the tube
    // end under the scalp, then let it rise towards its own side.
    if (n > 11 && path[0][2] < 1010) {
      const s = Math.sign(path[1][0]);
      path[0] = [18 + s * (7 + (n % 4) * 4), 132 + (n % 5) * 2, 962 + (n % 3) * 8];
      // For the silver and dark waves the leading locks overlap, with
      // the tips of the roots still visible just below their join.
      path[1][0] = s * Math.max(58, Math.abs(path[1][0]));
      if (tint && path[1][2] < 960) {
        path[0] = [13 - s * (12 + (n % 3) * 4), 159 + 3 * (n % 4), 931];
        path.splice(1, 0, [16 + s * 19, 119 + (n % 3) * 6, 894]);
      }
    }
    const guide = new T.CatmullRomCurve3(path.map(([x, y, d]) => xyz(x, y, d)));
    // Give the silhouette the longer curves. A wisp only a pixel across
    // still needs the bends, but not as many sides as a wave at the crown.
    const broad = w >= 46;
    const curly = style === 'curl';
    const steps = !phone ? 46 : (street ? (broad ? 15 : 12) : broad ? 17 : 13) - Number(curly) - (curly && n <= 11 ? 5 : 0);
    const sides = !phone ? 12 : !street ? (broad ? 6 : 4) : w < 20 ? 3 : broad && n > 11 ? 5 : 4;
    // Parallel-transport a transverse frame so it survives vertical tangents
    // and bends over the ear without flipping the texture at an inflection.
    const samples = phone ? 4 : 1;
    const frames = guide.computeFrenetFrames(steps * samples, false);
    const offset = n * 0.354;
    function center(v: number) {
      const t = guide.getPointAt(v);
      t.y -= 0.007 * smooth(t.y, 0.064, 0.14);
      // Sweep adjacent locks across one another below the ear. Keep the
      // front of the part fixed and turn a few ends out at the nape.
      const bend = smooth(v, 0.24, 0.72);
      const end = smooth(v, 0.65, 1);
      const phase = 2.4 * n;
      const wave = v * 15 + 0.85 * Math.sin(phase);
      const outer = Math.tanh(t.x * 38);
      t.x += bend * (0.004 * Math.sin(wave) + outer * (0.003 + 0.0045 * Math.cos(wave)));
      t.z += bend * 0.007 * Math.cos(wave + phase);
      t.x += end * (0.007 * Math.sin(phase) + 0.002 * outer);
      t.y += end * (0.007 * Math.cos(phase) + 0.006);
      return cut(t, phase);
    }
    function strand(u: number, v: number, j: number, extra = 0) {
      const t = center(v);
      const theta = 2 * Math.PI * u + twist * v + n;
      const fullness = (curly ? (0.9 + 0.07 * Math.sin(n)) * (1 - 0.4 * smooth(v, 0.56, 0.94)) : 1) * smooth(v, -0.015, tint && n > 11 ? 0.09 : 0.14) * (1 - 0.98 * smooth(v, 0.69 + 0.07 * Math.sin(n), 1));
      t.addScaledVector(frames.normals[j], ((w + extra) * fullness * Math.cos(theta)) / 3200);
      t.addScaledVector(frames.binormals[j], ((h + extra) * fullness * Math.sin(theta)) / 3200);
      return t;
    }
    const first = locks.vertices.length;
    locks.grid(sides, steps, (u, v, i, j) => {
      if (!i) {
        const seam = first + j * (sides + 1);
        seams.push([seam, seam + sides]);
      }
      // Spend another sample at the crest where the tangent turns
      // through nearly a right angle. Keep the transported frame in step.
      const fraction = phone && broad ? v - 0.043 * Math.sin(v * Math.PI) : v;
      const p = strand(u, fraction, Math.round(fraction * steps * samples));
      const normal = p.clone().sub(center(fraction)).normalize();
      const shine = 0.58 + 0.38 * normal.dot(new T.Vector3(-0.4, 0.5, 0.76)) + 0.19 * Math.sin(17 * v + n);
      const color = new T.Color().setScalar(light * Math.max(0.21, shine) * (1 + 0.22 * Math.sin(v * Math.PI)));
      return { p, uv: [u + offset, 1 - v], color };
    });
    // Split a few fine tips out of the silhouette. Spend the saved tube
    // rings on short ribbons, tapering back into the main curl at both ends.
    if (curly && n % 3 === 0) {
      const from = 0.25 + 0.08 * Math.cos(n);
      const guide = new T.CatmullRomCurve3([from, 0.48, 0.66, 0.81, 0.98].map(center));
      locks.grid(1, phone ? 8 : 24, (u, v) => {
        const p = guide.getPoint(v);
        const radial = new T.Vector3(p.x, Math.max(0, p.y), p.z).normalize();
        const width = new T.Vector3().crossVectors(guide.getTangent(v), radial).normalize();
        const bend = Math.sin(Math.PI * v);
        p.addScaledVector(radial, bend * (w / 3800 + 0.002 + 0.003 * Math.sin(10 * v + n)));
        p.addScaledVector(width, bend * (0.008 * Math.cos(v * 8 + n) + (u - 0.5) * 0.004));
        return { p, uv: [0.47 + u * 0.045, 1 - v], color: new T.Color().setScalar(1.45) };
      });
    }
    if (!fly || n <= 11) return;
    // Thin tapered outer strands lift away, cross, then settle again.
    // At street distances individual flyaways flicker. Bundle a few fibres together.
    const bundles = phone ? 0 : street ? 4 : 10;
    for (let k = 0; k < bundles; k++) {
      const a = n * 23.17 + k * 3.37;
      locks.grid(1, steps, (u, v, i, j) => {
        const t = a + 0.045 * Math.sin(v * 7 + a);
        const height = (3 + 7 * smooth(v, 0.25, 0.47)) * (1 + Math.sin(v * 7 + a)) * (1 - smooth(v, 0.76, 0.95));
        const p = strand(t + u * (street ? 0.023 : 0.006), v, j, street ? height : height * 1.65);
        p.x += Math.sin(a) * smooth(v, 0.56, 1) * 0.008;
        p.y += Math.cos(a) * smooth(v, 0.74, 1) * 0.003;
        return { p, uv: [t, 1 - v], color: new T.Color().setScalar(0.68 + 0.43 * Math.sin(a)) };
      });
    }
  }
  // The short layer underneath the curls covers the scalp between the
  // part and the nape when a gust lifts the longer waves.
  const mantle = [
    [38, 105, 95], [53, 156, 160], [117, 222, 226], [271, 265, 294],
    [417, 289, 320], [588, 277, 309], [707, 261, 282], [768, 223, 240],
  ];
  locks.grid(phone ? 15 : 44, mantle.length - 1, (u, v, i, j) => {
    const [y, rx, rz] = mantle[j];
    const angle = (u - 0.5) * 3.84;
    const ripple = 8 * Math.sin(41 * u + v * 6);
    const x = (rx + ripple) * Math.sin(angle);
    const z = 1172 + (rz + ripple) * Math.cos(angle);
    return {
      p: cut(xyz(x, y + 15 * Math.sin(29 * u) * v + (style === 'curl' ? 29 * v ** 4 : 0), z), 0),
      color: new T.Color().setScalar(0.34),
      uv: [u * 2, 1 - v * 0.9],
    };
  });
  if (style === 'curl') {
    // Carry the underlayer into the nape, then fan soft curls over the
    // temple and the outer edge of the large waves. One strip per curl.
    for (const side of [-1, 1]) for (let k = 0; k < 4; k++) {
      const t = k * 0.62;
      const path = new T.CatmullRomCurve3([
        xyz(80 * side, 87, 1006 + 133 * k),
        xyz((163 + 76 * Math.sin(t)) * side, 43 + k * 31, 851 + 182 * k),
        xyz((177 + 162 * Math.sin(t)) * side, 75 + k * 53, 837 + 160 * k),
        xyz((138 + 185 * Math.sin(t)) * side, 147 + k * 71, 785 + 178 * k),
        xyz((108 + 213 * Math.sin(t)) * side, 233 + k * 93, 833 + 153 * k),
      ]);
      locks.grid(1, phone ? 7 : 23, (u, v) => {
        const p = path.getPoint(v);
        const taper = Math.sin(Math.PI * v);
        p.y += 0.006 * Math.sin(12 * v + k * side) + (u - 0.5) * 0.005 * taper;
        p.x += taper * (side * 0.006 + 0.008 * Math.cos(9 * v + side));
        p.z += taper * (0.007 * Math.sin(11 * v + k) + (u - 0.5) * 0.004);
        return { p, uv: [0.6 + u * 0.06, 1 - v], color: new T.Color().setScalar(1.18) };
      });
    }
  }
  if (style === 'curl') {
    // Reuse inner ring samples for fine curls along the brow, temples
    // and crown. The strips turn back into the hair at both ends.
    for (let i = 0; i < 18; i++) {
      const angle = i * Math.PI / 9;
      const front = Math.max(0, Math.cos(angle));
      const phase = i * 2.39;
      const start = 0.2 + (i % 3) * 0.39;
      locks.grid(1, phone ? 9 : 24, (u, v) => {
        const w = Math.sin(v * Math.PI);
        const theta = start + 0.96 * v + 0.08 * Math.sin(phase + v * 7);
        const a = angle + 0.36 * v + 0.11 * Math.sin(phase + 8 * v);
        const r = Math.sin(theta) * (0.086 + w * (0.023 + 0.006 * Math.cos(phase + 11 * v)));
        const width = w * (u - 0.5);
        const p = new T.Vector3(
          r * Math.sin(a) + width * 0.006,
          0.031 + (0.095 + 0.016 * w) * Math.cos(theta) + 0.009 * w * Math.sin(10 * v + phase) +
            front * 0.018 + width * 0.003,
          r * Math.cos(a) - width * 0.004,
        );
        return { p, uv: [0.29 + 0.08 * u, 1 - v], color: new T.Color().setScalar(1.27 + 0.27 * Math.sin(phase)) };
      });
    }
  }
  emitBobLocks(lock, style === 'bob', style === 'silver');
  if (style !== 'bob') {
    // A few front locks break the part. Their roots sit below the crown.
    for (let k = 0; k < 5; k++) {
      const x = (k - 2) * 69;
      const curled = style === 'curl';
      lock([
        [x, 90, 1020], [x + 15, 49, 955], [x - 60, 92, 850],
        [x - 43, 155, 801], [x + 32, 211, 812],
        [x + (curled ? 49 : -60), curled ? 269 + 39 * Math.sin(k * 4) : 158 + k * 13, 837],
      ], 31, 28, 1.15 + 0.29 * Math.cos(k), 1.6, true);
    }
  }
  // Break up the wide lower ring at the back with overlapping tapered
  // strips that curl under the silhouette instead of ending in a plane.
  if (style === 'curl') {
    const count = phone ? 12 : 56;
    for (let i = 0; i < count; i++) {
      const angle = 2.65 * (i / (count - 1) - 0.5);
      const phase = i * 2.4;
      locks.grid(1, phone ? 5 : 17, (u, v) => {
        // Keep the root in the wave. Hook the end across the shorter
        // underlayer, below the hairline, turning the strand edge-on.
        const belly = Math.sin(v * Math.PI);
        const width = (u - 0.5) * Math.pow(belly, 0.72);
        const t = angle + 0.15 * Math.sin(phase + v * 8) + width * 0.073;
        const r = 287 + 51 * belly + 16 * Math.cos(phase + 7 * v) - 56 * v ** 5;
        const h = 541 + v * (314 + 24 * Math.sin(phase) - 61 * angle ** 2);
        const p = cut(xyz(Math.sin(t) * r, h, 1192 + Math.cos(t) * r), phase);
        p.y -= 0.005 * v * Math.sin(Math.PI * 1.03 * v) + 0.003 * width;
        return { p, uv: [0.42 + u * 0.028, 1 - v], color: new T.Color().setScalar(1.24 + 0.35 * Math.cos(phase)) };
      });
    }
  }
  // Fine escape strands catch sky light between the part and temple.
  // They stay in the same mesh and use the same wind displacement as the locks.
  for (const s of [-1, 1]) {
    const arch = new T.CatmullRomCurve3([
      xyz(18, 98, 959), xyz(s * 125, s > 0 ? 39 : 2, 947),
      xyz(s * 251, 124, 906), xyz(s * 329, 254, 967),
      xyz(s * 306, 385, 990), xyz(s * 355, 515, 1038),
      xyz(s * 298, 641, 1058),
    ]);
    locks.grid(1, phone ? 10 : 30, (u, v) => {
      const p = cut(arch.getPoint(v), s);
      p.x += (u - 0.5) * (street ? 0.0022 : 0.001) * (1 - v * v);
      return { p, uv: [0.32 + u * 0.008, 1 - v], color: new T.Color().setScalar(1.44) };
    });
  }
  const waves = locks.build(
    // A glancing microfacet on a subpixel strand flashes white in a gust.
    // The fibre map carries the broad sheen. Use diffuse lighting at street scale.
    new (street ? T.MeshLambertMaterial : T.MeshStandardMaterial)({
      map: chestnut(tint),
      vertexColors: true,
      side: T.DoubleSide,
      ...(!street && { roughness: 0.68 }),
      alphaTest: street ? 0 : 0.35,
      alphaToCoverage: !street,
    }),
    'Chestnut waves',
  );
  // The UV seam duplicates a vertex on each ring. Share its normal to
  // avoid a false crease down the side of each low-resolution wave.
  const normals = waves.mesh.geometry.attributes.normal;
  const normal = new T.Vector3(), other = new T.Vector3();
  for (const [a, b] of seams) {
    normal.fromBufferAttribute(normals, a).add(other.fromBufferAttribute(normals, b)).normalize();
    normals.setXYZ(a, normal.x, normal.y, normal.z);
    normals.setXYZ(b, normal.x, normal.y, normal.z);
  }
  return waves;
}

// A separate alpha mask belongs to the hairstyle. It casts the soft
// shadow of roots only under the fibres and leaves a narrow open part.
function rootMask() {
  return canvasMap(1536, 512, (c) => {
    c.scale(2, 2);
    let seed = 74;
    const noise = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const shade = c.createLinearGradient(0, 0, 0, 188);
    shade.addColorStop(0, '#fff');
    shade.addColorStop(0.31, '#ffffffcc');
    shade.addColorStop(0.54, '#ffffff38');
    shade.addColorStop(0.82, '#ffffff00');
    c.fillStyle = shade;
    c.fillRect(0, 0, 768, 188);
    c.lineCap = 'round';
    for (let i = 0; i < 1410; i++) {
      const x = noise() * 892 - 124;
      const temple = smooth(x, 430, 745);
      const y = 71 + 62 * noise() + 9 * Math.sin(x * 0.051) + 6 * Math.cos(x * 0.08) + (i % 9 === 0 ? 23 : 0);
      const drift = 46 + 115 * noise();
      const rise = (0.22 + 0.78 * noise()) * (1 - 0.56 * temple);
      const bow = 30 * (noise() - 0.5);
      c.strokeStyle = 'rgba(255,255,255,' + (0.12 + 0.4 * noise()) + ')';
      c.lineWidth = 0.23 + 0.71 * noise();
      c.beginPath();
      c.moveTo(x, y);
      c.bezierCurveTo(x + drift * 0.42, y + bow, x + drift * 0.67, y - 29 * rise + bow, x + drift, y - 102 * rise);
      c.stroke();
    }
    // A short fade opens the part only under the main waves.
    c.globalCompositeOperation = 'destination-out';
    const part = c.createLinearGradient(0, 0, 24, 0);
    part.addColorStop(0, '#000');
    part.addColorStop(1, '#0000');
    c.fillStyle = part;
    c.fillRect(0, 0, 29, 182);
    c.globalCompositeOperation = 'source-over';
    // A few hairs cross the part at different angles. Leave a faint,
    // irregular line of scalp between the two sides.
    for (let i = 0; i < 94; i++) {
      const y = 13 + 112 * noise();
      const dy = -10 + 31 * noise();
      c.strokeStyle = 'rgba(255,255,255,' + (0.18 + 0.57 * noise()) + ')';
      c.lineWidth = 0.24 + 1.05 * noise();
      c.beginPath();
      c.moveTo(-1, y);
      c.quadraticCurveTo(17, y + dy, 56 + 70 * noise(), y - 34 * noise());
      c.stroke();
    }
    // Soft brow bed with broken margins. Use the last quarter of this
    // mask so changing the hairstyle never paints the diffuse atlas.
    for (let i = 0; i < 768; i++) {
      const u = i / 768;
      const fade = smooth(u, 0, 0.22) * (1 - smooth(u, 0.59, 0.99));
      const r = 30 - 17 * u;
      const y = 226 + Math.sin(8 * u);
      const tint = c.createLinearGradient(0, y - r, 0, y + r);
      for (const t of [0, 0.25, 0.5, 0.75, 1])
        tint.addColorStop(t, 'rgba(255,255,255,' + 0.69 * fade * Math.sin(t * Math.PI) ** 2 + ')');
      c.fillStyle = tint;
      c.fillRect(i, 195, 1, 61);
    }
    for (let i = 0; i < 910; i++) {
      const u = noise();
      const x = u * 680 + 19;
      const tail = smooth(u, 0.58, 1);
      const lift = smooth(u, 0, 0.32);
      const y = 231 + (noise() + noise() - 1) * (18 - tail * 12);
      const drift = 7 + (30 + noise() * 36) * lift;
      const rise = 9 + 15 * noise() - 11 * lift - 8 * tail;
      c.strokeStyle =
        'rgba(255,255,255,' + (0.14 + noise() * 0.42) * (0.45 + lift * 0.55) * (1 - 0.68 * tail) + ')';
      c.lineWidth = 0.54 + noise() * 1.7;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + drift * 0.28, y - rise * 0.91, x + drift, y - rise);
      c.stroke();
    }
  });
}

export function roots(phone: boolean, tint = 0x563521, part = true) {
  const g = new Surface();
  // Adapt the scalp-hugging crossing strands from the wardrobe study
  // (9c3ab3fe). Share the opaque end of the root mask, with no new draw.
  if (part) {
    const segments = phone ? 2 : 6;
    for (let i = 0; i < (phone ? 10 : 54); i++) {
      const sign = i % 2 ? 1 : -1;
      const start = 13 + sign * (((i * 19) % 13) - 3);
      const rise = 12 + ((i * 7) % 24);
      const y = 118 + ((i * 29) % 56);
      const path = Array.from({ length: segments + 1 }, (_, k) => {
        const t = k / segments;
        const p = scalp(start + sign * (34 + (i % 27)) * t, y - rise * t - 4 * Math.sin(t * Math.PI));
        const n = new T.Vector3(p.x, 0.4 * p.y + 0.02, p.z + 0.025).normalize();
        p.addScaledVector(n, 0.00055 + 0.0012 * t * t);
        return { p, n };
      });
      g.grid(1, segments, (u, t, _, j) => {
        const tangent = path[Math.min(j + 1, segments)].p.clone().sub(path[Math.max(j - 1, 0)].p);
        const lateral = tangent.cross(path[j].n).normalize();
        const w = (phone ? 0.00028 : 0.0002) * (1 - 0.86 * t);
        return { p: path[j].p.clone().addScaledVector(lateral, (2 * u - 1) * w), uv: [0.5, 0.67 + t * 0.1] };
      });
    }
  }
  for (const sign of [-1, 1]) {
    g.grid(
      12,
      2,
      (u, v) => {
        const arc = 378 - 21 * Math.sin(u * Math.PI * 0.89) + 2 * u;
        const p = scalp(sign * (43 + 147 * u), arc + 14 - 34 * v);
        p.z += 0.00045;
        return { p, uv: [u, 0.24 * v] };
      },
      sign < 0,
    );
    if (!part) continue;
    // Run from the part across the forehead, taper down the temple,
    // then wrap around behind the ear. The lower edge is irregular.
    g.grid(
      phone ? 14 : 52,
      phone ? 3 : 12,
      (u, v) => {
        const t = (u - 0.6) / 0.4;
        const y =
          174 +
          10 * Math.sin(u * 8) +
          12 * Math.cos(u * 5) +
          34 * u +
          Math.max(0, t) ** 1.52 * 273 +
          5 * Math.sin(33 * u + sign) -
          (107 + 60 * u) * v -
          32 * v ** 4 * (1 - u);
        const s = 17 + (1.5 * v - 3.2 * Math.sin(9 * v)) * (1 - u) + sign * (-4 + u * (sign > 0 ? 217 : 250));
        const p = scalp(s, y);
        p.z += 0.001 + v * v * 0.003;
        p.x += sign * (0.001 + v * 0.001) * u * u;
        return { p, uv: [u, 0.25 + v * 0.75] };
      },
      sign < 0,
    );
    g.grid(
      phone ? 8 : 32,
      phone ? 2 : 10,
      (u, v) => {
        const y = 611 - 184 * u * u + 10 * Math.sin(12 * u + sign) - v * 108;
        const p = scalp(sign * u, y, true);
        p.z -= 0.002 + v * 0.004;
        p.x += sign * u * 0.001;
        return { p, uv: [0.15 + 0.85 * u, 0.25 + v * 0.75] };
      },
      sign > 0,
    );
  }
  return g.build(
    new T.MeshStandardMaterial({
      map: rootMask(),
      color: tint,
      side: T.DoubleSide,
      roughness: 0.77,
      transparent: true,
      forceSinglePass: true,
      depthWrite: false,
    }),
    'Roots',
  );
}

// A close cut follows the same transverse sections as the scalp. Short
// stippled curls cover the crown without carrying the bob's long locks.
export function crop(phone: boolean, tint: number, silver = false) {
  const cap = new Surface();
  let seed = 67;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const panels = phone ? 40 : 88;
  for (const back of [false, true]) {
    // Sweep forward just in front of the ear. The nape has a longer
    // fade than the forehead, with the shortest pile against the skin.
    function edge(s: number) {
      const a = Math.abs(s);
      return back
        ? 662 - 273 * smooth(a, 0.38, 0.91)
        : 236 +
            13 * Math.sin(Math.PI * s) ** 2 +
            153 * smooth(a, 0.41, 0.76) +
            37 * smooth(a, 0.18, 0.53) * (1 - smooth(a, 0.54, 0.85)) +
            105 * Math.exp(-(((a - 0.87) / 0.055) ** 2)) * (1 - smooth(a, 0.94, 1));
    }
    function sample(s: number, v: number) {
      const y = 43 + (edge(s) - 43) * (1 - v) ** 1.35;
      const p = scalp(back ? s : 230 * Math.sin((Math.PI * s) / 2), y, back);
      const outward = p
        .clone()
        .sub(new T.Vector3(0, 0.012, 0.022))
        .normalize();
      const fuzz = 0.0015 * Math.sin(83 * s + 17 * v) * Math.sin(27 * v) * Math.cos((Math.PI * s) / 2);
      p.addScaledVector(outward, 0.0016 + (0.0032 + fuzz) * smooth(v, 0, 0.37));
      return p.lerp(xyz(0, 28, 1150), smooth(v, 0.97, 1));
    }
    cap.grid(
      panels,
      phone ? 20 : 38,
      (u, v) => {
        const p = sample(u * 2 - 1, v);
        return { p, uv: [u, v + (back ? 0.63 * v * (1 - v) : 0)] };
      },
      back,
    );
    // Tufts share the opaque region of the crown map. Short strips
    // follow the skull as they bend away from the fine edge hairs.
    // Move some of the crown budget out to the uneven leading edge.
    if (silver) {
      const count = phone ? 65 : 320;
      for (let i = 0; i < count; i++) {
        const s = (i / count - 0.5) * 1.92;
        const drift = 0.029 * Math.sin(i * 2.4);
        const width = 0.002 + 0.004 * rand();
        const end = -0.002 - rand() * 0.008;
        cap.grid(1, 2, (u, v) => {
          const p = sample(s + drift * v + (u - 0.5) * width * (1 - 0.92 * v), 0.075 * (1 - v) + end * v);
          p.y += 0.00055 * Math.sin(v * Math.PI);
          return { p, uv: [0.41 + 0.018 * u, 0.48 + v * 0.04] };
        });
      }
    }
    for (let i = 0; i < (phone ? (silver ? 74 : 170) : 620); i++) {
      const s = 1.9 * rand() - 0.95,
        base = (back ? 0.027 : 0.045) + rand() * 0.095;
      const drift = Math.sign(s) * (0.007 + rand() * 0.024);
      const width = 0.001 + rand() * 0.004,
        length = (back ? 0.03 : 0.055) * (0.6 + rand());
      cap.grid(1, 2, (u, v) => {
        const p = sample(s + drift * v + (u - 0.5) * width * (1 - 0.9 * v), base + v * length);
        p.y += 0.0015 * Math.sin(v * Math.PI);
        return { p, uv: [0.32 + 0.01 * u, 0.47 + 0.04 * v] };
      });
    }
  }
  if (silver) {
    // Short salt-and-pepper hairs sit just above the beard pigment. Attach
    // each end to its own point on the jaw so the strips follow the cheek.
    const count = phone ? 34 : 175;
    for (const sign of [-1, 1])
      for (let i = 0; i < count; i++) {
        const x = 10 + rand() * 202;
        const y = 730 + 45 * rand() - smooth(x, 90, 219) * 102;
        const run = 4 + 7 * rand();
        const width = 1 + 1.4 * rand();
        const color = new T.Color().setScalar(i % 5 ? 4.5 : 9);
        cap.grid(1, 2, (u, v) => {
          const p = scalp(sign * (x + (u - 0.5) * width * (1 - 0.93 * v) - 3 * v), y + run * v);
          p.addScaledVector(new T.Vector3(p.x, -0.03, p.z).normalize(), 0.0004 + 0.00065 * Math.sin(v * Math.PI));
          return { p, uv: [0.48 + 0.016 * u, 0.45 + 0.02 * v], color };
        });
      }
  }
  const map = canvasMap(512, 512, (ctx) => {
    ctx.fillStyle = '#' + tint.toString(16).padStart(6, '0');
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 33000; i++) {
      ctx.strokeStyle = silver && i % 4 === 0 ? '#afada248' : i % 7 ? '#08060690' : '#ac958b49';
      ctx.beginPath();
      ctx.arc(512 * rand(), 512 * rand(), 1 + rand() * 2, rand() * 6, rand() * 6);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'destination-out';
    for (let x = 0; x < 512; x++) {
      const y = 495 + 4 * Math.sin(x * 0.15) + 17 * rand();
      const fade = ctx.createLinearGradient(0, y - 79, 0, y);
      fade.addColorStop(0, '#fff0');
      fade.addColorStop(0.67, '#ffffff66');
      fade.addColorStop(1, '#fff');
      ctx.fillStyle = fade;
      ctx.fillRect(x, 0, 1, 512);
    }
  });
  return cap.build(
    new T.MeshStandardMaterial({
      map,
      vertexColors: silver,
      side: T.DoubleSide,
      roughness: 0.88,
      transparent: true,
      alphaTest: 0.01,
      forceSinglePass: true,
    }),
    'Crop',
  );
}
