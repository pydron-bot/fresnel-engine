/**
 * Parametric unbadged Class 8 conventional sleeper tractor + 53-ft dry-van trailer generator
 * (pure TypeScript, zero Three.js imports).
 * Numbers in (`SemiBodySpec`), plain typed arrays out (`VehicleBodyArrays`) using `geo.ts`!
 *
 * Includes: sloped aero hood (`Surf`), rounded fenders, chrome vertical-slat grille, recessed
 * twin-projector headlamps + amber marker/roof lamps, day cab + high-roof sleeper + fairing,
 * dual vertical chrome exhaust stacks, dual cylindrical saddle fuel tanks with straps & steps,
 * frame rails, fifth-wheel plate, coiled red/blue/green air/electric gladhand lines, West-Coast
 * + hood spot mirrors (live `mirror_L`/`mirror_R`!), 10 dished tractor wheels + 8 trailer wheels,
 * and 53-ft ribbed dry-van trailer with swing doors, 4 lock bars, DOT conspicuity tape, marker
 * lamps, side aero skirts, landing gear, ICC underride guard, and rubber mud flaps.
 */
import type { Pt2 } from '../headstart/cdt2d';
import {
  cross3, dot3, gridF, lathe, loft, makeFrame, mergeG, MeshCollector, place, plate, rbox, rotG,
  rrect, scaleG, shiftG, spline3, sub3, Surf, tube, type GeomData, type V3,
} from '../headstart/geo';
import type { VehicleBodyArrays, VehicleBodySpec } from '../headstart/sedanBody';

export interface SemiBodySpec {
  tractorWheelbase: number;
  hoodLength: number;
  sleeperLength: number;
  cabWidth: number;
  cabHeight: number;
  trailerLength: number;
  trailerWidth: number;
  trailerHeight: number;
  wheelRadius: number;
  wheelWidth: number;
}

export const DEFAULT_SEMI_SPEC: SemiBodySpec = {
  tractorWheelbase: 5.55,
  hoodLength: 1.75,
  sleeperLength: 2.10,
  cabWidth: 2.46,
  cabHeight: 3.72,
  trailerLength: 16.15, // 53 ft!
  trailerWidth: 2.58,
  trailerHeight: 4.10,
  wheelRadius: 0.51,
  wheelWidth: 0.295,
};

const toCarXYZ = (p: V3): [number, number, number] => [p[1], p[2], p[0]];

function surfMesh(surf: Surf, sSteps: number, vSteps: number): GeomData {
  const V: V3[] = [], N: V3[] = [];
  for (let i = 0; i <= sSteps; i++) {
    const s = ((surf.ns - 1) * i) / sSteps;
    for (let j = 0; j <= vSteps; j++) {
      const v = ((surf.nv - 1) * j) / vSteps;
      const pn = surf.pn(s, v);
      V.push(pn.p); N.push(pn.n);
    }
  }
  const F = gridF(sSteps + 1, vSteps + 1);
  const mid = F[Math.floor(F.length / 2)];
  const c = cross3(sub3(V[mid[1]], V[mid[0]]), sub3(V[mid[2]], V[mid[0]]));
  if (dot3(c, N[mid[0]]) < 0) return { V, F: F.map((f) => [f[0], f[2], f[1]]), N };
  return { V, F, N };
}

