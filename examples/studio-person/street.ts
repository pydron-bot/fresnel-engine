import { addHand, heldObject, type Hold } from './hands';
import { tailor } from './garments';
import { relief } from './relief';
import { trouserFabric, wardrobe } from './wardrobe';
import { createShelfMaterial } from '../../src/experimental/materialsShelf/shelfMaterial';
import { getMaterialRecipe } from '../../src/experimental/materialsShelf/recipes';
import { createFabricMaterial } from '../../src/experimental/cloth/fabricMaterial';
import { dressPerson, type DressedGarmentHandle } from '../../src/experimental/cloth/dress';
import { createHumanoidClothColliders } from '../../src/experimental/cloth/worn';
import type { OutfitPreset } from './body';
import * as T from 'three/webgpu';
import { buildHumanoidRig, humanoidDims, HUMANOID_BONES, type HumanoidBone } from '../../src/assets/humanoid/rig';
import { buildHumanoidClips } from '../../src/assets/humanoid/clips';
import { createRouteLocomotion } from '../../src/kits/characters/routeLocomotion';
import { people, type Adult } from './cast';
import { Surface, smooth, curve, lerp, type Pose } from './mesh';

const dims = humanoidDims({ height: 1.7 / 1.77, shoulders: 0.81, limbs: 0.87, hips: 1.04 });
// Fit the stock gait to this bind pose once. The mixer's cached channels
// can skip identical samples, so post-rotating live bones would accumulate
// pitch on a paused frame. Keep the feet and all clip timings unchanged.
const clips = buildHumanoidClips(dims, []);
const run = clips.find((c) => c.name === 'Run')!;
for (const [name, x, z] of [
  ['spine', 0.115, 0],
  ['chest', 0.05, 0],
  ['neck', -0.088, 0],
  ['handL', 0, -0.17],
  ['handR', 0, 0.17],
] as const) {
  const { values } = run.tracks.find((t) => t.name === name + '.quaternion')!;
  const delta = new T.Quaternion().setFromEuler(new T.Euler(x, 0, z));
  const q = new T.Quaternion();
  for (let i = 0; i < values.length; i += 4) q.fromArray(values, i).multiply(delta).toArray(values, i);
}
type Piece = ReturnType<Surface['build']>;
type Weight = [HumanoidBone, HumanoidBone, number];
type Ring = [
  height: number,
  halfWidth: number,
  halfDepth: number,
  centerX: number,
  centerZ: number,
  tint?: number,
];
const blue = 0x202934,
  pine = 0x26382f,
  peach = 0xcf9274,
  leather = 0xeee3cb,
  gum = 0x9d7044;

