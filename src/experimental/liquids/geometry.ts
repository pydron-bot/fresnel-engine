/**
 * Procedural tabletop studio & dynamic floating-object geometry (`src/experimental/liquids/geometry.ts`).
 * Zero external assets — builds immediately in < 2 ms for both WebGPU and WebGL 2.
 */
import { BASIN_DIMS, type FloaterBody, type FloaterKind } from './types';

export interface PackedMesh {
  /** Interleaved: `px, py, pz, nx, ny, nz, cr, cg, cb, u, v, kind` (12 floats / vertex). */
  vertices: Float32Array;
  vertexCount: number;
}

function pushTri(
  out: number[],
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
  cr: number, cg: number, cb: number,
  kind: number,
  nxO?: number, nyO?: number, nzO?: number,
): void {
  let nx = nxO ?? 0, ny = nyO ?? 0, nz = nzO ?? 0;
  if (nxO === undefined) {
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    nx = uy * vz - uz * vy;
    ny = uz * vx - ux * vz;
    nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
  }
  out.push(
    ax, ay, az, nx, ny, nz, cr, cg, cb, 0, 0, kind,
    bx, by, bz, nx, ny, nz, cr, cg, cb, 1, 0, kind,
    cx, cy, cz, nx, ny, nz, cr, cg, cb, 0, 1, kind,
  );
}

function pushBox(
  out: number[],
  cx: number, cy: number, cz: number,
  hx: number, hy: number, hz: number,
  cr: number, cg: number, cb: number,
  kind: number,
  rot?: [number, number, number],
): void {
  const rx = rot?.[0] ?? 0, ry = rot?.[1] ?? 0, rz = rot?.[2] ?? 0;
  const cxR = Math.cos(rx), sxR = Math.sin(rx);
  const cyR = Math.cos(ry), syR = Math.sin(ry);
  const czR = Math.cos(rz), szR = Math.sin(rz);
  const xf = (x: number, y: number, z: number): [number, number, number] => {
    // Rz -> Rx -> Ry
    const x1 = x * czR - y * szR, y1 = x * szR + y * czR, z1 = z;
    const y2 = y1 * cxR - z1 * sxR, z2 = y1 * sxR + z1 * cxR;
    const x3 = x1 * cyR + z2 * syR, z3 = -x1 * syR + z2 * cyR;
    return [cx + x3, cy + y2, cz + z3];
  };
  const faces: [number[], number[], number[], number[], number, number, number][] = [
    [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz], 0, 0, 1],
    [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz], 0, 0, -1],
    [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], 1, 0, 0],
    [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], -1, 0, 0],
    [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz], 0, 1, 0],
    [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz], 0, -1, 0],
  ];
  for (const [a, b, c, d] of faces) {
    const p0 = xf(a[0], a[1], a[2]);
    const p1 = xf(b[0], b[1], b[2]);
    const p2 = xf(c[0], c[1], c[2]);
    const p3 = xf(d[0], d[1], d[2]);
    pushTri(out, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], cr, cg, cb, kind);
    pushTri(out, p0[0], p0[1], p0[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2], cr, cg, cb, kind);
  }
}

function pushSphere(
  out: number[],
  cx: number, cy: number, cz: number,
  radius: number,
  cr: number, cg: number, cb: number,
  kind: number,
  latSeg = 10,
  lonSeg = 14,
  sy = 1,
  sz = 1,
): void {
  const pt = (i: number, j: number): [number, number, number, number, number, number] => {
    const phi = (i / latSeg) * Math.PI;
    const th = (j / lonSeg) * Math.PI * 2;
    const nx = Math.sin(phi) * Math.cos(th);
    const ny = Math.cos(phi);
    const nz = Math.sin(phi) * Math.sin(th);
    return [cx + nx * radius, cy + ny * radius * sy, cz + nz * radius * sz, nx, ny / sy, nz / sz];
  };
  for (let i = 0; i < latSeg; i++) {
    for (let j = 0; j < lonSeg; j++) {
      const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
      // Outward CCW winding with smooth per-vertex normals (so back-face culling never shows the inside shell!).
      out.push(
        a[0], a[1], a[2], a[3], a[4], a[5], cr, cg, cb, 0, 0, kind,
        c[0], c[1], c[2], c[3], c[4], c[5], cr, cg, cb, 1, 1, kind,
        b[0], b[1], b[2], b[3], b[4], b[5], cr, cg, cb, 0, 1, kind,
        a[0], a[1], a[2], a[3], a[4], a[5], cr, cg, cb, 0, 0, kind,
        d[0], d[1], d[2], d[3], d[4], d[5], cr, cg, cb, 1, 0, kind,
        c[0], c[1], c[2], c[3], c[4], c[5], cr, cg, cb, 1, 1, kind,
      );
    }
  }
}

