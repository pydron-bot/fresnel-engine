import * as T from 'three/webgpu';
import type { GameMap } from '../sim/map';
import { W } from '../sim/weapons';

// Interleaving the edge lights with baked directional face colours keeps each assembly to one draw.
class Plates {
  private points: number[] = [];
  private colors: number[] = [];
  private readonly cube = new T.BoxGeometry();
  add(x: number, y: number, z: number, w: number, h: number, d: number, tint: number, angle = 0, light = 0) {
    const p = this.cube.attributes.position,
      n = this.cube.attributes.normal;
    const c = new T.Color(tint);
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    for (const i of this.cube.index!.array) {
      if (h <= 0.02 && n.getY(i) !== 1) continue; // flat painted markings
      const a = p.getX(i) * w,
        b = p.getY(i) * h;
      this.points.push(x + a * cos - b * sin, y + a * sin + b * cos, z + p.getZ(i) * d);
      const sun = n.getY(i) * cos + n.getX(i) * sin;
      const k = light || 0.66 + 0.25 * sun + 0.11 * n.getZ(i) + 0.06 * p.getY(i);
      this.colors.push(c.r * k, c.g * k, c.b * k);
    }
  }
  finish(name: string) {
    this.cube.dispose();
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.points, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3));
    const m = new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true }));
    m.name = name;
    return m;
  }
}

// Nightfall's outer yard, mounted on the far side of the collision walls.
export function gantries(map: GameMap, detailed: boolean) {
  const plates = new Plates();
  const iron = 0x34405a,
    edge = 0x9aacb9,
    orange = 0xf27a36,
    black = 0x18273d;
  for (const s of [-1, 1]) {
    const z = s * 36;
    plates.add(0, 12, z, 92, 0.7, 2.8, black);
    plates.add(0, 12.36, z, 92, 0.12, 3, orange);
    for (const x of [-35, -15, 15, 35]) {
      plates.add(x, 14, z, 3.5, 8, 3.2, iron);
      plates.add(x, 16.6, z, 3.9, 1.1, 3.6, orange);
      plates.add(x, 18, z, 4.1, 0.36, 3.7, edge);
      for (const dx of [-1, 1]) {
        plates.add(x + dx, 15, z - s * 1.65, 0.26, 6, 0.27, edge);
        plates.add(x + dx, 18.9, z, 0.08, 2, 0.08, black);
        plates.add(x + dx, 20, z, 0.19, 0.23, 0.19, 0xff4d28, 0, 4);
      }
      const dir = Math.sign(x);
      plates.add(x + dir * 4, 15.3, z, 8, 0.38, 1.2, iron);
      plates.add(x + dir * 4, 16.3, z, 8, 0.24, 1.2, edge);
      plates.add(x + dir * 5, 15, z - s * 0.4, 4, 0.18, 0.35, 0xffd58c, 0, 3);
      if (detailed)
        for (let i = 0; i < 7; i++)
          plates.add(x + dir * (i + 1), 15.8, z - s * 0.46, 0.16, 1.45, 0.19, iron, i % 2 ? 0.82 : -0.82);
    }
    {
      const x = 43.7 * s;
      plates.add(x, 11, 0, 3, 2, 71, black);
      for (let i = -30; i <= 30; i += 10) {
        plates.add(x, 10, i, 3.2, 6, 2.1, iron);
        plates.add(x, 13.15, i, 3.3, 0.44, 2.1, orange);
        plates.add(x, 12.55, i, 3.45, 0.23, 1.5, 0xffefa2, 0, 3);
      }
    }
    for (const x of [-30, -20, -10, 0, 10, 20, 30]) {
      plates.add(x, 9, s * 33.96, 9, 0.4, 0.12, black);
      plates.add(x, 9.04, s * 33.86, 7.5, 0.12, 0.08, 0x9de6ff, 0, 2.3);
    }
  }
  // Inset-to-the-eye service frames. No trim over the playable top face or into aiming lanes.
  for (const b of map.boxes) {
    if (b.kind !== 'wall' || b.max.y > 6) continue;
    const w = b.max.x - b.min.x,
      d = b.max.z - b.min.z,
      h = b.max.y - b.min.y;
    const x = b.min.x + w / 2,
      y = b.min.y + h / 2,
      z = b.min.z + d / 2;
    const stripe = b.team === 0 ? 0x409eff : b.team === 1 ? orange : 0xffb443;
    plates.add(x, y + h * 0.31, z, w + 0.07, 0.17, d + 0.07, stripe);
    for (const s of [-1, 1]) {
      for (const t of [-1, 1]) {
        const l = x + s * (w / 2 - 0.1),
          r = z + t * (d / 2 - 0.1);
        plates.add(l, y, r, 0.3, h, 0.3, black);
        if (!detailed) continue;
        plates.add(l, y + h * 0.36, r, 0.31, 0.37, 0.31, edge);
        plates.add(l, y + h * 0.22, r, 0.32, 0.075, 0.32, 0xffdc85, 0, 2);
      }
    }
    plates.add(x, b.min.y + 0.18, z, w + 0.11, 0.35, d + 0.11, black);
    plates.add(x, b.max.y - 0.065, z, w + 0.1, 0.16, d + 0.1, edge);
  }
  // Two service roads and the landing marks around each relay.
  for (const side of [-1, 1]) {
    for (let i = -8; i <= 8; i++) {
      plates.add(4 * side, 0.016, i * 3.5, 0.095, 0.012, 2.9, 0xffbd60);
      plates.add(4.22 * side, 0.016, i * 3.5, 0.05, 0.012, 3.5, 0xe0d8bc);
    }
    for (const z of [-21, 0, 21])
      for (let k = 0; k < 7; k++) {
        plates.add(side * (6.45 + k * 0.17), 0.02, z, 0.082, 0.015, 1.6 - Math.abs(k - 3) * 0.34, 0xffb443);
      }
  }
  return plates.finish('Array • dock braces and lane inlays');
}