// Each pattern piece runs from the inseam to the outside of the leg.
// Above the fork it joins the opposite leg instead. Reuse boundary indices
// so the normals and joint weights agree even at full stride.
function trousers(g: Surface, weights: Weight[], high: boolean, style?: Adult, covered = false, holding = false) {
  const cols = high ? 23 : covered ? 5 : 6;
  const shared = new Map<string, number>();
  const pelvis = [
    [1014, 131, 85, 0],
    [974, 143, 97, -1],
    [962, 148, 100, -2],
    [953, 150, 102, -3],
    [929, 161, 114, -7],
    [900, 167, 118, -10],
    [862, 170, 119, -12],
    [829, 171, 113, -10],
    [810, 171, 108, -6],
    [796, 170, 105, -4],
  ];
  const leg = [
    [796, 85, 105, -4],
    [740, 82, 100, 0],
    [635, 76, 89, 4],
    [538, 67, 77, 7],
    [487, 65, 72, 9],
    [453, 64, 68, 12],
    [418, 63, 69, 6],
    [373, 64, 74, -3],
    [305, 62, 73, -7],
    [211, 61, 67, -6],
    [146, 61, 68, -4],
    [108, 62, 68, -3],
    [98, 63, 68, -2],
    [92, 61, 66, -2],
  ];
  // Broad jeans, tapered slacks and a roomy straight cut. These values
  // change the pattern, never the skeleton or the count of edge samples.
  const jeans = style === 'sienna', tapered = style === 'petrol';
  if (style) {
    const widths = jeans ? [85, 85, 81, 74, 70, 68, 66, 69, 69, 62, 65, 71, 70, 69]
      : tapered ? [85, 84, 77, 68, 63, 60, 58, 60, 59, 52, 51, 54, 53, 52]
        : [85, 84, 80, 75, 72, 70, 69, 71, 72, 70, 74, 81, 80, 78];
    for (const [i, row] of leg.entries()) {
      row[1] = widths[i];
      row[2] += (jeans ? 7 : tapered ? -2 : 10) * (1 - smooth(row[0], 565, 796));
    }
  }
  const heights = leg.map((r) => -r[0]);
  const profiles = [1, 2, 3].map((i) => leg.map((r) => r[i]));
  const lower = high
    ? [
        779, 755, 716, 668, 614, 566, 535, 511, 493, 478, 462, 447, 432, 418, 401, 383, 357, 326, 280, 235, 185, 159,
        143, 128, 113, 103, 97, 92,
      ]
    : [755, 668, 566, 493, 447, 401, 326, 235, 159, 113, 92];
  const rows = [...pelvis.map((p) => p[0]), ...lower];
  const levels = high
    ? rows.flatMap((h, j) => (j + 1 === rows.length || j < pelvis.length ? [h] : [h, (h + rows[j + 1]) / 2]))
    // Invest the two hidden waistband loops in the fingers. The close grip
    // views also drop intermediate trouser loops outside the framing.
    : rows.filter(h => h !== 974 && h !== 962 && (!holding || ![900,829,810,159,235].includes(h)));
  const ridge = (d: number, w: number) => Math.exp(-(d * d) / (w * w));
  for (const sign of [1, -1]) {
    const thigh = sign === 1 ? 'thighL' : 'thighR',
      shin = sign === 1 ? 'shinL' : 'shinR';
    for (const front of [1, -1]) {
      let prev: number[] = [];
      for (const [j, h] of levels.entries()) {
        const row: number[] = [];
        for (let i = 0; i <= cols; i++) {
          const u = i / cols,
            a = u * Math.PI;
          const key =
            i === 0
              ? h > 796
                ? 'center' + front
                : h === 796
                  ? 'fork'
                  : 'inseam' + sign
              : i === cols
                ? 'side' + sign
                : '';
          const id = key + j,
            reuse = key ? shared.get(id) : undefined;
          if (reuse !== undefined) {
            row.push(reuse);
            continue;
          }
          if (key) shared.set(id, g.vertices.length);
          row.push(g.vertices.length);
          const [w, d, z] = h >= 796 ? pelvis.find((row) => row[0] === h)!.slice(1) : profiles.map((p) => curve(heights, p, -h));
          const transition = smooth(h, 796, 884);
          const x =
            h >= 796 ? w * lerp(0.5 - 0.5 * Math.cos(a), Math.sin(a * 0.5), transition) : 85 - w * Math.cos(a);
          const spread = lerp(Math.sin(a), Math.cos(0.5 * a), transition);
          const along = Math.cos(a);
          const pinch = (delta: number) => ridge(delta, 10) - 0.68 * ridge(delta + 13, 8);
          const knee = pinch(h - 480 + 21 * along) + 0.75 * pinch(h - 433 - 24 * along);
          const ankle = pinch(h - 131 - 14 * along) + 0.5 * pinch(h - 165 + 11 * along);
          const hip = pinch(h - 873 - 37 * u) + 0.6 * pinch(h - 849 - 26 * u);
          // A bend compresses behind the knee. No horizontal ridge across
          // the patella. The front breaks obliquely over the instep instead.
          const step = sign * (jeans ? 8 : 4);
          const bend = ridge(h - 449, 74);
          const drape = ridge(h - 138, 62);
          const toe = ridge(h - 119 + 27 * along + step, 18) - 0.62 * ridge(h - 150 + 26 * along + step, 15);
          const dart = ridge(h - 679 - 73 * along - step, 25) * smooth(along, -0.5, 1);
          const relief = style
            ? (front < 0 ? 4 * knee : 2.8 * dart) + (tapered ? 4 : 8) * toe + 2.6 * hip
            : 4.5 * knee + 4.1 * ankle + 3.8 * hip;
          const fold = relief * (1 - 0.45 * Math.cos(3 * a));
          const dx = -along * relief * 0.6 * (1 - smooth(h, 766, 796));
          const depth = spread * (d + fold + 2 * Math.sin(5 * a + 0.01 * h));
          const seat = style ? Math.sin(a) * ridge(h - 824, 89) * (tapered ? 0.106 : 0.13)
            : h >= 796 ? Math.sin(a) * ridge(h - 825, 35) * 0.09 : 0;
          const dz = depth + d * seat * (front > 0 ? 0.38 : 1);
          const hem = 1 - smooth(h, 90, 205);
          const y = h + ridge(h - 92, 32) * 2.7 * Math.sin(3 * a);
          const side = style ? ridge(h - 815, 116) * (tapered ? 11 : jeans ? 11 : 5) * smooth(x, 22, 163) +
            3 * bend - along * drape * 4 : 0;
          const drop = style ? hem * ((tapered ? 3 : jeans ? 27 : 32) - front * 8 * spread + 4 * along) : 0;
          const push = style ? 8 * bend + (front > 0 ? 17 * hem * spread : -5 * ridge(h - 327, 68)) : 0;
          const border = i === cols ? (style ? 1.14 : 1.55) : i === 0 ? 0.68 : 1;
          const worn = front > 0
            ? (style ? 0.18 : 0.38) * ridge(h - 470 + along * 23, 68) + 0.25 * ridge(h - 697, 113)
            : 0.2 * ridge(h - 848, 91);
          const pressed = style
            ? 0.17 * toe + 0.13 * dart - 0.14 * ridge(h - 105 + 21 * along, 12) +
              (tapered ? 0.12 * ridge(x - 89, 8) : 0.10 * Math.cos(a * 7 + h * 0.026) * drape)
            : 0;
          const wash =
            (1 + pressed + spread * worn + 0.06 * Math.cos(28 * a + h / 23)) *
            border *
            (1 + relief * (style ? 0.029 : 0.064) + 0.08 * Math.sin(11 * a + sign * h * 0.009)) *
            (h === 953 || h === 97 ? 0.54 : front > 0 && h >= 862 && i === 1 ? 0.76 : 1);
          g.vertices.push({
            p: new T.Vector3(sign * (x + dx + side), y - drop, z + front * dz + push).multiplyScalar(0.001),
            uv: [style || front > 0 ? u : 1 - u, (1014 - h) / 460],
            color: new T.Color().setScalar(wash),
          });
          const hipMix = (1 - smooth(h, 740, 932)) * lerp(1, smooth(x, 0, 74), smooth(h, 720, 796));
          weights.push(h > 720 ? ['hips', thigh, hipMix] : [thigh, shin, 1 - smooth(h, 377, 550)]);
        }
        if (j) {
          for (let i = 1; i <= cols; i++) {
            const a = prev[i - 1],
              b = prev[i],
              c = row[i],
              d = row[i - 1];
            if (sign * front > 0) g.indices.push(a, d, b, b, d, c);
            else g.indices.push(a, b, d, d, b, c);
          }
        }
        // A stitched patch follows the cut of the seat and its weights.
        if (!j || h < 829 || h > 929) {
          prev = row;
          continue;
        }
        const start = front < 0 ? (high ? 3 : 1) : high ? 10 : Math.min(3, cols - 1),
          end = front < 0 ? (high ? 12 : Math.min(4, cols)) : high ? 19 : Math.min(7, cols);
        const pocket = front < 0 || h >= 900;
        if (pocket && !covered) {
          const base = g.vertices.length;
          for (const line of [prev, row]) {
            for (let i = start; i <= end; i++) {
              const idx = line[i],
                p = g.vertices[idx].p.clone();
              const y = Math.round(1000 * p.y);
              const edge = i === start || i === end || y === 953 || y === (front < 0 ? 829 : 900);
              // A shallow point on the back pocket, with the same wash as the seat.
              if (front < 0 && y === 829) p.y += 0.023 * Math.abs((2 * (i - start)) / (end - start) - 1);
              p.z += front * (edge ? 0.003 : 0.004);
              g.vertices.push({ p, uv: g.vertices[idx].uv!.slice(), color: g.vertices[idx].color!.clone().multiplyScalar(edge ? 1.14 : 0.76) });
              weights.push(weights[idx]);
            }
          }
          for (let i = 0; i < end - start; i++) {
            const a = base + i,
              b = a + 1,
              d = a + end - start + 1,
              c = d + 1;
            if (sign * front > 0) g.indices.push(a, d, b, b, d, c);
            else g.indices.push(a, b, d, d, b, c);
          }
        }
        prev = row;
      }
    }
  }
}

