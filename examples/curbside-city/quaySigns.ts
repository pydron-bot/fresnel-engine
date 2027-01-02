// One paint atlas for the working port. All the signs, mooring lines and flags
// share a batch. Wind phase comes from the sky, so accessibility pauses it too.
import * as T from 'three/webgpu';
import { attribute, positionLocal, sin, vec3 } from 'three/tsl';
import { islandEnv } from './island/ubTsl';
import { textureContext } from '../../src/core/paper';

function dockPaint() {
  const sheet = document.createElement('canvas');
  sheet.width = 512;
  sheet.height = 512;
  const ctx = textureContext(sheet)!;
  const rows = [
    ['PORT  STERLING', '#173d4f', '#f9d88f'],
    ['S9   /   TERMINAL', '#b03e23', '#fff6da'],
    ['NET WORKS   •   REFIT', '#ffad29', '#202736'],
    ['TIDE  /  CAFE', '#1c685e', '#ffe4af'],
    ['TUGS 4 LIFE', '#273f52', '#ff9171'],
    ['LEASE   •   555 0172', '#83382c', '#f6ca8c'],
    ['FERRY     →     9', '#175674', '#ffefd7'],
    ['', '#2d3442', '#2d3442'],
  ];
  let seed = 3;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  rows.forEach(([text, base, ink], i) => {
    ctx.save();
    ctx.translate(0, i * 64);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 512, 64);
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.font = i === 4 ? 'italic 900 56px cursive' : '900 46px sans-serif';
    ctx.fillText(text, 256, 49, 474);
    if (i === 4) {
      for (let j = 0; j < 42; j++) ctx.fillRect(30 + random() * 449, 43, 1, random() * 19);
    } else {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2;
      ctx.strokeRect(6, 5, 500, 54);
    }
    ctx.fillStyle = 'rgba(41,23,15,.23)';
    for (let j = 0; j < (i === 5 ? 1500 : 310); j++)
      ctx.fillRect(random() * 512, random() * 63, random() * 4, random() * 2);
    ctx.restore();
  });
  const map = new T.CanvasTexture(sheet);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}

export function quaySigns() {
  const xyz: number[] = [],
    uv: number[] = [],
    flex: number[] = [],
    indices: number[] = [];
  // Curved strips with both ends pinned for cables, one for pennants.
  function ribbon(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    row: number,
    sag = 0,
    flutter = 0,
    turn = false,
  ) {
    const n = sag || flutter ? 16 : 1;
    const start = xyz.length / 3;
    for (let j = 0; j <= n; j++) {
      const u = j / n,
        arch = 4 * u * (1 - u);
      for (let v = 0; v < 2; v++) {
        xyz.push(x + (turn ? 0 : u * w), y - v * h - sag * arch, z + (turn ? u * w : 0));
        uv.push(0.01 + 0.98 * u, 1 - (row + 0.04 + 0.92 * v) / 8);
        flex.push(sag ? arch * 0.12 : u * flutter);
      }
      const p = start + 2 * j;
      if (j) indices.push(p - 2, p - 1, p, p, p - 1, p + 1);
    }
  }
  // Nameplate facing approaching traffic, ferry pennants, shop fronts.
  ribbon(-147.5, 25.8, -22.54, 15, 1.55, 0);
  ribbon(-147.5, 25.8, 22.54, 15, 1.55, 0);
  // Broadside paint on the otherwise blank gables facing the approach.
  ribbon(-212.56, 5.2, -135, 14, 2.1, 0, 0, 0, true);
  ribbon(-177.56, 5.2, -135, 14, 2.1, 2, 0, 0, true);
  ribbon(164.44, 4.5, -135, 14, 2.1, 1, 0, 0, true);
  ribbon(-172, 6.5, -115.9, 8, 1.2, 2);
  ribbon(-276, 2.8, -118.91, 8, 1.3, 4);
  ribbon(-115, 4.5, -118.93, 10, 1.5, 5);
  ribbon(79, 5.5, -118.94, 12, 1.5, 3);
  ribbon(-225.94, 2.48, -113, 4.8, 0.64, 6);
  for (const [x, z] of [
    [-91, -61],
    [-24, -61],
    [67, -61],
    [93, 61],
    [-57, 61],
  ]) {
    ribbon(x, 32.7, z, 6, 1.5, 1, 0, 0.57);
    ribbon(x - 3, 20.55, z, 6, 0.065, 7, 0.95);
  }
  for (const x of [-240, -168, -79, 85, 174]) {
    ribbon(x - 9, 4.9, -118.86, 18, 0.07, 7, 1.66);
    ribbon(x - 8.85, 4.88, -118.77, 3, 1.04, x === 85 ? 3 : 1, 0, 0.34, true);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setAttribute('flex', new T.Float32BufferAttribute(flex, 1));
  geo.setIndex(indices);
  const map = dockPaint();
  const mat = new T.MeshStandardNodeMaterial({ map, roughness: 0.91, side: T.DoubleSide });
  const wind = islandEnv.cloudPlane;
  const sway = sin(positionLocal.x.mul(2.4).add(positionLocal.z.mul(2)).add(wind.x).add(wind.y.mul(0.42))).mul(
    attribute('flex', 'float'),
  );
  mat.positionNode = positionLocal.add(vec3(sway.mul(0.42), sway.mul(0.25), sway));
  const mesh = new T.Mesh(geo, mat);
  mesh.name = 'wharf-signs';
  return {
    mesh,
    dispose() {
      geo.dispose();
      mat.dispose();
      map.dispose();
    },
  };
}
