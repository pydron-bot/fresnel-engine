/**
 * Job 133 — Pure TypeScript parametric sculpted traffic body generator (zero Three.js imports!).
 * Generates ALL 18 unbadged I-44 vehicle classes from the same `geo.ts` rounded-box, loft, lathe,
 * spline & tube primitives as the hero vehicles, returning plain typed arrays (`positions`, `normals`,
 * `colors`, `indices`) in BOTH `near` (~4k–12k tris) and `far` (~600–1,800 tris) LOD tiers.
 *
 * Every class carries a distinct 50 m night lamp signature (headlamps, DRLs, taillamps, clearance /
 * marker rows, emergency strobes) so any driver recognizes it at highway distance by its lights alone.
 */
import type { Pt2 } from '../headstart/cdt2d';
import {
  add3, lathe, loft, makeFrame, mergeG, place, plate, rbox, rotG, rrect, scaleG, shiftG,
  spline3, tube, type GeomData, type V3,
} from '../headstart/geo';
import type { VehicleModelId } from '../../contract';

export interface ColoredRawMesh {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array; // linear sRGB RGB per vertex
  indices: Uint32Array;
  triangleCount: number;
}

export interface TrafficLampSpec {
  id: VehicleModelId;
  /** Headlight positions in Three.js car frame `[X, Y, Z]`. */
  headLamps: [number, number, number][];
  /** Tail / brake lamp positions in Three.js car frame `[X, Y, Z]`. */
  tailLamps: [number, number, number][];
  /** Amber/red upper clearance & marker lamps `[X, Y, Z, isRed]`. */
  markers: [number, number, number, boolean][];
}

function hexToLin(hex: number): [number, number, number] {
  const s = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return [s((hex >> 16) & 0xff), s((hex >> 8) & 0xff), s(hex & 0xff)];
}

class ColoredCollector {
  private readonly items: { g: GeomData; col: [number, number, number] }[] = [];
  add(g: GeomData, hex: number, mirror = false): void {
    if (!g.F.length) return;
    const col = hexToLin(hex);
    this.items.push({ g, col });
    if (mirror) {
      this.items.push({
        g: {
          V: g.V.map((v) => [v[0], -v[1], v[2]]),
          F: g.F.map((f) => [f[0], f[2], f[1]]),
          N: g.N.map((n) => [n[0], -n[1], n[2]]),
        },
        col,
      });
    }
  }
  toArrays(): ColoredRawMesh {
    let nV = 0, nF = 0;
    for (const it of this.items) { nV += it.g.V.length; nF += it.g.F.length; }
    const positions = new Float32Array(nV * 3);
    const normals = new Float32Array(nV * 3);
    const colors = new Float32Array(nV * 3);
    const indices = new Uint32Array(nF * 3);
    let vo = 0, fo = 0;
    for (const { g, col } of this.items) {
      for (let i = 0; i < g.V.length; i++) {
        // Even permutation: headstart (x=fwd, y=left, z=up) -> Three.js (X=left, Y=up, Z=fwd).
        const o = (vo + i) * 3;
        positions[o] = g.V[i][1]; positions[o + 1] = g.V[i][2]; positions[o + 2] = g.V[i][0];
        normals[o] = g.N[i][1]; normals[o + 1] = g.N[i][2]; normals[o + 2] = g.N[i][0];
        colors[o] = col[0]; colors[o + 1] = col[1]; colors[o + 2] = col[2];
      }
      for (let i = 0; i < g.F.length; i++) {
        const o = (fo + i) * 3;
        indices[o] = g.F[i][0] + vo; indices[o + 1] = g.F[i][1] + vo; indices[o + 2] = g.F[i][2] + vo;
      }
      vo += g.V.length;
      fo += g.F.length;
    }
    return { positions, normals, colors, indices, triangleCount: nF };
  }
}

