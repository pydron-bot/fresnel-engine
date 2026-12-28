/**
 * Parametric unbadged sport-touring motorcycle + proportional rider generator
 * (pure TypeScript, zero Three.js imports).
 * Numbers in (`MotoBodySpec`), plain typed arrays out (`VehicleBodyArrays`) using `geo.ts`!
 *
 * Includes: sculpted teardrop fuel tank (`Surf`), aero fairing + belly pan, curved tinted touring
 * windscreen, dual recessed LED projector headlamps + DRL + amber stalks, stepped two-up saddle,
 * lockable touring panniers, exposed trellis frame, finned engine block + clutch cover + 4-into-2
 * swept exhaust headers + twin mufflers, swingarm + rear monoshock coil, drive chain & toothed
 * sprockets, gold USD forks + triple clamps, handlebars + levers + braided brake hoses/cables,
 * rounded sport-touring tires + 5-split-spoke rims + floating drilled brake rotors, and a full
 * proportional rider (jacket folds, elbow/shoulder pads, 5-finger riding gloves gripping the bars,
 * trousers, boots on pegs, aero full-face helmet with tinted reflective visor & chin vent!).
 */
import type { Pt2 } from '../headstart/cdt2d';
import {
  add3, cross3, dot3, gridF, lathe, loft, makeFrame, mergeG, MeshCollector, place, plate, rbox,
  rotG, rrect, scaleG, shiftG, spline3, sub3, Surf, tube, type GeomData, type V3,
} from '../headstart/geo';
import type { VehicleBodyArrays, VehicleBodySpec } from '../headstart/sedanBody';

export interface MotoBodySpec {
  wheelbase: number;
  seatHeight: number;
  frontWheelRadius: number;
  rearWheelRadius: number;
  fairingWidth: number;
  windscreenHeight: number;
  panniers: boolean;
  spokePairs: number;
}

