/**
 * The market's walls: six murals painted once into a sheet, on the halls' ends and the blank sides of the shops round
 * it. Big flat shapes, as a wall is painted, with the plaster showing where the sun has been at them.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { allAtOnce, type Steps } from '../../../src/core/steps';
import { addWorldLight } from '../../../src/kits/urban/index';
import type { MapLotDef } from '../../../src/kits/urban/index';
import { islandEnv, type N } from '../island/ubTsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { texture, uv, vec4 } = TSL as any;
const W = 640, H = 340;
type Ctx = CanvasRenderingContext2D;

const disc = (c: Ctx, x: number, y: number, r: number, fill: string) => { c.fillStyle = fill; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); };
const shape = (c: Ctx, fill: string, path: (c: Ctx) => void) => { c.fillStyle = fill; c.beginPath(); path(c); c.fill(); };
function sunset(c: Ctx, tones: readonly string[], x: number, y: number, r: number): void {
  // Rays in bands from the sun out.
  for (let i = tones.length - 1; i >= 0; i--) disc(c, x, y, r + i * i * 14 + i * 34, tones[i]);
}
function frond(c: Ctx, x: number, y: number, a: number, l: number, fill: string): void {
  c.save();
  c.translate(x, y);
  c.rotate(a);
  shape(c, fill, (q) => { q.moveTo(0, 0); q.quadraticCurveTo(l * 0.5, -l * 0.24, l, l * 0.16); for (let i = 7; i >= 1; i--) { q.lineTo((l * i) / 8, l * 0.02 + (i % 2 ? l * 0.13 : -l * 0.02)); } q.closePath(); });
  c.restore();
}
function palm(c: Ctx, x: number, y: number, h: number, lean: number, trunk: string, leaf: string): void {
  c.strokeStyle = trunk;
  c.lineWidth = h * 0.055;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(x, y);
  c.quadraticCurveTo(x + lean * 0.2, y - h * 0.6, x + lean, y - h);
  c.stroke();
  for (const a of [-2.9, -2.4, -1.7, -1.0, -0.4, 0.1, 3.3]) frond(c, x + lean, y - h, a, h * 0.46, leaf);
}

const PAINTINGS: readonly ((c: Ctx) => void)[] = [
  // A flamingo, three storeys of it, on a violet evening.
  (c) => {
    c.fillStyle = '#4b2a78'; c.fillRect(0, 0, W, H);
    sunset(c, ['#ffd45e', '#ff9d57', '#ff6f7a', '#d14f9a', '#7a3a99'], 440, 230, 60);
    c.fillStyle = '#1d6f86'; c.fillRect(0, 262, W, 80);
    c.fillStyle = 'rgba(255,212,94,.7)'; for (let i = 0; i < 8; i++) c.fillRect(440 - 74 + i * 7, 268 + i * 8, 148 - i * 14, 3.5);
    palm(c, 590, 300, 190, -26, '#2a1440', '#2a1440');
    const P = '#ff86ad', D = '#e0527f';
    c.strokeStyle = D; c.lineWidth = 7; c.beginPath(); c.moveTo(190, 190); c.lineTo(196, 322); c.moveTo(168, 192); c.lineTo(138, 246); c.lineTo(186, 254); c.stroke();
    shape(c, P, (q) => { q.moveTo(86, 160); q.bezierCurveTo(120, 108, 210, 104, 236, 148); q.bezierCurveTo(236, 200, 170, 220, 86, 160); });
    shape(c, D, (q) => { q.moveTo(74, 170); q.bezierCurveTo(110, 132, 170, 136, 196, 168); q.bezierCurveTo(160, 200, 120, 196, 74, 170); });
    c.strokeStyle = P; c.lineWidth = 19; c.lineCap = 'round'; c.beginPath(); c.moveTo(222, 150); c.bezierCurveTo(300, 150, 226, 70, 268, 52); c.stroke();
    disc(c, 272, 52, 18, P); shape(c, '#2a1440', (q) => { q.moveTo(284, 44); q.quadraticCurveTo(320, 50, 306, 84); q.quadraticCurveTo(300, 66, 282, 62); }); disc(c, 274, 48, 3.4, '#2a1440');
  },
  // A diver over a pool, cut paper.
  (c) => {
    c.fillStyle = '#f7c9b4'; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 9; i++) { c.fillStyle = i % 2 ? '#1fa8a8' : '#36c3bd'; c.beginPath(); c.moveTo(0, 190 + i * 20); for (let x = 0; x <= W; x += 40) c.quadraticCurveTo(x + 10, 180 + i * 20, x + 20, 190 + i * 20), c.quadraticCurveTo(x + 30, 200 + i * 20, x + 40, 190 + i * 20); c.lineTo(W, H); c.lineTo(0, H); c.fill(); }
    disc(c, 118, 84, 50, '#ff7a59');
    const S = '#7a3b2a';
    c.strokeStyle = S; c.lineCap = 'round'; c.lineWidth = 26; c.beginPath(); c.moveTo(330, 74); c.quadraticCurveTo(392, 60, 420, 112); c.stroke();
    c.lineWidth = 15; c.beginPath(); c.moveTo(330, 74); c.lineTo(262, 40); c.moveTo(334, 80); c.lineTo(258, 58); c.moveTo(420, 112); c.lineTo(452, 172); c.moveTo(414, 116); c.lineTo(440, 178); c.stroke();
    disc(c, 432, 130, 15, S);
    c.strokeStyle = '#f2b32e'; c.lineWidth = 27; c.beginPath(); c.moveTo(338, 71); c.lineTo(362, 68); c.stroke();
    c.font = 'italic 700 60px Georgia, serif'; c.fillStyle = '#f7ecd8'; c.textAlign = 'center'; c.fillText('siempre verano', 320, 302, 560);
  },
  // Fruit: a slice of everything.
  (c) => {
    c.fillStyle = '#12706e'; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 26; i++) frond(c, (i * 97) % W, (i * 61) % H, i * 1.3, 120, i % 2 ? '#0c5654' : '#1a8a80');
    const slice = (x: number, y: number, r: number, a: number, rind: string, pith: string, flesh: string, seed?: string) => {
      c.save(); c.translate(x, y); c.rotate(a);
      for (const [k, f] of [[1, rind], [0.9, pith], [0.8, flesh]] as const) shape(c, f, (q) => { q.arc(0, 0, r * k, 0, Math.PI); q.closePath(); });
      if (seed) for (let i = 0; i < 7; i++) disc(c, Math.cos(0.4 + i * 0.39) * r * 0.52, Math.sin(0.4 + i * 0.39) * r * 0.52, r * 0.04, seed);
      c.restore();
    };
    slice(150, 116, 118, -0.5, '#2e8b3d', '#e9f3c9', '#f0445c', '#35141a');
    slice(460, 90, 96, 0.5, '#f28c1e', '#ffe9bd', '#ffb02e');
    slice(330, 206, 88, 2.7, '#d5dd3a', '#f7f7d0', '#c8e05a');
    shape(c, '#ffb93d', (q) => { q.ellipse(552, 236, 48, 72, 0.25, 0, Math.PI * 2); });
    for (let i = 0; i < 7; i++) frond(c, 566, 172, -2.6 + i * 0.35, 74, '#58b34d');
    c.strokeStyle = '#c97a17'; c.lineWidth = 3; for (let i = -3; i < 4; i++) { c.beginPath(); c.moveTo(512, 236 + i * 20); c.lineTo(592, 226 + i * 20 + 24); c.moveTo(592, 236 + i * 20); c.lineTo(512, 226 + i * 20 + 24); c.stroke(); }
    c.font = '900 64px "Trebuchet MS", sans-serif'; c.fillStyle = '#fff3d6'; c.textAlign = 'center'; c.fillText('MERCADO', 200, 300, 330);
  },
  // Dolores, larger than life: hat, glasses, no comment.
  (c) => {
    c.fillStyle = '#f2b0c4'; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 18; i++) { c.save(); c.translate(330, 190); c.rotate((i * Math.PI) / 9); shape(c, '#f6c6d2', (q) => { q.moveTo(0, 0); q.lineTo(520, -44); q.lineTo(520, 44); }); c.restore(); }
    shape(c, '#17324f', (q) => { q.moveTo(150, 340); q.quadraticCurveTo(200, 262, 330, 262); q.quadraticCurveTo(460, 262, 510, 340); });
    shape(c, '#b9744f', (q) => { q.rect(300, 220, 60, 60); });
    shape(c, '#c98560', (q) => { q.ellipse(330, 176, 60, 76, 0, 0, Math.PI * 2); });
    shape(c, '#3a2030', (q) => { q.moveTo(262, 200); q.quadraticCurveTo(240, 110, 330, 96); q.quadraticCurveTo(420, 110, 398, 200); q.quadraticCurveTo(396, 140, 330, 132); q.quadraticCurveTo(264, 140, 262, 200); });
    shape(c, '#fff4df', (q) => { q.ellipse(330, 112, 170, 30, -0.1, 0, Math.PI * 2); });
    shape(c, '#fff4df', (q) => { q.moveTo(256, 112); q.quadraticCurveTo(262, 34, 330, 30); q.quadraticCurveTo(400, 30, 406, 98); });
    shape(c, '#e8433f', (q) => { q.moveTo(255, 114); q.quadraticCurveTo(330, 122, 406, 98); q.lineTo(404, 78); q.quadraticCurveTo(330, 100, 257, 92); });
    for (const x of [302, 358]) shape(c, '#16131f', (q) => { q.ellipse(x, 172, 27, 21, 0, 0, Math.PI * 2); });
    c.strokeStyle = '#16131f'; c.lineWidth = 6; c.beginPath(); c.moveTo(326, 166); c.lineTo(334, 166); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.5)'; c.fillRect(288, 162, 16, 4); c.fillRect(344, 162, 16, 4);
    shape(c, '#d3263c', (q) => { q.moveTo(310, 218); q.quadraticCurveTo(322, 208, 330, 214); q.quadraticCurveTo(338, 208, 350, 218); q.quadraticCurveTo(330, 236, 310, 218); });
    palm(c, 70, 330, 230, 20, '#1f7f78', '#2ba59a'); palm(c, 590, 330, 210, -26, '#1f7f78', '#2ba59a');
  },
  // The Skyway at dusk, and a convertible that is not stopping.
  (c) => {
    const g = c.createLinearGradient(0, 0, 0, 230); g.addColorStop(0, '#2b1a63'); g.addColorStop(0.6, '#d5518c'); g.addColorStop(1, '#ffb066'); c.fillStyle = g; c.fillRect(0, 0, W, H);
    disc(c, 320, 214, 78, '#ffe08a'); c.fillStyle = '#d5518c'; for (let i = 0; i < 5; i++) c.fillRect(230, 176 + i * 15, 180, 2 + i * 1.6);
    c.fillStyle = '#1a1440'; c.fillRect(0, 226, W, 120);
    c.strokeStyle = '#47e5f0'; c.lineWidth = 3; for (let i = -9; i <= 9; i++) { c.beginPath(); c.moveTo(320 + i * 16, 226); c.lineTo(320 + i * 110, H); c.stroke(); } for (let i = 0; i < 6; i++) { c.beginPath(); c.moveTo(0, 228 + i * i * 4.6); c.lineTo(W, 228 + i * i * 4.6); c.stroke(); }
    shape(c, '#ff4f86', (q) => { q.moveTo(196, 292); q.lineTo(206, 252); q.lineTo(262, 246); q.lineTo(286, 222); q.lineTo(292, 246); q.lineTo(430, 246); q.quadraticCurveTo(452, 262, 448, 292); });
    c.fillStyle = '#ffe9b8'; c.fillRect(204, 262, 22, 9); c.fillStyle = '#ff2f3f'; c.fillRect(432, 260, 14, 9);
    for (const x of [248, 398]) { disc(c, x, 294, 24, '#100c24'); disc(c, x, 294, 12, '#c9d2dc'); }
    palm(c, 60, 300, 220, 30, '#0e0a26', '#0e0a26'); palm(c, 590, 306, 240, -34, '#0e0a26', '#0e0a26');
  },
  // An octopus who plays everything.
  (c) => {
    c.fillStyle = '#0f3f63'; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 40; i++) { c.strokeStyle = 'rgba(120,220,230,.35)'; c.lineWidth = 2; c.beginPath(); c.arc((i * 149) % W, (i * 83) % H, 4 + (i % 5) * 3, 0, Math.PI * 2); c.stroke(); }
    c.strokeStyle = '#ff8a4c'; c.lineCap = 'round'; c.lineWidth = 27;
    const arms = [[60, 250, 120, 330], [110, 90, 40, 60], [180, 300, 250, 320], [270, 270, 300, 330], [380, 270, 350, 330], [470, 300, 410, 320], [540, 90, 610, 60], [590, 250, 530, 330]];
    for (const [cx, cy, x, y] of arms) { c.beginPath(); c.moveTo(320, 190); c.quadraticCurveTo(cx, cy, x, y); c.stroke(); }
    shape(c, '#ff8a4c', (q) => { q.ellipse(320, 130, 88, 96, 0, 0, Math.PI * 2); });
    shape(c, '#ff6a3a', (q) => { q.ellipse(290, 80, 22, 13, -0.5, 0, Math.PI * 2); });
    for (const x of [288, 352]) { disc(c, x, 150, 22, '#fff4df'); disc(c, x + 4, 154, 11, '#14202c'); }
    c.strokeStyle = '#14202c'; c.lineWidth = 6; c.beginPath(); c.arc(320, 178, 20, 0.2, Math.PI - 0.2); c.stroke();
    c.save(); c.translate(44, 74); c.rotate(-0.5); shape(c, '#ffd45e', (q) => { q.moveTo(-34, -7); q.lineTo(40, -20); q.lineTo(40, 20); q.lineTo(-34, 7); }); c.restore();
    disc(c, 604, 74, 34, '#e0527f'); disc(c, 604, 74, 26, '#fff4df');
    shape(c, '#b5493a', (q) => { q.ellipse(120, 306, 40, 25, 0.2, 0, Math.PI * 2); }); c.fillStyle = '#5b2a1e'; c.fillRect(150, 300, 66, 9);
    disc(c, 530, 312, 26, '#35c1b8'); disc(c, 530, 306, 22, '#fff4df');
  },
];

/** What is painted on: by the lot's sign, which picture, and which end walls (−1 left, 1 right of its front). */
const ON: Readonly<Record<string, readonly (readonly [number, -1 | 1])[]>> = { 'EL MERCADO': [[2, -1], [0, 1]], 'TACOS EL REY': [[5, -1], [3, 1]], 'GALERIA MURO': [[4, 1], [1, -1]], 'NEON GARAGE': [[0, 1], [4, -1]] };