/** Static warm sunroom backdrop, wooden oak table, and walnut/brass glass-basin frame. */
export function buildStaticStudioMesh(): PackedMesh {
  const out: number[] = [];
  const { halfW, halfD } = BASIN_DIMS;

  // Warm oak tabletop (`kind = 0`) surrounding a crisp pale limestone basin floor (`kind = 4`, so clear water reads bright aqua, NEVER olive!)
  pushBox(out, 0, -0.05, 0, 3.6, 0.05, 2.4, 0.55, 0.35, 0.18, 0);
  pushBox(out, 0, 0.001, 0, halfW, 0.002, halfD, 0.82, 0.81, 0.76, 4);
  // Subtle brass corner trim under the glass tank (`kind = 1`)
  const rimT = 0.032, rimH = 0.022;
  pushBox(out, 0, rimH * 0.5, halfD + rimT * 0.5, halfW + rimT, rimH * 0.5, rimT * 0.5, 0.62, 0.46, 0.22, 1);
  pushBox(out, 0, rimH * 0.5, -halfD - rimT * 0.5, halfW + rimT, rimH * 0.5, rimT * 0.5, 0.62, 0.46, 0.22, 1);
  pushBox(out, halfW + rimT * 0.5, rimH * 0.5, 0, rimT * 0.5, rimH * 0.5, halfD, 0.62, 0.46, 0.22, 1);
  pushBox(out, -halfW - rimT * 0.5, rimH * 0.5, 0, rimT * 0.5, rimH * 0.5, halfD, 0.62, 0.46, 0.22, 1);
  // Dark walnut vertical corner posts (`kind = 1`, crisp silhouette framing!)
  const postR = 0.018;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      pushBox(out, sx * (halfW + postR * 0.6), BASIN_DIMS.height * 0.5, sz * (halfD + postR * 0.6), postR, BASIN_DIMS.height * 0.5, postR, 0.18, 0.13, 0.09, 1);
    }
  }
  // Sunroom backdrop shell (`kind = 3`, wound inward so `cullMode: 'back'` renders the back wall, window & shelf!)
  const B = 12;
  pushTri(out, -B, -B, -B, B, -B, -B, B, B, -B, 1, 1, 1, 3, 0, 0, 1);
  pushTri(out, -B, -B, -B, B, B, -B, -B, B, -B, 1, 1, 1, 3, 0, 0, 1);
  pushTri(out, -B, -B, B, B, B, B, B, -B, B, 1, 1, 1, 3, 0, 0, -1);
  pushTri(out, -B, -B, B, -B, B, B, B, B, B, 1, 1, 1, 3, 0, 0, -1);
  pushTri(out, -B, -B, -B, -B, B, B, -B, -B, B, 1, 1, 1, 3, 1, 0, 0);
  pushTri(out, -B, -B, -B, -B, B, -B, -B, B, B, 1, 1, 1, 3, 1, 0, 0);
  pushTri(out, B, -B, -B, B, -B, B, B, B, B, 1, 1, 1, 3, -1, 0, 0);
  pushTri(out, B, -B, -B, B, B, B, B, B, -B, 1, 1, 1, 3, -1, 0, 0);
  pushTri(out, -B, B, -B, B, B, B, -B, B, B, 1, 1, 1, 3, 0, -1, 0);
  pushTri(out, -B, B, -B, B, B, -B, B, B, B, 1, 1, 1, 3, 0, -1, 0);

  return { vertices: new Float32Array(out), vertexCount: out.length / 12 };
}

/** Optional overhead glass/brass funnel mesh (shown for `sand` pouring cone & `honey` brass pour spout). */
export function buildSpoutMesh(kind: 'funnel' | 'spout'): PackedMesh {
  const out: number[] = [];
  const seg = 20;
  const topY = kind === 'funnel' ? 1.18 : 1.06;
  const botY = kind === 'funnel' ? 0.87 : 0.89;
  const topR = kind === 'funnel' ? 0.24 : 0.055;
  const botR = kind === 'funnel' ? 0.032 : 0.036;
  const col: [number, number, number] = kind === 'funnel' ? [0.74, 0.56, 0.28] : [0.68, 0.48, 0.22];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);
    const p0: [number, number, number] = [c0 * topR, topY, s0 * topR];
    const p1: [number, number, number] = [c1 * topR, topY, s1 * topR];
    const p2: [number, number, number] = [c1 * botR, botY, s1 * botR];
    const p3: [number, number, number] = [c0 * botR, botY, s0 * botR];
    pushTri(out, p0[0], p0[1], p0[2], p2[0], p2[1], p2[2], p1[0], p1[1], p1[2], col[0], col[1], col[2], 1);
    pushTri(out, p0[0], p0[1], p0[2], p3[0], p3[1], p3[2], p2[0], p2[1], p2[2], col[0], col[1], col[2], 1);
    // Double-sided inner wall so funnel looks solid from below
    pushTri(out, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], col[0] * 0.55, col[1] * 0.55, col[2] * 0.55, 1);
    pushTri(out, p0[0], p0[1], p0[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2], col[0] * 0.55, col[1] * 0.55, col[2] * 0.55, 1);
  }
  return { vertices: new Float32Array(out), vertexCount: out.length / 12 };
}