/** Authentic 10-hole dished Class 8 commercial truck tire & Alcoa-style aluminum wheel. */
function addHeavyWheel(M: MeshCollector, part: string, r: number, w: number, detail: number, dualOffset = 0): void {
  const hw = w * 0.5;
  const rr = r * 0.55;
  const n = detail >= 3 ? 28 : 18;
  const prof: Pt2[] = [
    [rr - 0.01, hw * 0.80], [rr + 0.02, hw * 0.94], [r - 0.06, hw], [r - 0.015, hw * 0.86],
    [r, hw * 0.65], [r - 0.012, hw * 0.42], [r, hw * 0.15], [r, -hw * 0.15],
    [r - 0.012, -hw * 0.42], [r, -hw * 0.65], [r - 0.015, -hw * 0.86], [r - 0.06, -hw],
    [rr + 0.02, -hw * 0.94], [rr - 0.01, -hw * 0.80],
  ];
  const shiftY = (g: GeomData, dy: number) => (dy ? shiftG(g, [0, dy, 0]) : g);
  M.add(part, 'tire', shiftY(lathe(prof, n, 'y', 50), dualOffset), true);

  const rim: Pt2[] = [
    [rr, hw * 0.78], [rr - 0.015, hw * 0.86], [rr - 0.032, hw * 0.35],
    [rr * 0.58, hw * 0.12], [rr * 0.25, hw * 0.12], [rr * 0.25, -hw * 0.35], [rr, -hw * 0.76],
  ];
  M.add(part, 'chrome', shiftY(lathe(rim, n, 'y', 55), dualOffset), true);
  M.add(part, 'alloydark', shiftY(lathe([[1e-4, hw * 0.56], [0.095, hw * 0.52], [0.11, hw * 0.15]], 14), dualOffset), true);
  if (detail >= 3 && dualOffset >= 0) {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      M.add(part, 'chrome', shiftY(rotG(shiftG(lathe([[1e-4, hw * 0.40], [0.014, hw * 0.38], [0.016, hw * 0.14]], 6), [0, 0, rr * 0.42]), 'y', (a * 180) / Math.PI), dualOffset), true);
    }
  }
}

function addAirCoil(M: MeshCollector, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: string): void {
  const pts: V3[] = [];
  const turns = 12;
  const steps = 42;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = t * Math.PI * 2 * turns;
    const sag = Math.sin(t * Math.PI) * 0.38;
    const env = Math.sin(t * Math.PI);
    pts.push([
      x0 + (x1 - x0) * t + Math.cos(ang) * 0.045 * env,
      y0 + (y1 - y0) * t + Math.sin(ang) * 0.045 * env,
      z0 + (z1 - z0) * t - sag,
    ]);
  }
  M.add('body', mat, tube(pts, 0.010, 5));
}