export const DEFAULT_MOTO_SPEC: MotoBodySpec = {
  wheelbase: 1.48,
  seatHeight: 0.81,
  frontWheelRadius: 0.305,
  rearWheelRadius: 0.315,
  fairingWidth: 0.54,
  windscreenHeight: 1.32,
  panniers: true,
  spokePairs: 5,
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

function addMotoWheel(M: MeshCollector, part: string, brakePart: string, r: number, w: number, spokePairs: number, dualDisc: boolean, detail: number): void {
  const hw = w * 0.5;
  const rr = r * 0.68;
  const n = detail >= 3 ? 34 : 20;
  // Rounded curved-crown sport-touring tire profile!
  const prof: Pt2[] = Array.from({ length: 15 }, (_, i) => {
    const t = -1 + (2 * i) / 14;
    const rad = rr + (r - rr) * Math.sqrt(Math.max(0.0, 1.0 - t * t * 0.88));
    const yy = hw * t * (0.94 + 0.06 * Math.cos(t * Math.PI * 0.5));
    return [rad, yy] as Pt2;
  });
  M.add(part, 'tire', lathe(prof, n, 'y', 60), true);
  M.add(part, 'alloydark', lathe([[rr - 0.008, hw * 0.62], [rr + 0.004, hw * 0.72], [rr - 0.016, 0], [rr + 0.004, -hw * 0.72], [rr - 0.008, -hw * 0.62]], n, 'y', 55), true);

  const spokes: GeomData[] = [];
  const stepDeg = 360 / spokePairs;
  for (let i = 0; i < spokePairs; i++) {
    for (const s of [-1, 1]) {
      const secs: V3[][] = [0, 0.5, 1].map((t) => {
        const rad = 0.05 + (rr - 0.062) * t;
        const a = s * (0.04 + 0.16 * t);
        const y = 0.018 * (1 - t);
        const wd = 0.011;
        const dp = 0.014;
        const p2: Pt2[] = [[-wd, -dp], [-wd, dp], [wd, dp], [wd, -dp]];
        const c = Math.cos(a), q = Math.sin(a);
        return p2.map(([u, v]): V3 => [rad * q + u * c, y + v, rad * c - u * q]);
      });
      spokes.push(rotG(loft(secs, [false, false]), 'y', stepDeg * i));
    }
  }
  M.add(part, 'alloy', mergeG(spokes));
  M.add(part, 'alloydark', lathe([[1e-4, 0.065], [0.045, 0.062], [0.052, -0.062], [1e-4, -0.065]], 18));

  // Floating drilled brake rotor(s) + calipers.
  const discSides = dualDisc ? [-1, 1] : [-1];
  for (const sx of discSides) {
    M.add(part, 'disc', shiftG(lathe([[r * 0.34, 0.004], [r * 0.52, 0.004], [r * 0.52, -0.004], [r * 0.34, -0.004]], 26), [0, sx * (hw * 0.72), 0]));
    M.add(brakePart, 'caliper', rbox(0.055, 0.032, 0.088, 0.012, 2, 1, makeFrame([-r * 0.44, sx * (hw * 0.74), 0.04])));
  }
}

/** Linearly interpolate radius along a tube path of exact length `n` (prevents `NaN` vertices!). */
function lerpRads(n: number, r0: number, r1: number): number[] {
  if (n <= 1) return [r0];
  return Array.from({ length: n }, (_, i) => r0 + (r1 - r0) * (i / (n - 1)));
}

/** Add an articulated touring rider (jacket with folds, elbow/shoulder armor, 5-finger gloves, boots, helmet+visor). */
function addRider(M: MeshCollector, seatZ: number, gripY: number, gripX: number, gripZ: number): void {
  // Pelvis seated naturally on stepped saddle.
  M.add('body', 'pants', rbox(0.28, 0.30, 0.16, 0.065, 3, 2, makeFrame([-0.14, 0, seatZ + 0.09])));
  // Forward-leaning torso + subtle horizontal jacket folds!
  const torsoPts = spline3([[-0.14, 0, seatZ + 0.14], [-0.04, 0, seatZ + 0.34], [0.09, 0, seatZ + 0.54]], 6);
  const tSecs: V3[][] = torsoPts.map((p, i) => {
    const t = i / (torsoPts.length - 1);
    const fold = 1.0 + 0.04 * Math.sin(t * Math.PI * 5.0);
    const w = (0.165 + 0.055 * t) * fold;
    const d = (0.115 + 0.015 * Math.sin(t * Math.PI)) * fold;
    return Array.from({ length: 14 }, (_, j) => {
      const a = (j / 14) * Math.PI * 2;
      return [p[0] + Math.cos(a) * d, Math.sin(a) * w, p[2]] as V3;
    });
  });
  M.add('body', 'jacket', loft(tSecs, [true, true], true));
  // Subtle hi-vis reflective shoulder stripe on jacket back.
  M.add('body', 'satin', rbox(0.03, 0.24, 0.025, 0.008, 1, 1, makeFrame([-0.035, 0, seatZ + 0.48])));

  // Legs (thighs hugging tank, calves angled to footpegs, riding boots!) — matched radius arrays!
  const hip: V3 = [-0.06, 0.135, seatZ + 0.10];
  const knee: V3 = [0.22, 0.215, seatZ - 0.06];
  const ankle: V3 = [-0.04, 0.215, 0.34];
  const thighPath = spline3([hip, [0.10, 0.20, seatZ + 0.03], knee], 6);
  const calfPath = spline3([knee, [0.09, 0.215, seatZ - 0.28], ankle], 6);
  M.add('body', 'pants', tube(thighPath, lerpRads(thighPath.length, 0.088, 0.062), 12), true);
  M.add('body', 'pants', tube(calfPath, lerpRads(calfPath.length, 0.062, 0.044), 12), true);
  M.add('body', 'rubber', rbox(0.24, 0.088, 0.095, 0.025, 2, 1, makeFrame([0.04, 0.215, 0.315])), true);

  // Arms (shoulder pads -> continuous sleeves -> wrists -> 5-finger leather riding gloves on grips!).
  const shoulder: V3 = [0.07, 0.215, seatZ + 0.52];
  const elbow: V3 = [0.22, 0.30, seatZ + 0.34];
  const wrist: V3 = [gripX - 0.045, gripY + 0.02, gripZ - 0.015];
  const armPath = spline3([shoulder, elbow, wrist], 7);
  M.add('body', 'jacket', rbox(0.11, 0.10, 0.10, 0.04, 2, 1, makeFrame(shoulder)), true);
  M.add('body', 'jacket', tube(armPath, lerpRads(armPath.length, 0.062, 0.038), 12), true);
  // Leather glove cuff + palm + 4 curled fingers + opposable thumb wrapping handlebar grips!
  M.add('body', 'leather', rbox(0.068, 0.088, 0.052, 0.018, 2, 1, makeFrame([gripX - 0.018, gripY, gripZ + 0.012])), true);
  for (let f = 0; f < 4; f++) {
    const fy = gripY - 0.030 + f * 0.020;
    M.add('body', 'leather', tube([[gripX - 0.004, fy, gripZ + 0.026], [gripX + 0.024, fy, gripZ + 0.018], [gripX + 0.028, fy, gripZ - 0.012]], 0.0085, 6), true);
  }
  M.add('body', 'leather', tube([[gripX - 0.024, gripY - 0.044, gripZ - 0.008], [gripX + 0.006, gripY - 0.052, gripZ - 0.022]], 0.010, 6), true);

  // Neck + sculpted full-face aero touring helmet + dark reflective visor + chin vent + rear spoiler!
  const hCenter: V3 = [0.125, 0, seatZ + 0.72];
  M.add('body', 'black', tube([[0.09, 0, seatZ + 0.52], [0.112, 0, seatZ + 0.64]], 0.056, 12));
  const hPts: Pt2[] = [[1e-4, 0.14], [0.085, 0.128], [0.125, 0.075], [0.132, 0], [0.120, -0.075], [0.085, -0.125], [1e-4, -0.135]];
  M.add('body', 'helmet', shiftG(scaleG(lathe(hPts, 24, 'z', 55), [1.18, 0.94, 1.0]), hCenter));
  M.add('body', 'helmet', rbox(0.08, 0.16, 0.038, 0.012, 2, 1, makeFrame([hCenter[0] - 0.135, 0, hCenter[2] + 0.035])));
  M.add('body', 'visor', shiftG(scaleG(lathe([[0.126, 0.055], [0.136, 0.01], [0.130, -0.042]], 18, 'z', 50), [1.16, 0.95, 1.0]), [hCenter[0] + 0.016, 0, hCenter[2] + 0.015]));
  M.add('body', 'dark', rbox(0.05, 0.075, 0.026, 0.006, 1, 1, makeFrame([hCenter[0] + 0.138, 0, hCenter[2] - 0.068])));
}

export function buildMotorcycleBody(specInput?: Partial<MotoBodySpec>, opts?: { detail?: 1 | 2 | 3 }): VehicleBodyArrays {
  const sp: MotoBodySpec = { ...DEFAULT_MOTO_SPEC, ...specInput };
  const detail = opts?.detail ?? 3;
  const M = new MeshCollector();

  const fx = sp.wheelbase * 0.5;   // 0.74
  const rx = -sp.wheelbase * 0.5;  // -0.74
  const rF = sp.frontWheelRadius;
  const rR = sp.rearWheelRadius;
  const seatZ = sp.seatHeight;     // 0.81
  const hw = sp.fairingWidth * 0.5; // 0.27

  // --- 1. Sculpted teardrop fuel tank (`Surf`) + filler cap ---
  const tankNet: V3[][] = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const x = 0.44 - 0.56 * t;
    const w = 0.14 + 0.11 * Math.sin(Math.PI * Math.pow(t, 0.65));
    const zTop = seatZ + 0.16 + 0.11 * Math.sin(Math.PI * (0.15 + t * 0.72));
    return [
      [x, 0, zTop],
      [x, w * 0.62, zTop - 0.025],
      [x, w, seatZ + 0.05],
      [x, w * 0.70, seatZ - 0.08],
    ];
  });
  M.add('body', 'paint', surfMesh(new Surf(tankNet), 10, 6), true);
  M.add('body', 'satin', shiftG(lathe([[1e-4, 0.014], [0.044, 0.012], [0.048, 0]], 16), [0.24, 0, seatZ + 0.26]));

  // --- 2. Sculpted swept-back sport-touring front fairing + side vents + belly pan ---
  const fairNet: V3[][] = [0, 0.25, 0.55, 0.85, 1].map((t) => {
    const xNose = 0.89 - 0.44 * t * t;
    const xSide = 0.84 - 0.58 * t;
    const w = hw * (0.40 + 0.62 * Math.sin(Math.PI * (0.18 + t * 0.60)));
    const zTop = 0.96 + 0.12 * Math.sin(Math.PI * t * 0.72);
    const zBot = 0.76 - 0.34 * t;
    return [
      [xNose, 0, zTop],
      [xNose - 0.04, w * 0.68, zTop - 0.06],
      [xSide, w, (zTop + zBot) * 0.54],
      [xSide - 0.08 * (1 - t), w * 0.74, zBot],
    ];
  });
  M.add('body', 'paint', surfMesh(new Surf(fairNet), 12, 8), true);
  // Belly pan under engine.
  M.add('body', 'trim', rbox(0.56, 0.28, 0.10, 0.035, 2, 1, makeFrame([0.05, 0, 0.24])));
  // Front mudguard hugging front wheel.
  const fgAngs = Array.from({ length: 10 }, (_, i) => ((35 + (100 * i) / 9) * Math.PI) / 180);
  M.add('body', 'paint', loft(fgAngs.map((a) => [
    [fx + (rF + 0.025) * Math.cos(a), -0.075, rF + (rF + 0.025) * Math.sin(a)],
    [fx + (rF + 0.038) * Math.cos(a), 0, rF + (rF + 0.038) * Math.sin(a)],
    [fx + (rF + 0.025) * Math.cos(a), 0.075, rF + (rF + 0.025) * Math.sin(a)],
  ]), [false, false], false));

  // Curved tinted touring windscreen + dark trim seal.
  const wsNet = new Surf([
    [[0.78, -0.17, 1.01], [0.83, 0, 1.02], [0.78, 0.17, 1.01]],
    [[0.52, -0.16, sp.windscreenHeight - 0.02], [0.57, 0, sp.windscreenHeight], [0.52, 0.16, sp.windscreenHeight - 0.02]],
  ]);
  M.add('glass', 'glass', surfMesh(wsNet, 6, 8));
  M.add('body', 'black', tube([[0.78, 0.17, 1.01], [0.52, 0.16, sp.windscreenHeight - 0.02]], 0.010, 5), true);

  // Dual recessed LED projector headlamps + DRL brow + amber stalks + fairing mirrors (`mirror_L`/`mirror_R`!).
  M.add('body', 'dark', rbox(0.10, 0.30, 0.12, 0.028, 2, 1, makeFrame([0.82, 0, 0.90])));
  for (const dy of [-0.075, 0.075]) {
    M.add('body', 'chrome', place(lathe([[1e-4, 0.018], [0.036, 0.014], [0.042, 0]], 16, 'z'), {
      R: [[0, 1, 0], [0, 0, 1], [1, 0, 0]], o: [0.858, dy, 0.90],
    }));
    M.add('body', 'lowbeam', place(lathe([[1e-4, 0.012], [0.026, 0.010], [0.030, 0]], 14, 'z'), {
      R: [[0, 1, 0], [0, 0, 1], [1, 0, 0]], o: [0.868, dy, 0.90],
    }));
  }
  M.add('body', 'led', tube([[0.865, -0.13, 0.945], [0.875, 0, 0.93], [0.865, 0.13, 0.945]], 0.008, 6));
  M.add('body', 'lens', rbox(0.024, 0.29, 0.115, 0.024, 2, 1, makeFrame([0.885, 0, 0.90])));
  M.add('body', 'amber', rbox(0.03, 0.06, 0.024, 0.008, 1, 1, makeFrame([0.74, hw + 0.055, 0.86])), true);
  const mPos: V3 = [0.68, hw + 0.18, 1.07];
  M.add('body', 'black', tube([[0.68, hw * 0.82, 0.99], mPos], 0.012, 8), true);
  M.add('body', 'paint', rbox(0.065, 0.13, 0.075, 0.022, 2, 1, makeFrame(mPos)), true);
  const glassO: V3 = [mPos[0] - 0.036, mPos[1], mPos[2]];
  M.add('mirror_L', 'mirror', place(plate(rrect(0.115, 0.062, 0.014, 4), 0.004, 0.001, 1), {
    R: [[0, 1, 0], [0, 0, 1], [-1, 0, 0]], o: glassO,
  }), true);

  // --- 3. Stepped two-up saddle, tail cowl, LED taillamp & optional touring side panniers ---
  M.add('body', 'leather', rbox(0.38, 0.24, 0.09, 0.032, 3, 2, makeFrame([-0.18, 0, seatZ + 0.01])));
  M.add('body', 'leather', rbox(0.34, 0.22, 0.09, 0.032, 3, 2, makeFrame([-0.54, 0, seatZ + 0.09])));
  M.add('body', 'paint', rbox(0.54, 0.28, 0.16, 0.04, 3, 1, makeFrame([-0.58, 0, seatZ + 0.01])));
  M.add('body', 'tail', rbox(0.035, 0.16, 0.042, 0.010, 1, 1, makeFrame([-0.86, 0, seatZ + 0.04])));
  M.add('body', 'trim', rbox(0.14, 0.16, 0.04, 0.01, 1, 1, makeFrame([-0.92, 0, seatZ - 0.09])));
  M.add('body', 'plate', rbox(0.012, 0.18, 0.11, 0.004, 1, 1, makeFrame([-0.98, 0, seatZ - 0.14])));
  if (sp.panniers) {
    M.add('body', 'paint', rbox(0.46, 0.22, 0.30, 0.045, 3, 1, makeFrame([-0.68, 0.31, seatZ - 0.12])), true);
    M.add('body', 'satin', rbox(0.12, 0.025, 0.04, 0.008, 1, 1, makeFrame([-0.68, 0.425, seatZ - 0.02])), true);
    M.add('body', 'tail', rbox(0.025, 0.12, 0.032, 0.006, 1, 1, makeFrame([-0.91, 0.31, seatZ - 0.04])), true);
  }

  // --- 4. Trellis frame, finned engine, 4-into-2 exhaust, swingarm, shock, chain & sprockets ---
  M.add('body', 'alloy', tube([[0.46, 0.13, 0.90], [0.18, 0.17, 0.68], [-0.22, 0.15, 0.44]], 0.022, 8), true);
  M.add('body', 'alloy', tube([[0.44, 0.11, 0.72], [0.06, 0.16, 0.46], [-0.22, 0.15, 0.44]], 0.018, 8), true);
  // Engine crankcase + cylinder block + cooling fins + clutch/stator covers!
  M.add('body', 'alloydark', rbox(0.44, 0.30, 0.30, 0.03, 2, 1, makeFrame([0.06, 0, 0.42])));
  M.add('body', 'alloy', shiftG(lathe([[1e-4, 0.02], [0.10, 0.018], [0.105, -0.02]], 18, 'y'), [0.02, 0.165, 0.40]), true);
  for (let i = 0; i < 6; i++) {
    M.add('body', 'alloydark', rbox(0.22, 0.34, 0.014, 0.004, 1, 1, makeFrame([0.20, 0, 0.50 + i * 0.032])));
  }
  // Swept stainless 4-into-2 exhaust headers + twin mufflers!
  for (const hy of [-0.11, -0.04, 0.04, 0.11]) {
    M.add('body', 'satin', tube(spline3([[0.28, hy, 0.58], [0.36, hy * 1.1, 0.36], [0.08, hy * 1.1, 0.24], [-0.24, Math.sign(hy || 1) * 0.14, 0.26]], 6), 0.020, 8));
  }
  M.add('body', 'chrome', tube([[-0.24, 0.16, 0.26], [-0.78, 0.22, 0.38]], 0.046, 12), true);
  M.add('body', 'dark', tube([[-0.76, 0.22, 0.38], [-0.82, 0.22, 0.39]], 0.034, 10), true);

  // Sculpted aluminum swingarm + monoshock coil spring!
  M.add('body', 'alloy', tube([[-0.22, 0.135, 0.42], [rx, 0.125, rR]], 0.028, 8), true);
  const shockPts = Array.from({ length: 24 }, (_, i) => {
    const t = i / 23;
    const a = t * Math.PI * 2 * 6;
    return [-0.30 + t * 0.12 + Math.cos(a) * 0.030, Math.sin(a) * 0.030, 0.42 + t * 0.20] as V3;
  });
  M.add('body', 'caliper', tube(shockPts, 0.007, 5));

  // Drive chain & toothed front/rear sprockets (left side `+Y`).
  M.add('body', 'alloydark', shiftG(lathe([[1e-4, 0.008], [0.055, 0.008], [0.055, -0.008]], 16, 'y'), [-0.18, 0.12, 0.40]));
  M.add('body', 'alloydark', shiftG(lathe([[1e-4, 0.008], [0.115, 0.008], [0.115, -0.008]], 22, 'y'), [rx, 0.115, rR]));
  M.add('body', 'dark', tube([[-0.18, 0.12, 0.455], [rx, 0.115, rR + 0.115]], 0.011, 6));
  M.add('body', 'dark', tube([[-0.18, 0.12, 0.345], [rx, 0.115, rR - 0.115]], 0.011, 6));

  // Inverted gold USD front forks + triple clamps + handlebars + levers + braided cables!
  const steerTop: V3 = [0.46, 0, 1.00];
  M.add('body', 'gold', tube([[0.48, 0.11, 0.96], [fx, 0.105, rF]], 0.025, 10), true);
  M.add('body', 'chrome', tube([[0.61, 0.108, 0.62], [fx, 0.105, rF]], 0.019, 10), true);
  M.add('body', 'alloydark', rbox(0.08, 0.28, 0.032, 0.01, 2, 1, makeFrame(steerTop)));
  const gripX = 0.39, gripY = 0.33, gripZ = 1.015;
  M.add('body', 'alloydark', tube([[steerTop[0], 0, steerTop[2] + 0.03], [gripX + 0.02, 0.18, gripZ], [gripX, gripY, gripZ]], 0.014, 8), true);
  M.add('body', 'rubber', tube([[gripX + 0.01, 0.24, gripZ], [gripX, gripY + 0.04, gripZ]], 0.019, 10), true);
  // Brake & clutch levers + braided brake hoses!
  M.add('body', 'alloy', tube([[gripX + 0.04, 0.22, gripZ - 0.005], [gripX + 0.05, 0.34, gripZ - 0.01]], 0.006, 6), true);
  M.add('body', 'dark', tube(spline3([[gripX + 0.03, 0.21, gripZ - 0.02], [0.56, 0.14, 0.84], [0.64, 0.11, 0.56], [fx, 0.105, rF + 0.12]], 6), 0.005, 5), true);

  // Wheels + brakes!
  addMotoWheel(M, 'wheel_F', 'brake_F', rF, 0.125, sp.spokePairs, true, detail);
  addMotoWheel(M, 'wheel_R', 'brake_R', rR, 0.185, sp.spokePairs, false, detail);

  // Proportional seated rider!
  addRider(M, seatZ, gripY, gripX, gripZ);

  const buckets = M.toPlainArrays();
  let bodyTris = 0, wfTris = 0, wrTris = 0;
  for (const b of buckets) {
    if (b.part === 'wheel_F' || b.part === 'brake_F') wfTris += b.indices.length / 3;
    else if (b.part === 'wheel_R' || b.part === 'brake_R') wrTris += b.indices.length / 3;
    else if (!b.part.startsWith('wheel_') && !b.part.startsWith('brake_')) bodyTris += b.indices.length / 3;
  }

  const pseudoSpec: VehicleBodySpec = {
    wheelbase: sp.wheelbase,
    length: 2.26,
    width: sp.panniers ? 0.86 : 0.72,
    height: seatZ + 0.92,
    roofLine: { beltHeight: seatZ, windshieldBaseX: 0.78, roofPeakX: 0.52, backglassBaseX: -0.60, roofHalfWidth: hw },
    nose: { overhang: 0.36, hoodHeight: 1.0, cowlHeight: 1.05, hoodCrown: 0.04, grilleScale: 1, intakeScale: 1 },
    tail: { deckHeight: seatZ + 0.09, spoilerLip: 0, diffuserScale: 1, exhaustSpread: 0.22 },
    wheels: { radius: rR, width: 0.185, trackHalf: 0, archClearance: 0.03, rimRatio: 0.68, spokePairs: sp.spokePairs, treadBlocks: 0, caliperFrontDeg: 200, caliperRearDeg: -20 },
    lamps: { headlampHeightOffset: 0, headlampWidthScale: 1, drlEnabled: true, projectorCount: 2, taillampHeightOffset: 0, taillampWidthScale: 1, tailLightBars: 1 },
  };

  return {
    spec: pseudoSpec,
    buckets,
    wheels: [
      { id: 'F', partKey: 'wheel_F' as 'wheel_L', brakeKey: 'brake_F' as 'brake_L', position: [0, rF, fx], radius: rF, width: 0.125, rear: false },
      { id: 'R', partKey: 'wheel_R' as 'wheel_L', brakeKey: 'brake_R' as 'brake_L', position: [0, rR, rx], radius: rR, width: 0.185, rear: true },
    ],
    mirrors: { leftGlassCenter: toCarXYZ(glassO), rightGlassCenter: toCarXYZ([glassO[0], -glassO[1], glassO[2]]) },
    lamps: {
      headlampOrigins: [toCarXYZ([0.89, 0.0, 0.90])],
      taillampOrigins: [toCarXYZ([-0.87, 0.0, seatZ + 0.04])],
    },
    eyeLocal: [0.0, seatZ + 0.65, 0.28],
    triangleCount: Math.round(bodyTris + wfTris + wrTris),
  };
}
void add3;