export function freighter() {
  const p = new Plates();
  const base = 0x273350;
  p.add(0, 0, 0, 15, 1.3, 3.3, base);
  p.add(5, 0.65, 0, 4, 1.2, 2.9, 0x91a1ae);
  p.add(6.6, 0.9, 0, 1, 0.48, 3, 0x9decff, 0, 2);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      p.add(2.8 - 1.94 * i, -0.52, side * 1.12, 1.76, 2.52, 1.9, i === 1 ? 0xcad2dc : 0xef8241);
      p.add(2.8 - 1.94 * i, -0.42, side * 2.1, 1.8, 0.3, 0.12, base);
    }
    p.add(-4, 1.2, side * 2, 1.5, 3.3, 0.36, 0x556b81, 0.37);
    p.add(-5, 0.48, side * 2.4, 5, 1.4, 1.5, base);
    p.add(-7.6, 0.48, side * 2.4, 0.45, 1.23, 1.25, 0x68ecff, 0, 4);
    p.add(-8.33, 0.48, side * 2.4, 1.4, 0.51, 0.55, 0xbcfcff, 0, 4);
    p.add(-4.5, 2.9, side * 2, 0.3, 0.15, 0.32, 0xff5327, 0, 3);
  }
  return p.finish('Cassius • orbital tug');
}

export function patrol(ship: T.Object3D, t: number) {
  const a = t * 0.097 + 0.55;
  ship.position.set(Math.sin(a) * 62, 22 + 2 * Math.sin(3 * a), Math.cos(a) * 55);
  ship.rotation.set(0, a, -0.046 * Math.cos(3 * a));
}

