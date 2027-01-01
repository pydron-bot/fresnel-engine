import * as T from 'three/webgpu';
import type { HumanoidBone } from '../../src/assets/humanoid/rig';
import { Surface, lerp, smooth, type Vertex } from './mesh';

export type Cut = 'overcoat' | 'pleats';
type Tie = [HumanoidBone, HumanoidBone, number];
type Section = [number, number, number, number, number?];
const teal = 0x27494a,
  moss = 0x545c3e,
  copper = 0xa85a37;

// A small seamless herringbone. The mips keep the yarn from shimmering
// when one screen pixel covers several threads.
function weave() {
  const size = 128,
    data = new Uint8Array(size * size * 4);
  let seed = 197;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const thread = (y + (x % 16 < 8 ? x : -x)) % 4 === 0;
      const c = Math.round(169 + (seed / 4294967296) * 57 + (thread ? 27 : 0));
      data.set([c, c, c, 255], 4 * (y * size + x));
    }
  const map = new T.DataTexture(data, size, size);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.repeat.set(4, 4);
  map.generateMipmaps = true;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipMapLinearFilter;
  map.needsUpdate = true;
  return map;
}
const tau = 2 * Math.PI;
const torso = (y: number): Tie => ['hips', 'chest', smooth(y, 1000, 1240)];