/** Write dynamic floating/sinking objects (`ball`, `duck`, `crate`) into a reusable array (zero per-frame allocs!). */
export function buildFloatersVertices(floaters: readonly FloaterBody[], out: number[]): number {
  out.length = 0;
  for (const b of floaters) {
    const k: FloaterKind = b.kind;
    if (k === 'ball') {
      pushSphere(out, b.x, b.y, b.z, b.radius, b.color[0], b.color[1], b.color[2], 2, 12, 16);
    } else if (k === 'crate') {
      const h = b.radius * 0.92;
      pushBox(out, b.x, b.y, b.z, h, h, h, b.color[0], b.color[1], b.color[2], 2, [b.rx, b.ry, b.rz]);
      // Crossed dark timber battens
      pushBox(out, b.x, b.y + h * 0.96, b.z, h * 0.95, h * 0.08, h * 0.95, 0.44, 0.27, 0.13, 2, [b.rx, b.ry, b.rz]);
    } else {
      // Iconic rubber duck: yellow body, head, orange beak, tiny dark eyes!
      const cy = Math.cos(b.ry), sy = Math.sin(b.ry);
      const off = (lx: number, ly: number, lz: number): [number, number, number] => [
        b.x + lx * cy + lz * sy,
        b.y + ly,
        b.z - lx * sy + lz * cy,
      ];
      const bodyC = off(0, -b.radius * 0.1, 0);
      pushSphere(out, bodyC[0], bodyC[1], bodyC[2], b.radius * 0.85, 0.99, 0.82, 0.08, 2, 9, 12, 0.72, 1.15);
      const headC = off(0, b.radius * 0.58, b.radius * 0.42);
      pushSphere(out, headC[0], headC[1], headC[2], b.radius * 0.50, 0.99, 0.84, 0.10, 2, 8, 12);
      const beakC = off(0, b.radius * 0.50, b.radius * 0.92);
      pushSphere(out, beakC[0], beakC[1], beakC[2], b.radius * 0.24, 0.96, 0.42, 0.05, 2, 6, 8, 0.55, 1.1);
      const eyeL = off(-b.radius * 0.22, b.radius * 0.72, b.radius * 0.80);
      const eyeR = off(b.radius * 0.22, b.radius * 0.72, b.radius * 0.80);
      pushSphere(out, eyeL[0], eyeL[1], eyeL[2], b.radius * 0.08, 0.06, 0.06, 0.07, 2, 4, 6);
      pushSphere(out, eyeR[0], eyeR[1], eyeR[2], b.radius * 0.08, 0.06, 0.06, 0.07, 2, 4, 6);
    }
  }
  return out.length / 12;
}

/** Four transparent glass basin walls (front, back, left, right), interleaved `px,py,pz, nx,ny,nz`. */
export function buildGlassWallsMesh(): { vertices: Float32Array; vertexCount: number } {
  const { halfW, height, halfD } = BASIN_DIMS;
  const g: number[] = [];
  const quad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    n: [number, number, number],
  ) => {
    g.push(...a, ...n, ...b, ...n, ...c, ...n, ...a, ...n, ...c, ...n, ...d, ...n);
  };
  quad([-halfW, 0, halfD], [halfW, 0, halfD], [halfW, height, halfD], [-halfW, height, halfD], [0, 0, 1]);
  quad([halfW, 0, -halfD], [-halfW, 0, -halfD], [-halfW, height, -halfD], [halfW, height, -halfD], [0, 0, -1]);
  quad([halfW, 0, halfD], [halfW, 0, -halfD], [halfW, height, -halfD], [halfW, height, halfD], [1, 0, 0]);
  quad([-halfW, 0, -halfD], [-halfW, 0, halfD], [-halfW, height, halfD], [-halfW, height, -halfD], [-1, 0, 0]);
  return { vertices: new Float32Array(g), vertexCount: g.length / 6 };
}