// A dark-rimmed open reflex sight with a luminous front reference and ribbed heat sink.
export function rail(slot: number) {
  const p = new Plates();
  const smg = slot === W.Smg;
  const scatter = slot === W.Scatter;
  const y = smg ? 0.084 : scatter ? 0.104 : 0.095;
  const accent = smg ? 0xaffe52 : scatter ? 0xff9b38 : 0x4ce8ff;
  const width = scatter ? 0.092 : 0.105;
  p.add(0, y, -0.074, width, scatter ? 0.02 : 0.028, scatter ? 0.11 : 0.14, 0x242c3c);
  p.add(0, y + (scatter ? 0.068 : 0.085), -0.084, scatter ? 0.068 : 0.076, 0.011, 0.044, 0x778699);
  for (const s of [-1, 1]) {
    const sx = (scatter ? 0.043 : 0.05) * s;
    p.add(sx, y + (scatter ? 0.032 : 0.04), -0.082, 0.012, scatter ? 0.058 : 0.073, 0.048, 0x394966);
    p.add((scatter ? 0.038 : 0.044) * s, y + (scatter ? 0.06 : 0.076), -0.082, 0.014, 0.024, 0.048, 0x546783, 0.64 * s);
    p.add(sx, y + (scatter ? 0.03 : 0.038), -0.054, 0.007, 0.02, 0.004, accent, 0, 2);
    if (!scatter) {
      p.add(0.052 * s, y - 0.04, -0.235, 0.018, 0.087, 0.19, 0xc05722);
      for (let k = 0; k < 5; k++) p.add(0.062 * s, y - 0.038, -0.31 + k * 0.031, 0.007, 0.055, 0.012, 0x151e2c, 0.0);
    }
  }
  p.add(0, y + (scatter ? 0.034 : 0.043), -0.098, scatter ? 0.009 : 0.007, scatter ? 0.009 : 0.007, 0.004, scatter ? 0xff7722 : 0xff5522, 0, 4);
  return p.finish('Open reflex • charge rail');
}

// A single atlas holds the three relay designations, legible on either side of the yard.
export function servicePlates(map: GameMap) {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  const pos: number[] = [],
    uv: number[] = [],
    index: number[] = [];
  for (let i = 0; i < 3; i++) {
    const x = i * 256;
    ctx.fillStyle = '#152436';
    ctx.fillRect(x, 0, 256, 192);
    ctx.fillStyle = '#455971';
    ctx.fillRect(x + 4, 4, 248, 184);
    ctx.fillStyle = '#203148';
    ctx.fillRect(x + 7, 7, 242, 178);
    ctx.fillStyle = ['#ffb144', '#6bedff', '#ef8968'][i];
    ctx.fillRect(x + 13, 13, 230, 33);
    ctx.fillStyle = '#0f1826';
    ctx.font = '900 18px monospace';
    ctx.fillText('NF   /   RELAY   0' + (i + 1), x + 25, 36);
    ctx.font = '900 137px sans-serif';
    ctx.fillStyle = '#edf6ff';
    ctx.fillText('ABC'[i], x + 22, 162);
    for (let k = 0; k < 8; k++) {
      ctx.fillStyle = k % 2 ? '#718696' : '#0c1929';
      ctx.fillRect(x + 146, 62 + k * 9, 88, 5);
    }
    ctx.fillStyle = '#c1cdda';
    ctx.font = 'bold 14px monospace';
    ctx.fillText('DOCK  07', x + 154, 160);
    for (const px of [12, 238])
      for (const py of [52, 171]) {
        ctx.fillStyle = '#98a6b6';
        ctx.fillRect(x + px, py, 5, 5);
      }
  }
  for (const b of map.boxes) {
    const h = b.max.y - b.min.y;
    if (b.kind !== 'wall' || b.max.y > 6 || h < 1.8) continue;
    const x = (b.max.x + b.min.x) / 2,
      z = (b.max.z + b.min.z) / 2;
    const k = Math.abs(z) < 8 ? 0 : z < 0 ? 1 : 2;
    for (const sign of [-1, 1]) {
      const y = b.min.y + h * 0.45;
      const alongX = b.max.x - b.min.x > b.max.z - b.min.z;
      const w = Math.min(h * 0.28, 1.27);
      const offset = (index.length / 6) * 4;
      for (const s of [-1, 1])
        for (const t of [-1, 1]) {
          if (alongX) pos.push(x + t * w * sign, y + s * w * 0.75, sign > 0 ? b.max.z + 0.025 : b.min.z - 0.025);
          else pos.push(sign > 0 ? b.max.x + 0.025 : b.min.x - 0.025, y + s * w * 0.75, z - t * w * sign);
          uv.push((k + 0.5 + t * 0.49) / 3, 0.5 + s * 0.49);
        }
      index.push(offset, offset + 1, offset + 2, offset + 2, offset + 1, offset + 3);
    }
  }
  const a = new T.CanvasTexture(c);
  a.colorSpace = T.SRGBColorSpace;
  a.anisotropy = 4;
  const g = new T.BufferGeometry();
  g.setIndex(index);
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  const panel = new T.Mesh(g, new T.MeshBasicMaterial({ map: a }));
  panel.name = 'Array • sector identification';
  return panel;
}
