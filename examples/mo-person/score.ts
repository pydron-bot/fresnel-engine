import * as T from 'three/webgpu';
import { Paper, gold, wine, type P } from './paper';

export function perfectScore() {
  const g = new Paper(),
    ebony = 0x34191d;
  const profile = [
    [0.27, 0.33, ebony],
    [0.38, 0.32, wine],
    [0.41, 0.29, gold],
    [0.44, 0.29, ebony],
    [0.49, 0.2, wine],
    [0.58, 0.19, gold],
    [0.6, 0.19, wine],
    [0.78, 0.25, wine],
    [0.98, 0.34, wine],
    [1.12, 0.34, wine],
    [1.25, 0.28, wine],
    [1.32, 0.17, wine],
    [1.34, 0, wine],
  ];
  for (let j = 0; j < profile.length - 1; j++)
    for (let i = 0; i < 18; i++) {
      const at = (n: number, k: number): P => {
        const [y, r] = profile[n],
          a = (k * Math.PI) / 9;
        return [Math.cos(a) * r, y, Math.sin(a) * r];
      };
      g.face(profile[j][2], at(j, i), at(j + 1, i), at(j + 1, i + 1), at(j, i + 1));
    }
  g.box(wine, [0, 0.074, 0], 1.08, 0.108, 0.75);
  g.box(gold, [0, 0.136, 0], 1.19, 0.028, 0.844);
  g.box(ebony, [0, 0.236, 0], 1.2, 0.173, 0.85);
  // Each small square has its own relief on the underside.
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 5; j++)
      g.box(
        (i === 1 || i === 5) && j === 2 ? 0xff6331 : 0xbc2519,
        [(i - 3.5) * 0.13, 0.008, (j - 2) * 0.14],
        0.106,
        0.045,
        0.119,
      );
  // Hand-set flakes of leaf catch the light around the worn handle.
  for (let i = 0; i < 55; i++) {
    const a = i * 2.39996,
      y = 0.988 + (0.14 * ((i * 13) % 55)) / 55;
    const leaf = (t: number, v: number): P => [0.345 * Math.cos(a + t), y + v, 0.345 * Math.sin(a + t)];
    g.face(gold, leaf(0, 0), leaf(0.034, 0.016), leaf(0.047, -0.01));
  }
  for (const s of [-1, 1])
    for (let i = 0; i < 17; i++) {
      const x = s * (0.54 - (0.2 * (i % 6)) / 6),
        y = 0.178 + ((7 * i) % 17) * 0.007;
      g.face(gold, [x, y, 0.427], [x + 0.042, y + 0.012, 0.427], [x + 0.022, y - 0.018, 0.427]);
    }
  const mesh = new T.Mesh(
    g.build(),
    new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.39 }),
  );
  mesh.name = 'Perfect Score';
  return mesh;
}