/** Smooth sculpted wheel (rubber tire + alloy dish + spokes/hub). */
function addSpokedWheel(C: ColoredCollector, x: number, y: number, r: number, w: number, near: boolean, heavy = false): void {
  const n = near ? (heavy ? 18 : 20) : 10;
  const hw = w * 0.5;
  const rr = r * (heavy ? 0.56 : 0.64);
  const prof: Pt2[] = near
    ? [[rr, hw * 0.85], [r - 0.04, hw], [r, hw * 0.72], [r, -hw * 0.72], [r - 0.04, -hw], [rr, -hw * 0.85]]
    : [[rr, hw * 0.85], [r, hw * 0.72], [r, -hw * 0.72], [rr, -hw * 0.85]];
  C.add(shiftG(lathe(prof, n, 'y', 45), [x, y, r]), 0x15171b, true);
  C.add(shiftG(lathe([[1e-4, hw * 0.76], [rr * 0.96, hw * 0.72], [rr * 0.88, hw * 0.25], [1e-4, hw * 0.20]], Math.max(8, n - 4), 'y', 50), [x, y, r]), heavy ? 0xc8d0da : 0xadb6c2, true);
  if (near) {
    const spCount = heavy ? 6 : 5;
    for (let i = 0; i < spCount; i++) {
      const a = (i / spCount) * 360;
      C.add(shiftG(rotG(rbox(rr * 1.45, 0.025, heavy ? 0.048 : 0.036, 0.008, 1, 1, makeFrame([0, hw * 0.68, 0])), 'y', a), [x, y, r]), 0xd5dde6, true);
    }
    C.add(shiftG(lathe([[1e-4, hw * 0.82], [r * 0.14, hw * 0.80], [r * 0.16, hw * 0.58]], 10), [x, y, r]), 0x262a30, true);
  }
}

/** Sculpted passenger-car lower body + curved fastback/hatch/SUV greenhouse loft (`near` vs `far`). */
function addCarShell(
  C: ColoredCollector,
  L: number,
  W: number,
  H: number,
  beltZ: number,
  hoodH: number,
  xCabF: number,
  xRoofF: number,
  xRoofR: number,
  xCabR: number,
  paintHex: number,
  near: boolean,
  roofHex = paintHex,
  xOff = 0,
): void {
  const hw = W * 0.5;
  const r = near ? 0.14 : 0.07;
  const n = near ? 3 : 1;
  const nb = near ? 2 : 1;
  // Curved rounded lower tub (centered at `xOff`!).
  C.add(rbox(L, W, beltZ - 0.28, r, n, nb, makeFrame([xOff, 0, 0.28 + (beltZ - 0.28) * 0.5])), paintHex);
  // Hood taper slope.
  C.add(rbox(Math.max(0.5, xOff + L * 0.5 - xCabF), W * 0.90, 0.14, 0.05, near ? 2 : 1, 1, makeFrame([(xOff + L * 0.5 + xCabF) * 0.5 - 0.08, 0, hoodH - 0.06])), paintHex);
  // Lofted curved greenhouse with tapered tumblehome sides!
  const xs = [xCabF, xRoofF, (xRoofF + xRoofR) * 0.5, xRoofR, xCabR];
  const zs = [beltZ - 0.03, H - 0.04, H, H - 0.04, beltZ - 0.02];
  const ws = [hw * 0.90, hw * 0.74, hw * 0.72, hw * 0.73, hw * 0.87];
  const secs: V3[][] = xs.map((x, i) => [
    [x, -ws[i], beltZ - 0.03],
    [x, -ws[i] * 0.95, zs[i]],
    [x, 0, zs[i] + (i === 2 ? 0.03 : 0)],
    [x, ws[i] * 0.95, zs[i]],
    [x, ws[i], beltZ - 0.03],
  ]);
  C.add(loft(secs, [true, true], true), 0x162230); // dark tinted greenhouse glass
  // Sculpted roof cap sitting cleanly over the loft.
  C.add(rbox(Math.max(0.4, xRoofF - xRoofR + 0.18), hw * 1.48, 0.08, 0.035, near ? 3 : 1, 1, makeFrame([(xRoofF + xRoofR) * 0.5, 0, H - 0.02])), roofHex);
  // Subtle dark B-pillars, mirrors, chrome front grille bezel, bumpers & exhaust!
  if (near) {
    C.add(rbox(0.09, hw * 1.66, H - beltZ - 0.06, 0.015, 1, 1, makeFrame([(xRoofF + xRoofR) * 0.5 + 0.08, 0, (H + beltZ) * 0.5])), 0x16191e);
    C.add(rbox(0.11, 0.18, 0.10, 0.025, 2, 1, makeFrame([xCabF - 0.24, hw + 0.08, beltZ + 0.10])), paintHex, true);
    C.add(rbox(0.08, W * 0.48, 0.22, 0.03, 2, 1, makeFrame([xOff + L * 0.5 - 0.02, 0, 0.54])), 0x0b0e12);
    C.add(rbox(0.14, W * 0.96, 0.16, 0.04, 2, 1, makeFrame([xOff + L * 0.5 - 0.03, 0, 0.34])), 0x1a1e24);
    C.add(rbox(0.14, W * 0.96, 0.16, 0.04, 2, 1, makeFrame([xOff - L * 0.5 + 0.03, 0, 0.36])), 0x1a1e24);
    C.add(shiftG(lathe([[0.028, -0.08], [0.032, 0], [0.032, -0.08]], 10, 'x'), [xOff - L * 0.5 + 0.02, hw * 0.54, 0.32]), 0xc8d0da, true);
    C.add(rbox(0.16, 0.04, 0.03, 0.01, 1, 1, makeFrame([(xRoofF + xRoofR) * 0.5 + 0.18, hw + 0.01, beltZ - 0.12])), paintHex, true);
  }
}

