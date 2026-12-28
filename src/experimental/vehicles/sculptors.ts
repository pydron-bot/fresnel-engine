/**
 * High-craft rule-based parametric sculptors for all 18 unbadged vehicle classes.
 * Zero Three.js / DOM dependencies — outputs plain typed arrays (`body`, `glass`, `combined`)
 * plus ready-to-drive physics/gameplay metadata (`axles`, `seats`, `doors`, `driverEye`, `lamps`).
 *
 * Working frame inside sculptors: `x` forward, `y` left, `z` up (metres).
 * Output conversion to Three.js car frame (`+Z` forward, `+X` left, `+Y` up): `(y, z, x)`.
 */
import {
  clamp, lerp, lathe, loft, makeFrame, rbox, rotG, scaleG, seededRng, shiftG, stationRing, tube,
  type GeomData, type Pt2, type V3,
} from './geometry';
import { clampVehicleMeasures, getPreset, hexToLinear, stylizeCurbsideHex } from './presets';
import type {
  GeneratedVehicle, VehicleAxleMeta, VehicleDoorMeta, VehicleKind, VehicleLampSpec,
  VehicleLod, VehicleLook, VehicleMeasures, VehicleMeshArrays, VehicleMetadata, VehicleSeatMeta,
} from './types';

interface PartEntry {
  g: GeomData;
  col: [number, number, number];
}

class MeshCollector {
  readonly items: PartEntry[] = [];
  add(g: GeomData, hex: number, mirror = false): void {
    if (!g.F.length) return;
    const col = hexToLinear(hex);
    this.items.push({ g, col });
    if (mirror) {
      this.items.push({
        g: {
          V: g.V.map((v): V3 => [v[0], -v[1], v[2]]),
          F: g.F.map((f) => [f[0], f[2], f[1]]),
          N: g.N.map((n): V3 => [n[0], -n[1], n[2]]),
        },
        col,
      });
    }
  }
  toArrays(): VehicleMeshArrays {
    let nV = 0, nF = 0;
    for (const it of this.items) { nV += it.g.V.length; nF += it.g.F.length; }
    const positions = new Float32Array(nV * 3);
    const normals = new Float32Array(nV * 3);
    const colors = new Float32Array(nV * 3);
    const indices = new Uint32Array(nF * 3);
    let vo = 0, fo = 0;
    for (const { g, col } of this.items) {
      for (let i = 0; i < g.V.length; i++) {
        // Even permutation: (x=fwd, y=left, z=up) -> Three.js (X=left, Y=up, Z=fwd)
        const o = (vo + i) * 3;
        positions[o] = g.V[i][1];
        positions[o + 1] = g.V[i][2];
        positions[o + 2] = g.V[i][0];
        normals[o] = g.N[i][1];
        normals[o + 1] = g.N[i][2];
        normals[o + 2] = g.N[i][0];
        colors[o] = col[0];
        colors[o + 1] = col[1];
        colors[o + 2] = col[2];
      }
      for (let i = 0; i < g.F.length; i++) {
        const o = (fo + i) * 3;
        indices[o] = g.F[i][0] + vo;
        indices[o + 1] = g.F[i][1] + vo;
        indices[o + 2] = g.F[i][2] + vo;
      }
      vo += g.V.length;
      fo += g.F.length;
    }
    return { positions, normals, colors, indices, triangleCount: nF };
  }
}

function mergeCollectors(a: MeshCollector, b: MeshCollector): VehicleMeshArrays {
  const m = new MeshCollector();
  for (const it of a.items) m.items.push(it);
  for (const it of b.items) m.items.push(it);
  return m.toArrays();
}

function computeGlassBounds(glass: VehicleMeshArrays): { min: [number, number, number]; max: [number, number, number] } {
  if (glass.positions.length === 0) return { min: [0, 0, 0], max: [0, 0, 0] };
  let mnX = Infinity, mnY = Infinity, mnZ = Infinity;
  let mxX = -Infinity, mxY = -Infinity, mxZ = -Infinity;
  const p = glass.positions;
  for (let i = 0; i < p.length; i += 3) {
    if (p[i] < mnX) mnX = p[i]; if (p[i] > mxX) mxX = p[i];
    if (p[i + 1] < mnY) mnY = p[i + 1]; if (p[i + 1] > mxY) mxY = p[i + 1];
    if (p[i + 2] < mnZ) mnZ = p[i + 2]; if (p[i + 2] > mxZ) mxZ = p[i + 2];
  }
  return { min: [mnX, mnY, mnZ], max: [mxX, mxY, mxZ] };
}

/** Add recessed dark wheel-arch housing + curved fender flare lip around axle `[x, yOuter, r]`. */
function addWheelArch(
  B: MeshCollector, x: number, yOuter: number, r: number, depth: number, lipHex: number, wellHex: number, near: boolean,
): void {
  const segs = near ? 12 : 6;
  const rIn = r + 0.05;
  const pts: V3[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI;
    pts.push([x + Math.cos(a) * rIn, yOuter + 0.015, Math.max(0.18, r + Math.sin(a) * rIn)]);
  }
  B.add(tube(pts, near ? 0.052 : 0.036, near ? 7 : 4), lipHex, true);
  if (near) {
    // Dark curved inner wheel well backing recessed behind the tire.
    const inner: V3[] = pts.map(([px, , pz]): V3 => [px, yOuter - depth, pz]);
    B.add(tube(inner, r * 0.24, 6), wellHex, true);
  }
}

/** Sculpted tire + alloy/steel rim + spokes + disc brake caliper (`near`) or clean simplified tire (`far`). */
function addWheel(
  B: MeshCollector, x: number, y: number, r: number, w: number,
  near: boolean, heavy: boolean, spokeCount: number, rimHex: number, tireHex: number, caliperHex: number,
): void {
  const n = near ? (heavy ? 18 : 20) : 8;
  const hw = w * 0.5;
  const rr = r * (heavy ? 0.56 : 0.64);
  const prof: Pt2[] = ((near
    ? [[rr, hw * 0.85], [r - 0.042, hw], [r, hw * 0.72], [r, -hw * 0.72], [r - 0.042, -hw], [rr, -hw * 0.85]]
    : [[rr, hw * 0.85], [r, hw * 0.72], [r, -hw * 0.72], [rr, -hw * 0.85]]) as Pt2[]).reverse();
  B.add(shiftG(lathe(prof, n, 'y', 45), [x, y, r]), tireHex, true);
  // Alloy wheel dish
  B.add(shiftG(lathe([[1e-4, hw * 0.74], [rr * 0.96, hw * 0.70], [rr * 0.84, hw * 0.24], [1e-4, hw * 0.18]], Math.max(8, n - 4), 'y', 48), [x, y, r]), rimHex, true);
  if (near) {
    // Brake rotor & caliper peeking behind spokes
    B.add(shiftG(lathe([[1e-4, hw * 0.16], [rr * 0.72, hw * 0.16], [rr * 0.72, hw * 0.04], [1e-4, hw * 0.04]], 10, 'y', 50), [x, y, r]), 0x707882, true);
    B.add(rbox(0.08, 0.06, 0.13, 0.015, 1, 1, makeFrame([x + rr * 0.52, y + hw * 0.14, r + rr * 0.18])), caliperHex, true);
    for (let i = 0; i < spokeCount; i++) {
      const a = (i / spokeCount) * 360;
      B.add(shiftG(rotG(rbox(rr * 1.48, 0.026, heavy ? 0.048 : 0.036, 0.008, 1, 1, makeFrame([0, hw * 0.68, 0])), 'y', a), [x, y, r]), rimHex, true);
    }
    B.add(shiftG(lathe([[1e-4, hw * 0.82], [r * 0.14, hw * 0.79], [r * 0.16, hw * 0.52]], 8), [x, y, r]), 0x262a31, true);
  }
}

/** Add a plain visible interior (dashboard cowl, steering wheel, center console, seats + headrests). */
function addPlainInterior(
  B: MeshCollector, xDash: number, xFrontSeat: number, xRearSeat: number | null,
  seatBaseZ: number, cabHalfW: number, cabTopZ: number, interiorHex: number, dashHex: number, near: boolean,
): void {
  const sW = Math.min(0.48, cabHalfW * 0.52);
  const backH = clamp((cabTopZ - seatBaseZ) * 0.52, 0.34, 0.58);
  // Dashboard cowl spanning cabin width
  B.add(rbox(0.36, cabHalfW * 1.62, 0.24, 0.05, 1, 1, makeFrame([xDash, 0, seatBaseZ + 0.30])), dashHex);
  // Steering wheel on driver side (`+y` in working frame = `+X` left in Three.js)
  const wheelY = clamp(cabHalfW * 0.44, 0.28, 0.52);
  const wheelPath: V3[] = [];
  const wr = 0.165;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    wheelPath.push([xDash - 0.18, wheelY + Math.cos(a) * wr, seatBaseZ + 0.42 + Math.sin(a) * wr * 0.90]);
  }
  B.add(tube(wheelPath, 0.018, 5, true), 0x16191f);
  // Center console
  B.add(rbox(0.95, 0.22, 0.20, 0.03, 1, 1, makeFrame([xFrontSeat + 0.15, 0, seatBaseZ + 0.10])), dashHex);
  // Front bucket seats + headrests
  for (const sy of [wheelY, -wheelY]) {
    B.add(rbox(0.44, sW, 0.11, 0.03, 1, 1, makeFrame([xFrontSeat, sy, seatBaseZ + 0.04])), interiorHex);
    B.add(shiftG(rotG(rbox(0.11, sW * 0.94, backH, 0.03, 1, 1), 'y', -12), [xFrontSeat - 0.20, sy, seatBaseZ + 0.12 + backH * 0.46]), interiorHex);
    if (near) {
      B.add(rbox(0.09, sW * 0.48, 0.15, 0.03, 1, 1, makeFrame([xFrontSeat - 0.25, sy, seatBaseZ + 0.18 + backH])), interiorHex);
    }
  }
  // Optional rear bench + headrests
  if (xRearSeat !== null) {
    B.add(rbox(0.42, cabHalfW * 1.48, 0.12, 0.03, 1, 1, makeFrame([xRearSeat, 0, seatBaseZ + 0.05])), interiorHex);
    B.add(shiftG(rotG(rbox(0.12, cabHalfW * 1.44, backH * 0.95, 0.03, 1, 1), 'y', -10), [xRearSeat - 0.19, 0, seatBaseZ + 0.12 + backH * 0.44]), interiorHex);
    if (near) {
      for (const hy of [-cabHalfW * 0.46, cabHalfW * 0.46]) {
        B.add(rbox(0.09, 0.22, 0.14, 0.025, 1, 1, makeFrame([xRearSeat - 0.24, hy, seatBaseZ + 0.17 + backH * 0.95])), interiorHex);
      }
    }
  }
}