// Work in millimetres in the bind pose. Keep the lower rings contiguous,
// even for the open coat. The simulation can follow the same indices as
// the render mesh without having to match coincident seams.
export function tailor(cut: Cut, phone: boolean) {
  const coat = cut === 'overcoat';
  const fabric = new Surface();
  const weights: Tie[] = [];
  const point = (x: number, y: number, z: number, hex: number, shade = 1, tie = torso(y)): Vertex => {
    weights.push(tie);
    return { p: new T.Vector3(x, y, z).multiplyScalar(0.001), color: new T.Color(hex).multiplyScalar(shade) };
  };
  const pleatCount = 16;
  const steps = coat ? (phone ? 20 : 64) : pleatCount * (phone ? 4 : 7);
  const stride = coat ? steps + 1 : steps;
  const start = coat ? 9 : 4;
  // The first column on each open edge also carries the facing.
  const coatShape: Section[] = [
    [1431, 72, 60, -10, 0.74],
    [1406, 124, 71, -8, 0.68],
    [1383, 164, 85, -8, 0.57],
    [1335, 177, 101, -6, 0.49],
    [1280, 174, 122, 8, 0.43],
    [1220, 164, 128, 9, 0.36],
    [1140, 151, 110, 1, 0.29],
    [1062, 147, 104, -4, 0.26],
    [997, 163, 119, -4, 0.24],
    [919, 183, 139, -5, 0.26],
    [837, 192, 146, -6, 0.28],
    [752, 197, 151, -6, 0.31],
    [662, 204, 159, -6, 0.35],
    [570, 213, 166, -5, 0.4],
    [480, 221, 173, -5, 0.45],
    [472, 219, 171, -5, 0.45],
  ];
  const skirtShape: Section[] = [
    [1080, 135, 99, -4],
    [1074, 138, 102, -4],
    [1049, 140, 104, -4],
    [1044, 143, 108, -4],
    [964, 170, 125, -5],
    [883, 190, 147, -8],
    [800, 201, 153, -6],
    [717, 208, 159, -5],
    [632, 215, 165, -4],
    [548, 222, 170, -3],
    [485, 230, 176, -2],
    [477, 228, 174, -2],
  ];
  const pattern = coat ? coatShape : skirtShape;
  const rows: Section[] = [];
  let pin = 0;
  for (const [i, row] of pattern.entries()) {
    if (i === start) pin = rows.length;
    rows.push(row);
    if (!phone && i + 1 < pattern.length && row[0] - pattern[i + 1][0] > 30)
      for (const t of [0.25, 0.5, 0.75]) rows.push(row.map((v, j) => lerp(v!, pattern[i + 1][j]!, t)) as Section);
  }
  const coatAt = (u: number, row: Section) => {
    const [y, w, d, z, gap = 0] = row;
    const a = gap + (tau - 2 * gap) * u;
    const fold = (1.35 * Math.cos(8 * a) + 0.65 * Math.sin(11 * a)) * smooth(1020 - y, 0, 440);
    const ease = 4 * fold + 2 * Math.sin(a * 5 + y * 0.008);
    return point(
      (w + ease) * Math.sin(a),
      y,
      z + (d + ease) * Math.cos(a),
      teal,
      (u === 0.5 ? 0.76 : u === 0 || u === 1 ? 1.22 : 1) + fold * 0.1,
    );
  };
  for (const [j, row] of rows.entries()) {
    for (let i = 0; i < stride; i++) {
      const u = i / steps;
      let vertex: Vertex;
      if (coat) vertex = coatAt(u, row);
      else {
        const [y, w, d, z] = row;
        // The narrow return between the projecting folds is in the mesh.
        const k = i % (stride / pleatCount);
        const f = phone ? [0, 0.6, 0.74, 0.91][k] : [0, 0.29, 0.58, 0.69, 0.8, 0.86, 0.94][k];
        const a = (tau * (Math.floor(i / (stride / pleatCount)) + f - 0.34)) / pleatCount;
        const roll = phone ? [0.93, 1, 0.81, -1][k] : [0.9, 1, 1, 0.89, -0.45, -1, -0.65][k];
        const spread = smooth(1050 - y, 0, 185);
        const drape = spread * (roll * (5 + 6 * smooth(950 - y, 0, 430)) + 2 * Math.cos(a * 6));
        vertex = point(
          (w + drape) * Math.sin(a),
          y,
          z + (d + drape) * Math.cos(a),
          copper,
          y >= 1044 ? (y === 1044 ? 0.52 : 0.84) : 0.89 + 0.22 * roll * spread,
        );
      }
      vertex.uv = [u, 1 - (pattern[0][0] - row[0]) / 1000];
      fabric.vertices.push(vertex);
      if (j && (i || !coat)) {
        const b = j * stride + i,
          a = i ? b - 1 : b + stride - 1;
        fabric.indices.push(a - stride, a, b - stride, b - stride, a, b);
      }
    }
  }
  // Double-sided wool, with a separate inset lining. It shares the open
  // cut and ring heights, and the edge turns back into it at each facing.
  const lining = coat ? fabric.vertices.length : 0;
  if (coat) {
    for (let j = 0; j < rows.length; j++)
      for (let i = 0; i < stride; i++) {
        const src = fabric.vertices[j * stride + i].p;
        const turn = i === 0 || i === steps || j === rows.length - 1;
        // Keep the self-facing at the armholes well inside the shell,
        // particularly where the two sleeves meet it at grazing angles.
        const inward = turn ? 0.997 : j < pin ? 0.94 : 0.967;
        const q = point(
          src.x * 1000 * inward,
          src.y * 1000 + (turn ? 0 : 2),
          src.z * 1000 * inward,
          j < pin && !turn ? teal : 0x884832,
          turn ? 0.66 : 1,
        );
        q.uv = fabric.vertices[j * stride + i].uv;
        if (i === 0 || i === steps) q.p.x *= 0.89;
        fabric.vertices.push(q);
        const b = lining + j * stride + i,
          a = b - 1;
        if (j && i) fabric.indices.push(a - stride, b - stride, a, b - stride, b, a);
        if (j && (!i || i === steps))
          fabric.indices.push(b - stride - lining, b - lining, b, b, b - stride, b - stride - lining);
        if (i && j === rows.length - 1) fabric.indices.push(a - lining, b - lining, a, a, b - lining, b);
      }
  }
  // Intersect each trim line with the actual cut, including the
  // polygonal Phone cross section. A fitted welt cannot float in profile.
  function depthAt(x: number, y: number) {
    const j = Math.max(0, rows.findIndex((r) => r[0] <= y) - 1);
    function depth(row: number) {
      const first = row * stride;
      for (let col = 1; col <= stride / 3; col++) {
        const a = fabric.vertices[first + col - 1].p,
          b = fabric.vertices[first + col].p;
        if (b.x * 1000 >= x) return 1000 * lerp(a.z, b.z, Math.max(0, (x * 0.001 - a.x) / (b.x - a.x)));
      }
      return 0;
    }
    return lerp(depth(j), depth(j + 1), (rows[j][0] - y) / (rows[j][0] - rows[j + 1][0]));
  }
  const n = phone ? 16 : 52;
  // Moss jersey ends inside the waistband. Sleeves use the outer fabric.
  const knit: Section[] = [
    [1444, 48, 50, -8],
    [1434, 63, 59, -8],
    [1426, 66, 62, -8],
    [1404, 121, 66, -9],
    [1374, 151, 75, -5],
    [1320, 148, 86, -2],
    [1250, 138, 106, 9],
    [1208, 135, 106, 7],
    [1130, 123, 83, 0],
    [1095, 129, 88, -3],
    [1085, 135, 95, -2],
    [1073, 122, 83, 0],
    [coat ? 965 : 1057, coat ? 146 : 123, coat ? 101 : 82, 0],
  ];
  fabric.grid(n, knit.length - 1, (u, v, i, j) => {
    const [y, w, d, z] = knit[j],
      a = (u - 0.5) * tau;
    const hollow = Math.max(0, Math.cos(a)) * Math.max(0, 44 - 4 * j);
    return point(
      w * Math.sin(a),
      y - hollow,
      z + d * Math.cos(a),
      moss,
      j === 2 ? 0.54 : (coat ? 0.76 : 0.98) + 0.08 * Math.sin(5 * a + 6 * v) + 0.035 * Math.cos(9 * a + j),
    );
  });
  for (const sign of [-1, 1]) {
    const sleeve: Section[] = [
      [1322, 0, 38, 90],
      [1326, 6, 49, 128],
      [1311, 23, 54, 153],
      [1266, 42, 52, 160],
      [1195, 39, 47, 161],
      [1105, 36, 42, 166],
      [1060, 38, 44, 169],
      [1034, 37, 42, 172],
      [972, 35, 38, 179],
      [889, 32, 34, 190],
      [875, 33, 35, 192],
      [827, 32, 35, 199],
      [823, 24, 26, 199],
    ];
    fabric.grid(
      phone ? 10 : 36,
      sleeve.length - 1,
      (u, v, i, j) => {
        const [y, w, d, x] = sleeve[j],
          a = u * tau;
        // Cut around the armhole, starting inside the chest. Tilt the
        // section from vertical to horizontal across the deltoid. The
        // underarm stays low even as the top follows the collar slope.
        const rise = [48, 62, 54, 22][j] ?? 0;
        const ease = coat ? 5 : 0;
        const wrinkle = 1.8 * Math.sin(j * 2 + a * 4) * Math.min(1, j / 4);
        const upper = sign === 1 ? 'upperArmL' : 'upperArmR',
          lower = sign === 1 ? 'lowerArmL' : 'lowerArmR';
        // The high part of the cap rides with the clavicle. Only
        // the underside follows the full rotation at this ring.
        const transfer = j === 2 ? 0.56 - 0.4 * smooth(Math.sin(a), 0, 1) : [0, 0.14, 0, 0.95][j];
        return point(
          sign * (x + (w + wrinkle + (j > 1 ? ease : 0)) * Math.sin(a)),
          y + (rise + (j < 3 ? ease : 0)) * Math.sin(a),
          -6 + (d + wrinkle + ease) * Math.cos(a),
          coat ? teal : moss,
          j === 10 ? 0.64 : (j === 1 ? 0.8 : 0.96) + 0.04 * (wrinkle + ease),
          j < 4 ? ['chest', upper, transfer] : [upper, lower, 1 - smooth(y, 971, 1151)],
        );
      },
      sign < 0,
    );
  }
  if (coat) {
    // Back stand and two folded lapels. Keep the notch below each point.
    fabric.grid(n, 3, (u, v, i, j) => {
      const a = 0.58 + u * (tau - 1.16),
        r = [64, 72, 79, 101][j];
      return point(
        Math.sin(a) * r,
        [1403, 1461, 1464, 1411][j] - Math.max(0, Math.cos(a)) * 33,
        Math.cos(a) * r - 6,
        teal,
        j === 2 ? 1.28 : 0.96,
      );
    });
    for (const s of [-1, 1]) {
      const lapel = [
        [1422, 50, 68],
        [1390, 56, 97],
        [1376, 50, 78],
        [1361, 51, 114],
        [1270, 49, 81],
        [1200, 42, 59],
        [1130, 41, 43],
      ];
      fabric.grid(
        2,
        lapel.length - 1,
        (u, v, i, j) => {
          const [y, inner, outer] = lapel[j];
          const x = lerp(inner, outer, u);
          return point(s * x, y, depthAt(x, y) + [2, 9, 5][i], teal, [1.58, 1.19, 0.76][i]);
        },
        s < 0,
      );
      fabric.grid(
        2,
        3,
        (u, v, i) => {
          const x = 95 + v * 37 + u * 13,
            y = 996 - v * 90 + u * 4;
          return point(s * x, y, depthAt(x, y) + [4, 7, 4][i], teal, [0.46, 1.62, 0.69][i]);
        },
        s < 0,
      );
    }
    for (const cy of [1105, 1015])
      fabric.grid(8, 2, (u, v, i, j) => {
        const x = 61 + [0.1, 9, 10][j] * Math.sin(tau * u),
          y = cy + [0.1, 9, 10][j] * Math.cos(tau * u);
        return point(x, y, depthAt(x, y) + [7, 6, -1][j], 0xcb9953, j === 2 ? 0.61 : 1.15);
      });
  }
  const mesh = fabric.build(
    new T.MeshStandardMaterial({ map: weave(), vertexColors: true, roughness: 0.89, side: T.DoubleSide }),
    coat ? 'Open wool coat' : 'Pleated skirt',
    0,
  ).mesh;
  mesh.geometry.userData.hang = { pin, rows: rows.length, stride, closed: !coat, lining };
  // As the clavicle rises it draws up the side of the chest below
  // the armhole too. Leave both the rim sewn inside and the hem alone.
  // The coat shell, its lining and the jumper share this correction.
  const position = mesh.geometry.attributes.position;
  const shoulder: [number, number, number][] = [];
  for (let i = 0; i < position.count; i++) {
    const [, bone, blend] = weights[i];
    const cap = bone === 'upperArmL' && blend > 0 && blend < 0.56;
    if (!cap && bone !== 'chest') continue;
    const x = position.getX(i);
    const y = position.getY(i);
    if (x <= 0.068 || y <= 1.11) continue;
    const pull = smooth(x, 0.068, 0.18) * smooth(y, 1.11, 1.375);
    shoulder.push([i, y, (cap ? 0.052 : 0.042) * pull]);
  }
  let lifted = false;
  function lift(raised: boolean) {
    if (raised === lifted) return;
    lifted = raised;
    for (const [i, y, pull] of shoulder) position.setY(i, raised ? y + pull : y);
    position.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  }
  return { mesh, weights, lift };
}