export function buildSemiBody(specInput?: Partial<SemiBodySpec>, opts?: { detail?: 1 | 2 | 3 }): VehicleBodyArrays {
  const sp: SemiBodySpec = { ...DEFAULT_SEMI_SPEC, ...specInput };
  const detail = opts?.detail ?? 3;
  const M = new MeshCollector();

  const r = sp.wheelRadius;
  const tw = sp.wheelWidth;
  const hub = r;
  const hw = sp.cabWidth * 0.5;        // 1.23
  const trHW = sp.trailerWidth * 0.5;  // 1.29
  const frameZ = r + 0.52;             // 1.03 top of chassis rail
  const fx = 2.95;                     // steer axle
  const rx1 = fx - sp.tractorWheelbase + 0.65; // forward drive axle
  const rx2 = rx1 - 1.32;              // rear drive axle
  const xBumper = fx + 0.85;           // 3.80
  const xCabF = xBumper - sp.hoodLength; // ~2.05
  const xCabR = xCabF - 1.15 - sp.sleeperLength; // ~-1.20
  const beltZ = frameZ + 1.08;         // ~2.11
  const roofZ = sp.cabHeight;          // ~3.72

  // --- 1. Sculpted conventional sloped aerodynamic hood (`Surf`) ---
  const hoodNet: V3[][] = [0, 0.3, 0.65, 1].map((t) => {
    const x = xBumper - 0.14 - (xBumper - 0.14 - xCabF) * t;
    const zTop = frameZ + 1.18 + 0.24 * t;
    const wH = hw * (0.58 + 0.14 * t);
    return [
      [x, 0, zTop + 0.05],
      [x, wH * 0.55, zTop + 0.02],
      [x, wH, zTop - 0.10],
      [x, wH * 1.02, frameZ + 0.16],
    ];
  });
  M.add('body', 'paint', surfMesh(new Surf(hoodNet), detail >= 3 ? 10 : 6, 6), true);

  // Curved wrap-around aero front fenders over steer wheels!
  const fAngs = Array.from({ length: detail >= 3 ? 18 : 10 }, (_, i) => ((-10 + (195 * i) / (detail >= 3 ? 17 : 9)) * Math.PI) / 180);
  const fSecs: V3[][] = fAngs.map((a) => {
    const ca = Math.cos(a), sa = Math.sin(a);
    const rr = r + 0.11;
    return [
      [fx + rr * ca, hw * 0.58, hub + rr * sa],
      [fx + (rr + 0.04) * ca, hw * 0.94, hub + (rr + 0.04) * sa],
      [fx + (rr + 0.01) * ca, hw * 1.00, hub + (rr + 0.01) * sa - 0.06],
    ];
  });
  M.add('body', 'paint', loft(fSecs, [true, true], true), true);

  // Tall chrome vertical-bar grille inside dark recessed bezel (zero badge!).
  const gZ = frameZ + 0.64;
  M.add('body', 'dark', rbox(0.14, 1.24, 1.08, 0.06, 3, 1, makeFrame([xBumper - 0.12, 0, gZ])));
  M.add('body', 'chrome', place(plate(rrect(1.32, 1.16, 0.09, 4), 0.045, 0.012, 2), {
    R: [[0, 1, 0], [0, 0, 1], [1, 0, 0]], o: [xBumper - 0.08, 0, gZ],
  }));
  M.add('body', 'dark', place(plate(rrect(1.18, 1.02, 0.06, 4), 0.04, 0.008, 1), {
    R: [[0, 1, 0], [0, 0, 1], [1, 0, 0]], o: [xBumper - 0.06, 0, gZ],
  }));
  for (let i = -5; i <= 5; i++) {
    M.add('body', 'chrome', rbox(0.035, 0.024, 0.96, 0.006, 1, 1, makeFrame([xBumper - 0.02, i * 0.095, gZ])));
  }

  // Heavy chrome front bumper + recessed dual fog lamps + license plate + tow pin slot.
  M.add('body', 'chrome', rbox(0.28, hw * 1.98, 0.42, 0.045, 3, 2, makeFrame([xBumper - 0.04, 0, r + 0.22])));
  M.add('body', 'dark', rbox(0.06, 0.24, 0.12, 0.012, 1, 1, makeFrame([xBumper + 0.10, 0.65, r + 0.18])), true);
  M.add('body', 'led', rbox(0.03, 0.16, 0.065, 0.012, 1, 1, makeFrame([xBumper + 0.11, 0.65, r + 0.18])), true);
  M.add('body', 'plate', rbox(0.016, 0.305, 0.152, 0.008, 1, 1, makeFrame([xBumper + 0.105, 0, r + 0.24])));

  // Recessed fender-pod LED headlamps (clear lens, chrome bezel, amber brow, dual projectors).
  const hlY = hw * 0.80;
  const hlZ = r + 0.66;
  M.add('body', 'chrome', rbox(0.24, 0.34, 0.20, 0.036, 3, 1, makeFrame([xBumper - 0.20, hlY, hlZ])), true);
  M.add('body', 'dark', rbox(0.08, 0.28, 0.15, 0.024, 2, 1, makeFrame([xBumper - 0.10, hlY, hlZ])), true);
  M.add('body', 'led', rbox(0.03, 0.25, 0.018, 0.006, 1, 1, makeFrame([xBumper - 0.06, hlY, hlZ + 0.058])), true);
  M.add('body', 'amber', rbox(0.03, 0.06, 0.05, 0.008, 1, 1, makeFrame([xBumper - 0.07, hlY + 0.10, hlZ - 0.035])), true);
  for (const dy of [-0.055, 0.035]) {
    M.add('body', 'lowbeam', place(lathe([[1e-4, 0.018], [0.032, 0.014], [0.036, 0]], 14, 'z'), {
      R: [[0, 1, 0], [0, 0, 1], [1, 0, 0]], o: [xBumper - 0.068, hlY + dy, hlZ - 0.015],
    }), true);
  }
  M.add('body', 'lens', rbox(0.025, 0.31, 0.18, 0.028, 2, 1, makeFrame([xBumper - 0.048, hlY, hlZ])), true);

  // --- 2. Hollow day cab + solid rear sleeper + sculpted aero roof fairing ---
  // Build front cab as hollow walls so first-person driver camera looks cleanly out the split windshield!
  const cabLen = xCabF - xCabR;
  const cabCx = (xCabF + xCabR) * 0.5;
  const sleeperFrontX = xCabF - 1.15;
  // Solid sleeper box behind driver seats.
  M.add('body', 'paint', rbox(sleeperFrontX - xCabR, hw * 1.94, 1.96, 0.08, 3, 2, makeFrame([(sleeperFrontX + xCabR) * 0.5, 0, frameZ + 1.18])));
  // Front cab floor, lower firewall below windshield, left/right lower door panels, A/B pillars & header.
  const dayLen = xCabF - sleeperFrontX;
  const dayCx = (xCabF + sleeperFrontX) * 0.5;
  M.add('body', 'under', rbox(dayLen, hw * 1.90, 0.14, 0.02, 1, 1, makeFrame([dayCx, 0, frameZ + 0.26])));
  M.add('body', 'paint', rbox(0.10, hw * 1.94, beltZ - frameZ - 0.12, 0.03, 2, 1, makeFrame([xCabF - 0.03, 0, (beltZ + frameZ) * 0.5])));
  M.add('body', 'paint', rbox(dayLen, 0.08, beltZ - frameZ - 0.12, 0.02, 2, 1, makeFrame([dayCx, hw * 0.94, (beltZ + frameZ) * 0.5])), true);
  M.add('body', 'paint', rbox(0.12, hw * 1.94, 0.24, 0.03, 2, 1, makeFrame([xCabF - 0.04, 0, frameZ + 2.02])));
  M.add('body', 'paint', rbox(0.11, 0.11, 0.86, 0.02, 2, 1, makeFrame([xCabF - 0.04, hw * 0.92, beltZ + 0.44])), true);
  // Roof panel bridging cab ceiling.
  M.add('body', 'paint', rbox(dayLen + 0.10, hw * 1.92, 0.10, 0.03, 2, 1, makeFrame([dayCx, 0, frameZ + 2.11])));
  // High-roof aerodynamic fairing curving up seamlessly toward 4.10 m trailer!
  const roofNet: V3[][] = [0, 0.25, 0.55, 1].map((t) => {
    const x = xCabF - 0.25 - (xCabF - 0.25 - xCabR) * t;
    const z = frameZ + 2.10 + 0.92 * Math.pow(t, 0.65);
    return [
      [x, 0, z + 0.08],
      [x, hw * 0.62, z + 0.04],
      [x, hw * 0.95, z - 0.08],
      [x, hw * 0.97, frameZ + 2.08],
    ];
  });
  M.add('body', 'paint', surfMesh(new Surf(roofNet), 10, 6), true);
  // Aero side extender wings behind sleeper.
  M.add('body', 'paint', rbox(0.45, 0.08, 1.75, 0.02, 2, 1, makeFrame([xCabR - 0.20, hw * 0.94, frameZ + 2.15])), true);

  // Sun visor + 5 amber roof clearance marker lamps!
  M.add('body', 'chrome', rbox(0.32, hw * 1.88, 0.18, 0.03, 2, 1, makeFrame([xCabF + 0.12, 0, frameZ + 2.08])));
  for (let i = -2; i <= 2; i++) {
    M.add('body', 'amber', rbox(0.06, 0.09, 0.04, 0.012, 1, 1, makeFrame([xCabF + 0.06, i * 0.36, frameZ + 2.24])));
  }
  // Curved split windshield glass (transparent glazing + slim black center mullion & outer seal!).
  M.add('glass', 'glass', rbox(0.04, hw * 1.72, 0.66, 0.02, 2, 1, makeFrame([xCabF + 0.03, 0, beltZ + 0.42])));
  M.add('body', 'black', rbox(0.06, 0.045, 0.68, 0.01, 1, 1, makeFrame([xCabF + 0.04, 0, beltZ + 0.42])));
  M.add('body', 'black', tube([[xCabF + 0.03, hw * 0.87, beltZ + 0.09], [xCabF + 0.03, -hw * 0.87, beltZ + 0.09]], 0.018, 6));
  M.add('body', 'black', tube([[xCabF + 0.03, hw * 0.87, beltZ + 0.75], [xCabF + 0.03, -hw * 0.87, beltZ + 0.75]], 0.018, 6));
  // Side door windows & upper sleeper bunk windows.
  M.add('glass', 'glassdark', rbox(0.84, 0.04, 0.54, 0.02, 2, 1, makeFrame([xCabF - 0.56, hw * 0.945, beltZ + 0.42])), true);
  M.add('body', 'black', tube([[xCabF - 0.98, hw * 0.95, beltZ + 0.14], [xCabF - 0.14, hw * 0.95, beltZ + 0.14]], 0.015, 6), true);
  M.add('body', 'black', rbox(0.56, 0.06, 0.40, 0.03, 2, 1, makeFrame([xCabR + 0.92, hw * 0.965, beltZ + 0.50])), true);
  M.add('glass', 'glassdark', rbox(0.46, 0.07, 0.30, 0.02, 2, 1, makeFrame([xCabR + 0.92, hw * 0.97, beltZ + 0.50])), true);
  // Windshield wipers.
  for (const wy of [-0.42, 0.42]) {
    M.add('body', 'trim', tube([[xCabF + 0.08, wy, beltZ + 0.14], [xCabF + 0.08, wy - 0.22, beltZ + 0.44]], 0.012, 5));
  }

  // Dual vertical chrome exhaust stacks with heat shields & curved top turnout tips!
  for (const sy of [1]) {
    const sx = xCabF - 1.18;
    const ey = hw * 1.01 * sy;
    M.add('body', 'chrome', tube([[sx, ey, frameZ + 0.18], [sx, ey, sp.cabHeight - 0.10], [sx - 0.14, ey + 0.08, sp.cabHeight + 0.18]], 0.078, 14), true);
    M.add('body', 'satin', tube([[sx, ey, frameZ + 0.55], [sx, ey, frameZ + 2.05]], 0.102, 14, false, [1, 0, 0], false), true);
  }
  // Dual cylindrical aluminum saddle fuel tanks with mounting straps + entry steps!
  const tankLen = 1.65;
  const tankX = xCabF - 1.35;
  M.add('body', 'chrome', place(lathe([[1e-4, -tankLen * 0.5], [0.34, -tankLen * 0.46], [0.34, tankLen * 0.46], [1e-4, tankLen * 0.5]], 20, 'x'), makeFrame([tankX, hw * 0.86, frameZ - 0.16])), true);
  for (const tx of [-0.48, 0.48]) {
    M.add('body', 'trim', place(lathe([[0.342, -0.045], [0.342, 0.045], [0.352, 0.045], [0.352, -0.045]], 20, 'x'), makeFrame([tankX + tx, hw * 0.86, frameZ - 0.16])), true);
  }
  void cabLen; void cabCx;
  M.add('body', 'satin', rbox(0.82, 0.18, 0.04, 0.01, 1, 1, makeFrame([xCabF - 0.48, hw * 1.01, frameZ - 0.28])), true);
  M.add('body', 'satin', rbox(0.82, 0.18, 0.04, 0.01, 1, 1, makeFrame([xCabF - 0.48, hw * 1.01, frameZ + 0.04])), true);

  // Heavy West-Coast chrome mirror brackets + large live mirrors + hood spot mirrors!
  const mPos: V3 = [xCabF - 0.30, hw + 0.34, beltZ + 0.44];
  M.add('body', 'chrome', tube([[xCabF - 0.30, hw * 0.96, beltZ + 0.72], [mPos[0], mPos[1], mPos[2] + 0.30], [mPos[0], mPos[1], mPos[2] - 0.30], [xCabF - 0.30, hw * 0.96, beltZ + 0.14]], 0.016, 8), true);
  M.add('body', 'chrome', rbox(0.08, 0.20, 0.48, 0.024, 2, 1, makeFrame(mPos)), true);
  const glassO: V3 = [mPos[0] - 0.045, mPos[1], mPos[2]];
  M.add('mirror_L', 'mirror', place(plate(rrect(0.165, 0.42, 0.018, 4), 0.005, 0.001, 1), {
    R: [[0, 1, 0], [0, 0, 1], [-1, 0, 0]], o: glassO,
  }), true);
  M.add('body', 'chrome', tube([[xBumper - 0.35, hw * 0.65, frameZ + 1.0], [xBumper - 0.35, hw * 1.02, frameZ + 1.25]], 0.012, 6), true);
  M.add('body', 'chrome', rbox(0.08, 0.14, 0.14, 0.05, 3, 1, makeFrame([xBumper - 0.35, hw * 1.02, frameZ + 1.25])), true);

  // --- 3. Tractor frame rails, fifth wheel plate, coiled gladhand air lines & mud flaps ---
  const railBackX = rx2 - 0.75;
  M.add('body', 'under', rbox(xBumper - railBackX - 0.2, 0.12, 0.28, 0.015, 1, 1, makeFrame([(xBumper + railBackX) * 0.5, 0.46, frameZ - 0.14])), true);
  M.add('body', 'under', rbox(0.85, 0.95, 0.10, 0.02, 2, 1, makeFrame([(rx1 + rx2) * 0.5, 0, frameZ + 0.08])));
  const fifthX = (rx1 + rx2) * 0.5;
  M.add('body', 'trim', shiftG(lathe([[0.14, 0.08], [0.46, 0.08], [0.48, 0.0]], 20), [fifthX, 0, frameZ + 0.12]));
  // Coiled red/blue/green air & electrical gladhand lines!
  addAirCoil(M, xCabR - 0.04, -0.32, frameZ + 1.25, fifthX + 1.10, -0.26, frameZ + 1.48, 'tail');
  addAirCoil(M, xCabR - 0.04, 0.0, frameZ + 1.25, fifthX + 1.10, 0.0, frameZ + 1.48, 'satin');
  addAirCoil(M, xCabR - 0.04, 0.32, frameZ + 1.25, fifthX + 1.10, 0.26, frameZ + 1.48, 'black');
  // Tractor mudflaps behind rear drives.
  M.add('body', 'rubber', rbox(0.025, 0.62, 0.68, 0.008, 1, 1, makeFrame([rx2 - r - 0.14, hw * 0.72, hub - 0.04])), true);

  // --- 4. 53-ft (`16.15 m`) dry-van trailer with vertical ribs, doors, lock bars, DOT tape & markers ---
  const tFrontX = xCabR - 0.58;             // generous gap behind sleeper for corner swing!
  const tRearX = tFrontX - sp.trailerLength; // ~-17.93
  const tCx = (tFrontX + tRearX) * 0.5;
  const tBotZ = frameZ + 0.25;              // 1.28
  const tTopZ = sp.trailerHeight;           // 4.10
  const tH = tTopZ - tBotZ;
  const tMidZ = (tBotZ + tTopZ) * 0.5;
  const tAx1 = tRearX + 2.65;
  const tAx2 = tAx1 - 1.25;

  M.add('body', 'trailer', rbox(sp.trailerLength, sp.trailerWidth, tH, 0.06, 2, 1, makeFrame([tCx, 0, tMidZ])));
  // Polished aluminum upper/lower rub rails & vertical side ribs every 1.2 m!
  M.add('body', 'satin', rbox(sp.trailerLength, 0.04, 0.11, 0.008, 1, 1, makeFrame([tCx, trHW + 0.01, tBotZ + 0.06])), true);
  M.add('body', 'satin', rbox(sp.trailerLength, 0.04, 0.09, 0.008, 1, 1, makeFrame([tCx, trHW + 0.01, tTopZ - 0.05])), true);
  const nRibs = detail >= 3 ? 13 : 7;
  for (let i = 1; i < nRibs; i++) {
    const rx = tFrontX - (sp.trailerLength * i) / nRibs;
    M.add('body', 'trailer', rbox(0.055, 0.028, tH - 0.20, 0.006, 1, 1, makeFrame([rx, trHW + 0.012, tMidZ])), true);
  }
  // Aerodynamic side trailer skirts!
  M.add('body', 'trailer', rbox(5.8, 0.04, 0.62, 0.015, 1, 1, makeFrame([tCx - 1.8, trHW - 0.06, tBotZ - 0.30])), true);
  // DOT red/white reflective conspicuity tape strip along trailer lower rail + marker lamps!
  for (let i = 0; i < 12; i++) {
    const sx = tFrontX - 0.7 - i * ((sp.trailerLength - 1.4) / 11);
    M.add('body', i % 2 === 0 ? 'tail' : 'plate', rbox(0.55, 0.015, 0.055, 0.004, 1, 1, makeFrame([sx, trHW + 0.028, tBotZ + 0.06])), true);
  }
  for (const [mx, mat] of [[tFrontX - 0.25, 'amber'], [tCx, 'amber'], [tRearX + 0.25, 'tail']] as const) {
    M.add('body', mat, rbox(0.10, 0.03, 0.045, 0.01, 1, 1, makeFrame([mx, trHW + 0.022, tBotZ + 0.14])), true);
    M.add('body', mat, rbox(0.10, 0.03, 0.045, 0.01, 1, 1, makeFrame([mx, trHW + 0.022, tTopZ - 0.10])), true);
  }
  // Twin rear swing doors + center shut seam + 4 chrome locking rods + hinges!
  M.add('body', 'dark', rbox(0.03, 0.022, tH - 0.16, 0.004, 1, 1, makeFrame([tRearX - 0.015, 0, tMidZ])));
  for (const dy of [-0.88, -0.34, 0.34, 0.88]) {
    M.add('body', 'chrome', tube([[tRearX - 0.045, dy, tBotZ + 0.18], [tRearX - 0.045, dy, tTopZ - 0.18]], 0.018, 6));
    M.add('body', 'satin', rbox(0.04, 0.16, 0.05, 0.008, 1, 1, makeFrame([tRearX - 0.045, dy, tBotZ + 0.72])));
  }
  // Rear upper triple marker lamps + recessed red LED brake/tail lights + ICC underride guard + mud flaps!
  for (const dy of [-0.24, 0, 0.24]) M.add('body', 'tail', rbox(0.03, 0.09, 0.045, 0.008, 1, 1, makeFrame([tRearX - 0.02, dy, tTopZ - 0.08])));
  for (const dy of [-trHW + 0.10, trHW - 0.10]) M.add('body', 'tail', rbox(0.03, 0.09, 0.045, 0.008, 1, 1, makeFrame([tRearX - 0.02, dy, tTopZ - 0.08])));
  M.add('body', 'black', rbox(0.05, 0.56, 0.16, 0.016, 1, 1, makeFrame([tRearX - 0.015, trHW - 0.38, tBotZ - 0.06])), true);
  M.add('body', 'tail', rbox(0.025, 0.42, 0.075, 0.012, 1, 1, makeFrame([tRearX - 0.035, trHW - 0.38, tBotZ - 0.06])), true);
  // ICC underride bumper guard + vertical posts + mud flaps.
  M.add('body', 'satin', rbox(0.10, sp.trailerWidth - 0.20, 0.12, 0.012, 1, 1, makeFrame([tRearX + 0.05, 0, r - 0.02])));
  M.add('body', 'satin', rbox(0.10, 0.10, tBotZ - r, 0.01, 1, 1, makeFrame([tRearX + 0.05, 0.72, (tBotZ + r) * 0.5])), true);
  M.add('body', 'rubber', rbox(0.025, 0.62, 0.70, 0.008, 1, 1, makeFrame([tAx2 - r - 0.16, trHW - 0.40, hub - 0.04])), true);
  // Trailer landing gear legs.
  M.add('body', 'under', rbox(0.14, 0.14, tBotZ - 0.38, 0.012, 1, 1, makeFrame([tFrontX - 2.65, trHW * 0.76, (tBotZ + 0.38) * 0.5])), true);
  M.add('body', 'under', rbox(0.32, 0.32, 0.04, 0.008, 1, 1, makeFrame([tFrontX - 2.65, trHW * 0.76, 0.38])), true);
  // Trailer tandem bogie frame.
  M.add('body', 'under', rbox(3.0, 0.14, 0.26, 0.012, 1, 1, makeFrame([(tAx1 + tAx2) * 0.5, 0.48, tBotZ - 0.22])), true);

  // Wheels: steer single + dual drive + dual trailer bogies!
  addHeavyWheel(M, 'wheel_steer_L', r, tw, detail, 0);
  addHeavyWheel(M, 'wheel_dual_L', r, tw, detail, -0.34);
  addHeavyWheel(M, 'wheel_dual_L', r, tw, detail, 0.0);

  const buckets = M.toPlainArrays();
  let bodyTris = 0, wSteerTris = 0, wDualTris = 0;
  for (const b of buckets) {
    if (b.part === 'wheel_steer_L') wSteerTris += b.indices.length / 3;
    else if (b.part === 'wheel_dual_L') wDualTris += b.indices.length / 3;
    else if (!b.part.startsWith('wheel_')) bodyTris += b.indices.length / 3;
  }

  const pseudoSpec: VehicleBodySpec = {
    wheelbase: sp.tractorWheelbase,
    length: xBumper - tRearX,
    width: sp.trailerWidth,
    height: sp.trailerHeight,
    roofLine: { beltHeight: beltZ, windshieldBaseX: xCabF, roofPeakX: cabCx, backglassBaseX: xCabR, roofHalfWidth: hw },
    nose: { overhang: xBumper - fx, hoodHeight: frameZ + 1.18, cowlHeight: beltZ, hoodCrown: 0.05, grilleScale: 1, intakeScale: 1 },
    tail: { deckHeight: sp.trailerHeight, spoilerLip: 0, diffuserScale: 1, exhaustSpread: hw },
    wheels: { radius: r, width: tw, trackHalf: hw - 0.16, archClearance: 0.11, rimRatio: 0.55, spokePairs: 5, treadBlocks: 0, caliperFrontDeg: 200, caliperRearDeg: -20 },
    lamps: { headlampHeightOffset: 0, headlampWidthScale: 1, drlEnabled: true, projectorCount: 2, taillampHeightOffset: 0, taillampWidthScale: 1, tailLightBars: 1 },
  };

  return {
    spec: pseudoSpec,
    buckets,
    wheels: [
      { id: 'SL', partKey: 'wheel_steer_L' as 'wheel_L', brakeKey: 'brake_L', position: [hw - 0.18, hub, fx], radius: r, width: tw, rear: false },
      { id: 'SR', partKey: 'wheel_steer_R' as 'wheel_R', brakeKey: 'brake_R', position: [-(hw - 0.18), hub, fx], radius: r, width: tw, rear: false },
      { id: 'D1L', partKey: 'wheel_dual_L' as 'wheel_L', brakeKey: 'brake_L', position: [hw - 0.14, hub, rx1], radius: r, width: tw, rear: true },
      { id: 'D1R', partKey: 'wheel_dual_R' as 'wheel_R', brakeKey: 'brake_R', position: [-(hw - 0.14), hub, rx1], radius: r, width: tw, rear: true },
      { id: 'D2L', partKey: 'wheel_dual_L' as 'wheel_L', brakeKey: 'brake_L', position: [hw - 0.14, hub, rx2], radius: r, width: tw, rear: true },
      { id: 'D2R', partKey: 'wheel_dual_R' as 'wheel_R', brakeKey: 'brake_R', position: [-(hw - 0.14), hub, rx2], radius: r, width: tw, rear: true },
      { id: 'T1L', partKey: 'wheel_dual_L' as 'wheel_L', brakeKey: 'brake_L', position: [trHW - 0.14, hub, tAx1], radius: r, width: tw, rear: true },
      { id: 'T1R', partKey: 'wheel_dual_R' as 'wheel_R', brakeKey: 'brake_R', position: [-(trHW - 0.14), hub, tAx1], radius: r, width: tw, rear: true },
      { id: 'T2L', partKey: 'wheel_dual_L' as 'wheel_L', brakeKey: 'brake_L', position: [trHW - 0.14, hub, tAx2], radius: r, width: tw, rear: true },
      { id: 'T2R', partKey: 'wheel_dual_R' as 'wheel_R', brakeKey: 'brake_R', position: [-(trHW - 0.14), hub, tAx2], radius: r, width: tw, rear: true },
    ],
    mirrors: { leftGlassCenter: toCarXYZ(glassO), rightGlassCenter: toCarXYZ([glassO[0], -glassO[1], glassO[2]]) },
    lamps: {
      headlampOrigins: [toCarXYZ([xBumper - 0.06, hlY, hlZ]), toCarXYZ([xBumper - 0.06, -hlY, hlZ])],
      taillampOrigins: [toCarXYZ([tRearX - 0.03, trHW - 0.38, tBotZ - 0.06]), toCarXYZ([tRearX - 0.03, -(trHW - 0.38), tBotZ - 0.06])],
    },
    eyeLocal: [0.58, beltZ + 0.34, xCabF - 0.44],
    triangleCount: Math.round(bodyTris + wSteerTris * 2 + wDualTris * 8),
  };
}
void mergeG; void scaleG; void spline3;