/** Add sculpted passenger-vehicle shell driven purely by measures (fender flares, tucked sills, lofted hood & nose, doors, mirrors, glass + interior!). */
function addSculptedPassengerShell(
  B: MeshCollector, G: MeshCollector,
  cfg: {
    L: number; W: number; H: number; gc: number;
    beltZ: number; hoodZ: number;
    xOff: number; xCabF: number; xRoofF: number; xRoofR: number; xCabR: number;
    axF: number; axR: number; wheelR: number;
    paintHex: number; roofHex: number; trimHex: number; darkHex: number; chromeHex: number; glassHex: number;
    interiorHex: number; near: boolean; isHatch?: boolean; spoiler?: boolean; roofRails?: boolean;
    seats: VehicleSeatMeta[]; doors: VehicleDoorMeta[]; mirrors: [number, number, number][];
    twoToneDoors?: boolean;
  },
): void {
  const { L, W, H, gc, beltZ, hoodZ, xOff, xCabF, xRoofF, xRoofR, xCabR, axF, axR, wheelR, near } = cfg;
  const hw = W * 0.5;
  const xMin = xOff - L * 0.5;
  const xMax = xOff + L * 0.5;
  const clearTop = wheelR * 2 + 0.055;
  const archTop = Math.min(clearTop, beltZ - 0.08);
  const gap = wheelR + 0.065;

  // 1. Multi-station sculpted UPPER fender/belt loft (smooth tapered nose, crowned hood, gentle waist, tapered tail!).
  const uStations: V3[][] = [
    stationRing(xMax, hw * 0.78, hw * 0.74, Math.max(gc + 0.06, archTop - 0.10), hoodZ - 0.14, 0.10, 0.10, 0.015, 0.50),
    stationRing(xMax - 0.22, hw * 0.93, hw * 0.90, Math.max(gc + 0.04, archTop - 0.04), hoodZ - 0.02, 0.09, 0.12, 0.025, 0.52),
    stationRing(axF, hw * 0.98, hw * 0.96, archTop - 0.02, lerp(hoodZ, beltZ, 0.56), 0.06, 0.11, 0.032, 0.54),
    stationRing(xCabF, hw * 0.99, hw * 0.95, archTop - 0.02, beltZ, 0.06, 0.10, 0.018, 0.54),
    stationRing((xCabF + xCabR) * 0.5, hw * 0.99, hw * 0.94, archTop - 0.02, beltZ + 0.015, 0.06, 0.09, 0.008, 0.52),
    stationRing(axR, hw * 0.99, hw * 0.96, archTop - 0.02, beltZ + 0.03, 0.06, 0.10, 0.010, 0.52),
    stationRing(xMin + 0.22, hw * 0.93, hw * 0.89, archTop - 0.02, beltZ + 0.01, 0.09, 0.11, 0.018, 0.50),
    stationRing(xMin, hw * 0.79, hw * 0.75, archTop + 0.02, beltZ - 0.04, 0.10, 0.10, 0.014, 0.50),
  ];
  B.add(loft(uStations, [true, true], true), cfg.paintHex);

  // 2. Recessed inner chassis core behind wheels + 3 tapered lower flank segments leaving REAL open wheel wells!
  const coreH = Math.max(0.14, archTop - gc);
  B.add(rbox(L - 0.24, Math.max(0.45, W - 0.62), coreH, 0.04, 1, 1, makeFrame([xOff, 0, gc + coreH * 0.5])), cfg.darkHex);
  const sillH = Math.max(0.14, archTop - gc);
  const sillZ = gc + sillH * 0.5;
  const midA = axR + gap, midB = axF - gap;
  if (midB > midA + 0.14) {
    B.add(rbox(midB - midA, W * 0.94, sillH, near ? 0.08 : 0.04, near ? 2 : 1, 1, makeFrame([(midA + midB) * 0.5, 0, sillZ])), cfg.paintHex);
    if (near) {
      B.add(rbox(midB - midA + 0.02, W * 0.96, 0.07, 0.02, 1, 1, makeFrame([(midA + midB) * 0.5, 0, gc + 0.04])), cfg.trimHex);
    }
  }
  const fLen = xMax - (axF + gap);
  if (fLen > 0.12) {
    B.add(rbox(fLen, W * 0.84, sillH, near ? 0.10 : 0.05, near ? 2 : 1, 1, makeFrame([(axF + gap + xMax) * 0.5 - 0.02, 0, sillZ])), cfg.paintHex);
  }
  const rLen = (axR - gap) - xMin;
  if (rLen > 0.12) {
    B.add(rbox(rLen, W * 0.86, sillH, near ? 0.10 : 0.05, near ? 2 : 1, 1, makeFrame([(xMin + axR - gap) * 0.5 + 0.02, 0, sillZ])), cfg.paintHex);
  }
  addWheelArch(B, axF, hw - 0.03, wheelR, 0.25, cfg.trimHex, cfg.darkHex, near);
  addWheelArch(B, axR, hw - 0.03, wheelR, 0.25, cfg.trimHex, cfg.darkHex, near);

  // Police white center door panels (distinct livery)
  if (cfg.twoToneDoors) {
    const doorLen = clamp((xRoofF - xCabR) * 0.85, 1.4, 2.2);
    B.add(rbox(doorLen, W + 0.015, Math.max(0.32, beltZ - gc - 0.14), 0.03, 1, 1, makeFrame([(xCabF + xCabR) * 0.5 + 0.05, 0, gc + 0.12 + (beltZ - gc - 0.14) * 0.5])), 0xf1f4f8);
  }

  // 3. Sculpted hood bulge/crown + grille fascia + lower intake + front/rear bumpers
  const hoodLen = Math.max(0.35, xMax - xCabF - 0.08);
  const hoodX = (xMax + xCabF) * 0.5 - 0.06;
  B.add(shiftG(rotG(rbox(hoodLen, W * 0.78, 0.11, 0.045, near ? 2 : 1, 1), 'y', 4.5), [hoodX, 0, lerp(hoodZ, beltZ, 0.48) - 0.03]), cfg.paintHex);
  // Front bumper lip & recessed grille with chrome surround + horizontal slats
  const grilleZ = clamp(gc + (hoodZ - gc) * 0.50, gc + 0.18, hoodZ - 0.18);
  B.add(rbox(0.14, W * 0.82, 0.13, 0.045, near ? 2 : 1, 1, makeFrame([xMax - 0.03, 0, gc + 0.14])), cfg.trimHex);
  B.add(rbox(0.08, W * 0.48, 0.20, 0.035, 2, 1, makeFrame([xMax - 0.02, 0, grilleZ])), cfg.darkHex);
  B.add(rbox(0.05, W * 0.53, 0.24, 0.04, 2, 1, makeFrame([xMax - 0.04, 0, grilleZ])), cfg.chromeHex);
  if (near) {
    for (const sy of [-0.045, 0, 0.045]) {
      B.add(rbox(0.04, W * 0.46, 0.018, 0.004, 1, 1, makeFrame([xMax + 0.004, 0, grilleZ + sy])), cfg.chromeHex);
    }
  }
  // Rear bumper & twin exhaust tips
  B.add(rbox(0.14, W * 0.84, 0.14, 0.045, near ? 2 : 1, 1, makeFrame([xMin + 0.03, 0, gc + 0.16])), cfg.trimHex);
  if (near) {
    B.add(shiftG(lathe([[0.028, -0.09], [0.033, 0], [0.033, -0.09]], 10, 'x'), [xMin + 0.02, hw * 0.52, gc + 0.13]), cfg.chromeHex, true);
  }

  // 4. Plain interior visible THROUGH the translucent glass shell (`near` LOD only — saves tris at distance!).
  const xFrontSeat = lerp(xCabF, xCabR, 0.36);
  const hasRearRow = (xRoofR - xCabR < 0.9) && (xCabF - xCabR > 1.85);
  const xRearSeat = hasRearRow ? lerp(xCabF, xCabR, 0.72) : null;
  const seatBaseZ = gc + (beltZ - gc) * 0.58;
  if (near) {
    addPlainInterior(B, xCabF - 0.22, xFrontSeat, xRearSeat, seatBaseZ, hw * 0.80, H, cfg.interiorHex, cfg.trimHex, near);
  }

  // 5. Lofted curved greenhouse GLASS shell (placed into `G` collector so renderers can make it translucent!).
  const gXs = [xCabF + 0.02, xRoofF, (xRoofF + xRoofR) * 0.5, xRoofR, xCabR - 0.01];
  const gZs = [beltZ - 0.02, H - 0.045, H - 0.015, H - 0.045, beltZ - 0.01];
  const gWs = [hw * 0.88, hw * 0.72, hw * 0.70, hw * 0.71, hw * 0.85];
  const gSecs: V3[][] = gXs.map((x, i) => [
    [x, -gWs[i], beltZ - 0.02],
    [x, -gWs[i] * 0.96, gZs[i]],
    [x, 0, gZs[i] + (i === 2 ? 0.025 : 0)],
    [x, gWs[i] * 0.96, gZs[i]],
    [x, gWs[i], beltZ - 0.02],
  ]);
  G.add(loft(gSecs, [true, true], true), cfg.glassHex);

  // 6. Solid sculpted roof cap + painted A/C pillars + dark B pillars + side mirrors + door shutlines & handles
  B.add(rbox(Math.max(0.45, xRoofF - xRoofR + 0.24), gWs[2] * 2.08, 0.095, 0.04, near ? 3 : 1, 1, makeFrame([(xRoofF + xRoofR) * 0.5, 0, H - 0.02])), cfg.roofHex);
  B.add(tube([[xCabF, gWs[0] * 0.95, beltZ - 0.01], [xRoofF, gWs[1] * 0.96, H - 0.04]], near ? 0.046 : 0.036, 6), cfg.roofHex, true);
  B.add(tube([[xCabR, gWs[4] * 0.95, beltZ - 0.01], [xRoofR, gWs[3] * 0.96, H - 0.04]], near ? 0.062 : 0.042, 6), cfg.roofHex, true);
  const xB = lerp(xCabF, xCabR, hasRearRow ? 0.44 : 0.56);
  B.add(rbox(0.10, gWs[1] * 2.06, Math.max(0.20, H - beltZ - 0.04), 0.015, 1, 1, makeFrame([xB, 0, (H + beltZ) * 0.5 - 0.01])), cfg.trimHex);

  // Door shutlines, handles, mirrors, roof rails, spoiler
  const frontDoorEnd = hasRearRow ? xB : Math.max(xCabR + 0.25, xB - 0.25);
  if (near) {
    // Vertical door shutlines (dark subtle seam bars)
    for (const dx of [xCabF - 0.08, frontDoorEnd, ...(hasRearRow ? [Math.max(xCabR + 0.08, xRoofR - 0.12)] : [])]) {
      B.add(rbox(0.016, W + 0.012, Math.max(0.28, beltZ - gc - 0.12), 0.004, 1, 1, makeFrame([dx, 0, gc + 0.10 + (beltZ - gc - 0.12) * 0.5])), cfg.darkHex);
    }
    // Door handles
    B.add(rbox(0.15, 0.042, 0.028, 0.01, 1, 1, makeFrame([frontDoorEnd + 0.18, hw + 0.008, beltZ - 0.12])), cfg.paintHex, true);
    if (hasRearRow) {
      B.add(rbox(0.15, 0.042, 0.028, 0.01, 1, 1, makeFrame([frontDoorEnd - 0.62, hw + 0.008, beltZ - 0.12])), cfg.paintHex, true);
    }
    // Aerodynamic wing mirrors
    B.add(rbox(0.11, 0.19, 0.10, 0.025, 2, 1, makeFrame([xCabF - 0.24, hw + 0.09, beltZ + 0.10])), cfg.paintHex, true);
    if (cfg.spoiler) {
      B.add(rbox(0.16, W * 0.78, 0.045, 0.015, 2, 1, makeFrame([xMin + 0.16, 0, beltZ + 0.09])), cfg.paintHex);
    }
    if (cfg.roofRails) {
      B.add(rbox(Math.max(0.8, xRoofF - xRoofR - 0.2), 0.045, 0.055, 0.014, 1, 1, makeFrame([(xRoofF + xRoofR) * 0.5 - 0.05, gWs[2] * 0.85, H + 0.04])), 0x9aa3ae, true);
    }
    // Windshield wiper blades
    B.add(rbox(0.025, 0.44, 0.02, 0.005, 1, 1, makeFrame([xCabF + 0.03, 0.26, beltZ + 0.01])), cfg.darkHex);
    B.add(rbox(0.025, 0.42, 0.02, 0.005, 1, 1, makeFrame([xCabF + 0.03, -0.24, beltZ + 0.01])), cfg.darkHex);
  }

  // Record metadata aligned directly with visible seats & doors!
  const ySeat = clamp(hw * 0.44, 0.28, 0.52);
  cfg.seats.push(
    { id: 'driver', role: 'driver', position: [ySeat, seatBaseZ + 0.10, xFrontSeat] },
    { id: 'front_pass', role: 'passenger', position: [-ySeat, seatBaseZ + 0.10, xFrontSeat] },
  );
  cfg.doors.push(
    { id: 'door_fl', side: 'left', hinge: [hw, beltZ - 0.2, xCabF - 0.08], zSpan: [frontDoorEnd, xCabF - 0.08], ySpan: [gc + 0.1, beltZ], alignedSeatId: 'driver' },
    { id: 'door_fr', side: 'right', hinge: [-hw, beltZ - 0.2, xCabF - 0.08], zSpan: [frontDoorEnd, xCabF - 0.08], ySpan: [gc + 0.1, beltZ], alignedSeatId: 'front_pass' },
  );
  if (xRearSeat !== null) {
    cfg.seats.push(
      { id: 'rear_l', role: 'rear', position: [ySeat, seatBaseZ + 0.10, xRearSeat] },
      { id: 'rear_r', role: 'rear', position: [-ySeat, seatBaseZ + 0.10, xRearSeat] },
    );
    const rEnd = Math.max(xCabR + 0.08, xRoofR - 0.12);
    cfg.doors.push(
      { id: 'door_rl', side: 'left', hinge: [hw, beltZ - 0.2, frontDoorEnd], zSpan: [rEnd, frontDoorEnd], ySpan: [gc + 0.1, beltZ], alignedSeatId: 'rear_l' },
      { id: 'door_rr', side: 'right', hinge: [-hw, beltZ - 0.2, frontDoorEnd], zSpan: [rEnd, frontDoorEnd], ySpan: [gc + 0.1, beltZ], alignedSeatId: 'rear_r' },
    );
  }
  if (cfg.isHatch) {
    cfg.doors.push({ id: 'hatch', side: 'rear', hinge: [0, H - 0.05, xRoofR], zSpan: [xMin, xMin + 0.2], ySpan: [beltZ - 0.1, H], alignedSeatId: null });
  }
  cfg.mirrors.push([hw + 0.12, beltZ + 0.10, xCabF - 0.24], [-(hw + 0.12), beltZ + 0.10, xCabF - 0.24]);
}

