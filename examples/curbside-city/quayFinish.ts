// Detail for the fixed quays in the published Sterling map, in metres.
// Preserve the two causeway gaps and all eight pier approaches.
import { allAtOnce, type Steps } from '../../src/index';
import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { stacks, cranes } from './sterling';
import { textureContext } from '../../src/core/paper';

const aprons = [
  [-282, -158],
  [-121, 121],
  [158, 282],
];

export const quayHardware = () => allAtOnce(quaySteps());

/** {@link quayHardware} in small steps. */
export function* quaySteps(): Steps<T.BufferGeometry> {
  const pieces: T.BufferGeometry[] = [];
  const tire = new T.TorusGeometry(0.46, 0.16, 4, 10);
  const unit = new T.BoxGeometry();
  function paint(geo: T.BufferGeometry, x: number, y: number, z: number, hex: number) {
    const rgb = new T.Color(hex);
    const a = geo.attributes.position;
    const color = new T.BufferAttribute(new Uint16Array(a.count * 4), 4, true);
    for (let i = 0; i < a.count; i++) {
      const ao = a.getY(i) < 0 ? 0.53 : 1;
      color.setXYZW(i, rgb.r * ao, rgb.g * ao, rgb.b * ao, 1);
    }
    geo.setAttribute('color', color);
    geo.deleteAttribute('uv');
    pieces.push(geo.translate(x, y, z));
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, c: number) {
    paint(unit.clone().scale(w, h, d), x, y, z, c);
  }
  for (const bank of [-1, 1])
    for (const [a, b] of aprons) {
      box((a + b) / 2, -1.2, 50.7 * bank, b - a, 2.4, 1.8, 0x464849);
      box((a + b) / 2, 0.01, 50.55 * bank, b - a, 0.14, 1.6, 0x979288);
      for (let x = a + 4; x < b - 2; x += 9) {
        if ([-270, -225, 237, 274].some((p) => Math.abs(p - x) < 3.2)) continue;
        box(x, -0.76, 49.74 * bank, 1.54, 1.66, 0.22, 0x684239);
        paint(tire.clone(), x, -0.42, 49.46 * bank, 0x222531);
        for (const dx of [-0.34, 0.34]) box(x + dx, -0.06, 49.49 * bank, 0.08, 0.48, 0.12, 0x986e48);
        box(x, 0.12, 50.56 * bank, 1.52, 0.09, 0.75, 0x252934);
        for (const dx of [-0.38, 0.38]) {
          box(x + dx, 0.34, 50.56 * bank, 0.32, 0.43, 0.36, 0xcb8029);
          box(x + dx, 0.55, 50.56 * bank, 0.51, 0.12, 0.51, 0xffb439);
        }
      }
      yield 'the quays: walls, fenders';
    }
  const geometry = mergeGeometries(pieces);
  for (const g of pieces) g.dispose();
  tire.dispose();
  unit.dispose();
  return geometry;
}

// Stencil the nine bays per bank. A tenth strip holds the crane exclusion marks.
function stencils() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1280;
  const c = textureContext(canvas)!;
  for (let row = 0; row < 10; row++) {
    c.save();
    c.translate(0, 128 * row);
    c.fillStyle = c.strokeStyle = '#efb23e';
    c.lineWidth = 6;
    c.strokeRect(6, 7, 500, 114);
    c.textAlign = 'center';
    c.font = '900 38px sans-serif';
    if (row === 9) {
      for (let i = 0; i < 2; i++) {
        c.save();
        c.translate(256, 64);
        c.rotate(i * Math.PI);
        c.transform(1, 0, -0.45, 1, 0, 0);
        for (let j = -198; j < -110; j += 30) c.fillRect(j, -49, 14, 98);
        c.restore();
      }
      c.fillText('KEEP CLEAR', 256, 77, 185);
    } else {
      c.fillStyle = '#faf3ce';
      c.fillText('BAY 0' + (row + 1), 416, 69, 135);
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        c.moveTo(355 + i * 47, 85);
        c.lineTo(372 + i * 47, 85);
        c.lineTo(363 + i * 47, 101);
        c.fill();
      }
      c.fillStyle = '#24282d';
      for (const x of [35, 308]) c.fillRect(x, 27, 12, 74);
      c.fillStyle = '#efb23e';
      for (let i=0; i<7; i++) {
        c.beginPath();
        const a = 50+i*32;
        c.moveTo(a,100); c.lineTo(a+17,100); c.lineTo(a+48,27); c.lineTo(a+31,27);
        c.fill();
      }
    }
    c.restore();
  }
  // Break up the stripe edges and scuff the paint where tyres pass over it.
  let seed = 113;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  c.globalCompositeOperation = 'destination-out';
  c.fillStyle = '#0008';
  for (let i = 0; i < 5200; i++) c.fillRect(512 * random(), 1280 * random(), 1 + random() * 8, 1 + random() * 4);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 2;
  return map;
}

