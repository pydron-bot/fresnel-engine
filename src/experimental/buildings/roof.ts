import { frame, roofProfile, sample, type CottageRecipe, type Point } from './layout';
import { Surfaces, type Distance, type Transform } from './surface';

export const xyz: Transform = (x, y, z) => [x, y, z];
export function thatch(m: Surfaces, r: CottageRecipe, level: Distance) {
  const { half, peak, y, stack } = roofProfile(r);
  const eave = r.width / 2 + r.overhang,
    depth = r.depth / 2;
  const thick = 0.235;
  for (const s of [1, -1]) {
    const face = frame(r.width, r.depth, s > 0 ? 0 : 2);
    const w = r.width / 2,
      h = r.floorHeight * r.floors;
    m.plane(face, 'oak', -w, h, w, y(depth), 0);
    const gable = frame(r.width, r.depth, s > 0 ? 1 : 3);
    m.face('lime', [gable(-depth, h), gable(depth, h), gable(depth, y(depth)), gable(-depth, y(depth))], 0.83);
    m.face('lime', [gable(-depth, y(depth)), gable(depth, y(depth)), gable(0, peak)], 0.83);
    if (level < 2) {
      for (let i = -2; i <= 2; i++) {
        const u = (depth * i) / 3,
          upper = y(Math.abs(u) + 0.056);
        if (!level) m.box(gable, 'oak', u - 0.056, h, u + 0.056, upper, 0, 0.065);
        else m.plane(gable, 'oak', u - 0.056, h, u + 0.056, upper, 0.03);
      }
    }
    const slope = (l: number, x: number, z0: number, z1: number) => {
      for (const lift of level === 2 ? [thick] : [0, thick]) {
        const row = (u: number, z: number): Point => [u, y(z) + lift, z];
        const v = [row(l, z1), row(x, z1), row(x, z0), row(l, z0)];
        // The UVs follow the straw from eave to ridge on both slopes.
        m.face(lift ? 'reed' : 'dark', v, lift ? 1 : 0.72);
      }
    };
    if (stack && s < 0) {
      const { x, z, half: k } = stack;
      slope(-eave, x - k, 0, -half);
      slope(x + k, eave, 0, -half);
      slope(x - k, x + k, 0, z + k);
      slope(x - k, x + k, z - k, -half);
    } else slope(-eave, eave, 0, s * half);
    // Solid rake boards and an uneven reed edge below the straight roof plane.
    for (const end of [-eave, eave]) {
      m.face(
        'ridge',
        [
          xyz(end, y(half), s * half),
          xyz(end, peak, 0),
          xyz(end, peak + thick, 0),
          xyz(end, y(half) + thick, s * half),
        ],
        0.82,
      );
    }
    const n = level === 0 ? Math.round(eave * 26) : level === 1 ? 16 : 1;
    const lip = (i: number) =>
      y(half) - (i === 0 || i === n ? 0 : (0.025 + 0.07 * r.wear) * sample(r.seed, i + 14));
    for (let i = 0; i < n; i++) {
      const a = eave * ((2 * i) / n - 1),
        b = eave * ((2 * (i + 1)) / n - 1);
      m.face(
        'ridge',
        [
          xyz(a, lip(i), s * half),
          xyz(b, lip(i + 1), s * half),
          xyz(b, h + thick, s * half),
          xyz(a, h + thick, s * half),
        ],
        0.78 + 0.21 * sample(r.seed, i),
      );
      if (!level)
        for (let j = 0; j < 3; j++) {
          const x = a + ((b - a) * (j + 0.25)) / 3;
          const len = 0.04 + sample(r.seed, i * 9 + j) * 0.086;
          m.face(
            'reed',
            [
              xyz(x - 0.013, h + 0.08, s * (half + 0.001)),
              xyz(x, lip(i) - len, s * (half + 0.032)),
              xyz(x + 0.011, h + 0.08, s * (half + 0.001)),
            ],
            0.86,
          );
        }
    }
  }
  // Folded ridge covering follows the two slopes.
  const cap = (x: number, extra: number): Point[] =>
    [-1, -0.53, 0, 0.53, 1].map((v): Point => [x, y(0.16 * v) + thick + 0.087 * (1 - v * v) + extra, v * 0.16]);
  for (let i = 0; i < 4; i++) {
    const band = (x: number, b: number, e: number) => {
      const a = cap(x, e),
        c = cap(b, e);
      m.face(e ? 'rope' : 'ridge', [a[i], c[i], c[i + 1], a[i + 1]], 1.07);
    };
    band(-eave, eave, 0);
    if (level < 2) for (let x = -eave + 0.21; x < eave - 0.05; x += 0.73) band(x, x + 0.042, 0.012);
  }
  if (stack) {
    const { x, z, half: k, top } = stack;
    const ring = (height?: number): Point[] =>
      [
        [x - k, z + k],
        [x + k, z + k],
        [x + k, z - k],
        [x - k, z - k],
      ].map(([u, v]) => [u, height ?? y(v), v]);
    m.prism('brick', ring(top), ring());
    m.box(xyz, 'stone', x - k - 0.056, top, x + k + 0.056, top + 0.125, z - k - 0.056, z + k + 0.056, 0.77, true);
    m.plane((u, v, d) => [u, d, -v], 'dark', x - 0.206, -z - 0.206, x + 0.206, -z + 0.206, top + 0.127);
  }
}