// Loft contours read in millimetres from the turn sheet. The same profiles
// lose the small folds, seams and separate fingers at street distances.
function clothing(level: number, id?: Adult, outfit: OutfitPreset = 'default', hold?: Hold) {
  const adult = id && people[id];
  const look = outfit === 'default' && (id === 'sienna' || id === 'petrol' || id === 'cornflower') ? wardrobe[id] : undefined;
  const skin = adult?.skin ?? peach;
  const tailored = outfit === 'overcoat' || outfit === 'pleats';
  const high = level === 0,
    near = level < 2,
    tiny = level === 3;
  const g = new Surface(),
    weights: Weight[] = [];
  const count = high ? 34 : near ? 8 : tiny ? 6 : 9;
  const twill: number[] = [];
  let grip: ReturnType<typeof addHand> | undefined;
  function rings(sign: number, rows: Ring[], weight: (height: number) => Weight, n = count, hand = false) {
    g.grid(
      n,
      rows.length - 1,
      (u, v, i, j) => {
        const a = (u - 0.5) * 2 * Math.PI;
        const [h, w, d, x, z, tint = blue] = rows[j];
        const pleat = tint === blue && !tiny ? Math.sin(4 * a + j) * 1.9 : 0;
        weights.push(weight(h));
        // The distant mitten still tapers from the same wrist.
        const scale = hand ? lerp(0.89, 1, smooth(h, 781, 845)) : 1;
        const knuckle = hand && h === 748;
        const cloth = look && tint === blue ? look.trousers : look && tint === pine ? look.top : tint;
        const shade = hand && !adult ? (knuckle ? 0xbb775c : 0xc9896b) : tint === peach ? skin : cloth;
        const welt = !hand && near && look && h === 36*.95;
        const light = welt ? 1.48 : hand ? 0.89 + 0.17 * Math.sin(a) - 0.08 * Math.cos(a) : 0.92 - 0.08 * Math.cos(a);
        return {
          p: new T.Vector3(
            sign * (201 + (x - 201 + (w + pleat) * Math.sin(a)) * scale),
            hand ? 815 + (h - 815) * scale : h,
            (z - (d + pleat) * Math.cos(a)) * scale,
          ).multiplyScalar(0.001),
          uv: near && look ? [u, Math.min(.48, h / 240)] : undefined,
          color: new T.Color(shade).multiplyScalar(hand && look ? 1 : light),
        };
      },
      sign > 0,
    );
  }
  const fixed = (key: HumanoidBone) => (): Weight => [key, key, 0];
  if (near && outfit !== 'pleats') {
    trousers(g, weights, high, look ? id : undefined, outfit === 'overcoat', !!hold);
    twill.push(...g.indices.splice(0));
  } else if (!near)
    rings(
      1,
      [
        [1060, 114, 74, 0, 0],
        [1010, 139, 92, 0, -3],
        [946, 162, 105, 0, 0],
        [890, 169, 110, 0, 0],
        [839, 157, 91, 0, 0],
        [816, 132, 62, 0, 0],
        [809, 19, 23, 0, 0],
      ],
      fixed('hips'),
    );
  for (const sign of [1, -1]) {
    const s = sign === 1 ? 'L' : 'R';
    const thigh: HumanoidBone = ('thigh' + s) as HumanoidBone,
      shin: HumanoidBone = ('shin' + s) as HumanoidBone,
      foot: HumanoidBone = ('foot' + s) as HumanoidBone;
    const leg = (y: number): Weight =>
      y > 720 ? ['hips', thigh, 1 - smooth(y, 774, 939)] : [thigh, shin, 1 - smooth(y, 395, 530)];
    const rows: Ring[] = [
      [935, 73, 79, 78, 0],
      [874, 86, 94, 84, -4],
      [821, 86, 99, 84, -5],
      [766, 85, 96, 85, 0],
      [656, 78, 89, 86, 4],
      [530, 65, 78, 85, 6],
      [477, 63, 70, 85, 9],
      [451, 64, 65, 85, 7],
      [426, 60, 65, 85, 8],
      [381, 65, 76, 84, -3],
      [295, 61, 74, 84, -8],
      [160, 58, 63, 84, -6],
      [125, 59, 66, 84, -5],
      [106, 62, 65, 84, -2],
      [97, 61, 64, 84, -2, 0x1c2133],
      [91, 61, 65, 84, -3],
    ];
    if (outfit === 'pleats') {
      // Tights follow the knee and calf. The upper section sits inside
      // the skirt and still closes the view through the hem.
      rings(sign, [
        [916, 65, 70, 75, -5], [830, 80, 90, 82, -5], [735, 72, 81, 84, 0],
        [640, 61, 69, 84, 4], [545, 53, 58, 84, 7], [470, 46, 54, 84, 10],
        [432, 44, 48, 84, 7], [380, 48, 54, 84, -2], [328, 50, 59, 84, -10],
        [252, 40, 46, 84, -12], [154, 28, 33, 84, -10], [82, 29, 32, 84, -7],
      ].map(([y,w,d,x,z])=>[y,w,d,x,z,0x383436] as Ring),leg, high?28:10);
    } else if (!near)
      rings(
        sign,
        rows.filter((_, j) => [0, 2, 4, 6, 9, 11, 15].includes(j)),
        leg,
      );
    rings(
      sign,
      [
        [122, 38, 54, 83, 0, leather],
        [86, 48, 79, 83, 12, leather],
        [62, 51, 115, 83, 47, leather],
        [46, 53, 132, 83, 63, 0xdbcdb4],
        ...(near ? [[36, 54, 132, 83, 63, 0xb29d80]] : []),
        ...(high || !near ? [[28, 54, 132, 83, 63, leather]] : []),
        [26, 55, 133, 83, 63, 0xbc9463],
        [4, 54, 131, 83, 63, gum],
        [2, 1, 1, 83, 62, gum],
      ].map(([y, w, d, x, z, t]) => [y * 0.95, w * 0.819, d * 0.837, x, z * 0.837, tailored ? (y < 28 ? 0x332821 : y < 62 ? 0x69422b : 0x845335) : look ? (y < 28 ? look.sole : look.shoes) : t] as Ring),
      fixed(foot),
    );
    if (near) {
      const part = addHand(g, weights, sign, high, skin, id, sign === 1 ? hold : undefined);
      if (sign === 1) grip = part;
      for (let l = 0; l < (high && id !== 'petrol' ? 6 : 0); l++) {
        g.grid(4, 2, (u, v) => {
          weights.push([foot, foot, 0]);
          const y = 94 - l * 7 + (high ? 0 : -l * 3);
          return {
            p: new T.Vector3(
              sign * (83 + (u - 0.5) * 46),
              y * 0.95 - 7 * v + Math.sin(Math.PI * u) * 7,
              (85 + l * (high ? 11.7 : 16.2) + v * 6) * 0.93,
            ).multiplyScalar(0.001),
            color: new T.Color(tailored ? 0x492e1f : look === wardrobe.sienna ? 0x38251d : v === 0 ? 0xa58a67 : 0xfff9e7),
          };
        });
      }
    } else {
      const hand: HumanoidBone = s === 'L' ? 'handL' : 'handR';
      const palm = [
        [855, 15, 16, 196, -5],
        [815, 21, 25, 201, -5],
        [789, 22, 35, 211, 0],
        [748, 21, 38, 215, -2],
        [732, 18, 34, 215, 0],
        [673, 14, 24, 206, 0],
      ] as Ring[];
      rings(
        sign,
        palm.map(([y, w, d, x, z]) => [y, w, d, x, z, peach]),
        (h) => [s === 'L' ? 'lowerArmL' : 'lowerArmR', hand, 1 - smooth(h, 783, 848)],
        6,
        true,
      );
      const arm: HumanoidBone = s === 'L' ? 'upperArmL' : 'upperArmR',
        lower: HumanoidBone = s === 'L' ? 'lowerArmL' : 'lowerArmR';
      rings(
        sign,
        [
          [1391, 3, 5, 141, -6, pine],
          [1342, 46, 61, 162, -6, pine],
          [1250, 47, 57, 174, -4, pine],
          [1087, 38, 42, 187, -5, pine],
          [1027, 39, 40, 192, 0, pine],
          [835, 29, 31, 203, 0, pine],
          [814, 27, 30, 205, 0, pine],
        ],
        (y) => (y > 1230 ? ['chest', arm, 1 - smooth(y, 1250, 1400)] : [arm, lower, 1 - smooth(y, 1020, 1137)]),
      );
    }
  }
  if (!near) {
    rings(
      1,
      [
        [1420, 55, 63, 0, 0, pine],
        [1383, 148, 77, 0, 0, pine],
        [1331, 161, 86, 0, 0, pine],
        [1227, 138, 117, 0, 14, pine],
        [1100, 119, 84, 0, 0, pine],
        [973, 155, 102, 0, 0, pine],
        [965, 150, 97, 0, 0, pine],
      ],
      (h) => ['hips', 'chest', smooth(h, 990, 1290)],
      tiny ? 8 : 14,
    );
    rings(
      1,
      [
        [1540, 39, 46, 0, 0, peach],
        [1391, 47, 57, 0, 0, peach],
      ],
      () => ['chest', 'neck', 0.6],
    );
    rings(
      1,
      [
        [1691, 2, 3, 0, 0, peach],
        [1641, 69, 80, 0, 0, peach],
        [1580, 71, 94, 0, 12, peach],
        [1518, 65, 89, 0, 21, peach],
        [1471, 45, 45, 0, 51, peach],
        [1463, 8, 8, 0, 60, peach],
      ],
      fixed('head'),
      12,
    );
    const dark = adult?.hair ?? 0x42291f;
    g.grid(13, 6, (u, v) => {
      const angle = (u - 0.5) * 4.9;
      const f = Math.min(1, Math.sin(v * 3.14) * 1.5 + 0.45);
      weights.push(['head', 'head', 0]);
      return {
        p: new T.Vector3(
          Math.sin(angle) * 106 * f,
          1704 - v * (id === 'brick' || id === 'sienna' ? 126 : id === 'petrol' || id === 'cornflower' ? 185 : 253),
          Math.cos(angle) * 123 * f - 12,
        ).multiplyScalar(0.001),
        color: new T.Color(dark),
      };
    });
    rings(
      1,
      [
        [1708, 1, 1, 0, 0, dark],
        [1681, 79, 93, 0, 0, dark],
        [1633, 92, 103, 0, 0, dark],
      ],
      fixed('head'),
      12,
    );
    for (const s of [1, -1])
      rings(
        s,
        [
          [1585, 13, 5, 31, 101, 0x44342d],
          [1577, 13, 4, 31, 102, 0x44342d],
        ],
        fixed('head'),
        6,
      );
  }
  const plainCount = g.indices.length;
  g.indices.push(...twill);
  const geometry = g.build(
    new T.MeshStandardMaterial({ ...(near && look ? relief('glove') : {}), vertexColors: true, side: T.DoubleSide, roughness: 0.86 }),
    'Street clothes',
    0,
  ).mesh;
  if (twill.length) {
    geometry.geometry.addGroup(0, plainCount, 0);
    geometry.geometry.addGroup(plainCount, twill.length, 1);
    const trousersMat: T.Material = look ? trouserFabric(look) :
      outfit === 'wool'
        ? createFabricMaterial({ color: 0x323942, accentColor: 0x1e242b, weave: 'twill', uvScale: 10, seams: false })
        : outfit === 'jersey'
          ? createFabricMaterial({ color: 0x233349, accentColor: 0x141f2e, weave: 'denim', uvScale: 12, seams: false })
          : createShelfMaterial({
              ...getMaterialRecipe('denim'),
              tileMeters: 0.032,
              relief: 0.07,
              baseColor: blue,
              altColor: 0x40526a,
              accentColor: 0x101a26,
              sheen: 0.13,
            }).material;
    if (outfit === 'default' || outfit === 'overcoat') trousersMat.vertexColors = true;
    (geometry as T.Mesh).material = [geometry.material, trousersMat];
  }
  return { geometry, weights, grip };
}

