import * as T from 'three/webgpu';
import { Parts, tone } from '../../../src/experimental/buildings/parcel';
import { sample } from '../../../src/experimental/buildings/layout';

export function avenue(length: number, front: number, night: boolean) {
  const m = new Parts(0),
    tint = night ? 0.36 : 1;
  m.block(0xa4b78a, 0, -0.31, 0, length + 800, 0.2, 800);
  m.block(0x646c72, 0, -0.172, 0, length, 0.09, 8);
  for (const sign of [-1, 1]) {
    m.block(0xc2b6a2, 0, -0.11, sign * (front / 2 + 2), length, 0.19, front - 4);
    m.block(0xc8b89a, 0, -0.12, sign * (front + 25), length, 0.18, 50);
    m.block(0xe2dbc3, 0, -0.12, sign * 4.08, length, 0.24, 0.16);
    for (let i = -length / 2; i < length / 2; i += 2) {
      m.block(0x928e82, i, -0.02, sign * (front / 2 + 2), 0.024, 0.015, front - 4);
      if (sign === 1 && i % 4 === 0) m.block(0xffe8a1, i, -0.124, 0, 2, 0.012, 0.09);
    }
    for (let i = -length / 2 + 8; i < length / 2; i += 16) {
      const z = sign * 4.86;
      m.block(0x30484b, i, 1.8, z, 0.1, 3.62, 0.1);
      m.block(0x223836, i, 0.28, z, 0.23, 0.56, 0.23);
      m.block(0xfce0a2, i, 3.78, z, 0.38, 0.46, 0.38);
      m.block(0x263d43, i, 4.06, z, 0.56, 0.1, 0.56);
      m.block(0x315d52, i, 0.26, z + sign, 1.2, 0.53, 0.79);
      for (let k = 0; k < 55; k++) {
        const j = sample(k, 123) * 1.02 + i - 0.51,
          x = z + sign + 0.7 * sample(k, 38) - 0.35;
        m.face(k % 5 === 0 ? 0xea8758 : 0x588354, [
          [j - 0.12, 0.52, x],
          [j + 0.12, 0.52, x],
          [j + 0.1, 0.71 + 0.57 * sample(k, 235), x + 0.24],
        ]);
      }
    }
  }
  // A screen of trees and low garden walls on the far side of each block.
  for (const side of [-1, 1]) {
    const wall = side * (front + 18);
    m.block(0xc39974, 0, 0.51, wall, length, 1.04, 0.24);
    m.block(0xfce4b8, 0, 1.08, wall, length, 0.12, 0.37);
    for (let i = 0; i < length / 3; i++) {
      const x = i * 3 - length / 2,
        z = wall + side * (2 + 5 * sample(i, 139)),
        h = 4 + 7 * sample(98, i);
      m.block(0x815344, x, h * 0.31, z, 0.24, h * 0.66, 0.24);
      const tree = (j: number, r: number, y: number): [number, number, number] => [
        x + Math.sin((j * Math.PI) / 3) * r,
        y,
        z + Math.cos((j * Math.PI) / 3) * r,
      ];
      for (let j = 0; j < 6; j++) {
        const c = tone(i % 3 ? 0x4b8968 : 0x78984e, 0.95 + 0.24 * Math.cos(j));
        const a = tree(j, h * 0.39, h * 0.62),
          b = tree(j + 1, h * 0.39, h * 0.62);
        m.face(tone(c, 0.72), [a, b, tree(0, 0, h * 0.29)]);
        m.face(c, [a, b, tree(j + 1, h * 0.24, h * 0.9), tree(j, h * 0.24, h * 0.9)]);
        m.face(tone(c, 1.19), [tree(j, h * 0.24, h * 0.9), tree(j + 1, h * 0.24, h * 0.9), tree(0, 0, h)]);
      }
    }
  }
  const pos: number[] = [],
    rgb: number[] = [],
    c = new T.Color();
  for (const f of m.faces) {
    c.setHex(tone(f.color, f.color === 0xfce0a2 ? 1 : tint));
    for (let j = 2; j < f.p.length; j++)
      for (const v of [0, j - 1, j]) {
        pos.push(...f.p[v]);
        rgb.push(c.r, c.g, c.b);
      }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
  return new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }));
}