/** Add sculpted Class-8 conventional tractor front (tapered rounded hood loft, vertical grille slats, swept bumper, visor, dual stacks & fuel tanks). */
function addTractorFront(
  B: MeshCollector, G: MeshCollector,
  xBumper: number, hw: number, H: number, wheelR: number, gc: number, lampScale: number,
  paintHex: number, chromeHex: number, trimHex: number, darkHex: number, glassHex: number, interiorHex: number,
  amberHex: number, ledHex: number, near: boolean, sleeper: boolean,
  headLamps: [number, number, number][], markers: [number, number, number, boolean][],
  seats: VehicleSeatMeta[], doors: VehicleDoorMeta[], mirrors: [number, number, number][],
): void {
  const cabTop = Math.min(H, 3.22);
  const xHoodF = xBumper - 0.14;
  const xCabF = xBumper - 2.25;
  const cabLen = sleeper ? 2.55 : 1.75;
  const xCabR = xCabF - cabLen;

  // Tapered aerodynamic hood loft (curved fenders & sloped nose, NOT a box!)
  const hoodSecs: V3[][] = [
    stationRing(xHoodF, hw * 0.62, hw * 0.58, 0.92, 2.02, 0.12, 0.14, 0.04, 0.55),
    stationRing(xHoodF - 0.55, hw * 0.72, hw * 0.65, 0.94, 2.12, 0.14, 0.16, 0.05, 0.55),
    stationRing(xCabF + 0.10, hw * 0.78, hw * 0.72, 0.96, 2.20, 0.12, 0.14, 0.04, 0.55),
  ];
  B.add(loft(hoodSecs, [true, true], true), paintHex);
  // Sculpted front wheel fenders arching over steer axle
  B.add(rbox(1.55, hw * 1.98, 0.24, 0.08, near ? 2 : 1, 1, makeFrame([xBumper - 1.05, 0, wheelR * 2 + 0.16])), paintHex);
  addWheelArch(B, xBumper - 0.90, hw - 0.02, wheelR, 0.30, trimHex, darkHex, near);
  // Chrome grille surround + vertical slats + swept steel bumper
  B.add(rbox(0.14, 1.24, 1.02, 0.05, near ? 2 : 1, 1, makeFrame([xBumper - 0.08, 0, 1.50])), chromeHex);
  B.add(rbox(0.08, 1.08, 0.88, 0.03, 1, 1, makeFrame([xBumper - 0.02, 0, 1.50])), darkHex);
  if (near) {
    for (let i = -3; i <= 3; i++) {
      B.add(rbox(0.05, 0.035, 0.84, 0.008, 1, 1, makeFrame([xBumper + 0.01, i * 0.14, 1.50])), chromeHex);
    }
  }
  B.add(rbox(0.28, hw * 1.98, 0.38, 0.05, near ? 2 : 1, 1, makeFrame([xBumper - 0.02, 0, Math.max(gc + 0.26, 0.66)])), chromeHex);

  // Sculpted tractor cab loft + aero roof fairing
  const cabSecs: V3[][] = [
    stationRing(xCabF, hw * 0.94, hw * 0.86, 1.00, cabTop - 0.12, 0.10, 0.14, 0.04, 0.52),
    stationRing(xCabF - 0.45, hw * 0.96, hw * 0.90, 1.00, cabTop, 0.10, 0.14, 0.05, 0.52),
    stationRing(xCabR, hw * 0.96, hw * 0.90, 1.00, cabTop, 0.10, 0.14, 0.04, 0.52),
  ];
  B.add(loft(cabSecs, [true, true], true), paintHex);
  if (sleeper && H > 3.35) {
    // Swept aerodynamic roof deflector matching trailer height!
    const fairSecs: V3[][] = [
      stationRing(xCabF - 0.35, hw * 0.86, hw * 0.72, cabTop - 0.06, cabTop + 0.08, 0.08, 0.10, 0.03, 0.5),
      stationRing(xCabR, hw * 0.94, hw * 0.86, cabTop - 0.06, H - 0.08, 0.08, 0.12, 0.04, 0.5),
    ];
    B.add(loft(fairSecs, [true, true], true), paintHex);
  }
  // Cab glass (separate translucent mesh showing interior!)
  G.add(rbox(0.14, hw * 1.66, 0.66, 0.03, 1, 1, makeFrame([xCabF + 0.03, 0, 2.52])), glassHex);
  G.add(rbox(1.05, hw * 1.88, 0.56, 0.02, 1, 1, makeFrame([xCabF - 0.65, 0, 2.52])), glassHex);
  addPlainInterior(B, xCabF - 0.28, xCabF - 0.85, null, 1.92, hw * 0.82, cabTop, interiorHex, trimHex, near);

  // Stainless sun visor + 5 amber Class-8 clearance lamps
  B.add(rbox(0.24, hw * 1.86, 0.13, 0.02, 1, 1, makeFrame([xCabF + 0.10, 0, 2.98])), chromeHex);
  for (const my of [-0.72, -0.36, 0, 0.36, 0.72]) {
    B.add(rbox(0.05, 0.09 * lampScale, 0.04 * lampScale, 0.008, 1, 1, makeFrame([xCabF + 0.06, my, cabTop - 0.02])), amberHex);
    markers.push([my, cabTop - 0.02, xCabF + 0.06, false]);
  }
  // Headlamps inside fender housings
  const lw = 0.28 * lampScale, lh = 0.13 * lampScale;
  B.add(rbox(0.06, lw + 0.06, lh + 0.04, 0.016, near ? 2 : 1, 1, makeFrame([xBumper - 0.02, hw * 0.78, 1.06])), darkHex, true);
  B.add(rbox(0.03, lw, lh, 0.012, 1, 1, makeFrame([xBumper + 0.01, hw * 0.78, 1.06])), ledHex, true);
  headLamps.push([hw * 0.78, 1.06, xBumper + 0.02], [-hw * 0.78, 1.06, xBumper + 0.02]);

  if (near) {
    // Dual vertical chrome exhaust stacks, cylindrical fuel tanks, cab steps & wide tow mirrors
    B.add(tube([[xCabR + 0.12, hw * 1.00, 1.15], [xCabR + 0.12, hw * 1.00, Math.min(H - 0.06, 3.68)]], 0.068, 10), chromeHex, true);
    B.add(shiftG(lathe([[1e-4, -0.78], [0.31, -0.74], [0.31, 0.74], [1e-4, 0.78]], 14, 'x'), [xCabF - 1.10, hw * 0.85, 0.84]), chromeHex, true);
    B.add(rbox(0.55, 0.24, 0.06, 0.01, 1, 1, makeFrame([xCabF - 0.65, hw * 0.98, 0.72])), chromeHex, true);
    B.add(rbox(0.08, 0.17, 0.44, 0.02, 1, 1, makeFrame([xCabF - 0.18, hw + 0.24, 2.46])), chromeHex, true);
  }
  seats.push(
    { id: 'driver', role: 'driver', position: [hw * 0.46, 2.02, xCabF - 0.85] },
    { id: 'passenger', role: 'passenger', position: [-hw * 0.46, 2.02, xCabF - 0.85] },
  );
  doors.push(
    { id: 'door_l', side: 'left', hinge: [hw, 2.2, xCabF - 0.15], zSpan: [xCabF - 1.25, xCabF - 0.15], ySpan: [1.1, 2.85], alignedSeatId: 'driver' },
    { id: 'door_r', side: 'right', hinge: [-hw, 2.2, xCabF - 0.15], zSpan: [xCabF - 1.25, xCabF - 0.15], ySpan: [1.1, 2.85], alignedSeatId: 'passenger' },
  );
  mirrors.push([hw + 0.24, 2.46, xCabF - 0.18], [-(hw + 0.24), 2.46, xCabF - 0.18]);
}

