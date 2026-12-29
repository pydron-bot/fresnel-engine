import * as T from 'three/webgpu';
import { Paper, sheet, shadow, gold, wine, type P } from './paper';

export function rollCall() {
  const g = new Paper(),
    dark = 0x452627;
  // Pages curl from a single binding into a splayed foot.
  const page = (p: number, x: number, t: number, lift = 0): P => [
    x + 0.13 * Math.sin(Math.PI * t) - p * 0.22 * t,
    1.34 - 1.31 * t,
    0.35 * t * t - p * 0.62 * t + lift,
  ];
  for (let i = 0; i < 9; i++) {
    const front = i === 0;
    for (let j = 0; j < 10; j++) {
      const pt = (s: number, t: number) => page(i / 8, s * (0.48 + 0.1 * t), t);
      g.face(
        front ? sheet : i % 2 ? shadow : 0xd7b383,
        pt(-1, j / 10),
        pt(-1, (j + 1) / 10),
        pt(1, (j + 1) / 10),
        pt(1, j / 10),
      );
    }
  }
  for (let i = 0; i < 12; i++) {
    const t = 0.12 + 0.071 * i;
    g.face(
      0xa08867,
      page(0, -0.48, t, 0.004),
      page(0, 0.48, t, 0.004),
      page(0, 0.48, t + 0.006, 0.004),
      page(0, -0.48, t + 0.006, 0.004),
    );
    if (i === 11) continue;
    for (let j = 0; j < 5; j++) {
      const pos = page(0, -0.28 + j * 0.15, t + 0.039, 0.01);
      g.ring(dark, pos, 0.027, 0.018, 7);
      if ((i * 9 + j * 4) % 7 === 2) g.ring(wine, pos, 0.017, 0, 5);
    }
  }
  for (let j = -3; j <= 3; j++)
    for (let i = 0; i < 10; i++) {
      const x = j * 0.15 - 0.054,
        t = i * 0.1;
      g.face(
        j === -2 ? wine : 0xb39578,
        page(0, x, t, 0.005),
        page(0, x + 0.006, t, 0.005),
        page(0, x + 0.006, t + 0.1, 0.005),
        page(0, x, t + 0.1, 0.005),
      );
    }
  g.box(dark, [0, 1.31, 0], 0.99, 0.061, 0.094);
  for (let i = 0; i < 8; i++) {
    const x = i * 0.12 - 0.42;
    for (let j = 0; j < 10; j++) {
      const ring = (u: number, offset: number): P => [
        x + offset,
        1.33 + 0.082 * Math.cos((u * Math.PI) / 5),
        0.079 * Math.sin((u * Math.PI) / 5),
      ];
      g.face(j < 3 ? gold : dark, ring(j, -0.015), ring(j, 0.015), ring(j + 1, 0.015), ring(j + 1, -0.015));
    }
  }
  g.box(wine, [0.373, 1.28, 0.07], 0.18, 0.135, 0.074);
  g.ring(gold, [0.37, 1.42, 0.124], 0.062, 0.044, 10);
  // Alternating paper folds follow an arc from the top of the book
  // to a clenched paper hand. Each crease is a single shared edge.
  const arm = (t: number, side: number, top: number): P => {
    const a = 1.05 * Math.PI * t - 0.15;
    const r = 0.59 + side * 0.135 + 0.075 * Math.cos(18 * Math.PI * t);
    return [-0.47 - r * Math.sin(a), 1.32 - r * Math.cos(a), 0.02 + t * 0.14 + 0.115 * top];
  };
  for (let i = 0; i < 18; i++) {
    const a = i / 18,
      b = (i + 1) / 18;
    for (const s of [-1, 1]) {
      g.face(i % 2 ? sheet : 0xd2af83, arm(a, -1, s), arm(a, 1, s), arm(b, 1, s), arm(b, -1, s));
      g.face(i % 2 ? shadow : sheet, arm(a, s, -1), arm(b, s, -1), arm(b, s, 1), arm(a, s, 1));
    }
  }
  g.box(shadow, [-0.49, 1.93, 0.167], 0.39, 0.26, 0.29, 0.052);
  for (let j = 0; j < 4; j++) g.box(sheet, [-0.61 + j * 0.086, 1.91, 0.31], 0.081, 0.195, 0.13, 0.026);
  g.box(0xb51f1c, [-0.198, 1.938, 0.245], 0.99, 0.056, 0.061);
  g.box(gold, [-0.67, 1.938, 0.245], 0.11, 0.067, 0.071);
  for (const s of [-1, 1])
    g.face(0xf6ca70, [0.29, 1.91, 0.245 + s * 0.03], [0.29, 1.966, 0.245 + s * 0.03], [0.41, 1.935, 0.245]);
  const mesh = new T.Mesh(
    g.build(),
    new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.85 }),
  );
  mesh.name = 'Roll Call';
  return mesh;
}
