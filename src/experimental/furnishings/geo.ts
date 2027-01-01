/**
 * Pure TypeScript smooth beveled/lathed/sculpted mesh builders (`src/experimental/furnishings/geo.ts`).
 *
 * ZERO plain un-beveled boxes! Every panel, tabletop, cushion, frame & leg uses chamfered edges,
 * curved lofted profiles, or revolved lathe silhouettes so grazing light catches crisp highlights.
 * Zero Three.js / DOM imports.
 */
import type { FurnishMeshArrays } from './types';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class PartBuilder {
  private pos: number[] = [];
  private nrm: number[] = [];
  private uv: number[] = [];
  private idx: number[] = [];

  addVert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): number {
    const l = Math.hypot(nx, ny, nz) || 1;
    const id = this.pos.length / 3;
    this.pos.push(x, y, z);
    this.nrm.push(nx / l, ny / l, nz / l);
    this.uv.push(u, v);
    return id;
  }

  addQuad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, a, c, d);
  }

  addTri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  /**
   * Rounded / chamfered rectangular block with smooth beveled normals so EVERY edge catches light!
   * `segs` controls bevel roundness (`1` = crisp mitered chamfer, `2` = soft rolled cushion edge).
   */
  roundedBox(
    cx: number, cy: number, cz: number,
    w: number, h: number, d: number,
    bevel = 0.014,
    segs = 2,
    rotX = 0, rotY = 0, rotZ = 0,
  ): this {
    const r = Math.min(bevel, w * 0.42, h * 0.42, d * 0.42);
    const ix = Math.max(0.0005, w * 0.5 - r);
    const iy = Math.max(0.0005, h * 0.5 - r);
    const iz = Math.max(0.0005, d * 0.5 - r);

    // Build via 3-axis superellipsoid-clamped cube grid so corners & edges have continuous smooth normals!
    const n = segs >= 2 ? 4 : 3;
    const vals: number[] = [];
    if (n === 3) {
      vals.push(-1, -0.82, 0.82, 1);
    } else {
      vals.push(-1, -0.88, -0.58, 0.58, 0.88, 1);
    }
    const m = vals.length - 1;

    const cX = Math.cos(rotX), sX = Math.sin(rotX);
    const cY = Math.cos(rotY), sY = Math.sin(rotY);
    const cZ = Math.cos(rotZ), sZ = Math.sin(rotZ);
    const xform = (vx: number, vy: number, vz: number): [number, number, number] => {
      // Z -> X -> Y Euler
      const x1 = vx * cZ - vy * sZ, y1 = vx * sZ + vy * cZ, z1 = vz;
      const y2 = y1 * cX - z1 * sX, z2 = y1 * sX + z1 * cX, x2 = x1;
      const x3 = x2 * cY + z2 * sY, z3 = -x2 * sY + z2 * cY, y3 = y2;
      return [cx + x3, cy + y3, cz + z3];
    };
    const rotN = (nx: number, ny: number, nz: number): [number, number, number] => {
      const x1 = nx * cZ - ny * sZ, y1 = nx * sZ + ny * cZ, z1 = nz;
      const y2 = y1 * cX - z1 * sX, z2 = y1 * sX + z1 * cX, x2 = x1;
      return [x2 * cY + z2 * sY, y2, -x2 * sY + z2 * cY];
    };

    const project = (fx: number, fy: number, fz: number): [number, number, number, number, number, number] => {
      const px = fx * (w * 0.5);
      const py = fy * (h * 0.5);
      const pz = fz * (d * 0.5);
      const clx = Math.max(-ix, Math.min(ix, px));
      const cly = Math.max(-iy, Math.min(iy, py));
      const clz = Math.max(-iz, Math.min(iz, pz));
      let dx = px - clx, dy = py - cly, dz = pz - clz;
      const dl = Math.hypot(dx, dy, dz);
      if (dl < 1e-6) {
        const ax = Math.abs(fx), ay = Math.abs(fy), az = Math.abs(fz);
        if (ax >= ay && ax >= az) { dx = Math.sign(fx) || 1; dy = dz = 0; }
        else if (ay >= az) { dy = Math.sign(fy) || 1; dx = dz = 0; }
        else { dz = Math.sign(fz) || 1; dx = dy = 0; }
        return [clx + dx * r, cly + dy * r, clz + dz * r, dx, dy, dz];
      }
      dx /= dl; dy /= dl; dz /= dl;
      return [clx + dx * r, cly + dy * r, clz + dz * r, dx, dy, dz];
    };

    // Six faces `[uAxis, vAxis, fixedAxis, fixedSign]` oriented CCW outward!
    const faces: [number, number, number, number, number, number][] = [
      [0, 1, 2, 1, w, h],   // +Z
      [0, 1, 2, -1, w, h],  // -Z
      [2, 1, 0, 1, d, h],   // +X
      [2, 1, 0, -1, d, h],  // -X
      [0, 2, 1, 1, w, d],   // +Y
      [0, 2, 1, -1, w, d],  // -Y
    ];

    for (const [ua, va, fa, fs, uw, vh] of faces) {
      const grid: number[][] = [];
      for (let j = 0; j <= m; j++) {
        const row: number[] = [];
        for (let i = 0; i <= m; i++) {
          const fc = [0, 0, 0];
          fc[ua] = vals[i];
          fc[va] = vals[j];
          fc[fa] = fs;
          const [px, py, pz, nx, ny, nz] = project(fc[0], fc[1], fc[2]);
          const [wx, wy, wz] = xform(px, py, pz);
          const [wnx, wny, wnz] = rotN(nx, ny, nz);
          row.push(this.addVert(wx, wy, wz, wnx, wny, wnz, (vals[i] * 0.5 + 0.5) * uw, (vals[j] * 0.5 + 0.5) * vh));
        }
        grid.push(row);
      }
      // Flip winding cleanly per face orientation so outward normals point strictly away from center!
      const flip = (fa === 2 && fs < 0) || (fa === 0 && fs > 0) || (fa === 1 && fs > 0);
      for (let j = 0; j < m; j++) {
        for (let i = 0; i < m; i++) {
          const a = grid[j][i], b = grid[j][i + 1], c = grid[j + 1][i + 1], dd = grid[j + 1][i];
          if (flip) this.addQuad(a, dd, c, b);
          else this.addQuad(a, b, c, dd);
        }
      }
    }
    return this;
  }

  /** Revolved smooth lathe surface around vertical `Y` axis (`[radius, y]` profile list!). */
  lathe(
    cx: number, cy: number, cz: number,
    profile: readonly (readonly [number, number])[],
    radialSegs = 16,
    closedAngle = Math.PI * 2,
    startAngle = 0,
    rotX = 0, rotZ = 0,
  ): this {
    const rings: number[][] = [];
    const cX = Math.cos(rotX), sX = Math.sin(rotX);
    const cZ = Math.cos(rotZ), sZ = Math.sin(rotZ);
    const xf = (vx: number, vy: number, vz: number): [number, number, number] => {
      const x1 = vx * cZ - vy * sZ, y1 = vx * sZ + vy * cZ;
      return [cx + x1, cy + y1 * cX - vz * sX, cz + y1 * sX + vz * cX];
    };
    const rn = (nx: number, ny: number, nz: number): [number, number, number] => {
      const x1 = nx * cZ - ny * sZ, y1 = nx * sZ + ny * cZ;
      return [x1, y1 * cX - nz * sX, y1 * sX + nz * cX];
    };

    for (let k = 0; k < profile.length; k++) {
      const [rad, py] = profile[k];
      const prev = profile[Math.max(0, k - 1)];
      const next = profile[Math.min(profile.length - 1, k + 1)];
      const dr = next[0] - prev[0];
      const dy = next[1] - prev[1];
      // Outward radial normal perpendicular to profile tangent `(dr, dy)`
      const nR = dy;
      const nY = -dr;
      const row: number[] = [];
      for (let s = 0; s <= radialSegs; s++) {
        const u = s / radialSegs;
        const a = startAngle + u * closedAngle;
        const ca = Math.cos(a), sa = Math.sin(a);
        const [wx, wy, wz] = xf(ca * rad, py, sa * rad);
        const [wnx, wny, wnz] = rn(ca * nR, nY, sa * nR);
        row.push(this.addVert(wx, wy, wz, wnx, wny, wnz, u * Math.max(0.2, rad * 4), k / Math.max(1, profile.length - 1)));
      }
      rings.push(row);
    }
    for (let k = 0; k < profile.length - 1; k++) {
      for (let s = 0; s < radialSegs; s++) {
        const a = rings[k][s], b = rings[k][s + 1], c = rings[k + 1][s + 1], d = rings[k + 1][s];
        this.addQuad(a, d, c, b);
      }
    }
    return this;
  }

  /** Smooth torus / curved chrome rail or footrest ring. */
  torus(
    cx: number, cy: number, cz: number,
    majorR: number, minorR: number,
    majorSegs = 20, minorSegs = 8,
    arc = Math.PI * 2,
    rotX = 0,
  ): this {
    const cX = Math.cos(rotX), sX = Math.sin(rotX);
    const rings: number[][] = [];
    for (let i = 0; i <= majorSegs; i++) {
      const u = i / majorSegs;
      const a = u * arc;
      const ca = Math.cos(a), sa = Math.sin(a);
      const row: number[] = [];
      for (let j = 0; j <= minorSegs; j++) {
        const v = j / minorSegs;
        const b = v * Math.PI * 2;
        const cb = Math.cos(b), sb = Math.sin(b);
        const rx = (majorR + minorR * cb) * ca;
        const ry = minorR * sb;
        const rz = (majorR + minorR * cb) * sa;
        const nx = cb * ca, ny = sb, nz = cb * sa;
        row.push(this.addVert(
          cx + rx, cy + ry * cX - rz * sX, cz + ry * sX + rz * cX,
          nx, ny * cX - nz * sX, ny * sX + nz * cX,
          u * majorR * 4, v,
        ));
      }
      rings.push(row);
    }
    for (let i = 0; i < majorSegs; i++) {
      for (let j = 0; j < minorSegs; j++) {
        this.addQuad(rings[i][j], rings[i + 1][j], rings[i + 1][j + 1], rings[i][j + 1]);
      }
    }
    return this;
  }

  /** Smooth arched tapered leg / pipe between two 3D endpoints. */
  rod(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    r0: number, r1: number, segs = 10,
  ): this {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    const len = Math.hypot(dx, dy, dz) || 1;
    const ty = [dx / len, dy / len, dz / len];
    const ref = Math.abs(ty[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const tx = [ty[1] * ref[2] - ty[2] * ref[1], ty[2] * ref[0] - ty[0] * ref[2], ty[0] * ref[1] - ty[1] * ref[0]];
    const txl = Math.hypot(tx[0], tx[1], tx[2]) || 1;
    tx[0] /= txl; tx[1] /= txl; tx[2] /= txl;
    const tz = [ty[1] * tx[2] - ty[2] * tx[1], ty[2] * tx[0] - ty[0] * tx[2], ty[0] * tx[1] - ty[1] * tx[0]];
    const r0ids: number[] = [], r1ids: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const nx = tx[0] * ca + tz[0] * sa, ny = tx[1] * ca + tz[1] * sa, nz = tx[2] * ca + tz[2] * sa;
      r0ids.push(this.addVert(x0 + nx * r0, y0 + ny * r0, z0 + nz * r0, nx, ny, nz, i / segs, 0));
      r1ids.push(this.addVert(x1 + nx * r1, y1 + ny * r1, z1 + nz * r1, nx, ny, nz, i / segs, len));
    }
    for (let i = 0; i < segs; i++) {
      this.addQuad(r0ids[i], r0ids[i + 1], r1ids[i + 1], r1ids[i]);
    }
    // Cap ends
    const c0 = this.addVert(x0, y0, z0, -ty[0], -ty[1], -ty[2], 0.5, 0.5);
    const c1 = this.addVert(x1, y1, z1, ty[0], ty[1], ty[2], 0.5, 0.5);
    for (let i = 0; i < segs; i++) {
      this.addTri(c0, r0ids[i + 1], r0ids[i]);
      this.addTri(c1, r1ids[i], r1ids[i + 1]);
    }
    return this;
  }

  /** Soft sculpted pillow / tufted cushion mesh using puffed cosine profile. */
  pillow(cx: number, cy: number, cz: number, w: number, h: number, d: number, segs = 6, rotX = 0, rotY = 0): this {
    const cX = Math.cos(rotX), sX = Math.sin(rotX);
    const cY = Math.cos(rotY), sY = Math.sin(rotY);
    const xf = (x: number, y: number, z: number): [number, number, number] => {
      const y1 = y * cX - z * sX, z1 = y * sX + z * cX;
      return [cx + x * cY + z1 * sY, cy + y1, cz - x * sY + z1 * cY];
    };
    const rn = (x: number, y: number, z: number): [number, number, number] => {
      const y1 = y * cX - z * sX, z1 = y * sX + z * cX;
      return [x * cY + z1 * sY, y1, -x * sY + z1 * cY];
    };
    for (const side of [1, -1]) {
      const grid: number[][] = [];
      for (let j = 0; j <= segs; j++) {
        const v = j / segs;
        const fz = (v - 0.5) * 2;
        const row: number[] = [];
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          const fx = (u - 0.5) * 2;
          const edge = Math.max(0, 1 - Math.pow(fx * fx, 1.35)) * Math.max(0, 1 - Math.pow(fz * fz, 1.35));
          const py = side * (h * 0.5) * Math.pow(edge, 0.52);
          const nx = side * fx * 0.65;
          const nz = side * fz * 0.65;
          const ny = side * Math.max(0.28, Math.sqrt(Math.max(0.08, edge)));
          const [wx, wy, wz] = xf(fx * w * 0.5, py, fz * d * 0.5);
          const [wnx, wny, wnz] = rn(nx, ny, nz);
          row.push(this.addVert(wx, wy, wz, wnx, wny, wnz, u * w * 2, v * d * 2));
        }
        grid.push(row);
      }
      for (let j = 0; j < segs; j++) {
        for (let i = 0; i < segs; i++) {
          if (side > 0) this.addQuad(grid[j][i], grid[j + 1][i], grid[j + 1][i + 1], grid[j][i + 1]);
          else this.addQuad(grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]);
        }
      }
    }
    return this;
  }

  /** Sinusoidal pleated fabric curtain panel (`pleats` vertical folds!). */
  pleatedPanel(
    cx: number, yTop: number, cz: number,
    width: number, height: number, pleats = 6, amp = 0.055, segX = 24, segY = 6,
  ): this {
    for (const side of [1, -1]) {
      const grid: number[][] = [];
      for (let j = 0; j <= segY; j++) {
        const v = j / segY;
        const flare = 0.72 + v * 0.28;
        const y = yTop - v * height;
        const row: number[] = [];
        for (let i = 0; i <= segX; i++) {
          const u = i / segX;
          const x = cx + (u - 0.5) * width;
          const phase = u * Math.PI * 2 * pleats;
          const z = cz + Math.sin(phase) * amp * flare + side * 0.004;
          const dzdx = Math.cos(phase) * amp * flare * ((Math.PI * 2 * pleats) / Math.max(0.1, width));
          const nx = side * -dzdx;
          const nz = side;
          row.push(this.addVert(x, y, z, nx, 0, nz, u * width * 2, v * height * 2));
        }
        grid.push(row);
      }
      for (let j = 0; j < segY; j++) {
        for (let i = 0; i < segX; i++) {
          if (side > 0) this.addQuad(grid[j][i], grid[j + 1][i], grid[j + 1][i + 1], grid[j][i + 1]);
          else this.addQuad(grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]);
        }
      }
    }
    return this;
  }

  /**
   * Curved stadium-oval hollow basin / bathtub loft with smooth rounded interior walls,
   * thick rolled rim lip, and sloped reclining backrest end (`+X`).
   */
  ovalBasin(
    cx: number, yBase: number, cz: number,
    outerLen: number, outerWid: number, height: number,
    rimT = 0.068,
    segPerLoop = 36,
    reclineSlope = 0.14,
  ): this {
    // Superellipse/stadium point around angle `a`
    const pt = (a: number, halfL: number, halfW: number, p = 2.6): [number, number] => {
      const ca = Math.cos(a), sa = Math.sin(a);
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / p);
      const sz = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / p);
      return [sx * halfL, sz * halfW];
    };
    const hL = outerLen * 0.5, hW = outerWid * 0.5;
    const iL = Math.max(0.05, hL - rimT), iW = Math.max(0.04, hW - rimT);
    // Profile rings `(scaleX_inner_vs_outer, yFrac, isInnerSlope)` from outer floor up over rolled rim down into rounded floor!
    const stations: { sL: number; sW: number; y: number; backSlope: number }[] = [
      { sL: hL * 0.88, sW: hW * 0.88, y: yBase + 0.00, backSlope: 0 },
      { sL: hL * 0.96, sW: hW * 0.96, y: yBase + height * 0.18, backSlope: 0 },
      { sL: hL * 1.00, sW: hW * 1.00, y: yBase + height * 0.86, backSlope: 0 },
      { sL: hL * 1.02, sW: hW * 1.02, y: yBase + height * 0.96, backSlope: 0 },
      { sL: (hL + iL) * 0.50, sW: (hW + iW) * 0.50, y: yBase + height * 1.00, backSlope: 0 },
      { sL: iL * 1.01, sW: iW * 1.01, y: yBase + height * 0.94, backSlope: 0 },
      { sL: iL * 0.98, sW: iW * 0.98, y: yBase + height * 0.72, backSlope: reclineSlope * 0.35 },
      { sL: iL * 0.88, sW: iW * 0.88, y: yBase + height * 0.34, backSlope: reclineSlope * 0.85 },
      { sL: iL * 0.74, sW: iW * 0.72, y: yBase + height * 0.17, backSlope: reclineSlope * 0.50 },
      { sL: iL * 0.42, sW: iW * 0.42, y: yBase + height * 0.13, backSlope: 0 },
    ];
    const rings: number[][] = [];
    for (let k = 0; k < stations.length; k++) {
      const st = stations[k];
      const prev = stations[Math.max(0, k - 1)];
      const next = stations[Math.min(stations.length - 1, k + 1)];
      const row: number[] = [];
      for (let i = 0; i <= segPerLoop; i++) {
        const a = (i / segPerLoop) * Math.PI * 2;
        const [x0, z0] = pt(a, st.sL, st.sW);
        const shiftX = Math.cos(a) > 0 ? -Math.cos(a) * st.backSlope : 0;
        const px = cx + x0 + shiftX;
        const pz = cz + z0;
        const [pxP, pzP] = pt(a, prev.sL, prev.sW);
        const [pxN, pzN] = pt(a, next.sL, next.sW);
        const dr = Math.hypot(pxN - pxP, pzN - pzP) * (next.sL >= prev.sL ? 1 : -1);
        const dy = next.y - prev.y;
        const ca = Math.cos(a), sa = Math.sin(a);
        const nRad = dy;
        const nY = -dr;
        row.push(this.addVert(px, st.y, pz, ca * nRad, nY, sa * nRad, i / segPerLoop, k / (stations.length - 1)));
      }
      rings.push(row);
    }
    for (let k = 0; k < rings.length - 1; k++) {
      for (let i = 0; i < segPerLoop; i++) {
        this.addQuad(rings[k][i], rings[k + 1][i], rings[k + 1][i + 1], rings[k][i + 1]);
      }
    }
    // Inner smooth rounded bottom cap + outer floor cap
    const inBot = this.addVert(cx, yBase + height * 0.125, cz, 0, 1, 0, 0.5, 0.5);
    const outBot = this.addVert(cx, yBase, cz, 0, -1, 0, 0.5, 0.5);
    const last = rings.length - 1;
    for (let i = 0; i < segPerLoop; i++) {
      this.addTri(inBot, rings[last][i], rings[last][i + 1]);
      this.addTri(outBot, rings[0][i + 1], rings[0][i]);
    }
    return this;
  }

  /** Sculpted gently arched broad plant leaf blade springing from base `(x0, y0, z0)`. */
  archLeaf(
    x0: number, y0: number, z0: number,
    yaw: number, pitch: number, len: number, width: number, droop = 0.24, segs = 4,
  ): this {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const rows: [number, number][] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const dist = t * len;
      const archY = Math.sin(t * Math.PI * 0.5) * sp * len - t * t * droop * len;
      const halfW = width * 0.5 * Math.sin(Math.pow(t, 0.65) * Math.PI);
      const px = dist * cp;
      const nx = -Math.sin(t * droop * 2.2) * 0.35;
      const ny = 0.92;
      const wlX = x0 + px * cy - halfW * sy;
      const wlZ = z0 + px * sy + halfW * cy;
      const wrX = x0 + px * cy + halfW * sy;
      const wrZ = z0 + px * sy - halfW * cy;
      const ly = y0 + archY;
      rows.push([
        this.addVert(wlX, ly, wlZ, nx * cy, ny, nx * sy, 0, t),
        this.addVert(wrX, ly, wrZ, nx * cy, ny, nx * sy, 1, t),
      ]);
    }
    for (let i = 0; i < segs; i++) {
      this.addQuad(rows[i][0], rows[i + 1][0], rows[i + 1][1], rows[i][1]);
      this.addQuad(rows[i][1], rows[i + 1][1], rows[i + 1][0], rows[i][0]);
    }
    return this;
  }

  build(): FurnishMeshArrays {
    return {
      positions: new Float32Array(this.pos),
      normals: new Float32Array(this.nrm),
      uvs: new Float32Array(this.uv),
      indices: new Uint32Array(this.idx),
      triangleCount: this.idx.length / 3,
    };
  }
}