/** Generate a complete rule-based vehicle with body, glass, combined 1-draw buffer, lamps, and physics metadata. */
export function buildVehicle(
  kind: VehicleKind,
  partialMeasures: Partial<VehicleMeasures> = {},
  options: { look?: VehicleLook; lod?: VehicleLod } = {},
): GeneratedVehicle {
  const look: VehicleLook = options.look ?? 'realistic';
  const lod: VehicleLod = options.lod ?? 'near';
  const near = lod === 'near';
  const preset = getPreset(kind);
  const m = clampVehicleMeasures(kind, partialMeasures, look);
  const rng = seededRng(m.seed ^ 0x51a7b);

  const paintHex = look === 'curbside' ? stylizeCurbsideHex(m.paintHex) : m.paintHex;
  const secondaryHex = look === 'curbside' ? stylizeCurbsideHex(m.secondaryHex) : m.secondaryHex;
  const glassHex = look === 'curbside' ? 0x1d354f : 0x142232;
  const trimHex = look === 'curbside' ? 0x22262e : 0x1a1e24;
  const darkHex = 0x0a0d12;
  const tireHex = 0x15181c;
  const chromeHex = look === 'curbside' ? 0xd2d8e0 : 0xcfd7e1;
  const satinHex = look === 'curbside' ? 0xaab2be : 0x9aa4b0;
  const whiteHex = look === 'curbside' ? 0xefe9dc : 0xe4e8ee;
  const interiorHex = look === 'curbside' ? 0x4b4238 : 0x353942;
  const caliperHex = rng() > 0.55 ? 0xb92b27 : 0x475569;
  const spokeCount = 5 + Math.floor(rng() * 3); // deterministic 5..7 spokes from seed!
  const ledHex = 0xfff8e6;
  const redHex = 0xeb2020;
  const amberHex = 0xff9218;
  const blueHex = 0x287aff;

  const B = new MeshCollector();
  const G = new MeshCollector();
  const headLamps: [number, number, number][] = [];
  const tailLamps: [number, number, number][] = [];
  const markers: [number, number, number, boolean][] = [];
  const emergency: [number, number, number, boolean][] = [];
  const axles: VehicleAxleMeta[] = [];
  const seats: VehicleSeatMeta[] = [];
  const doors: VehicleDoorMeta[] = [];
  const mirrors: [number, number, number][] = [];

  const { length: L, width: W, height: H, wheelbase: WB, hoodRatio, glassRatio, wheelRadius: WR, wheelWidth: WW, groundClearance: GC, lampScale } = m;
  const hw = W * 0.5;
  const xMax = L * 0.5;
  const xMin = -L * 0.5;

  const addHeadPair = (x: number, y: number, z: number, w = 0.25, h = 0.085) => {
    const sw = w * lampScale, sh = h * lampScale;
    B.add(rbox(0.06, sw + 0.05, sh + 0.035, 0.015, near ? 2 : 1, 1, makeFrame([x - 0.02, y, z])), darkHex, true);
    B.add(rbox(0.03, sw, sh, 0.012, 1, 1, makeFrame([x + 0.01, y, z])), ledHex, true);
    headLamps.push([y, z, x + 0.02], [-y, z, x + 0.02]);
  };
  const addTailPair = (x: number, y: number, z: number, w = 0.28, h = 0.08) => {
    const sw = w * lampScale, sh = h * lampScale;
    B.add(rbox(0.05, sw + 0.04, sh + 0.03, 0.012, 1, 1, makeFrame([x + 0.015, y, z])), darkHex, true);
    B.add(rbox(0.03, sw, sh, 0.010, 1, 1, makeFrame([x - 0.015, y, z])), redHex, true);
    tailLamps.push([y, z, x - 0.02], [-y, z, x - 0.02]);
  };
  const addMarkerRow = (x: number, z: number, ys: number[], isRed: boolean) => {
    for (const y of ys) {
      B.add(rbox(0.05, 0.09 * lampScale, 0.04 * lampScale, 0.008, 1, 1, makeFrame([x, y, z])), isRed ? redHex : amberHex);
      markers.push([y, z, x, isRed]);
    }
  };
  const pushAxle = (x: number, halfTrack: number, r: number, w: number, steerable: boolean, driven: boolean, heavy: boolean, isTrailer = false) => {
    addWheel(B, x, halfTrack, r, w, near, heavy, spokeCount, heavy ? chromeHex : satinHex, tireHex, caliperHex);
    axles.push({ z: x, halfTrack, radius: r, width: w, steerable, driven, isTrailerAxle: isTrailer });
  };

  switch (kind) {
    case 'compact':
    case 'sedan':
    case 'coupe':
    case 'crossover':
    case 'suv':
    case 'minivan':
    case 'police': {
      const frontOver = (L - WB) * (kind === 'minivan' ? 0.44 : 0.46);
      const axF = xMax - frontOver;
      const axR = axF - WB;
      const beltZ = GC + (H - GC) * (1 - glassRatio);
      const hoodZ = beltZ - (kind === 'suv' ? 0.08 : 0.09);
      const xCabF = xMax - L * hoodRatio;
      const xRoofF = xCabF - clamp(L * (kind === 'minivan' ? 0.17 : 0.19), 0.58, 0.96);
      const isHatch = kind === 'compact' || kind === 'crossover' || kind === 'suv' || kind === 'minivan';
      const xRoofR = isHatch ? xMin + clamp(L * 0.10, 0.30, 0.55) : xMin + L * 0.25;
      const xCabR = isHatch ? xMin + clamp(L * 0.04, 0.12, 0.25) : xMin + L * 0.12;
      addSculptedPassengerShell(B, G, {
        L, W, H, gc: GC, beltZ, hoodZ, xOff: 0, xCabF, xRoofF, xRoofR, xCabR, axF, axR, wheelR: WR,
        paintHex, roofHex: kind === 'police' ? secondaryHex : paintHex,
        trimHex, darkHex, chromeHex, glassHex, interiorHex, near,
        isHatch, spoiler: kind === 'coupe', roofRails: kind === 'suv' || kind === 'crossover',
        twoToneDoors: kind === 'police', seats, doors, mirrors,
      });
      if (kind === 'police') {
        // Steel pushbar + roof red/blue lightbar + side spotlight
        B.add(rbox(0.18, W * 0.45, 0.46, 0.03, 2, 1, makeFrame([xMax + 0.06, 0, GC + 0.42])), trimHex);
        B.add(rbox(0.24, W * 0.29, 0.10, 0.025, 2, 1, makeFrame([lerp(xRoofF, xRoofR, 0.32), hw * 0.32, H + 0.06])), redHex);
        B.add(rbox(0.24, W * 0.29, 0.10, 0.025, 2, 1, makeFrame([lerp(xRoofF, xRoofR, 0.32), -hw * 0.32, H + 0.06])), blueHex);
        emergency.push([hw * 0.32, H + 0.06, lerp(xRoofF, xRoofR, 0.32), false], [-hw * 0.32, H + 0.06, lerp(xRoofF, xRoofR, 0.32), true]);
      }
      pushAxle(axF, hw - WW * 0.56, WR, WW, true, true, false);
      pushAxle(axR, hw - WW * 0.56, WR, WW, false, true, false);
      addHeadPair(xMax - 0.02, hw * 0.72, hoodZ - 0.16, kind === 'crossover' ? 0.28 : 0.25, kind === 'coupe' || kind === 'crossover' ? 0.055 : 0.085);
      addTailPair(xMin + 0.02, hw * 0.74, beltZ - 0.06, isHatch && kind !== 'crossover' ? 0.13 : 0.38, kind === 'suv' ? 0.36 : kind === 'compact' ? 0.28 : 0.065);
      if (kind === 'sedan' || kind === 'crossover') {
        B.add(rbox(0.03, W * 0.68, 0.032, 0.008, 1, 1, makeFrame([xMin + 0.01, 0, beltZ - 0.06])), redHex);
      }
      if (kind === 'minivan') addMarkerRow(xMin + 0.10, H - 0.06, [0], true);
      break;
    }

    case 'pickup':
    case 'pickup_trailer': {
      const tr = kind === 'pickup_trailer';
      const cabLen = tr ? 5.65 : L;
      const zo = tr ? xMax - cabLen * 0.5 : 0;
      const beltZ = GC + (H - GC) * (1 - glassRatio);
      const hoodZ = beltZ - 0.06;
      const xCabMax = zo + cabLen * 0.5;
      const xCabMin = zo - cabLen * 0.5;
      const axF = xCabMax - 0.96;
      const axR = xCabMin + 1.08;
      const xCabF = xCabMax - cabLen * (tr ? 0.24 : hoodRatio);
      const xRoofF = xCabF - 0.62;
      const xBedSplit = zo - cabLen * 0.14;
      // Crew cab sculpted loft
      addSculptedPassengerShell(B, G, {
        L: cabLen * 0.64, W, H, gc: GC, beltZ, hoodZ,
        xOff: xCabMax - cabLen * 0.32, xCabF, xRoofF, xRoofR: xBedSplit + 0.14, xCabR: xBedSplit + 0.02,
        axF, axR: axF - 2.6, wheelR: WR, paintHex, roofHex: paintHex,
        trimHex, darkHex, chromeHex, glassHex, interiorHex, near, seats, doors, mirrors,
      });
      // Sculpted cargo bed sidewalls, ribbed bed liner, tailgate & rear wheel wells
      const bedLen = Math.max(1.5, xBedSplit - xCabMin);
      const bedCx = (xBedSplit + xCabMin) * 0.5;
      B.add(rbox(bedLen, W * 0.98, Math.max(0.45, beltZ - GC - 0.18), near ? 0.08 : 0.04, near ? 2 : 1, 1, makeFrame([bedCx, 0, GC + 0.18 + (beltZ - GC - 0.18) * 0.5])), paintHex);
      B.add(rbox(bedLen - 0.16, W * 0.84, 0.10, 0.02, 1, 1, makeFrame([bedCx, 0, beltZ - 0.02])), trimHex); // bed liner
      addWheelArch(B, axR, hw - 0.015, WR, 0.28, trimHex, darkHex, near);
      B.add(rbox(0.18, W * 0.96, 0.20, 0.04, 2, 1, makeFrame([xCabMax + 0.02, 0, GC + 0.28])), chromeHex);
      pushAxle(axF, hw - WW * 0.56, WR, WW, true, true, false);
      pushAxle(axR, hw - WW * 0.56, WR, WW, false, true, false);
      addHeadPair(xCabMax + 0.01, hw * 0.76, hoodZ - 0.20, 0.26, 0.16);
      if (tr) {
        const trLen = Math.max(3.6, xCabMin - xMin - 1.25);
        const trCx = xMin + trLen * 0.5;
        B.add(rbox(1.55, 0.16, 0.12, 0.02, 1, 1, makeFrame([xCabMin - 0.62, 0, GC + 0.30])), trimHex);
        // Sculpted chamfered enclosed trailer loft!
        const trSecs: V3[][] = [
          stationRing(xMin + trLen, W * 0.46, W * 0.44, GC + 0.44, H - 0.08, 0.08, 0.14, 0.04, 0.50),
          stationRing(xMin + trLen - 0.45, hw * 0.99, hw * 0.96, GC + 0.42, H, 0.08, 0.16, 0.05, 0.50),
          stationRing(xMin, hw * 0.99, hw * 0.96, GC + 0.42, H, 0.08, 0.16, 0.05, 0.50),
        ];
        B.add(loft(trSecs, [true, true], true), secondaryHex);
        B.add(rbox(trLen - 0.15, W * 0.90, 0.14, 0.02, 1, 1, makeFrame([trCx, 0, GC + 0.42])), trimHex);
        pushAxle(trCx + 0.54, hw - 0.15, WR * 0.88, 0.22, false, false, false, true);
        pushAxle(trCx - 0.54, hw - 0.15, WR * 0.88, 0.22, false, false, false, true);
        addTailPair(xMin + 0.01, hw * 0.80, GC + 0.72, 0.28, 0.12);
        addMarkerRow(xMin + 0.02, H - 0.06, [-hw * 0.88, hw * 0.88], true);
      } else {
        addTailPair(xCabMin + 0.01, hw * 0.84, beltZ - 0.18, 0.13, 0.36);
        addMarkerRow(xBedSplit + 0.08, H + 0.02, [-0.46, 0, 0.46], false);
      }
      break;
    }

    case 'delivery_van': {
      // Multi-station lofted aero high-roof van (smoothly curving bumper -> sloped windshield -> high roof -> crisp rear doors!).
      const axF = xMax - 1.02;
      const axR = xMin + 1.12;
      const xWsBase = xMax - Math.max(0.75, L * hoodRatio);
      const xRoofF = xWsBase - 0.65;
      const vanSecs: V3[][] = [
        stationRing(xMax, hw * 0.84, hw * 0.80, GC + 0.08, GC + 0.88, 0.10, 0.12, 0.03, 0.50),
        stationRing(xMax - 0.28, hw * 0.96, hw * 0.91, GC + 0.04, GC + 1.02, 0.09, 0.12, 0.03, 0.50),
        stationRing(xWsBase, hw * 0.99, hw * 0.94, GC + 0.04, GC + 1.14, 0.08, 0.10, 0.02, 0.50),
        stationRing(xRoofF, hw * 1.00, hw * 0.90, GC + 0.04, H, 0.08, 0.16, 0.05, 0.54),
        stationRing(xMin + 0.15, hw * 1.00, hw * 0.90, GC + 0.04, H, 0.08, 0.16, 0.05, 0.54),
        stationRing(xMin, hw * 0.96, hw * 0.86, GC + 0.08, H - 0.06, 0.10, 0.14, 0.03, 0.54),
      ];
      B.add(loft(vanSecs, [true, true], true), paintHex);
      // Lower accent cladding + grille + bumpers + wheel arches
      B.add(rbox(L - 0.18, W + 0.02, 0.22, 0.04, 1, 1, makeFrame([0, 0, GC + 0.15])), trimHex);
      addWheelArch(B, axF, hw - 0.015, WR, 0.26, trimHex, darkHex, near);
      addWheelArch(B, axR, hw - 0.015, WR, 0.26, trimHex, darkHex, near);
      // Raked windshield + cab side windows + dark gasket frame + plain interior!
      const wsX = lerp(xWsBase, xRoofF, 0.5) + 0.14;
      const wsZ = lerp(GC + 1.14, H - 0.06, 0.46);
      B.add(shiftG(rotG(rbox(0.10, W * 0.88, (H - GC) * glassRatio * 1.10, 0.03, 1, 1), 'y', -27), [wsX - 0.02, 0, wsZ]), trimHex);
      G.add(shiftG(rotG(rbox(0.10, W * 0.83, (H - GC) * glassRatio * 1.00, 0.025, 1, 1), 'y', -27), [wsX + 0.03, 0, wsZ]), glassHex);
      G.add(rbox(0.95, W * 1.02, (H - GC) * glassRatio * 0.86, 0.02, 1, 1, makeFrame([xRoofF - 0.35, 0, lerp(GC + 1.14, H - 0.08, 0.46)])), glassHex);
      addPlainInterior(B, xWsBase - 0.25, xRoofF - 0.32, null, GC + 0.72, hw * 0.78, H, interiorHex, trimHex, near);
      B.add(rbox(0.12, W * 0.54, 0.40, 0.03, 1, 1, makeFrame([xMax - 0.01, 0, GC + 0.58])), darkHex);
      if (near) {
        // Horizontal grille slats, sliding door track, rear swing door seam + step bumper + side mirrors
        for (const gz of [0.46, 0.58, 0.70]) B.add(rbox(0.04, W * 0.50, 0.022, 0.005, 1, 1, makeFrame([xMax + 0.04, 0, GC + gz])), satinHex);
        B.add(rbox(2.1, 0.035, 0.045, 0.008, 1, 1, makeFrame([-0.35, hw + 0.008, lerp(GC, H, 0.48)])), darkHex, true);
        B.add(rbox(0.04, 0.025, H - GC - 0.35, 0.005, 1, 1, makeFrame([xMin - 0.01, 0, lerp(GC + 0.25, H - 0.1, 0.5)])), darkHex);
        B.add(rbox(0.16, 0.20, 0.32, 0.025, 1, 1, makeFrame([xRoofF - 0.05, hw + 0.11, GC + 1.38])), trimHex, true);
      }
      B.add(rbox(0.20, W * 0.94, 0.20, 0.04, 2, 1, makeFrame([xMax + 0.01, 0, GC + 0.22])), trimHex);
      B.add(rbox(0.22, W * 0.94, 0.18, 0.03, 1, 1, makeFrame([xMin - 0.04, 0, GC + 0.22])), trimHex);
      pushAxle(axF, hw - WW * 0.36, WR, WW, true, true, false);
      pushAxle(axR, hw - WW * 0.36, WR, WW, false, true, false);
      addHeadPair(xMax + 0.01, hw * 0.74, GC + 0.68, 0.24, 0.14);
      addTailPair(xMin - 0.01, hw * 0.86, GC + 1.02, 0.11, 0.56);
      addMarkerRow(xMin + 0.02, H - 0.06, [-hw * 0.84, hw * 0.84], true);
      seats.push(
        { id: 'driver', role: 'driver', position: [hw * 0.44, GC + 0.82, xRoofF - 0.32] },
        { id: 'pass', role: 'passenger', position: [-hw * 0.44, GC + 0.82, xRoofF - 0.32] },
      );
      doors.push(
        { id: 'door_l', side: 'left', hinge: [hw, GC + 1.0, xRoofF + 0.1], zSpan: [xRoofF - 0.95, xRoofF + 0.1], ySpan: [GC + 0.15, H - 0.25], alignedSeatId: 'driver' },
        { id: 'door_r', side: 'right', hinge: [-hw, GC + 1.0, xRoofF + 0.1], zSpan: [xRoofF - 0.95, xRoofF + 0.1], ySpan: [GC + 0.15, H - 0.25], alignedSeatId: 'pass' },
        { id: 'rear_doors', side: 'rear', hinge: [hw * 0.9, GC + 1.2, xMin], zSpan: [xMin, xMin + 0.1], ySpan: [GC + 0.2, H - 0.15], alignedSeatId: null },
      );
      mirrors.push([hw + 0.12, GC + 1.38, xRoofF - 0.05], [-(hw + 0.12), GC + 1.38, xRoofF - 0.05]);
      break;
    }

    case 'box_truck': {
      const axF = xMax - 1.15;
      const axR = xMin + 1.60;
      const boxLen = L * 0.71;
      const boxCx = xMin + boxLen * 0.5;
      const xBoxF = boxCx + boxLen * 0.5;
      const cabTop = Math.min(H - 0.72, 2.58);
      // Steel chassis rails & side fuel tank
      B.add(rbox(L - 0.65, W * 0.44, 0.24, 0.03, 1, 1, makeFrame([-0.15, 0, GC + 0.48])), trimHex);
      if (near) B.add(shiftG(lathe([[1e-4, -0.58], [0.24, -0.55], [0.24, 0.55], [1e-4, 0.58]], 12, 'x'), [0.85, hw * 0.74, GC + 0.48]), satinHex, true);
      // Sculpted forward cab loft
      const cabSecs: V3[][] = [
        stationRing(xMax, hw * 0.76, hw * 0.72, GC + 0.16, GC + 1.24, 0.10, 0.14, 0.04, 0.50),
        stationRing(xMax - 0.55, hw * 0.88, hw * 0.82, GC + 0.14, cabTop, 0.10, 0.14, 0.05, 0.52),
        stationRing(xBoxF + 0.12, hw * 0.90, hw * 0.84, GC + 0.14, cabTop, 0.10, 0.14, 0.05, 0.52),
      ];
      B.add(loft(cabSecs, [true, true], true), paintHex);
      // Corrugated cargo box + swept aerodynamic cab-top fairing!
      const boxSecs: V3[][] = [
        stationRing(xBoxF, hw * 0.99, hw * 0.98, GC + 0.60, H, 0.07, 0.10, 0.03, 0.50),
        stationRing(xMin, hw * 0.99, hw * 0.98, GC + 0.60, H, 0.07, 0.10, 0.03, 0.50),
      ];
      B.add(loft(boxSecs, [true, true], true), paintHex);
      // Aero fairing bridging cab roof smoothly into cargo box front wall! (match cab paint, not black wedge!)
      const fSecs: V3[][] = [
        stationRing(xBoxF + 0.82, hw * 0.80, hw * 0.72, cabTop - 0.04, cabTop + 0.10, 0.06, 0.08, 0.02, 0.5),
        stationRing(xBoxF, hw * 0.96, hw * 0.92, cabTop - 0.04, H - 0.04, 0.06, 0.08, 0.02, 0.5),
      ];
      B.add(loft(fSecs, [true, true], true), paintHex);
      if (near) {
        for (let i = -2; i <= 2; i++) {
          B.add(rbox(0.05, 0.035, H - GC - 0.74, 0.008, 1, 1, makeFrame([boxCx + i * (boxLen * 0.18), hw + 0.005, (H + GC + 0.60) * 0.5])), satinHex, true);
        }
        // Horizontal roll-up rear door slats + lock bar
        B.add(rbox(0.08, W * 0.92, H - GC - 0.82, 0.02, 1, 1, makeFrame([xMin - 0.01, 0, (H + GC + 0.60) * 0.5])), satinHex);
        for (let z = GC + 0.95; z < H - 0.25; z += 0.34) {
          B.add(rbox(0.04, W * 0.90, 0.025, 0.004, 1, 1, makeFrame([xMin - 0.04, 0, z])), trimHex);
        }
      }
      // Flush proud cab glass + dark gasket frame + plain interior
      B.add(shiftG(rotG(rbox(0.10, W * 0.79, 0.70, 0.03, 1, 1), 'y', -22), [xMax - 0.25, 0, cabTop - 0.54]), trimHex);
      G.add(shiftG(rotG(rbox(0.10, W * 0.74, 0.62, 0.025, 1, 1), 'y', -22), [xMax - 0.20, 0, cabTop - 0.54]), glassHex);
      G.add(rbox(0.84, W * 0.90, 0.56, 0.02, 1, 1, makeFrame([xBoxF + 0.62, 0, cabTop - 0.54])), glassHex);
      addPlainInterior(B, xMax - 0.72, xBoxF + 0.58, null, cabTop - 1.05, hw * 0.76, cabTop, interiorHex, trimHex, near);
      B.add(rbox(0.16, W * 0.48, 0.54, 0.03, 1, 1, makeFrame([xMax - 0.02, 0, GC + 0.88])), darkHex);
      B.add(rbox(0.24, W * 0.90, 0.26, 0.04, 2, 1, makeFrame([xMax + 0.02, 0, GC + 0.34])), chromeHex);
      B.add(rbox(0.18, W * 0.96, 0.14, 0.02, 1, 1, makeFrame([xMin + 0.02, 0, GC + 0.44])), trimHex);
      addWheelArch(B, axF, hw - 0.08, WR, 0.24, trimHex, darkHex, near);
      addWheelArch(B, axR, hw - 0.01, WR, 0.26, trimHex, darkHex, near);
      pushAxle(axF, hw - 0.20, WR, WW, true, false, true);
      pushAxle(axR, hw - 0.16, WR, WW, false, true, true);
      addHeadPair(xMax + 0.02, hw * 0.68, GC + 0.72, 0.26, 0.14);
      addMarkerRow(xBoxF + 0.02, H - 0.06, [-hw * 0.88, -0.22, 0, 0.22, hw * 0.88], false);
      addMarkerRow(xMin - 0.02, H - 0.06, [-hw * 0.88, -0.22, 0, 0.22, hw * 0.88], true);
      addTailPair(xMin - 0.02, hw * 0.80, GC + 0.68, 0.34, 0.10);
      seats.push(
        { id: 'driver', role: 'driver', position: [hw * 0.40, cabTop - 0.95, xBoxF + 0.58] },
        { id: 'pass', role: 'passenger', position: [-hw * 0.40, cabTop - 0.95, xBoxF + 0.58] },
      );
      doors.push(
        { id: 'door_l', side: 'left', hinge: [hw * 0.88, cabTop - 0.8, xMax - 0.55], zSpan: [xBoxF + 0.15, xMax - 0.55], ySpan: [GC + 0.5, cabTop - 0.15], alignedSeatId: 'driver' },
        { id: 'door_r', side: 'right', hinge: [-hw * 0.88, cabTop - 0.8, xMax - 0.55], zSpan: [xBoxF + 0.15, xMax - 0.55], ySpan: [GC + 0.5, cabTop - 0.15], alignedSeatId: 'pass' },
      );
      mirrors.push([hw + 0.16, cabTop - 0.48, xMax - 0.52], [-(hw + 0.16), cabTop - 0.48, xMax - 0.52]);
      break;
    }

    case 'coach': {
      // Sculpted aero tour-bus fuselage loft with curved wrap-around panoramic glass + mullions + luggage bays + HVAC pods!
      const axF = xMax - 2.50;
      const axR1 = xMin + 3.40;
      const axR2 = xMin + 2.05;
      const busSecs: V3[][] = [
        stationRing(xMax, hw * 0.86, hw * 0.80, GC + 0.16, H - 0.28, 0.18, 0.22, 0.06, 0.50),
        stationRing(xMax - 0.55, hw * 0.99, hw * 0.95, GC + 0.12, H, 0.12, 0.22, 0.08, 0.52),
        stationRing(xMin + 0.45, hw * 0.99, hw * 0.95, GC + 0.12, H, 0.12, 0.22, 0.08, 0.52),
        stationRing(xMin, hw * 0.92, hw * 0.88, GC + 0.16, H - 0.14, 0.16, 0.20, 0.05, 0.52),
      ];
      B.add(loft(busSecs, [true, true], true), paintHex);
      // Lower accent band & luggage bay seams
      B.add(rbox(L - 0.85, W + 0.015, 0.62, 0.04, 1, 1, makeFrame([0, 0, GC + 0.72])), secondaryHex);
      if (near) {
        for (let x = xMin + 4.4; x < xMax - 3.6; x += 2.0) {
          B.add(rbox(0.03, W + 0.02, 0.88, 0.006, 1, 1, makeFrame([x, 0, GC + 0.72])), darkHex);
        }
        B.add(rbox(3.4, W * 0.70, 0.24, 0.08, 2, 1, makeFrame([-0.9, 0, H + 0.10])), whiteHex);
        B.add(rbox(1.8, W * 0.62, 0.18, 0.06, 1, 1, makeFrame([2.8, 0, H + 0.08])), whiteHex);
      }
      // Panoramic tinted glass band + vertical mullions
      const gTop = H - 0.34, gBot = GC + (H - GC) * (1 - glassRatio - 0.08);
      G.add(rbox(L - 1.75, W + 0.025, gTop - gBot, 0.05, 1, 1, makeFrame([-0.20, 0, (gTop + gBot) * 0.5])), glassHex);
      G.add(rbox(0.18, W * 0.90, (gTop - gBot) + 0.34, 0.05, 1, 1, makeFrame([xMax - 0.04, 0, (gTop + gBot) * 0.5 - 0.12])), glassHex);
      if (near) {
        for (let x = xMin + 1.4; x < xMax - 1.0; x += 1.65) {
          B.add(rbox(0.06, W + 0.035, gTop - gBot + 0.02, 0.008, 1, 1, makeFrame([x, 0, (gTop + gBot) * 0.5])), trimHex);
        }
      }
      // Lower bumper + intake + wheel arches
      B.add(rbox(0.24, W * 0.96, 0.34, 0.06, 2, 1, makeFrame([xMax - 0.04, 0, GC + 0.36])), trimHex);
      B.add(rbox(0.12, W * 0.62, 0.34, 0.03, 1, 1, makeFrame([xMax + 0.01, 0, GC + 0.86])), darkHex);
      addWheelArch(B, axF, hw - 0.01, WR, 0.28, trimHex, darkHex, near);
      addWheelArch(B, axR1, hw - 0.01, WR, 0.28, trimHex, darkHex, near);
      addWheelArch(B, axR2, hw - 0.01, WR, 0.28, trimHex, darkHex, near);
      pushAxle(axF, hw - 0.06, WR, WW, true, false, true);
      pushAxle(axR1, hw - 0.06, WR, WW, false, true, true);
      pushAxle(axR2, hw - 0.06, WR, WW, false, false, true);
      addHeadPair(xMax + 0.01, hw * 0.72, GC + 0.68, 0.34, 0.14);
      addMarkerRow(xMax - 0.04, H - 0.08, [-hw * 0.82, -0.24, 0, 0.24, hw * 0.82], false);
      addMarkerRow(xMin + 0.04, H - 0.08, [-hw * 0.82, -0.24, 0, 0.24, hw * 0.82], true);
      addTailPair(xMin - 0.02, hw * 0.76, GC + 0.96, 0.30, 0.28);
      seats.push({ id: 'driver', role: 'driver', position: [hw * 0.44, GC + 1.05, xMax - 1.35] });
      doors.push({ id: 'entry_door', side: 'right', hinge: [-hw, GC + 1.0, xMax - 1.1], zSpan: [xMax - 1.95, xMax - 1.05], ySpan: [GC + 0.25, gTop], alignedSeatId: null });
      mirrors.push([hw + 0.20, GC + 1.85, xMax + 0.08], [-(hw + 0.20), GC + 1.85, xMax + 0.08]);
      break;
    }

    case 'rv': {
      // Sculpted Class-C cab + swept lofted cab-over bunk overhang + camper body + awning + stripe + ladder + AC pod!
      const axF = xMax - 1.22;
      const axR = xMin + 2.25;
      const camperLen = L * 0.77;
      const camperCx = xMin + camperLen * 0.5;
      const xCabJoin = camperCx + camperLen * 0.5;
      B.add(rbox(L - 0.9, W * 0.44, 0.24, 0.03, 1, 1, makeFrame([-0.35, 0, GC + 0.46])), trimHex);
      // Forward cab loft
      const cabSecs: V3[][] = [
        stationRing(xMax, hw * 0.76, hw * 0.72, GC + 0.16, GC + 1.12, 0.10, 0.12, 0.03, 0.50),
        stationRing(xMax - 0.75, hw * 0.88, hw * 0.82, GC + 0.14, 2.38, 0.10, 0.14, 0.04, 0.50),
        stationRing(xCabJoin, hw * 0.90, hw * 0.84, GC + 0.14, 2.40, 0.10, 0.14, 0.04, 0.50),
      ];
      B.add(loft(cabSecs, [true, true], true), whiteHex);
      // Main camper body loft + swept bunk fairing over the cab!
      const bodySecs: V3[][] = [
        stationRing(xCabJoin, hw * 0.99, hw * 0.96, GC + 0.52, H, 0.10, 0.16, 0.04, 0.50),
        stationRing(xMin, hw * 0.99, hw * 0.96, GC + 0.52, H, 0.10, 0.16, 0.04, 0.50),
      ];
      B.add(loft(bodySecs, [true, true], true), paintHex);
      const bunkSecs: V3[][] = [
        stationRing(xCabJoin + 1.55, hw * 0.86, hw * 0.80, 2.44, H - 0.34, 0.16, 0.18, 0.05, 0.50),
        stationRing(xCabJoin, hw * 0.99, hw * 0.96, 2.40, H, 0.12, 0.16, 0.04, 0.50),
      ];
      B.add(loft(bunkSecs, [true, true], true), paintHex);
      // Dual-tone accent stripe + flush proud cab windshield + side camper windows + awning + AC pod!
      B.add(rbox(camperLen - 0.3, W + 0.015, 0.24, 0.02, 1, 1, makeFrame([camperCx, 0, GC + 1.32])), secondaryHex);
      B.add(shiftG(rotG(rbox(0.10, W * 0.80, 0.68, 0.03, 1, 1), 'y', -22), [xMax - 0.34, 0, 1.88]), trimHex);
      G.add(shiftG(rotG(rbox(0.10, W * 0.75, 0.60, 0.025, 1, 1), 'y', -22), [xMax - 0.29, 0, 1.88]), glassHex);
      G.add(rbox(0.84, W * 0.90, 0.56, 0.02, 1, 1, makeFrame([xCabJoin + 0.55, 0, 1.92])), glassHex);
      for (const wx of [camperCx + 1.5, camperCx - 1.2]) {
        G.add(rbox(1.18, W + 0.025, 0.58, 0.04, 1, 1, makeFrame([wx, 0, GC + 1.96])), glassHex);
      }
      if (near) {
        B.add(rbox(camperLen * 0.55, 0.12, 0.12, 0.04, 1, 1, makeFrame([camperCx + 0.2, -hw - 0.04, H - 0.34])), trimHex); // awning
        B.add(rbox(1.15, 0.82, 0.24, 0.06, 2, 1, makeFrame([camperCx - 0.4, 0, H + 0.10])), whiteHex); // AC unit
        B.add(tube([[xMin - 0.06, -hw * 0.56, GC + 0.7], [xMin - 0.06, -hw * 0.56, H - 0.15]], 0.024, 6), chromeHex); // rear ladder
      }
      B.add(rbox(0.16, W * 0.50, 0.50, 0.03, 1, 1, makeFrame([xMax - 0.02, 0, GC + 0.80])), darkHex);
      B.add(rbox(0.24, W * 0.88, 0.24, 0.04, 2, 1, makeFrame([xMax + 0.02, 0, GC + 0.32])), chromeHex);
      addWheelArch(B, axF, hw - 0.08, WR, 0.24, trimHex, darkHex, near);
      addWheelArch(B, axR, hw - 0.01, WR, 0.26, trimHex, darkHex, near);
      pushAxle(axF, hw - 0.20, WR, WW, true, false, true);
      pushAxle(axR, hw - 0.16, WR, WW, false, true, true);
      addHeadPair(xMax + 0.02, hw * 0.68, GC + 0.64, 0.28, 0.14);
      addMarkerRow(xCabJoin + 1.48, H - 0.38, [-hw * 0.72, -0.28, 0, 0.28, hw * 0.72], false);
      addMarkerRow(xMin - 0.02, H - 0.08, [-hw * 0.84, -0.28, 0, 0.28, hw * 0.84], true);
      addTailPair(xMin - 0.02, hw * 0.78, GC + 0.86, 0.30, 0.14);
      seats.push(
        { id: 'driver', role: 'driver', position: [hw * 0.42, 1.38, xCabJoin + 0.52] },
        { id: 'pass', role: 'passenger', position: [-hw * 0.42, 1.38, xCabJoin + 0.52] },
      );
      doors.push(
        { id: 'cab_l', side: 'left', hinge: [hw * 0.88, 1.4, xMax - 0.72], zSpan: [xCabJoin + 0.05, xMax - 0.72], ySpan: [GC + 0.45, 2.25], alignedSeatId: 'driver' },
        { id: 'camper_door', side: 'right', hinge: [-hw, 1.4, camperCx - 0.5], zSpan: [camperCx - 0.5, camperCx + 0.22], ySpan: [GC + 0.55, 2.45], alignedSeatId: null },
      );
      mirrors.push([hw + 0.16, 1.92, xMax - 0.62], [-(hw + 0.16), 1.92, xMax - 0.62]);
      break;
    }

    case 'day_cab': {
      addTractorFront(B, G, xMax, hw, H, WR, GC, lampScale, paintHex, chromeHex, trimHex, darkHex, glassHex, interiorHex, amberHex, ledHex, near, false, headLamps, markers, seats, doors, mirrors);
      B.add(rbox(L - 1.85, W * 0.40, 0.26, 0.03, 1, 1, makeFrame([-0.75, 0, GC + 0.50])), trimHex);
      B.add(rbox(0.82, 0.90, 0.12, 0.03, 1, 1, makeFrame([-2.05, 0, GC + 0.74])), darkHex); // fifth wheel
      pushAxle(xMax - 0.90, hw - 0.20, WR, WW, true, false, true);
      pushAxle(xMin + 1.55, hw - 0.20, WR, WW, false, true, true);
      pushAxle(xMin + 0.30, hw - 0.20, WR, WW, false, true, true);
      addTailPair(xMin + 0.06, hw * 0.65, GC + 0.54, 0.28, 0.10);
      break;
    }

    case 'semi':
    case 'tanker':
    case 'flatbed': {
      addTractorFront(B, G, xMax, hw, H, WR, GC, lampScale, paintHex, chromeHex, trimHex, darkHex, glassHex, interiorHex, amberHex, ledHex, near, true, headLamps, markers, seats, doors, mirrors);
      const trLen = Math.max(8.5, L - 5.65);
      const trCx = xMin + trLen * 0.5;
      // Chassis spine coupling tractor & trailer
      B.add(rbox(L - 2.2, W * 0.38, 0.26, 0.03, 1, 1, makeFrame([-0.6, 0, GC + 0.52])), trimHex);
      if (kind === 'semi') {
        const vanSecs: V3[][] = [
          stationRing(xMin + trLen, hw * 0.99, hw * 0.98, 1.30, H, 0.06, 0.10, 0.02, 0.5),
          stationRing(xMin, hw * 0.99, hw * 0.98, 1.30, H, 0.06, 0.10, 0.02, 0.5),
        ];
        B.add(loft(vanSecs, [true, true], true), secondaryHex);
        if (near) {
          for (let i = -5; i <= 5; i++) {
            B.add(rbox(0.06, 0.04, H - 1.44, 0.008, 1, 1, makeFrame([trCx + i * (trLen * 0.085), hw + 0.01, (H + 1.30) * 0.5])), secondaryHex, true);
          }
          // Aero side skirts + rear lock bars + DOT reflective bumper!
          B.add(rbox(trLen * 0.45, 0.08, 0.52, 0.02, 1, 1, makeFrame([trCx + 0.2, hw - 0.06, 0.96])), whiteHex, true);
          B.add(rbox(0.06, 0.04, H - 1.46, 0.01, 1, 1, makeFrame([xMin - 0.02, hw * 0.44, (H + 1.30) * 0.5])), chromeHex, true);
        }
        B.add(rbox(0.14, W * 0.92, 0.12, 0.02, 1, 1, makeFrame([xMin + 0.04, 0, 0.68])), redHex);
        addMarkerRow(xMin - 0.02, H - 0.05, [-hw * 0.88, -0.24, 0, 0.24, hw * 0.88], true);
      } else if (kind === 'tanker') {
        const tankHalf = trLen * 0.48;
        const rT = Math.min(1.12, (H - 1.36) * 0.5);
        B.add(shiftG(lathe([[1e-4, -tankHalf], [rT * 0.92, -tankHalf + 0.30], [rT, -tankHalf + 0.55], [rT, tankHalf - 0.55], [rT * 0.92, tankHalf - 0.30], [1e-4, tankHalf]], near ? 24 : 12, 'x'), [trCx, 0, 1.24 + rT]), secondaryHex);
        B.add(rbox(trLen * 0.96, W * 0.90, 0.24, 0.03, 1, 1, makeFrame([trCx, 0, 1.18])), trimHex);
        if (near) {
          for (const rx of [-tankHalf * 0.52, 0, tankHalf * 0.52]) {
            B.add(shiftG(lathe([[rT + 0.03, -0.08], [rT + 0.03, 0.08]], 20, 'x'), [trCx + rx, 0, 1.24 + rT]), satinHex);
          }
          B.add(rbox(trLen * 0.86, 0.46, 0.08, 0.015, 1, 1, makeFrame([trCx, 0, 1.24 + rT * 2 + 0.05])), satinHex);
          B.add(tube([[trCx - 0.4, hw * 0.96, 1.28], [trCx - 0.4, hw * 0.96, 1.24 + rT * 2 + 0.04]], 0.025, 6), satinHex);
        }
        addMarkerRow(xMin + 0.28, 1.24 + rT * 1.45, [-0.55, 0, 0.55], true);
      } else {
        // Flatbed deck + aluminum headache rack + 2-tier stacked realistic lumber packs + ratchet straps!
        B.add(rbox(trLen, W * 0.98, 0.22, 0.03, 1, 1, makeFrame([trCx, 0, 1.24])), trimHex);
        B.add(rbox(0.16, W * 0.92, H - 1.32, 0.03, 1, 1, makeFrame([xMin + trLen - 0.14, 0, 1.32 + (H - 1.32) * 0.5])), satinHex);
        const loadH = Math.max(0.65, H - 1.56);
        const bLen = trLen * 0.26;
        for (const bxOff of [-bLen * 1.12, 0, bLen * 1.12]) {
          B.add(rbox(bLen, W * 0.88, loadH * 0.47, 0.035, 1, 1, makeFrame([trCx - 0.10 + bxOff, 0, 1.36 + loadH * 0.24])), secondaryHex);
          B.add(rbox(bLen * 0.98, W * 0.86, loadH * 0.46, 0.035, 1, 1, makeFrame([trCx - 0.10 + bxOff, 0, 1.39 + loadH * 0.74])), 0xb88652);
        }
        if (near) {
          for (let i = -2; i <= 2; i++) {
            B.add(rbox(0.08, W * 0.92, loadH + 0.10, 0.01, 1, 1, makeFrame([trCx + i * (trLen * 0.16), 0, 1.36 + loadH * 0.5])), trimHex);
          }
        }
        addMarkerRow(xMin - 0.02, 1.26, [-hw * 0.92, hw * 0.92], false);
      }
      pushAxle(xMax - 0.90, hw - 0.20, WR, WW, true, false, true);
      pushAxle(xMax - 4.90, hw - 0.20, WR, WW, false, true, true);
      pushAxle(xMax - 6.18, hw - 0.20, WR, WW, false, true, true);
      pushAxle(xMin + 2.45, hw - 0.18, WR, WW, false, false, true, true);
      pushAxle(xMin + 1.15, hw - 0.18, WR, WW, false, false, true, true);
      addTailPair(xMin + 0.02, hw * 0.72, 1.14, 0.40, 0.10);
      break;
    }

    case 'motorcycle': {
      // Sculpted sport motorcycle: teardrop tank loft, fairing + windscreen, twin forks, exhaust, alloy wheels + rider silhouette!
      const axF = WB * 0.5;
      const axR = -WB * 0.5;
      const tankSecs: V3[][] = [
        stationRing(0.54, 0.14, 0.12, 0.62, 0.98, 0.06, 0.08, 0.04, 0.50),
        stationRing(0.18, 0.19, 0.17, 0.58, 0.96, 0.06, 0.08, 0.05, 0.50),
        stationRing(-0.22, 0.15, 0.13, 0.60, 0.80, 0.05, 0.06, 0.02, 0.50),
        stationRing(-0.78, 0.10, 0.08, 0.74, 0.88, 0.03, 0.04, 0.02, 0.50),
      ];
      B.add(loft(tankSecs, [true, true], true), paintHex);
      B.add(rbox(0.52, 0.28, 0.28, 0.06, 1, 1, makeFrame([0.08, 0, 0.52])), trimHex); // engine block
      B.add(tube([[0.18, 0.16, 0.42], [-0.72, 0.18, 0.56]], 0.048, 8), chromeHex); // exhaust
      B.add(tube([[axF, 0.10, WR], [0.42, 0.10, 0.92]], 0.026, 8), chromeHex, true); // twin forks
      B.add(tube([[0.36, -0.36, 0.98], [0.36, 0.36, 0.98]], 0.018, 8), trimHex); // handlebars
      G.add(shiftG(rotG(rbox(0.32, 0.28, 0.04, 0.015, 1, 1), 'y', -52), [0.52, 0, 1.06]), glassHex);
      // Stylized rider torso + helmet
      B.add(rbox(0.42, 0.34, 0.48, 0.12, 2, 1, makeFrame([-0.14, 0, 1.18])), secondaryHex);
      B.add(shiftG(scaleG(lathe([[1e-4, 0.14], [0.12, 0.06], [0.12, -0.06], [1e-4, -0.14]], 12, 'z'), [1.15, 0.95, 1.0]), [-0.02, 0, Math.min(H - 0.06, 1.50)]), whiteHex);
      G.add(rbox(0.08, 0.16, 0.08, 0.02, 1, 1, makeFrame([0.10, 0, Math.min(H - 0.06, 1.50)])), glassHex);
      pushAxle(axF, 0, WR, WW * 0.80, true, false, false);
      pushAxle(axR, 0, WR, WW, false, true, false);
      B.add(rbox(0.06, 0.18 * lampScale, 0.10 * lampScale, 0.02, 1, 1, makeFrame([axF + 0.04, 0, 0.92])), ledHex);
      headLamps.push([0, 0.92, axF + 0.06]);
      B.add(rbox(0.05, 0.16 * lampScale, 0.05 * lampScale, 0.015, 1, 1, makeFrame([xMin + 0.15, 0, 0.88])), redHex);
      tailLamps.push([0, 0.88, xMin + 0.13]);
      seats.push({ id: 'rider', role: 'driver', position: [0, 0.82, -0.14] });
      break;
    }
  }

  const body = B.toArrays();
  const glass = G.toArrays();
  const combined = mergeCollectors(B, G);
  const driverSeat = seats[0]?.position ?? [0, H * 0.65, 0.3];
  const metadata: VehicleMetadata = {
    massKg: Math.round(preset.massKg * (L / preset.measures.length) * (W / preset.measures.width)),
    axles,
    collisionBox: {
      center: [0, H * 0.5, 0],
      halfExtents: [hw, H * 0.5, L * 0.5],
    },
    seats,
    driverEye: [driverSeat[0], Math.min(H - 0.14, driverSeat[1] + 0.44), driverSeat[2] + 0.06],
    doors,
    mirrors,
    glassBounds: computeGlassBounds(glass),
    wheelClearanceOk: axles.every((ax) => ax.radius > 0.12 && ax.radius < H * 0.45 && Math.abs(ax.z) < L * 0.52),
  };

  return {
    kind,
    look,
    lod,
    seed: m.seed,
    measures: m,
    body,
    glass,
    combined,
    lamps: { id: kind, headLamps, tailLamps, markers, emergency },
    metadata,
  };
}

/** Convenience entry point mirroring `buildVehicle` with explicit defaults. */
export function buildVehicleFromRules(
  kind: VehicleKind,
  measures: Partial<VehicleMeasures> = {},
  look: VehicleLook = 'realistic',
  lod: VehicleLod = 'near',
): GeneratedVehicle {
  return buildVehicle(kind, measures, { look, lod });
}