export function apronMarkings(cargo: typeof stacks, lifts: typeof cranes) {
  const pieces: T.PlaneGeometry[] = [];
  function bay(x: number, z: number, w: number, d: number, row: number) {
    const geo = new T.PlaneGeometry(w, d);
    const uv = geo.attributes.uv;
    for (let i = 0; i < 4; i++) uv.setY(i, 1 - (row + 0.98 - 0.96 * uv.getY(i)) / 10);
    const side = Math.sign(z);
    pieces.push(
      geo
        .rotateX(-Math.PI / 2)
        .rotateY(side < 0 ? Math.PI : 0)
        .translate(x, 0.081, z),
    );
  }
  cargo.forEach(({ x, z }, i) => bay(x, z + Math.sign(z)*3.8, 13.8, 3.5, i % 9));
  for (const [x, z] of lifts) bay(x, z, 9, 2.8, 9);
  const geo = mergeGeometries(pieces);
  pieces.forEach((p) => p.dispose());
  return geo;
}

export function quayFinish(
  cargo: typeof stacks,
  lifts: typeof cranes,
  lots: readonly { x: number; z: number; d: number }[],
) {
  const group = new T.Group();
  group.name = 'quay-finish';
  const map = stencils();
  const paint = new T.MeshStandardMaterial({
    map,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
    roughness: 0.91,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const markings = apronMarkings(cargo, lifts);
  group.add(new T.Mesh(markings, paint));

  // One additive batch. Squared falloff goes fully transparent before the edge.
  // Fog would add a bright rectangle, so avoid adding it a second time.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = textureContext(canvas)!;
  const gradient = c.createRadialGradient(32, 32, 0, 32, 32, 31);
  for (let i = 0; i <= 8; i++) gradient.addColorStop(i / 8, 'rgba(255,255,255,' + (1 - i / 8) ** 2 + ')');
  c.fillStyle = gradient;
  c.fillRect(0, 0, 64, 64);
  const radial = new T.CanvasTexture(canvas);
  const light = new T.MeshBasicMaterial({
    map: radial,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    fog: false,
    blending: T.AdditiveBlending,
  });
  const tiles: T.PlaneGeometry[] = [];
  function glow(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    tint: number,
    intensity: number,
    vertical = false,
  ) {
    const panel = new T.PlaneGeometry(w, h);
    if (!vertical) panel.rotateX(-Math.PI / 2);
    const color = new T.Color(tint).multiplyScalar(intensity);
    panel.setAttribute('color', new T.Float32BufferAttribute(Array(4).fill(color.toArray()).flat(), 3));
    tiles.push(panel.translate(x, y, z));
  }
  for (const [x, z] of lifts) {
    glow(x, 0.102, z, 19, 17, 0xffbf70, 0.45);
    const side = Math.sign(z);
    for (const dx of [-1, 1]) {
      glow(x + 2.8 * dx, 23.5, z + side * 8.76, 3.5, 3.5, 0xffce78, 0.85, true);
      glow(x + 2.2 * dx, 33, z + 0.62, 2.6, 2.6, 0xff4122, 0.92, true);
      glow(x + 3 * dx, 21.3, z - side * 33.33, 2.6, 2.6, 0xff4122, 0.9, true);
    }
  }
  for (const l of lots) {
    const front = Math.abs(l.z) - l.d / 2;
    if (front > 111 && front < 136) glow(l.x, 0.036, Math.sign(l.z) * (front - 1), 12, 8, 0xffba67, 0.24);
  }
  for (const z of [-21, 21])
    for (const dx of [-1, 1]) {
      glow(-140 + dx * 9, 29.6, z, 3, 3, 0xff4022, 1, true);
      glow(-140 + dx * 7.6, 27, z, 4, 4, 0xffde9e, 0.94, true);
    }
  const radiance = mergeGeometries(tiles);
  tiles.forEach((t) => t.dispose());
  light.side = T.DoubleSide;
  light.forceSinglePass = true;
  const spill = new T.Mesh(radiance, light);
  spill.name = 'quay-light';
  group.add(spill);
  return {
    group,
    update(dark: number) {
      spill.visible = dark > 0.015;
      light.opacity = dark;
    },
    dispose() {
      for (const r of [markings, paint, map, radiance, light, radial]) r.dispose();
    },
  };
}
