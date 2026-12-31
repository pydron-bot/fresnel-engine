import type { Design, Parts } from './parcel';
import type { Point } from './layout';

// A use keeps the construction system and its controls, adding the machinery,
// public entrance or waterfront fittings which belong to that particular job.
export const uses = {
  office: ['Office tower', { kind: 'tower', floors: 28, setbacks: 0, glass: 0.6 }],
  department: [
    'Department store',
    { kind: 'hotel', floors: 4, width: 31, depth: 21, bays: 10, sign: 'ARCADE', palette: 3 },
  ],
  hospital: [
    'Hospital',
    { kind: 'hotel', floors: 6, width: 35, depth: 20, bays: 11, sign: 'HOSPITAL', palette: 0 },
  ],
  police: ['Police station', { kind: 'hotel', floors: 3, width: 18, sign: 'POLICE', palette: 5 }],
  fire: ['Fire station', { kind: 'shop', width: 14, floors: 2, bays: 4, sign: 'FIRE', palette: 1 }],
  station: ['Station hall', { kind: 'shop', width: 14, depth: 13, sign: 'CENTRAL', palette: 3 }],
  hall: ['Town hall', { kind: 'hotel', floors: 3, sign: 'TOWN HALL', palette: 3 }],
  repair: ['Repair garage', { kind: 'shop', width: 13, sign: 'REPAIRS', palette: 2 }],
  boat: ['Boathouse', { kind: 'cabin', width: 11, depth: 12, floors: 1, pitch: 2.5 }],
  warehouse: ['Warehouse', { kind: 'factory', chimneys: 1, tanks: 0, docks: 5, yard: 3 }],
  workshop: ['Workshop', { kind: 'shop', width: 13, sign: 'WORKSHOP', palette: 0 }],
  mill: ['Brick mill', { kind: 'factory', chimneys: 2, tanks: 0, docks: 2, yard: 0 }],
  power: ['Power station', { kind: 'factory', chimneys: 2, tanks: 1, yard: 1 }],
  refinery: ['Refinery', { kind: 'factory', tanks: 3, chimneys: 2, docks: 1, yard: 0 }],
  silos: ['Grain silos', { kind: 'factory', tanks: 3, chimneys: 1, docks: 2, yard: 1 }],
  yard: ['Container yard', { kind: 'factory', tanks: 0, yard: 8, docks: 5 }],
  cement: ['Cement works', { kind: 'factory', tanks: 2, chimneys: 1, docks: 3 }],
  cold: ['Cold store', { kind: 'factory', tanks: 0, chimneys: 1, docks: 4, yard: 2 }],
} as const satisfies Record<string, readonly [string, Partial<Omit<Design, 'use'>>]>;
export type Use = keyof typeof uses;
export const useKeys = Object.keys(uses) as Use[];
export function useRecipe(use: Use) {
  return { ...uses[use][1], use };
}