export function murals(lots: readonly (Pick<MapLotDef, 'x' | 'z' | 'rot' | 'w' | 'd' | 'h'> & { sign?: string })[]): { mesh: THREE.Mesh; dispose(): void } | null {
  return allAtOnce(muralsSteps(lots));
}

/** Sliced version of {@link murals} that yields after each of the six mural paintings. */
export function* muralsSteps(lots: readonly (Pick<MapLotDef, 'x' | 'z' | 'rot' | 'w' | 'd' | 'h'> & { sign?: string })[]): Steps<{ mesh: THREE.Mesh; dispose(): void } | null> {
  const walls = lots.flatMap((l) => (ON[l.sign ?? ''] ?? []).map(([picture, side]) => ({ l, picture, side })));
  if (typeof document === 'undefined' || !walls.length) return null;
  const canvas = document.createElement('canvas');
  canvas.width = W * 2;
  canvas.height = H * 3;
  const ctx = canvas.getContext('2d')!;
  for (let k = 0; k < PAINTINGS.length; k++) {
    ctx.save();
    ctx.translate((k % 2) * W, (k >> 1) * H);
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();
    PAINTINGS[k](ctx);
    for (let i = 0; i < 420; i++) { const a = Math.abs(Math.sin(i * 12.9898 + k) * 43758.5) % 1, b = Math.abs(Math.sin(i * 78.233 + k) * 12543.1) % 1; ctx.fillStyle = i % 3 ? 'rgba(250,240,224,.1)' : 'rgba(40,30,40,.07)'; ctx.fillRect(a * W, b * H, 3 + (i % 9) * 4, 1.5 + (i % 4)); }
    ctx.restore();
    yield 'palmera: murals';
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const pos: number[] = [], nor: number[] = [], uvs: number[] = [], idx: number[] = [];
  for (const { l, picture, side } of walls) {
    const c = Math.cos(l.rot), s = Math.sin(l.rot), nx = side * c, nz = -side * s, w = l.d * 0.86, h = Math.min(l.h - 1.5, (w * H) / W), x = l.x + nx * (l.w / 2 + 0.05), z = l.z + nz * (l.w / 2 + 0.05), i = pos.length / 3, u0 = (picture % 2) / 2, v0 = 1 - ((picture >> 1) + 1) / 3;
    for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
      pos.push(x + (nz * u * w) / 2, 0.6 + v * h, z - (nx * u * w) / 2);
      nor.push(nx, 0, nz);
      uvs.push(u0 + 0.002 + ((u + 1) / 2) * 0.496, v0 + 0.002 + v * 0.329);
    }
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  m.name = 'palmera-murals';
  const paint: N = texture(map, uv());
  m.colorNode = vec4(paint.rgb.mul(islandEnv.wetness.mul(-0.25).add(0.94)), 1);
  addWorldLight(m, { sirens: true });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'palmera-murals';
  mesh.receiveShadow = true;
  return { mesh, dispose() { g.dispose(); m.dispose(); map.dispose(); } };
}