// Bias the upper body in local space. Give the arms room to swing on
// the stride and keep the gait's leg tracks and foot timing intact.
const posture = {
  // Spine pitch, shoulder turn, shoulder drop, chin, relaxed arm spread,
  // and elbow bends (degrees, left then right).
  sienna: [1.6, -2, 1, 0.8, 1.25, 6, 5],
  petrol: [3, 2.3, 0.9, -2, 2.4, 8, 9],
  cornflower: [-1, 6.1, -2, -0.6, 0.5, 4, 11],
  brick: [2, -6, 2, 2, 4, 5, 3],
  sage: [7, 4, -1, -6, 2.5, 17, 11],
  indigo: [-2, 9, 4, -1, 3, 2, 15],
};
function castMotion(id: Adult) {
  const [pitch, yaw, roll, chin, spread, left, right] = posture[id];
  return clips.map((source) => {
    if (!['Idle', 'Walk', 'Run'].includes(source.name)) return source;
    const clip = source.clone();
    const still = clip.name === 'Idle';
    const strength = T.MathUtils.DEG2RAD * (still ? 1 : 0.38);
    for (const [key, x, y, z] of [
      ['spine', pitch, 0, 0],
      ['chest', 0, yaw, roll],
      ['neck', chin, -yaw * 0.42, -roll * 0.75],
      ['upperArmL', 0, 0, spread - 6],
      ['upperArmR', 0, 0, 6 - spread],
      ['lowerArmL', -left, 0, 0],
      ['lowerArmR', -right, 0, 0],
    ] as const) {
      const { values } = clip.tracks.find((t) => t.name === key + '.quaternion')!;
      const delta = new T.Quaternion().setFromEuler(new T.Euler(x * strength, y * strength, z * strength));
      const rotation = new T.Quaternion();
      for (let i = 0; i < values.length; i += 4) rotation.fromArray(values, i).multiply(delta).toArray(values, i);
    }
    return clip;
  });
}

