import * as T from 'three/webgpu';
import { Parts, tone } from '../../../src/experimental/buildings/parcel';
import { sample } from '../../../src/experimental/buildings/layout';

export function avenue(length: number, front: number, night: boolean, clearance = 18) {
  const m = new Parts(0),
    tint = night ? 0.36 : 1;
  const yard = front > 15;
  if (yard) {
    for (let i = -36; i <= 36; i += 6) {
      m.block(0xf9b753, i, -0.006, -19, 0.1, 0.007, 11);
      m.block(0xffedbb, i, -0.006, -13.5, 1.2, 0.007, 0.12);
    }
    for (const sign of [-1, 1])
      for (let i = 0; i < 10; i++) {
        m.block(0xe3d2a4, sign * 27, -0.006, -7 - i * 2, 0.15, 0.007, 1.05);
      }
  }
  m.block(0xa4b78a, 0, -0.31, 0, length + 800, 0.2, 800);
  // Continue the asphalt to both junctions and across the meadow.
  m.block(0x646c72, 0, -0.172, 0, length + 800, 0.09, 8);
  for (const s of [-1, 1]) {
    const end = s * (length / 2 + 6);
    m.block(0x646c72, end, -0.174, 0, 11, 0.09, 800);
    for (let j = -3; j <= 3; j++) m.block(0xf2eee2, end - s * 5, -0.12, j, 2, 0.02, 0.48);
    for (let j = 1; j <= 30; j++) {
      const x = end + s * (6 + j * 5);
      m.block(0xffe8a1, x, -0.124, 0, 2, 0.012, 0.09);
      for (const side of [-1, 1]) {
        const h = 5 + sample(j, side + 33) * 15;
        const z = side * (16 + sample(j, side + 78) * 22);
        m.block(j % 2 ? 0x76918d : 0x92a6ad, x, h / 2 - 0.23, z, 5, h, 11);
      }
    }
  }
  for (const sign of [-1, 1]) {
    m.block(yard ? 0x727578 : 0xc2b6a2, 0, -0.11, sign * (front / 2 + 2), length, 0.19, front - 4);
    m.block(yard ? 0x6f7477 : 0xc8b89a, 0, -0.12, sign * (front + 25), length, 0.18, 50);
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
    const wall = side * (front + (front > 15 ? 47 : clearance));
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
  return streetscape(m, tint);
}
function streetscape(m: Parts, tint: number) {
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

// A strip of waterfront blocks behind the tower, with a quay at the water.
export function waterfront(night: boolean, skyline: boolean) {
  const m = new Parts(0);
  const harbor = skyline ? 39 : 26;
  m.block(0x41485f, 0, -0.35, -230, 1600, 0.42, 500);
  m.block(0xa1a0a0, 0, -0.14, -215, 1320, 0.24, 414);
  m.block(0xaaa18f, 0, -0.14, 15, 1320, 0.24, 19);
  m.block(0x415767, 0, -1, harbor + 370, 2600, 0.8, 800);
  for (let j = -38; j <= 38; j++) m.block(0xfad197, j * 16, -0.126, -1, 7.5, 0.02, 0.16);
  if (night)
    for (let row = 0; row < 12; row++) {
      const center = (row - 5.5) * 56;
      for (let i = 0; i < 116; i++) {
        const z = harbor + 185 * sample(i, 642 + row),
          x = center + 26 * (sample(row, 717 + i) - 0.5);
        const width = 1 + 7 * sample(i, 401);
        const h = 0.42 + 1.15 * sample(row + 953, i);
        m.face(i % 5 === 0 ? 0xfce0a2 : i % 3 === 0 ? 0xdc956f : 0x886978, [
          [x, -0.54, z],
          [x + width, -0.54, z],
          [x + width * 0.51, -0.54, z + h],
          [x - 0.47, -0.54, z + h],
        ]);
      }
    }
  for (let i = 0; i < 540; i++) {
    const a = sample(149, i),
      x = sample(i, 171) * 1200 - 600;
    const c = i % 9 === 0 && night ? 0xffbc8d : i % 3 === 0 ? 0x658798 : 0x517188;
    m.block(c, x, -0.59, harbor + 0.5 + 160 * a, 1 + 15 * sample(991, i), 0.01, 0.17 + 0.5 * a);
  }
  for (let i = -19; i < 20; i++) {
    const x = 32 * i;
    m.block(0x394254, x, 2.37, 6.3, 0.14, 4.8, 0.14);
    m.block(0xfce0a2, x, 4.86, 6.3, 0.74, 0.22, 0.44);
  }
  if (!skyline)
    for (let i = 0; i < 60; i++) {
      const x = (i % 2 ? 1 : -1) * (55 + Math.floor((i % 20) / 2) * 49),
        z = -39 - Math.floor(i / 20) * 58;
      const h = 17 + sample(i, 130) * 51,
        w = 17 + sample(i, 37) * 22;
      m.block(night ? 0x333550 : 0x708494, x, h / 2, z, w, h, 32);
      m.block(0x475d70, x, h + 1.5, z, 12, 3, 15);
      for (let k = 1; k < h / 4 - 1; k++) {
        m.panel(
          night && sample(i, k) > 0.78 ? 0xfce0a2 : 0x485b6a,
          x - w * 0.48,
          k * 4,
          x + w * 0.48,
          k * 4 + 1.8,
          z + 16.05,
        );
      }
    }
  return streetscape(m, night ? 0.56 : 1);
}
export function sky(night: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const c = canvas.getContext('2d')!,
    g = c.createLinearGradient(0, 0, 0, 512);
  for (const [i, color] of (night
    ? ['#141b3e', '#46467c', '#d77986', '#ffc18b', '#69567a']
    : ['#3d78af', '#78b4dc', '#c2dfeb', '#ffe5c2', '#d7e0e0']
  ).entries())
    g.addColorStop([0, 0.32, 0.55, 0.67, 1][i], color);
  c.fillStyle = g;
  c.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 80; i++) {
    const x = sample(i, 32) * 1120 - 70,
      y = sample(i, 107) * 230 + 64;
    c.fillStyle = night ? '#ffa2890c' : '#fff6db10';
    c.beginPath();
    c.ellipse(x, y, 48 + 140 * sample(i, 754), 2 + 6 * sample(i, 176), -0.05, 0, 2 * Math.PI);
    c.fill();
  }
  const t = new T.CanvasTexture(canvas);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}