export function buildTrafficBody(
  id: VehicleModelId,
  paintHex: number,
  lod: 'near' | 'far',
): { mesh: ColoredRawMesh; lamps: TrafficLampSpec } {
  const near = lod === 'near';
  const C = new ColoredCollector();
  const glass = 0x14202e;
  const trim = 0x1b1e24;
  const dark = 0x090b0f;
  const chrome = 0xd2dae2;
  const satin = 0x9aa3ae;
  const white = 0xe3e7ec;
  const wood = 0x9c7244;
  const led = 0xfff8e6;
  const red = 0xeb2020;
  const amber = 0xff9218;

  const headLamps: [number, number, number][] = [];
  const tailLamps: [number, number, number][] = [];
  const markers: [number, number, number, boolean][] = [];

  const addHeadPair = (x: number, y: number, z: number, w = 0.24, h = 0.09) => {
    C.add(rbox(0.06, w + 0.06, h + 0.04, 0.016, near ? 2 : 1, 1, makeFrame([x - 0.02, y, z])), dark, true);
    C.add(rbox(0.03, w, h, 0.012, 1, 1, makeFrame([x + 0.01, y, z])), led, true);
    headLamps.push([y, z, x + 0.02], [-y, z, x + 0.02]);
  };
  const addTailPair = (x: number, y: number, z: number, w = 0.28, h = 0.08) => {
    C.add(rbox(0.05, w + 0.04, h + 0.03, 0.012, 1, 1, makeFrame([x + 0.015, y, z])), dark, true);
    C.add(rbox(0.03, w, h, 0.010, 1, 1, makeFrame([x - 0.015, y, z])), red, true);
    tailLamps.push([y, z, x - 0.02], [-y, z, x - 0.02]);
  };
  const addMarkerRow = (x: number, z: number, ys: number[], isRed: boolean) => {
    for (const y of ys) {
      C.add(rbox(0.05, 0.09, 0.04, 0.008, 1, 1, makeFrame([x, y, z])), isRed ? red : amber);
      markers.push([y, z, x, isRed]);
    }
  };
  const addTrailerRigFront = (xBumper: number, hw: number, p: number) => {
    // Sculpted conventional day-cab / sleeper tractor front shared by semi, day_cab, tanker & flatbed!
    C.add(rbox(2.15, hw * 1.46, 1.18, 0.14, near ? 3 : 1, 1, makeFrame([xBumper - 1.15, 0, 1.62])), p);
    C.add(rbox(0.14, 1.24, 1.05, 0.05, near ? 2 : 1, 1, makeFrame([xBumper - 0.08, 0, 1.62])), chrome);
    C.add(rbox(0.08, 1.08, 0.90, 0.03, 1, 1, makeFrame([xBumper - 0.02, 0, 1.62])), dark);
    C.add(rbox(0.28, hw * 1.98, 0.40, 0.05, near ? 2 : 1, 1, makeFrame([xBumper - 0.02, 0, 0.72])), chrome);
    C.add(rbox(2.2, hw * 1.94, 1.96, 0.12, near ? 3 : 1, 1, makeFrame([xBumper - 3.30, 0, 2.20])), p);
    C.add(rbox(0.12, hw * 1.72, 0.64, 0.03, 1, 1, makeFrame([xBumper - 2.18, 0, 2.52])), glass);
    // Roof visor + 5 amber clearance lamps (classic Class 8 night signature!).
    C.add(rbox(0.26, hw * 1.88, 0.14, 0.02, 1, 1, makeFrame([xBumper - 2.08, 0, 3.08])), chrome);
    addMarkerRow(xBumper - 2.14, 3.22, [-0.72, -0.36, 0, 0.36, 0.72], false);
    if (near) {
      C.add(tube([[xBumper - 2.75, hw * 1.02, 1.20], [xBumper - 2.75, hw * 1.02, 3.65]], 0.075, 10), chrome, true);
      C.add(shiftG(lathe([[1e-4, -0.78], [0.32, -0.74], [0.32, 0.74], [1e-4, 0.78]], 14, 'x'), [xBumper - 3.25, hw * 0.86, 0.90]), chrome, true);
      C.add(rbox(0.08, 0.18, 0.44, 0.02, 1, 1, makeFrame([xBumper - 2.38, hw + 0.24, 2.46])), chrome, true);
    }
    addHeadPair(xBumper + 0.01, hw * 0.78, 1.12, 0.28, 0.13);
  };

  switch (id) {
    case 'sedan':
      addCarShell(C, 4.82, 1.82, 1.44, 0.91, 0.84, 0.96, 0.08, -1.06, -1.78, paintHex, near);
      addSpokedWheel(C, 1.46, 0.80, 0.335, 0.22, near);
      addSpokedWheel(C, -1.32, 0.80, 0.335, 0.22, near);
      addHeadPair(2.41, 0.66, 0.70, 0.28, 0.07);
      addTailPair(-2.41, 0.64, 0.82, 0.42, 0.06);
      C.add(rbox(0.03, 1.28, 0.03, 0.008, 1, 1, makeFrame([-2.42, 0, 0.82])), red);
      break;

    case 'police':
      addCarShell(C, 5.05, 1.94, 1.56, 0.94, 0.88, 1.02, 0.12, -1.16, -1.86, 0x1a2029, near, 0xeef2f7);
      // Iconic white trooper doors + steel pushbar + split red/blue roof lightbar!
      C.add(rbox(1.75, 1.97, 0.62, 0.04, 1, 1, makeFrame([-0.10, 0, 0.64])), 0xeef2f7);
      C.add(rbox(0.18, 0.88, 0.46, 0.03, 2, 1, makeFrame([2.58, 0, 0.58])), trim);
      C.add(rbox(0.24, 0.56, 0.10, 0.025, 2, 1, makeFrame([-0.18, 0.32, 1.63])), red);
      C.add(rbox(0.24, 0.56, 0.10, 0.025, 2, 1, makeFrame([-0.18, -0.32, 1.63])), 0x2a7fff);
      addSpokedWheel(C, 1.54, 0.84, 0.35, 0.24, near);
      addSpokedWheel(C, -1.42, 0.84, 0.35, 0.24, near);
      addHeadPair(2.53, 0.72, 0.74, 0.28, 0.08);
      addTailPair(-2.53, 0.70, 0.86, 0.42, 0.07);
      break;

    case 'compact':
      addCarShell(C, 4.18, 1.74, 1.46, 0.92, 0.84, 0.88, 0.08, -1.52, -1.96, paintHex, near);
      addSpokedWheel(C, 1.28, 0.76, 0.31, 0.20, near);
      addSpokedWheel(C, -1.24, 0.76, 0.31, 0.20, near);
      addHeadPair(2.09, 0.62, 0.69, 0.22, 0.09);
      addTailPair(-2.09, 0.68, 0.88, 0.12, 0.28); // stubby vertical hatch tails!
      break;

    case 'coupe':
      addCarShell(C, 4.56, 1.88, 1.30, 0.84, 0.76, 0.68, -0.14, -0.98, -1.68, paintHex, near);
      if (near) C.add(rbox(0.14, 1.42, 0.04, 0.015, 1, 1, makeFrame([-2.16, 0, 0.89])), paintHex); // ducktail lip
      addSpokedWheel(C, 1.42, 0.83, 0.34, 0.24, near);
      addSpokedWheel(C, -1.32, 0.83, 0.34, 0.24, near);
      addHeadPair(2.28, 0.72, 0.60, 0.28, 0.055);
      // Iconic twin low sculpted rear blades.
      addTailPair(-2.28, 0.66, 0.72, 0.34, 0.06);
      break;

    case 'crossover':
      addCarShell(C, 4.65, 1.86, 1.66, 1.04, 0.96, 0.92, 0.06, -1.64, -2.18, paintHex, near);
      addSpokedWheel(C, 1.42, 0.82, 0.37, 0.23, near);
      addSpokedWheel(C, -1.38, 0.82, 0.37, 0.23, near);
      addHeadPair(2.33, 0.70, 0.86, 0.28, 0.05); // high DRL brow!
      addTailPair(-2.33, 0.66, 0.98, 0.42, 0.06);
      C.add(rbox(0.03, 1.32, 0.04, 0.01, 1, 1, makeFrame([-2.34, 0, 0.98])), red);
      break;

    case 'suv':
      addCarShell(C, 5.18, 2.02, 1.88, 1.18, 1.10, 1.12, 0.38, -2.15, -2.48, paintHex, near);
      if (near) C.add(rbox(2.15, 0.05, 0.06, 0.015, 1, 1, makeFrame([-0.85, 0.74, 1.92])), satin, true); // roof rails
      addSpokedWheel(C, 1.62, 0.88, 0.41, 0.26, near);
      addSpokedWheel(C, -1.56, 0.88, 0.41, 0.26, near);
      addHeadPair(2.59, 0.78, 0.98, 0.28, 0.14);
      addTailPair(-2.59, 0.84, 1.16, 0.14, 0.40); // tall upright SUV pillar tails!
      break;

    case 'minivan':
      addCarShell(C, 5.15, 1.98, 1.78, 1.06, 0.94, 1.35, 0.42, -2.18, -2.48, paintHex, near);
      addSpokedWheel(C, 1.56, 0.86, 0.36, 0.24, near);
      addSpokedWheel(C, -1.54, 0.86, 0.36, 0.24, near);
      addHeadPair(2.58, 0.74, 0.82, 0.30, 0.09);
      addTailPair(-2.58, 0.72, 1.00, 0.36, 0.10);
      addMarkerRow(-2.52, 1.72, [0], true); // high center brake light
      break;

    case 'pickup':
    case 'pickup_trailer': {
      const tr = id === 'pickup_trailer';
      const zo = tr ? 2.85 : 0;
      addCarShell(C, 5.75, 2.02, 1.90, 1.24, 1.18, zo + 1.18, zo + 0.56, zo - 0.92, zo - 1.12, paintHex, near, paintHex, zo);
      C.add(rbox(1.90, 1.88, 0.54, 0.06, 2, 1, makeFrame([zo - 1.94, 0, 0.98])), paintHex);
      C.add(rbox(1.76, 1.66, 0.12, 0.02, 1, 1, makeFrame([zo - 1.94, 0, 1.24])), trim); // bed liner
      C.add(rbox(0.20, 2.02, 0.22, 0.04, 2, 1, makeFrame([zo + 2.88, 0, 0.58])), chrome);
      addSpokedWheel(C, zo + 1.92, 0.88, 0.42, 0.27, near);
      addSpokedWheel(C, zo - 1.80, 0.88, 0.42, 0.27, near);
      addHeadPair(zo + 2.88, 0.78, 1.00, 0.26, 0.18);
      if (tr) {
        C.add(rbox(1.55, 0.16, 0.12, 0.02, 1, 1, makeFrame([-0.75, 0, 0.58])), trim); // hitch tongue
        C.add(rbox(4.60, 2.12, 1.66, 0.08, 2, 1, makeFrame([-3.65, 0, 1.48])), white);
        addSpokedWheel(C, -3.10, 0.94, 0.36, 0.22, near);
        addSpokedWheel(C, -4.18, 0.94, 0.36, 0.22, near);
        addTailPair(-5.96, 0.84, 0.98, 0.28, 0.12);
        addMarkerRow(-5.95, 2.24, [-0.94, 0.94], true);
      } else {
        addTailPair(-2.88, 0.86, 1.06, 0.13, 0.36);
        addMarkerRow(-1.05, 1.92, [-0.46, 0, 0.46], false);
      }
      break;
    }

    case 'delivery_van':
      C.add(rbox(5.95, 2.10, 2.16, 0.16, near ? 3 : 1, 2, makeFrame([0, 0, 1.44])), white);
      C.add(rbox(1.15, 1.86, 0.72, 0.06, 2, 1, makeFrame([2.05, 0, 1.84])), glass);
      addSpokedWheel(C, 1.96, 0.92, 0.37, 0.25, near);
      addSpokedWheel(C, -1.86, 0.92, 0.37, 0.25, near);
      addHeadPair(2.98, 0.78, 0.88, 0.24, 0.14);
      addTailPair(-2.98, 0.92, 1.24, 0.12, 0.56); // unmistakable tall van rear pillar tails!
      addMarkerRow(-2.97, 2.42, [-0.88, 0.88], true);
      break;

    case 'box_truck':
      C.add(rbox(2.05, 2.12, 1.15, 0.12, near ? 2 : 1, 1, makeFrame([2.90, 0, 1.02])), white);
      C.add(rbox(1.45, 2.02, 1.10, 0.10, 2, 1, makeFrame([2.55, 0, 1.95])), white);
      C.add(rbox(0.14, 1.84, 0.68, 0.03, 1, 1, makeFrame([3.26, 0, 1.98])), glass);
      C.add(rbox(5.70, 2.42, 2.54, 0.08, 2, 1, makeFrame([-1.08, 0, 2.12])), white);
      addSpokedWheel(C, 2.75, 0.98, 0.44, 0.26, near, true);
      addSpokedWheel(C, -2.35, 1.04, 0.44, 0.28, near, true);
      addHeadPair(3.93, 0.82, 0.96, 0.26, 0.14);
      addMarkerRow(1.78, 3.30, [-1.05, -0.25, 0, 0.25, 1.05], false);
      addMarkerRow(-3.94, 3.30, [-1.05, -0.25, 0, 0.25, 1.05], true);
      addTailPair(-3.94, 0.88, 0.96, 0.34, 0.10);
      break;

    case 'coach':
      C.add(rbox(13.7, 2.56, 3.16, 0.24, near ? 3 : 1, 2, makeFrame([0, 0, 2.06])), paintHex);
      C.add(rbox(11.8, 2.60, 0.94, 0.06, 2, 1, makeFrame([-0.35, 0, 2.48])), glass);
      C.add(rbox(0.16, 2.34, 1.18, 0.05, 1, 1, makeFrame([6.86, 0, 2.32])), glass);
      if (near) C.add(rbox(3.4, 1.80, 0.24, 0.08, 2, 1, makeFrame([-0.9, 0, 3.72])), white); // HVAC pods
      addSpokedWheel(C, 4.35, 1.12, 0.50, 0.30, near, true);
      addSpokedWheel(C, -3.45, 1.12, 0.50, 0.30, near, true);
      addSpokedWheel(C, -4.75, 1.12, 0.50, 0.30, near, true);
      addHeadPair(6.86, 0.92, 0.96, 0.34, 0.14);
      addMarkerRow(6.84, 3.55, [-1.05, -0.25, 0, 0.25, 1.05], false);
      addMarkerRow(-6.86, 3.55, [-1.05, -0.25, 0, 0.25, 1.05], true);
      addTailPair(-6.86, 0.96, 1.24, 0.30, 0.28);
      break;

    case 'rv':
      C.add(rbox(2.05, 2.16, 1.12, 0.12, 2, 1, makeFrame([3.85, 0, 0.98])), white);
      C.add(rbox(1.50, 2.04, 1.02, 0.10, 2, 1, makeFrame([3.45, 0, 1.92])), white);
      C.add(rbox(0.14, 1.82, 0.66, 0.03, 1, 1, makeFrame([4.20, 0, 1.94])), glass);
      C.add(rbox(7.55, 2.48, 2.48, 0.10, 2, 1, makeFrame([-1.10, 0, 2.06])), 0xded6c8);
      // Iconic Class-C cab-over bunk overhang!
      C.add(rbox(1.65, 2.46, 0.80, 0.16, 2, 1, makeFrame([3.32, 0, 2.92])), 0xded6c8);
      C.add(rbox(6.2, 2.52, 0.22, 0.02, 1, 1, makeFrame([-1.0, 0, 1.54])), 0x7c5b3e); // stripe
      addSpokedWheel(C, 3.65, 1.02, 0.43, 0.26, near, true);
      addSpokedWheel(C, -2.65, 1.06, 0.43, 0.28, near, true);
      addHeadPair(4.88, 0.82, 0.90, 0.28, 0.14);
      addMarkerRow(4.15, 3.24, [-1.05, -0.35, 0, 0.35, 1.05], false);
      addMarkerRow(-4.88, 3.20, [-1.05, -0.30, 0, 0.30, 1.05], true);
      addTailPair(-4.88, 0.96, 1.12, 0.30, 0.14);
      break;

    case 'day_cab':
      addTrailerRigFront(3.20, 1.22, paintHex);
      C.add(rbox(4.60, 0.98, 0.26, 0.03, 1, 1, makeFrame([-0.75, 0, 0.82])), trim);
      addSpokedWheel(C, 2.35, 1.06, 0.51, 0.30, near, true);
      addSpokedWheel(C, -1.65, 1.04, 0.51, 0.32, near, true);
      addSpokedWheel(C, -2.90, 1.04, 0.51, 0.32, near, true);
      addTailPair(-3.12, 0.78, 0.86, 0.28, 0.10);
      break;

    case 'semi':
      addTrailerRigFront(9.45, 1.22, paintHex);
      C.add(rbox(13.6, 2.58, 2.74, 0.06, 2, 1, makeFrame([-2.60, 0, 2.66])), white);
      if (near) {
        for (let i = -5; i <= 5; i++) {
          C.add(rbox(0.06, 0.04, 2.62, 0.008, 1, 1, makeFrame([-2.60 + i * 1.15, 1.30, 2.66])), white, true);
        }
        C.add(rbox(0.06, 0.04, 2.60, 0.01, 1, 1, makeFrame([-9.44, 0.55, 2.66])), chrome, true); // door lock bars
      }
      addSpokedWheel(C, 8.60, 1.06, 0.51, 0.30, near, true);
      addSpokedWheel(C, 4.60, 1.04, 0.51, 0.32, near, true);
      addSpokedWheel(C, 3.30, 1.04, 0.51, 0.32, near, true);
      addSpokedWheel(C, -6.95, 1.08, 0.51, 0.32, near, true);
      addSpokedWheel(C, -8.25, 1.08, 0.51, 0.32, near, true);
      addMarkerRow(-9.42, 3.98, [-1.12, -0.24, 0, 0.24, 1.12], true);
      addTailPair(-9.42, 0.92, 1.22, 0.42, 0.10);
      break;

    case 'tanker':
      addTrailerRigFront(9.40, 1.22, paintHex);
      C.add(shiftG(lathe([[1e-4, -6.5], [1.10, -6.3], [1.12, 6.3], [1e-4, 6.5]], near ? 24 : 12, 'x'), [-2.55, 0, 2.38]), chrome);
      C.add(rbox(13.0, 2.40, 0.24, 0.03, 1, 1, makeFrame([-2.55, 0, 1.20])), trim);
      if (near) {
        for (const rx of [-5.8, -2.55, 0.7]) {
          C.add(shiftG(lathe([[1.14, -0.08], [1.14, 0.08]], 20, 'x'), [rx, 0, 2.38]), satin);
        }
        C.add(rbox(11.8, 0.42, 0.08, 0.015, 1, 1, makeFrame([-2.55, 0, 3.55])), satin); // top catwalk
      }
      addSpokedWheel(C, 8.55, 1.06, 0.51, 0.30, near, true);
      addSpokedWheel(C, 4.55, 1.04, 0.51, 0.32, near, true);
      addSpokedWheel(C, 3.25, 1.04, 0.51, 0.32, near, true);
      addSpokedWheel(C, -6.90, 1.08, 0.51, 0.32, near, true);
      addSpokedWheel(C, -8.20, 1.08, 0.51, 0.32, near, true);
      addMarkerRow(-9.08, 2.96, [-0.55, 0, 0.55], true); // distinctive tanker rear ring lights!
      addTailPair(-9.08, 0.90, 1.18, 0.36, 0.10);
      break;

    case 'flatbed':
      addTrailerRigFront(9.30, 1.22, paintHex);
      C.add(rbox(13.5, 2.52, 0.22, 0.03, 1, 1, makeFrame([-2.55, 0, 1.24])), trim);
      C.add(rbox(11.2, 2.26, 1.12, 0.06, 2, 1, makeFrame([-2.40, 0, 1.92])), wood); // stacked lumber
      if (near) {
        for (const sx of [-6.4, -3.8, -1.2, 1.4]) {
          C.add(rbox(0.08, 2.34, 1.18, 0.01, 1, 1, makeFrame([sx, 0, 1.92])), trim); // tie-down straps!
        }
      }
      addSpokedWheel(C, 8.45, 1.06, 0.51, 0.30, near, true);
      addSpokedWheel(C, 4.45, 1.04, 0.51, 0.32, near, true);
      addSpokedWheel(C, 3.15, 1.04, 0.51, 0.32, near, true);
      addSpokedWheel(C, -6.90, 1.08, 0.51, 0.32, near, true);
      addSpokedWheel(C, -8.20, 1.08, 0.51, 0.32, near, true);
      addMarkerRow(-9.32, 1.26, [-1.18, 1.18], false);
      addTailPair(-9.32, 0.92, 1.12, 0.38, 0.09);
      break;

    case 'motorcycle':
      C.add(rbox(1.16, 0.34, 0.40, 0.12, 2, 1, makeFrame([0.04, 0, 0.72])), paintHex);
      C.add(rbox(0.46, 0.36, 0.48, 0.12, 2, 1, makeFrame([-0.14, 0, 1.18])), 0x202630);
      C.add(shiftG(scaleG(lathe([[1e-4, 0.14], [0.12, 0.06], [0.12, -0.06], [1e-4, -0.14]], 12, 'z'), [1.15, 0.95, 1.0]), [-0.02, 0, 1.54]), white);
      C.add(shiftG(lathe([[0.20, 0.06], [0.31, 0.06], [0.31, -0.06], [0.20, -0.06]], near ? 16 : 10, 'y'), [0.74, 0, 0.31]), 0x15171b);
      C.add(shiftG(lathe([[0.20, 0.09], [0.31, 0.09], [0.31, -0.09], [0.20, -0.09]], near ? 16 : 10, 'y'), [-0.74, 0, 0.31]), 0x15171b);
      // Unmistakable single central bright headlight & slim red taillight!
      C.add(rbox(0.06, 0.18, 0.10, 0.02, 1, 1, makeFrame([0.78, 0, 0.92])), led);
      headLamps.push([0, 0.92, 0.80]);
      C.add(rbox(0.05, 0.16, 0.05, 0.015, 1, 1, makeFrame([-0.92, 0, 0.88])), red);
      tailLamps.push([0, 0.88, -0.94]);
      break;
  }

  return {
    mesh: C.toArrays(),
    lamps: { id, headLamps, tailLamps, markers },
  };
}
void add3; void mergeG; void place; void plate; void rrect; void spline3;