export function street(level: number, portrait: Piece[], id?: Adult, outfit: OutfitPreset = 'default', hold?: Hold) {
  const group = new T.Group(),
    actor = new T.Group();
  const motion = id ? castMotion(id) : clips;
  const rig = buildHumanoidRig(dims);
  actor.add(rig.root);
  group.add(actor);
  const bones = HUMANOID_BONES.map((key) => rig.bones[key] as T.Bone);
  const skeleton = new T.Skeleton(bones);
  function bind(mesh: T.Mesh, weights: Weight[]) {
    const geo = mesh.geometry;
    const ids = weights.flatMap(([a, b]) => [HUMANOID_BONES.indexOf(a), HUMANOID_BONES.indexOf(b), 0, 0]);
    geo.setAttribute('skinIndex', new T.Uint16BufferAttribute(ids, 4));
    geo.setAttribute(
      'skinWeight',
      new T.Float32BufferAttribute(
        weights.flatMap(([, , t]) => [1 - t, t, 0, 0]),
        4,
      ),
    );
    const part = new T.SkinnedMesh(geo, mesh.material);
    part.frustumCulled = false;
    part.name = mesh.name;
    part.bind(skeleton, new T.Matrix4());
    group.add(part);
    return part;
  }
  const { geometry, weights, grip } = clothing(level, id, outfit, hold);
  if (id) {
    const a = people[id];

    const g = geometry.geometry;
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      // Sleeves and hands share the shoulder transform even where the
      // fingertips overlap the trouser rows in height.
      if (weights[i].some((k) => typeof k === 'string' && /Arm|hand/.test(k))) continue;
      if (weights[i][0] === 'head') {
        p.setXYZ(
          i,
          (p.getX(i) * a.width * a.headSize) / a.shoulders,
          1.566 + ((p.getY(i) - 1.566) * a.headSize) / a.height,
          (p.getZ(i) * a.headSize) / a.depth,
        );
        continue;
      }
      const waist = smooth(p.getY(i), 0.96, 1.29);
      const head = smooth(p.getY(i), 1.405, 1.47);
      const width = lerp(lerp(a.hips, a.shoulders, waist), a.width, head);
      p.setX(i, (p.getX(i) * width) / a.shoulders);
      p.setZ(i, (p.getZ(i) * lerp(lerp(a.hips, a.depth, waist), 1, head)) / a.depth);
    }
    g.computeVertexNormals();
  }
  const trousersMesh = bind(geometry, weights);
  const wrist = rig.bones.handL;
  const bindWrist = wrist.getWorldPosition(new T.Vector3());
  if (grip && hold) {
    const object = heldObject(hold, level === 0);
    object.name = hold;
    object.position.copy(grip.centre).sub(bindWrist);
    object.scale.setScalar(grip.scale);
    wrist.add(object);
  }
  let hangGarment: T.SkinnedMesh | undefined;
  let garment: ReturnType<typeof tailor> | undefined;
  if (outfit === 'pleats' || outfit === 'overcoat') {
    garment = tailor(outfit, level !== 0);
    hangGarment = bind(garment.mesh, garment.weights);
  }
  const origin = new T.Vector3(0, 1.566, -0.009),
    scale = 0.94;
  const head = new T.Group();
  head.position.copy(origin).sub(rig.bones.head.getWorldPosition(new T.Vector3()));
  head.scale.setScalar(scale);
  if (id) {
    // The head offset above is in unscaled rig coordinates. Only apply
    // the actor scale after measuring the bind pose.
    const a = people[id];
    group.scale.set(a.shoulders, a.height, a.depth);
    head.scale.divide(group.scale);
  }
  rig.bones.head.add(head);
  const moving: Piece[] = [];
  let jerseyMesh: T.SkinnedMesh | undefined;
  for (const piece of portrait) {
    const { mesh } = piece;
    if (mesh.name === 'Pine jersey' || mesh.name === 'Neck') {
      const geo = mesh.geometry;
      geo.scale(scale, scale, scale).translate(origin.x, origin.y, origin.z);
      const pos = geo.attributes.position,
        arms = geo.attributes.armWeight;
      const ties: Weight[] = [];
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i),
          left = pos.getX(i) > 0;
        const upper = left ? 'upperArmL' : 'upperArmR',
          lower = left ? 'lowerArmL' : 'lowerArmR';
        const w = arms?.getX(i) ?? 0;
        ties.push(
          w === 1
            ? [upper, lower, 1 - smooth(y, 0.971, 1.151)]
            : w > 0
              ? ['chest', upper, w]
              : y > 1.4
                ? ['chest', 'head', smooth(y, 1.4, 1.51)]
                : ['hips', 'chest', smooth(y, 1, 1.24)],
        );
      }
      const bound = bind(mesh, ties);
      if (mesh.name === 'Pine jersey') jerseyMesh = bound;
    } else {
      head.add(mesh);
      moving.push(piece);
    }
  }
  // Wrap either Studio's structured hanging garment (`overcoat` / `pleats` via `userData.hang`)
  // or the finished `Pine jersey` jacket/pullover with `dressPerson`: +0 triangles, +0 draw calls.
  const allCaps = createHumanoidClothColliders(rig.bones, 1.0);
  const legCaps = allCaps.filter((c) => /thigh|shin/.test(c.bone.name));
  const handCaps = allCaps.filter((c) => /lowerArm|hand/.test(c.bone.name));
  const isPhone = level !== 0;
  // Compact studio stool (`38 × 34 cm`, top at `seatTopY ≈ 0.47 m`) a little behind her (`z = -0.26`), so she
  // sits back onto it. Shown in Sit only: in Rest it would reach under the hem of the coat and skirt.
  // Collider scaled with `group.scale` (Job 431 mend).
  const seatedHipY = dims.offsets.hips.y - 0.36;
  const seatTopY = seatedHipY - 0.088;
  const benchCenterZ = -0.26;
  const seatedHipZ = -0.20;
  const sx = group.scale.x, sy = group.scale.y, sz = group.scale.z;
  const seatCollider = {
    y: seatTopY * sy,
    minX: -0.19 * sx,
    maxX: 0.19 * sx,
    minZ: (benchCenterZ - 0.17 - seatedHipZ) * sz,
    maxZ: (benchCenterZ + 0.17 - seatedHipZ) * sz,
    thickness: 0.008,
  };
  const benchGeo = new T.BoxGeometry(0.38, 0.036, 0.34);
  const benchMat = new T.MeshStandardMaterial({ color: 0xc8beb2, roughness: 0.88, metalness: 0.0 });
  const benchMesh = new T.Mesh(benchGeo, benchMat);
  benchMesh.name = 'Studio bench';
  benchMesh.position.set(0, seatTopY - 0.018, benchCenterZ);
  benchMesh.visible = false;
  const legGeo = new T.BoxGeometry(0.036, seatTopY - 0.036, 0.036);
  for (const [lx, lz] of [[-0.15, -0.13], [0.15, -0.13], [-0.15, 0.13], [0.15, 0.13]] as const) {
    const leg = new T.Mesh(legGeo, benchMat);
    leg.position.set(lx, -0.018 - (seatTopY - 0.036) * 0.5, lz);
    benchMesh.add(leg);
  }
  if (outfit === 'pleats' || outfit === 'overcoat') group.add(benchMesh);
  const clothOptIn = typeof location !== 'undefined' && new URLSearchParams(location.search).get('cloth') === '1';
  const dressed: DressedGarmentHandle | undefined = hangGarment
    ? dressPerson(hangGarment, {
        hangLineY: outfit === 'overcoat' ? 0.92 : 1.04,
        underMeshes: [trousersMesh],
        colliders: legCaps,
        outerColliders: handCaps,
        seat: seatCollider,
        clearance: outfit === 'overcoat' ? (isPhone ? 0.044 : 0.022) : (isPhone ? 0.026 : 0.014),
        minFrontHalfGap: 0.036,
        bandHalfHeight: outfit === 'overcoat' ? (isPhone ? 0.085 : 0.055) : (isPhone ? 0.068 : 0.055),
        coneCos: isPhone ? 0.84 : 0.88,
        followStiffness: outfit === 'overcoat' ? 0.08 : 0.10,
        stiffness: 0.88,
        bendStiffness: outfit === 'overcoat' ? 0.12 : 0.18,
        gravity: 9.81,
        gravityScale: 0.85,
        iterations: 2,
        // High's fine pleats sag below their skinned hem, where a runner's heels kick up.
        legsToHem: outfit === 'pleats' && !isPhone,
      })
    : clothOptIn && jerseyMesh
      ? dressPerson(jerseyMesh, {
          hangLineY: 1.09,
          blendHeight: 0.08,
          underMeshes: [trousersMesh],
          colliders: allCaps,
          clearance: 0.01,
          bandHalfHeight: 0.055,
          coneCos: 0.88,
        })
      : undefined;
  const hair = moving.find((p) => p.mesh.name === 'Chestnut waves')?.mesh.geometry.attributes.position;
  const rest = hair?.array.slice() ?? null;
  const mixer = new T.AnimationMixer(rig.root);
  let mode = '',
    elapsed = 0;
  let path: ReturnType<typeof createRouteLocomotion> | undefined;
  function play(key: string, seconds: number, pose: Pose, wind = 0) {
    let switched = false;
    if (key !== mode || (key === 'Turn' && (seconds < elapsed || path?.report().done))) {
      switched = true;
      path?.dispose();
      path = undefined;
      mixer.stopAllAction();
      actor.position.set(0, 0, 0);
      actor.quaternion.identity();
      for (const name of HUMANOID_BONES) {
        rig.bones[name].position.copy(dims.offsets[name]);
        rig.bones[name].quaternion.identity();
      }
      elapsed = 0;
      mode = key;
      if (!dressed) garment?.lift(mode === 'Raised');
      if (mode === 'Turn') {
        path = createRouteLocomotion(
          actor,
          rig,
          { dims, clips: motion, parts: [], name: 'Study', ground: [] },
          {
            points: [
              { x: 0, z: 0 },
              { x: 0, z: 0.95 },
              { x: 0.34, z: 1.95 },
              { x: 1.5, z: 2.22 },
              { x: 2.3, z: 2.2 },
            ],
            heightAt: () => 0,
          },
        );
      } else if (mode === 'Rest' || mode === 'Raised' || mode === 'Forward') {
        const spread = id ? posture[id][4] * T.MathUtils.DEG2RAD : 0.106;
        rig.bones.upperArmL.rotation.z = spread;
        rig.bones.upperArmR.rotation.z = -spread;
        if (id) {
          rig.bones.lowerArmL.rotation.x = -posture[id][5] * T.MathUtils.DEG2RAD;
          rig.bones.lowerArmR.rotation.x = -posture[id][6] * T.MathUtils.DEG2RAD;
        }
        // Lift the shoulder girdle with the arm. The initial offsets
        // above are restored whenever we return to the resting pose.
        if (mode === 'Raised' || mode === 'Forward') {
          const raised = mode === 'Raised';
          const arm = rig.bones.upperArmL;
          arm.position.x += raised ? -0.004 : 0.014;
          arm.position.y += raised ? 0.057 : 0.009;
          arm.position.z += raised ? 0 : 0.027;
          arm.rotation.set(raised ? -0.08 : -1.42, 0, raised ? 2.18 : 0.1);
          rig.bones.lowerArmL.rotation.x = -0.16;
        }
        if (hold) {
          rig.bones.upperArmL.rotation.z = 0.24;
          rig.bones.upperArmL.rotation.x = -0.23;
          rig.bones.lowerArmL.rotation.x = -1.34;
        }
        rig.bones.thighL.rotation.z = 0.016;
        rig.bones.thighR.rotation.z = -0.016;
      } else if (mode === 'Sit' || mode === 'Stop' || mode === 'Climb') {
        // Pose driven explicitly in the frame update below.
      } else mixer.clipAction(motion.find((c) => c.name === mode)!).play();
    }
    const prevElapsed = elapsed;
    if (path) {
      const dt = seconds - elapsed;
      path.update(dt > path.report().duration ? dt % path.report().duration : dt);
      actor.position.set(0, 0, 0);
    } else if (mode === 'Stop') {
      // Decelerating stride coming to a balanced two-foot stop (cloth swings forward with inertia!).
      const phase = Math.max(0, 1 - seconds / 1.1);
      const env = phase * phase;
      const step = Math.sin(seconds * 6.5) * env;
      const restY = dims.offsets.hips.y;
      rig.bones.hips.position.set(0, restY - 0.025 * Math.abs(step), 0);
      rig.bones.hips.rotation.set(0, step * 0.14, 0);
      rig.bones.spine.rotation.set(0.08 * env, -step * 0.08, 0);
      rig.bones.chest.rotation.set(0.03 * env, -step * 0.08, 0);
      rig.bones.thighL.rotation.set(-0.46 * step, 0, 0.025);
      rig.bones.thighR.rotation.set(0.46 * step, 0, -0.025);
      rig.bones.shinL.rotation.set(Math.max(0, 0.55 * step) + 0.04, 0, 0);
      rig.bones.shinR.rotation.set(Math.max(0, -0.55 * step) + 0.04, 0, 0);
      rig.bones.upperArmL.rotation.set(0.32 * step, 0, 0.14);
      rig.bones.upperArmR.rotation.set(-0.32 * step, 0, -0.14);
      rig.bones.lowerArmL.rotation.set(-0.22 * env - 0.10, 0, 0);
      rig.bones.lowerArmR.rotation.set(-0.22 * env - 0.10, 0, 0);
    } else if (mode === 'Climb') {
      // Climbing 3 steps (`0.18 m` rise per step): alternating high knee lift + forward lean.
      const rate = 1.6;
      const u = seconds * rate;
      const sIdx = Math.min(2.999, Math.max(0, u));
      const p = sIdx * Math.PI;
      const liftL = Math.max(0, Math.sin(p));
      const liftR = Math.max(0, -Math.sin(p));
      const restY = dims.offsets.hips.y;
      rig.bones.hips.position.set(0, restY + sIdx * 0.18 - 0.04 * (1 - Math.abs(Math.sin(p))), 0);
      rig.bones.hips.rotation.set(0, Math.sin(p) * 0.08, Math.sin(p) * 0.04);
      rig.bones.spine.rotation.set(0.18, -Math.sin(p) * 0.05, 0);
      rig.bones.chest.rotation.set(0.06, -Math.sin(p) * 0.04, 0);
      rig.bones.thighL.rotation.set(-0.98 * liftL + 0.18 * liftR, 0, 0.05);
      rig.bones.thighR.rotation.set(-0.98 * liftR + 0.18 * liftL, 0, -0.05);
      rig.bones.shinL.rotation.set(1.18 * liftL + 0.12, 0, 0);
      rig.bones.shinR.rotation.set(1.18 * liftR + 0.12, 0, 0);
      rig.bones.footL.rotation.set(-0.20 * liftL, 0, 0);
      rig.bones.footR.rotation.set(-0.20 * liftR, 0, 0);
      rig.bones.upperArmL.rotation.set(-0.42 * liftR + 0.25 * liftL, 0, 0.18);
      rig.bones.upperArmR.rotation.set(-0.42 * liftL + 0.25 * liftR, 0, -0.18);
      rig.bones.lowerArmL.rotation.set(-0.48, 0, 0);
      rig.bones.lowerArmR.rotation.set(-0.48, 0, 0);
    } else if (mode === 'Sit') {
      // Natural sit cycle:
      // 0.00–0.30 s standing | 0.30–1.30 s sitting down (1.0 s) | 1.30–3.30 s settled (2.0 s)
      // 3.30–4.30 s standing up (1.0 s) | 4.30–5.30 s standing settled.
      let u = 0;
      if (seconds <= 0.30) u = 0;
      else if (seconds <= 1.30) u = (seconds - 0.30) / 1.0;
      else if (seconds <= 3.30) u = 1;
      else if (seconds <= 4.30) u = 1 - (seconds - 3.30) / 1.0;
      else u = 0;
      const s = u * u * (3 - 2 * u);
      const restY = dims.offsets.hips.y;
      rig.bones.hips.position.set(0, lerp(restY, restY - 0.36, s), lerp(0, seatedHipZ, s));
      rig.bones.hips.rotation.set(0, 0, 0);
      rig.bones.spine.rotation.set(lerp(0, 0.09, s), 0, 0);
      rig.bones.chest.rotation.set(lerp(0, -0.04, s), 0, 0);
      rig.bones.thighL.rotation.set(lerp(0, -1.46, s), 0, lerp(0.016, 0.08, s));
      rig.bones.thighR.rotation.set(lerp(0, -1.46, s), 0, lerp(-0.016, -0.08, s));
      rig.bones.shinL.rotation.set(lerp(0, 1.48, s), 0, 0);
      rig.bones.shinR.rotation.set(lerp(0, 1.48, s), 0, 0);
      rig.bones.footL.rotation.set(lerp(0, -0.05, s), 0, 0);
      rig.bones.footR.rotation.set(lerp(0, -0.05, s), 0, 0);
      rig.bones.upperArmL.rotation.set(lerp(0, -0.35, s), 0, 0.18);
      rig.bones.upperArmR.rotation.set(lerp(0, -0.35, s), 0, -0.18);
      rig.bones.lowerArmL.rotation.set(lerp(0, -0.78, s), 0, 0);
      rig.bones.lowerArmR.rotation.set(lerp(0, -0.78, s), 0, 0);
    } else mixer.setTime(seconds);
    benchMesh.visible = mode === 'Sit' && (outfit === 'pleats' || outfit === 'overcoat');
    elapsed = seconds;
    group.updateMatrixWorld(true);
    skeleton.update();
    if (skeleton.boneTexture) skeleton.boneTexture.needsUpdate = true;
    if (dressed) {
      const stepDt = switched || seconds < prevElapsed ? 0 : Math.min(0.05, Math.max(0, seconds - prevElapsed));
      if (switched || seconds < prevElapsed) {
        // Restore bind pose before resetting dressed cloth, then apply shoulder lift cleanly on top.
        garment?.lift(false);
        dressed.reset();
        garment?.lift(mode === 'Raised');
      }
      if (mode !== 'Rest' && mode !== 'Raised' && mode !== 'Forward') {
        dressed.step(stepDt, { x: wind * 4.2, y: 0, z: -wind * 0.6 });
      }
    }
    for (const p of moving) p.pose({ ...pose, turn: 0 });
    if (rest && hair) {
      const gaitSwing =
        mode === 'Rest' || garment ? 0 : Math.sin(seconds * (mode === 'Run' ? 10 : 6.28)) * (mode === 'Idle' ? 0.001 : 0.009);
      const w = Math.max(0, Math.min(1, wind));
      for (let i = 0; i < hair.count; i++) {
        const rx = rest[i * 3];
        const ry = rest[i * 3 + 1];
        const rz = rest[i * 3 + 2];
        const t = 1 - smooth(ry, -0.14, 0.02);
        const flex = t * t;
        // Traveling gust wave anchored strictly at the scalp root (t = 0) so hair never detaches.
        const phase = seconds * 3.1 + rx * 14.0 + rz * 9.0;
        const breezeX = w * (0.042 + 0.024 * Math.sin(phase) + 0.011 * Math.sin(seconds * 6.9 + ry * 24.0));
        const breezeZ = w * (-0.018 + 0.014 * Math.cos(phase * 0.85));
        hair.setXYZ(i, rx + flex * (gaitSwing + breezeX), ry + flex * w * 0.008 * Math.abs(Math.sin(phase)), rz + flex * breezeZ);
      }
      hair.needsUpdate = true;
    }
  }
  function focus(shoe: boolean) {
    const bone = shoe ? rig.bones.footL : rig.bones.handL;
    return bone.getWorldPosition(new T.Vector3());
  }
  function handPoint() {
    return wrist.localToWorld((grip?.centre.clone() ?? bindWrist.clone()).sub(bindWrist));
  }
  function hipWorldY() {
    return rig.bones.hips.getWorldPosition(new T.Vector3()).y;
  }
  function measureCloth() {
    if (!dressed) return null;
    return { ...dressed.measureClearance(), ...dressed.stats };
  }
  return { group, play, focus, handPoint, hipWorldY, measureCloth };
}
