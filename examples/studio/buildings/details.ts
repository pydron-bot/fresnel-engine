import { Parts, outline, type Parcel, type Face } from '../../../src/experimental/buildings/parcel';
import { balconyGroups } from '../../../src/experimental/buildings/metric';
import { sample } from '../../../src/experimental/buildings/layout';
import { buildingBudgets } from '../../../src/experimental/buildings/surface';

const graphite = 0x26333b,
  brass = 0xbc8b4a,
  alloy = 0x84959c;
export function detailed(kind: string) {
  return ['shop', 'factory', 'apartments', 'tower'].includes(kind);
}

// Keep full junctions together, even on the largest legal building. These are
// details on portable models only. They do not alter the street's collision plan.
export function closeFaces(p: Parcel) {
  const r = p.recipe,
    { width: w, depth: d, kind, storey: s } = r,
    h = s * r.floors;
  const extra: Face[] = [];
  let left = buildingBudgets[0] - p.counts[0];
  function group(build: (m: Parts) => void) {
    const m = new Parts(0);
    build(m);
    const cost = m.faces.reduce((n, f) => n + f.p.length - 2, 0);
    if (cost > left) return;
    left -= cost;
    extra.push(...m.faces);
  }
  const shop = kind === 'shop',
    works = kind === 'factory',
    tower = kind === 'tower';
  const z = d / 2 + (works ? r.hall : 0);
  // A dark return, threshold, glazed inner doors and a lit transom give the doorway a back.
  const length = shop ? p.facades[0].width : w;
  const pitch = length / p.facades[0].bays;
  const x = tower ? 0 : -w / 2 + pitch * ((works ? 0 : Math.floor(p.facades[0].bays / 2)) + 0.5);
  const width = tower ? 4 : shop ? 1.1 : 1.3,
    height = tower ? Math.min(4.6, r.base * s - 0.15) : shop ? 2.23 : 2.36;
  group((m) => {
    const depth = tower ? 1.22 : 0.38;
    m.block(graphite, x, 0.025, z + 0.07, width + 0.13, 0.05, 0.45);
    m.block(0x172536, x, height / 2, z - depth, width, height, 0.05);
    m.block(0x506674, x, height * 0.55, z - depth + 0.034, width * 0.89, height * 0.76, 0.02);
    m.block(0x9d7448, x, 0.17, z - depth + 0.06, width, 0.24, 0.045);
    m.block(0xffce86, x, height - 0.14, z - depth + 0.06, width * 0.96, 0.17, 0.04);
    m.block(graphite, x, height - 0.36, z - depth + 0.08, width, 0.085, 0.07);
    m.block(0x66594d, x, height - 0.08, z - depth / 2, width, 0.15, depth);
    for (const sign of [-1, 1]) {
      m.block(0x54463d, x + sign * (width / 2 - 0.035), height / 2, z - depth / 2, 0.069, height, depth);
      m.block(brass, x + sign * width * 0.45, height / 2, z - depth + 0.09, 0.043, height, 0.056);
      if (tower || sign > 0)
        m.block(0xf2ca8c, x + (tower ? 0.1 * sign : width * 0.29), 1.01, z - depth + 0.14, 0.038, 0.54, 0.08);
    }
    if (tower) {
      for (const a of [-1, 0, 1]) m.block(brass, x + a, height / 2, z - depth + 0.1, 0.09, height, 0.1);
      for (let i = -2; i <= 2; i++) m.block(0xffe4ac, i * 2, height + 0.037, z + 2.45, 0.47, 0.05, 0.24);
    } else {
      m.block(0x2c3943, x + width / 2 + 0.22, 1.39, z + 0.071, 0.18, 0.34, 0.09);
      for (let i = 0; i < 3; i++)
        m.block(brass, x + width / 2 + 0.22, 1.49 - 0.084 * i, z + 0.122, 0.1, 0.032, 0.02);
    }
  });
  // The stone course turns down to meet the plot, including the shop's return.
  group((m) => {
    for (const { min, max } of p.floors)
      m.block(
        0x58534d,
        (min[0] + max[0]) / 2,
        -0.103,
        (min[2] + max[2]) / 2,
        max[0] - min[0] + 0.085,
        0.2,
        max[2] - min[2] + 0.085,
      );
    for (const [a, b] of [
      [-w / 2, x - width / 2 - 0.08],
      [x + width / 2 + 0.08, -w / 2 + length],
    ]) {
      if (b - a < 0.1) continue;
      m.block(tower ? graphite : 0x524f49, (a + b) / 2, 0.09, z + 0.065, b - a, 0.18, 0.15);
      m.block(tower ? alloy : 0xa59e90, (a + b) / 2, 0.196, z + 0.076, b - a, 0.045, 0.17);
    }
  });
  if (works) {
    group((m) => {
      const roof = s * 2.6;
      for (let i = 0; i < r.bays; i++) {
        const a = w / r.bays,
          b = -w / 2 + a * i;
        m.block(
          0x263a40,
          b + (r.spacing ? a * 0.5 + 1.65 : 0.83 * a),
          roof + r.pitch + 0.035,
          r.hall,
          0.19,
          0.105,
          d + 0.24,
        );
        m.block(0x374957, b + 0.12, roof + 0.035, r.hall, 0.21, 0.08, d);
      }
      for (let i = 1; i <= r.docks; i++) {
        const u = -w / 2 + (i + 0.5) * pitch;
        m.block(0xffeda7, u, 5.16, z + 1.69, 1.63, 0.086, 0.23);
        for (const side of [-1, 1]) {
          m.block(graphite, u + side * 2.17, 3.15, z + 0.075, 0.22, 4.23, 0.25);
          m.block(0x9c9885, u + side * 2.14, 3.15, z + 0.21, 0.053, 4.08, 0.05);
          m.block(graphite, u + side * 1.7, 0.47, z + 3.03, 0.35, 0.66, 0.11);
          m.block(0xebca86, u + side * 1.7, 0.47, z + 3.09, 0.18, 0.11, 0.022);
        }
      }
      for (let i = 0; i < r.yard; i++) {
        const u = -w / 2 + ((i + 0.5) * w) / 8,
          v = z + 10 + sample(i, r.seed) * 3;
        for (const sign of [-1, 1]) {
          m.block(graphite, u, 1.2, v + sign * 2.9, 2.59, 2.36, 0.04);
          for (const dx of [-0.92, -0.38, 0.38, 0.92])
            m.block(alloy, u + dx, 1.2, v + sign * 2.95, 0.06, 2.18, 0.07);
          for (const y of [0.11, 2.29]) m.block(0x596973, u, y, v + sign * 2.96, 2.6, 0.1, 0.08);
        }
      }
    });
  } else {
    const top = tower ? h : shop ? h : h + 0.4;
    group((m) => {
      const path = shop ? outline(r).path : undefined;
      const setback = tower ? 1.4 + 1.5 * r.setbacks : 0;
      const a = w / 2 - setback,
        b = d / 2 - setback;
      const rim = path ?? [
        [-a, b],
        [a, b],
        [a, -b],
        [-a, -b],
      ];
      for (const [i, [u, v]] of rim.entries()) {
        const [l, t] = rim[(i + 1) % rim.length],
          span = Math.hypot(l - u, t - v);
        const rise = shop ? 0.36 : 0.48;
        m.block(
          0x47555c,
          (l + u) / 2,
          top + rise / 2,
          (t + v) / 2,
          Math.abs(l - u) + 0.14,
          rise,
          Math.abs(t - v) + 0.14,
        );
        m.block(
          shop ? 0xe4d9c6 : alloy,
          (l + u) / 2,
          top + rise,
          (t + v) / 2,
          Math.abs(l - u) + 0.22,
          0.075,
          Math.abs(t - v) + 0.22,
        );
        for (let j = 1; j < span / 2; j++)
          m.block(
            graphite,
            u + (2 * j * (l - u)) / span,
            top + rise + 0.04,
            v + (2 * j * (t - v)) / span,
            u === l ? 0.23 : 0.036,
            0.02,
            u === l ? 0.036 : 0.23,
          );
      }
      if (shop) {
        const u = -w * (0.16 + sample(r.seed, 561) * 0.14),
          v = -d * (0.06 + sample(r.seed, 513) * 0.23);
        m.block(graphite, u, h + 0.055, v, 1.95, 0.11, 1.43);
        m.block(0xa49e91, u, h + 0.38, v, 1.66, 0.6, 1.21);
        for (let i = 0; i < 5; i++) m.block(graphite, u, h + 0.2 + 0.09 * i, v + 0.611, 1.42, 0.044, 0.03);
        m.block(0x60696d, u, h + 0.26, v + d * 0.26, 0.33, 0.42, d * 0.51);
        m.block(graphite, u, h + 0.24, v + d * 0.5, 0.6, 0.54, 0.6);
        m.block(alloy, u, h + 0.55, v + d * 0.5, 0.73, 0.09, 0.73);
        m.block(alloy, u, h + 0.7, v, 1.72, 0.066, 1.32);
      } else {
        const y = h + (tower ? 3.2 : 0.2);
        for (let i = 0; i < r.machines; i++) {
          const u = (i - (r.machines - 1) / 2) * (tower ? 2.3 : 2.28),
            v = tower ? 0 : -1;
          m.block(graphite, u, y + 1.63, v, 1.6, 0.16, 1.67);
          for (let l = -4; l <= 4; l++) m.block(alloy, u + l * 0.16, y + 1.73, v, 0.061, 0.052, 1.49);
        }
        const run = Math.min(0.67 * a, 6);
        if (!r.machines) return;
        const end = tower ? 2.86 : 0.09;
        const elbow = Math.max(end + 0.56, b * 0.69);
        const inlet = tower ? Math.min(run - 0.56, a * 0.39) : (r.machines - 1) * 1.14;
        for (const sign of inlet ? [-1, 1] : [1]) {
          const u = inlet * sign;
          m.block(graphite, u, top + 0.4, end, 0.66, 0.74, 0.52);
          m.block(alloy, u, top + 0.32, (elbow + end) / 2, 0.39, 0.41, elbow - end);
          m.block(0x51616b, u, top + 0.32, elbow, 0.51, 0.53, 0.53);
          for (let j = end + 0.56; j < elbow - 0.2; j += 0.91)
            m.block(graphite, u, top + 0.32, j, 0.42, 0.44, 0.06);
        }
        for (const dz of [-0.29, 0.29]) {
          m.block(0x697a82, 0, top + 0.21, elbow + dz, (inlet + 0.38) * 2, 0.25, 0.37);
          for (const sign of [-1, 1])
            m.block(graphite, sign * (inlet + 0.31), top + 0.15, elbow + dz, 0.17, 0.3, 0.43);
        }
      }
    });
  }
  // Window boxes follow the seed and the accessible balconies. Keep each
  // planting together if a very tall block runs out of close-up geometry.
  if (shop || kind === 'apartments') {
    for (let floor = 1; floor < r.floors; floor++) {
      for (const side of [-1, 1]) {
        const seed = r.seed + floor * 53 + side * 11;
        if (sample(seed, 4) < 0.42) continue;
        if (shop && side > 0 && p.facades[0].bays === 1) continue;
        const u = shop
          ? -w / 2 + pitch * (side < 0 ? 0.5 : p.facades[0].bays - 0.5)
          : side * w * (r.spacing ? 0.5 - 0.5 / balconyGroups(w) : 0.32);
        const v = shop ? z + 0.24 : z + 1.57;
        const y = floor * s + (shop ? 0.73 : 0.87);
        const size = r.spacing ? 1.35 : Math.min(1.46, pitch * 0.43);
        group((m) => {
          m.block(0xad694d, u, y, v, size, 0.235, 0.31);
          m.block(0x734536, u, y + 0.13, v, size + 0.065, 0.06, 0.35);
          for (let k = 0; k < 9; k++) {
            const a = u + size * (k / 10 - 0.4);
            const leaf = sample(seed, k + 21);
            m.block(
              [0x486139, 0x65804c, 0x364833][k % 3],
              a,
              y + 0.18,
              v + leaf * 0.12,
              0.19,
              0.09 + leaf * 0.25,
              0.22,
            );
            if (leaf > 0.38)
              m.block(side === 1 ? 0xf1ca7c : 0xd77562, a, y + 0.23 + 0.14 * leaf, v + 0.18, 0.091, 0.084, 0.1);
          }
        });
      }
    }
  }
  // Profile strips, sills and paired mullions inside the existing 15 cm rebates.
  for (const f of p.levels[0]) {
    if (!f.pane || f.tile !== 0) continue;
    const [u, y, v] = f.p[0],
      [a, b] = f.pane;
    group((m) => {
      m.block(tower ? alloy : 0xc5bca9, u + a / 2, y - 0.031, v + 0.16, a + 0.12, 0.081, 0.25);
      const tint = tower || works ? graphite : 0xc4c4b9;
      const count = works ? Math.max(2, Math.round(a / 1.18)) : tower ? 1 : 2;
      for (let j = 0; j <= count; j++) m.block(tint, u + (j * a) / count, y + b / 2, v + 0.07, 0.048, b, 0.085);
      m.block(tint, u + a / 2, y + b * (shop ? 0.59 : 0.56), v + 0.05, a, 0.056, 0.07);
      if (shop && y < 1) m.block(graphite, u + a / 2, y + 0.02, v + 0.1, a, 0.13, 0.18);
    });
  }
  return [...p.levels[0], ...extra];
}