// Build the large identifying shapes first so that distant levels keep their silhouette.
export function fittings(m: Parts, r: Design, use: Use) {
  const a = r.width / 2,
    z = r.depth / 2 + (r.kind === 'factory' ? r.hall : 0),
    h = r.storey * r.floors;
  const dark = 0x233742,
    ivory = 0xf5edda,
    metal = 0x809398,
    orange = 0xe49735,
    red = 0xb83120,
    glass = 0x457986;
  const block = m.block.bind(m),
    panel = m.panel.bind(m);
  const fine = m.level === 0,
    far = m.level === 2;
  function column(x: number, y: number, b: number, height: number, radius: number, color: number) {
    const n = fine ? 16 : far ? 5 : 9;
    const at = (i: number, v: number): Point => [
      x + radius * Math.sin((2 * Math.PI * i) / n),
      v,
      b + radius * Math.cos((2 * Math.PI * i) / n),
    ];
    for (let i = 0; i < n; i++) {
      m.face(color, [at(i, y), at(i + 1, y), at(i + 1, y + height), at(i, y + height)]);
      m.face(metal, [at(i, y + height), at(i + 1, y + height), [x, y + height + 0.15, b]]);
    }
  }
  if (use === 'office') {
    block(dark, 0, h + 1, 0, a * 0.8, 2, a * 0.72);
    for (let i = -2; i <= 2; i++) block(metal, i * 1.15, h + 2.4, 0, 0.7, 0.9, 4);
    if (!far)
      for (let i = -4; i <= 4; i++)
        block(ivory, i * a * 0.23, (r.storey * r.base) / 2, z + 0.17, 0.24, r.storey * r.base, 0.36);
  } else if (use === 'department') {
    block(dark, 0, 3.35, z + 1, 2 * a, 0.4, 2.5);
    for (let i = 0; i <= r.bays; i++) {
      const x = -a + (i * r.width) / r.bays;
      block(orange, x, h / 2, z + 0.31, 0.16, h, 0.38);
      if (!far) block(ivory, x, 1.6, z + 2, 0.19, 3.2, 0.19);
    }
  } else if (use === 'hospital') {
    const size = Math.min(a, z) * 0.78;
    block(dark, 0, h + 0.6, 0, size * 2, 0.4, size * 2);
    for (const side of [-1, 1]) block(ivory, side * size * 0.25, h + 0.84, 0, size * 0.12, 0.1, size);
    block(ivory, 0, h + 0.85, 0, size * 0.5, 0.1, size * 0.12);
    block(glass, -a * 0.72, h / 2, z + 0.37, 3, h + 0.5, 1.2);
    for (const d of [true, false]) block(0x52ddad, -a * 0.72, h - 2, z + 1, d ? 2 : 0.62, d ? 0.62 : 2, 0.13);
  } else if (use === 'police') {
    block(0x244586, 0, 3.25, z + 0.7, r.width, 0.34, 1.65);
    for (const s of [-1, 1]) {
      block(0x4677dd, a * 0.79 * s, 3.61, z + 1.37, 0.34, 0.44, 0.34);
      column(a * 0.62 * s, h, 0, 5 + s, 0.09, metal);
      for (let j = 1; j <= 3; j++) block(metal, a * 0.62 * s, h + 2 + s + j * 0.8, 0, 1.8, 0.07, 0.08);
    }
  } else if (use === 'hall' || use === 'station') {
    const y = use === 'hall' ? h : 2 * r.storey,
      span = a * 0.72;
    m.face(ivory, [
      [-span, y, z + 2],
      [span, y, z + 2],
      [0, y + 2.6, z + 2],
    ]);
    block(metal, 0, y - 0.15, z + 0.9, span * 2, 0.38, 2.3);
    for (let i = 0; i < 6; i++)
      column(span * (i / 2.5 - 1), 0, z + 1.67, y - 0.3, 0.22, use === 'hall' ? ivory : dark);
    if (use === 'station')
      for (let i = 0; i < 12; i++) {
        const at = (k: number, b: number): Point => [
          a * Math.cos((k * Math.PI) / 12),
          h + 3 * Math.sin((k * Math.PI) / 12),
          b,
        ];
        m.face(i % 2 ? glass : metal, [at(i, z), at(i + 1, z), at(i + 1, -z), at(i, -z)]);
        m.face(glass, [at(i, z), at(i + 1, z), [0, h, z]]);
      }
    panel(orange, -0.62, y + 0.49, 0.62, y + 1.73, z + 2.03);
    panel(dark, -0.05, y + 1.05, 0.06, y + 1.57, z + 2.05);
    panel(dark, 0, y + 1.05, 0.45, y + 1.16, z + 2.05);
  } else if (use === 'fire' || use === 'repair' || use === 'workshop') {
    const paint = use === 'fire' ? red : use === 'repair' ? orange : glass;
    const count = Math.max(1, Math.floor(r.width / 4.3)),
      pitch = r.width / count;
    for (let i = 0; i < count; i++) {
      const x = -a + (i + 0.5) * pitch,
        t = 3.05;
      block(paint, x, t / 2, z + 0.28, pitch - 0.22, t, 0.62);
      panel(metal, x - pitch * 0.4, 0.05, x + pitch * 0.4, t - 0.27, z + 0.61);
      if (!far)
        for (let j = 1; j < 12; j++)
          panel(
            j === 8 ? dark : ivory,
            x - pitch * 0.4,
            j * 0.22,
            x + pitch * 0.4,
            j * 0.22 + (j === 8 ? 0.22 : 0.027),
            z + 0.62,
          );
    }
    if (use === 'fire') {
      block(red, a - 1, h * 0.72, -z + 1, 2.3, h * 1.44, 2.3);
      block(dark, a - 1, h * 1.44, -z + 1, 2.5, 0.35, 2.5);
    }
    if (use === 'workshop') for (let j = -1; j <= 1; j++) column(j * 1.5, h - 0.4, 0, 2, 0.36, metal);
    if (use === 'repair') for (const s of [-1, 1]) block(orange, a * s, 0.8, z + 1.37, 0.23, 1.6, 0.23);
  } else if (use === 'boat') {
    for (const s of [-1, 1]) {
      block(0x885f44, s * (a - 0.85), 0.02, z + 2.5, 1.7, 0.3, 6);
      for (let j = 1; j <= 5; j += 2) column(s * (a - 0.42), -1.8, z + j, 2.5, 0.15, dark);
      if (fine)
        for (let j = 0; j < 21; j++) block(0xbd9155, s * (a - 0.85), 0.18, z + j * 0.25, 1.7, 0.05, 0.22);
    }
  } else {
    const top = r.storey * 2.6 + r.pitch;
    if (use === 'yard' || use === 'warehouse') {
      const span = a * 0.84;
      for (const s of [-1, 1]) block(orange, s * span, 5, z + 6, 0.51, 10, 0.52);
      block(orange, 0, 10, z + 6, span * 2 + 2, 0.78, 0.82);
      if (use === 'yard') {
        block(dark, 0, 9.41, z + 6, 3, 0.63, 1.5);
        block(0x36778d, 0, 5.6, z + 6, 6, 2.5, 2.4);
        for (const s of [-1, 1]) block(dark, s * 2.6, 7.95, z + 6, 0.08, 3, 0.08);
      } else block(metal, 0, 4.3, z + 2, r.width, 0.25, 4);
    } else if (use === 'cold') {
      block(ivory, 0, 6.5, z + 0.25, r.width, 2, 0.5);
      for (let i = -2; i <= 2; i++) {
        block(ivory, i * 3.25, top + 0.55, 1, 2.9, 2, 3);
        column(i * 3.25, top + 1.5, 1, 0.18, 1, dark);
      }
    } else if (use === 'mill' || use === 'power') {
      for (const s of [-1, 1]) {
        column(
          s * a * 0.83,
          0,
          z + 2,
          use === 'power' ? 18 : 13,
          use === 'power' ? 2.2 : 1,
          use === 'power' ? metal : 0x984733,
        );
        if (use === 'power')
          for (let i = 0; i < 3; i++) column(s * a * 0.83, 14 + i * 1.3, z + 2, 0.74, 2.23, red);
      }
    } else {
      const n = use === 'silos' ? 5 : use === 'cement' ? 3 : 4;
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * 3.65,
          y = use === 'refinery' ? 12 + 4 * (i % 2) : 14;
        column(x, 0, z + 5, y, use === 'refinery' ? 0.89 : 1.7, use === 'cement' ? 0xb1ada3 : ivory);
        if (!far)
          for (let j = 0; j < 3; j++)
            column(
              x,
              y - 1 - j * 3,
              z + 5,
              0.18,
              use === 'refinery' ? 1 : 1.75,
              use === 'silos' ? glass : orange,
            );
      }
      block(metal, 0, 14.5, z + 5, n * 3.65, 0.46, 0.73);
      if (use === 'cement')
        for (let i = 0; i < 19; i++) block(dark, i * 0.64, 14 - i * 0.52, z + 5, 1, 0.55, 1.3);
    }
  }
}
